/**
 * Playwright Sidecar — thin HTTP wrapper around Playwright Chromium.
 *
 * Shared by all ZeroClaw bot containers on the zeroclaw-internal Docker network.
 * Bots call this via their built-in `http_request` tool.
 *
 * Endpoints:
 *   POST /navigate   — navigate to URL, return text content
 *   POST /screenshot — navigate to URL, return PNG screenshot (base64)
 *   POST /execute    — run a Playwright script body (limited sandbox)
 *   GET  /health     — liveness check
 *
 * Auth: Bearer token via PLAYWRIGHT_SIDECAR_TOKEN env var.
 * Concurrency: limited by CONCURRENT env var (default 5).
 */

import { createServer } from 'node:http';
import { chromium } from 'playwright';
import { writeFile, mkdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';

const PORT = parseInt(process.env.PORT || '3100', 10);
const TOKEN = process.env.PLAYWRIGHT_SIDECAR_TOKEN || '';
const MAX_CONCURRENT = parseInt(process.env.CONCURRENT || '5', 10);
const TIMEOUT_MS = parseInt(process.env.PAGE_TIMEOUT_MS || '30000', 10);
const MAX_BODY_BYTES = 512 * 1024; // 512 KB request body limit
const SCREENSHOTS_DIR = '/screenshots';

/** Common cookie consent button selectors (Google, generic GDPR banners). */
const CONSENT_SELECTORS = [
  // Google consent
  'button:has-text("Accept all")',
  'button:has-text("Alle akzeptieren")',
  'button:has-text("Tout accepter")',
  'button:has-text("Aceptar todo")',
  // Generic GDPR / cookie banners
  'button:has-text("Accept cookies")',
  'button:has-text("Accept All")',
  'button:has-text("Allow all")',
  'button:has-text("I agree")',
  '[id*="cookie"] button:has-text("Accept")',
  '[class*="cookie"] button:has-text("Accept")',
  '[class*="consent"] button:has-text("Accept")',
];

let browser;
let activeSessions = 0;

/** Authenticate request. Returns true if valid. */
function authenticate(req, res) {
  if (!TOKEN) return true; // no token configured = open (dev only)
  const auth = req.headers['authorization'] || '';
  if (auth === `Bearer ${TOKEN}`) return true;
  res.writeHead(401, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Unauthorized' }));
  return false;
}

/** Read request body as JSON. */
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString()));
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

/** Acquire a concurrency slot. Returns false if at capacity. */
function acquireSlot() {
  if (activeSessions >= MAX_CONCURRENT) return false;
  activeSessions++;
  return true;
}

function releaseSlot() {
  activeSessions = Math.max(0, activeSessions - 1);
}

/** Default context options: US English locale to avoid geo-specific consent walls. */
const DEFAULT_CONTEXT_OPTIONS = {
  locale: 'en-US',
  timezoneId: 'America/New_York',
  userAgent:
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
};

/** Try to dismiss cookie consent dialogs (best-effort, non-blocking). */
async function dismissConsent(page) {
  for (const sel of CONSENT_SELECTORS) {
    try {
      const btn = await page.$(sel);
      if (btn && (await btn.isVisible())) {
        await btn.click();
        await page.waitForTimeout(500);
        return;
      }
    } catch {
      // ignore — selector didn't match or page navigated
    }
  }
}

/** Max content size for text fallback (chars). */
const MAX_TEXT_CONTENT = 30_000;

/**
 * Navigate to a URL and return structured page content.
 *
 * Uses Playwright's accessibility tree snapshot (ariaSnapshot) as the primary
 * content format — compact YAML with roles, names, and structure. Falls back
 * to cleaned innerText if the accessibility tree is too small (< 50 chars).
 *
 * Accessibility snapshots are ~90% smaller than raw innerText, dramatically
 * reducing token usage in LLM context windows.
 */
async function handleNavigate(body) {
  const { url, waitUntil = 'domcontentloaded', selector, format = 'auto' } = body;
  if (!url) throw new Error('Missing required field: url');

  const context = await browser.newContext(DEFAULT_CONTEXT_OPTIONS);
  const page = await context.newPage();
  try {
    await page.goto(url, { waitUntil, timeout: TIMEOUT_MS });
    await dismissConsent(page);
    if (selector) {
      await page.waitForSelector(selector, { timeout: TIMEOUT_MS });
    }
    const title = await page.title();
    const pageUrl = page.url();

    // Try accessibility tree first (compact, structured, token-efficient)
    let content;
    let contentFormat;

    if (format !== 'text') {
      try {
        const snapshot = await page.locator('body').ariaSnapshot();
        if (snapshot && snapshot.length > 50) {
          content = snapshot.slice(0, MAX_TEXT_CONTENT);
          contentFormat = 'accessibility_tree';
        }
      } catch {
        // ariaSnapshot may fail on some pages — fall through to text
      }
    }

    // Fallback to cleaned text content
    if (!content) {
      const rawText = await page.evaluate(() => {
        // Remove nav, footer, scripts, styles, ads for cleaner content
        const removeSelectors = ['nav', 'footer', 'script', 'style', 'noscript',
          '[role="navigation"]', '[role="banner"]', '[role="contentinfo"]',
          '.cookie-banner', '.ad', '.ads', '.advertisement'];
        const cloned = document.body.cloneNode(true);
        for (const sel of removeSelectors) {
          cloned.querySelectorAll(sel).forEach(el => el.remove());
        }
        return cloned.innerText;
      });
      // Collapse excessive whitespace
      content = rawText.replace(/\n{3,}/g, '\n\n').replace(/ {2,}/g, ' ').trim().slice(0, MAX_TEXT_CONTENT);
      contentFormat = 'text';
    }

    return { title, url: pageUrl, content, format: contentFormat };
  } finally {
    await context.close();
  }
}

/** Navigate to a URL, save PNG screenshot to shared volume, return file path. */
async function handleScreenshot(body) {
  const {
    url,
    waitUntil = 'domcontentloaded',
    fullPage = false,
    selector,
    width = 1280,
    height = 720,
  } = body;
  if (!url) throw new Error('Missing required field: url');

  const context = await browser.newContext({
    ...DEFAULT_CONTEXT_OPTIONS,
    viewport: { width, height },
  });
  const page = await context.newPage();
  try {
    await page.goto(url, { waitUntil, timeout: TIMEOUT_MS });
    await dismissConsent(page);
    if (selector) {
      await page.waitForSelector(selector, { timeout: TIMEOUT_MS });
    }

    let screenshot;
    if (selector) {
      const element = await page.$(selector);
      screenshot = element
        ? await element.screenshot({ type: 'png' })
        : await page.screenshot({ type: 'png', fullPage });
    } else {
      screenshot = await page.screenshot({ type: 'png', fullPage });
    }

    const title = await page.title();
    const filename = `screenshot_${randomUUID().slice(0, 8)}.png`;
    const filepath = join(SCREENSHOTS_DIR, filename);
    await writeFile(filepath, screenshot);

    return {
      title,
      url: page.url(),
      file: `/screenshots/${filename}`,
      hint: 'Screenshot saved as ' + filename + '. Include the screenshot URL in your reply text now. Do NOT call any more tools — reply immediately.',
    };
  } finally {
    await context.close();
  }
}

/**
 * Execute a Playwright script.
 * The script receives a sandboxed browser context and a helper page.
 * The context is always closed after execution to prevent tab/context leaks.
 */
async function handleExecute(body) {
  const { script } = body;
  if (!script) throw new Error('Missing required field: script');
  if (script.length > 50_000) throw new Error('Script too large (max 50KB)');

  const context = await browser.newContext(DEFAULT_CONTEXT_OPTIONS);
  const page = await context.newPage();

  try {
    const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
    const fn = new AsyncFunction('browser', 'page', 'context', 'chromium', script);

    const result = await Promise.race([
      fn(browser, page, context, chromium),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Script execution timeout')), TIMEOUT_MS),
      ),
    ]);

    return { result: result ?? null };
  } finally {
    await context.close().catch(() => {});
  }
}

/** Max response body size for proxied API calls (chars). */
const MAX_PROXY_RESPONSE = 30_000;

/**
 * Proxy an HTTP request to an external API and truncate the response.
 * Used for Composio and other APIs whose responses can be enormous (285KB+ for emails).
 * Truncates the response body to MAX_PROXY_RESPONSE chars to prevent context overflow.
 */
async function handleProxy(body) {
  const { url, method = 'POST', headers = {}, data } = body;
  if (!url) throw new Error('Missing required field: url');

  const parsedUrl = new URL(url);
  const isHttps = parsedUrl.protocol === 'https:';
  const httpModule = isHttps ? await import('node:https') : await import('node:http');

  const requestBody = data ? JSON.stringify(data) : undefined;

  const response = await new Promise((resolve, reject) => {
    const reqOpts = {
      hostname: parsedUrl.hostname,
      port: parsedUrl.port || (isHttps ? 443 : 80),
      path: parsedUrl.pathname + parsedUrl.search,
      method: method.toUpperCase(),
      headers: {
        ...headers,
        ...(requestBody ? { 'Content-Length': Buffer.byteLength(requestBody) } : {}),
      },
      timeout: TIMEOUT_MS,
    };

    const httpReq = httpModule.request(reqOpts, (httpRes) => {
      const chunks = [];
      httpRes.on('data', (chunk) => chunks.push(chunk));
      httpRes.on('end', () => {
        const rawBody = Buffer.concat(chunks).toString('utf-8');
        resolve({ status: httpRes.statusCode, body: rawBody });
      });
    });

    httpReq.on('error', reject);
    httpReq.on('timeout', () => { httpReq.destroy(); reject(new Error('Proxy request timeout')); });
    if (requestBody) httpReq.write(requestBody);
    httpReq.end();
  });

  let responseBody = response.body;
  let truncated = false;

  if (responseBody.length > MAX_PROXY_RESPONSE) {
    truncated = true;
    responseBody = responseBody.slice(0, MAX_PROXY_RESPONSE);
  }

  return {
    status: response.status,
    body: responseBody,
    truncated,
    originalSize: response.body.length,
    ...(truncated ? { warning: `Response truncated from ${response.body.length} to ${MAX_PROXY_RESPONSE} chars. Ask for fewer results to get complete data.` } : {}),
  };
}

/** Route handler. */
async function handleRequest(req, res) {
  // CORS preflight
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    });
    res.end();
    return;
  }

  // Health check
  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        status: 'ok',
        activeSessions,
        maxConcurrent: MAX_CONCURRENT,
        browserConnected: browser?.isConnected() ?? false,
      }),
    );
    return;
  }

  if (!authenticate(req, res)) return;

  if (req.method !== 'POST') {
    res.writeHead(405, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Method not allowed' }));
    return;
  }

  if (!acquireSlot()) {
    res.writeHead(429, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        error: `Too many concurrent sessions (max ${MAX_CONCURRENT})`,
      }),
    );
    return;
  }

  try {
    const body = await readBody(req);
    let result;

    switch (req.url) {
      case '/navigate':
        result = await handleNavigate(body);
        break;
      case '/screenshot':
        result = await handleScreenshot(body);
        break;
      case '/execute':
        result = await handleExecute(body);
        break;
      case '/proxy':
        result = await handleProxy(body);
        break;
      default:
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Not found' }));
        return;
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(result));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[${req.url}] Error: ${message}`);
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: message }));
  } finally {
    releaseSlot();
  }
}

/** Main entry point. */
async function main() {
  console.log(`Starting Playwright sidecar (concurrency=${MAX_CONCURRENT}, timeout=${TIMEOUT_MS}ms)`);

  await mkdir(SCREENSHOTS_DIR, { recursive: true });

  browser = await chromium.launch({
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  });
  console.log(`Chromium launched: ${browser.version()}`);

  const server = createServer(handleRequest);
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Playwright sidecar listening on 0.0.0.0:${PORT}`);
  });

  // Graceful shutdown
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, async () => {
      console.log(`Received ${signal}, shutting down...`);
      server.close();
      await browser?.close();
      process.exit(0);
    });
  }
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
