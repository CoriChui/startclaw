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

/** Max content size for page content (chars). Higher than proxy because
 * browsing needs more content to be useful (articles, docs, etc.).
 * Usually only 1-2 navigate calls per turn, not 15. */
const MAX_TEXT_CONTENT = 12_000;

/**
 * Clean extracted text: decode HTML entities, strip residual tags,
 * collapse whitespace, remove common boilerplate patterns.
 */
function cleanText(text) {
  return text
    .replace(/<[^>]+>/g, ' ')           // residual HTML tags
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#\d+;/g, '')
    .replace(/\t+/g, ' ')               // tabs → space
    .replace(/ {2,}/g, ' ')             // collapse spaces
    .replace(/\n{3,}/g, '\n\n')         // collapse blank lines
    .replace(/^[ \t]+$/gm, '')          // blank lines with spaces
    .trim();
}

/**
 * Compact an accessibility tree snapshot: remove repetitive role prefixes,
 * collapse empty lines, trim verbose aria descriptions.
 */
function compactA11yTree(snapshot) {
  return snapshot
    .replace(/- generic:\n/g, '')                    // remove meaningless generic roles
    .replace(/- paragraph:\n/g, '')                  // paragraphs add no value
    .replace(/  - StaticText: /g, '  - ')            // shorten StaticText prefix
    .replace(/\n{3,}/g, '\n\n')                      // collapse blank lines
    .trim();
}

/**
 * Navigate to a URL and return structured page content.
 *
 * Uses Playwright's accessibility tree snapshot (ariaSnapshot) as the primary
 * content format — compact YAML with roles, names, and structure. Falls back
 * to cleaned innerText if the accessibility tree is too small (< 50 chars).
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

    let content;
    let contentFormat;
    let originalSize;

    // Try accessibility tree first (compact, structured, token-efficient)
    if (format !== 'text') {
      try {
        const snapshot = await page.locator('body').ariaSnapshot();
        if (snapshot && snapshot.length > 50) {
          originalSize = snapshot.length;
          content = compactA11yTree(snapshot).slice(0, MAX_TEXT_CONTENT);
          contentFormat = 'accessibility_tree';
        }
      } catch {
        // ariaSnapshot may fail on some pages — fall through to text
      }
    }

    // Fallback to cleaned text content
    if (!content) {
      const rawText = await page.evaluate(() => {
        // Remove nav, footer, scripts, styles, ads, sidebars for cleaner content
        const removeSelectors = ['nav', 'footer', 'header', 'script', 'style', 'noscript',
          'iframe', 'svg', '[role="navigation"]', '[role="banner"]', '[role="contentinfo"]',
          '[role="complementary"]', '.cookie-banner', '.sidebar', '.ad', '.ads',
          '.advertisement', '.social-share', '.related-posts', '.comments'];
        const cloned = document.body.cloneNode(true);
        for (const sel of removeSelectors) {
          cloned.querySelectorAll(sel).forEach(el => el.remove());
        }
        return cloned.innerText;
      });
      originalSize = rawText.length;
      content = cleanText(rawText).slice(0, MAX_TEXT_CONTENT);
      contentFormat = 'text';
    }

    return {
      title,
      url: pageUrl,
      content,
      format: contentFormat,
      ...(originalSize > MAX_TEXT_CONTENT ? { truncated: true, originalSize } : {}),
    };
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

/** Max response body size for proxied API calls (chars).
 * Budget: 200K tokens (Haiku 4.5) ≈ 800K chars. After system prompt (34K)
 * and 10 history messages (640K worst case), ~126K chars remain for current
 * turn. With 15 max tool iterations: 126K / 15 ≈ 8.4K per result. */
const MAX_PROXY_RESPONSE = 8_000;
/** Max length for individual string values inside JSON responses. */
const MAX_STRING_VALUE = 300;
/** Max nesting depth — deeper values are replaced with "[nested]". */
const MAX_DEPTH = 4;
/** Max items kept in any array. */
const MAX_ARRAY_ITEMS = 10;

/** Strip HTML tags from a string, collapse whitespace. */
function stripHtml(str) {
  return str
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#\d+;/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Recursively compact a JSON value:
 * - Strip HTML from strings, truncate to MAX_STRING_VALUE
 * - Remove null, undefined, empty strings, empty arrays
 * - Preserve structure for any API (Composio, Notion, Slack, etc.)
 */
function compactJson(value, depth = 0) {
  if (value === null || value === undefined) return undefined;

  // Beyond max depth, summarize instead of recursing
  if (depth >= MAX_DEPTH && typeof value === 'object') {
    const preview = JSON.stringify(value);
    if (preview.length > 100) return '[nested data]';
    return value;
  }

  if (typeof value === 'string') {
    if (value.length === 0) return undefined;
    // Skip base64-encoded data (long strings without spaces, typically email raw bodies)
    if (value.length > 200 && !value.includes(' ') && /^[A-Za-z0-9+/=_-]+$/.test(value.slice(0, 100))) {
      return '[base64 data removed]';
    }
    let cleaned = value.includes('<') ? stripHtml(value) : value;
    if (cleaned.length > MAX_STRING_VALUE) {
      cleaned = cleaned.slice(0, MAX_STRING_VALUE) + '…';
    }
    return cleaned || undefined;
  }

  if (typeof value !== 'object') return value; // number, boolean

  if (Array.isArray(value)) {
    const sliced = value.slice(0, MAX_ARRAY_ITEMS);
    const compacted = sliced.map((item) => compactJson(item, depth + 1)).filter((v) => v !== undefined);
    return compacted.length > 0 ? compacted : undefined;
  }

  // Object
  const result = {};
  for (const [key, val] of Object.entries(value)) {
    const compacted = compactJson(val, depth + 1);
    if (compacted !== undefined) {
      result[key] = compacted;
    }
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

/**
 * Proxy an HTTP request to an external API with smart response compression.
 * 1. Forwards request to the target URL
 * 2. Parses JSON response, strips HTML, truncates long strings, removes empty fields
 * 3. Falls back to hard character truncation if result is still too large
 * Works for any API (Composio, Notion, Slack, GitHub, etc.)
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

  const originalSize = response.body.length;
  let responseBody;
  let compacted = false;

  // Try smart JSON compaction first
  try {
    const parsed = JSON.parse(response.body);
    const compact = compactJson(parsed);
    responseBody = JSON.stringify(compact);
    compacted = responseBody.length < originalSize;
  } catch {
    // Not JSON — use raw body
    responseBody = response.body;
  }

  // Hard truncation as safety net
  let truncated = false;
  if (responseBody.length > MAX_PROXY_RESPONSE) {
    truncated = true;
    responseBody = responseBody.slice(0, MAX_PROXY_RESPONSE);
  }

  return {
    status: response.status,
    body: responseBody,
    originalSize,
    compactedSize: responseBody.length,
    ...(compacted ? { compacted: true } : {}),
    ...(truncated ? { truncated: true, warning: `Response truncated to ${MAX_PROXY_RESPONSE} chars. Use fewer results for complete data.` } : {}),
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
