/**
 * Playwright Sidecar — thin HTTP wrapper around Playwright Chromium.
 *
 * Shared by all ZeroClaw bot containers on the zeroclaw-internal Docker network.
 * Bots call this via their built-in `http_request` tool.
 *
 * Endpoints (stateless):
 *   POST /navigate   — navigate to URL, return text content (ariaSnapshot)
 *   POST /read       — fetch clean markdown via Jina Reader (tables, articles)
 *   POST /search     — web search via Jina (returns top 5 results with snippets)
 *   POST /screenshot — navigate to URL, return PNG screenshot
 *   POST /proxy      — proxy HTTP request with response compaction
 *   GET  /health     — liveness check
 *
 * Endpoints (interactive sessions — persistent browser context):
 *   POST /session/navigate   — navigate within a session, returns [eN] refs
 *   POST /session/click      — click element by [eN] ref
 *   POST /session/type       — type text into element by [eN] ref
 *   POST /session/select     — select dropdown option by [eN] ref
 *   POST /session/snapshot     — get current page summary with [eN] refs
 *   POST /session/read-content — returns last snapshot (fallback)
 *   POST /session/screenshot   — take screenshot within session
 *   POST /session/tabs         — list open tabs, switch active tab
 *   POST /session/wait         — wait for navigation/load (OAuth redirects)
 *   POST /session/close        — close session (auto-saves cookies to disk)
 *
 * Auth: Bearer token via PLAYWRIGHT_SIDECAR_TOKEN env var.
 * Concurrency: limited by CONCURRENT env var (default 5).
 */

import { createServer } from 'node:http';
import { chromium } from 'playwright';
import { writeFile, readFile, mkdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';

const PORT = parseInt(process.env.PORT || '3100', 10);
const TOKEN = process.env.PLAYWRIGHT_SIDECAR_TOKEN || '';
const MAX_CONCURRENT = parseInt(process.env.CONCURRENT || '5', 10);
const TIMEOUT_MS = parseInt(process.env.PAGE_TIMEOUT_MS || '30000', 10);
const MAX_BODY_BYTES = 512 * 1024; // 512 KB request body limit
const SCREENSHOTS_DIR = '/screenshots';
const STORAGE_DIR = '/tmp/session-storage';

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

// ─── Stateless Navigate Cache ────────────────────────────────────────────────
// Prevents re-fetching the same URL within a short window (e.g., bot re-requesting books.toscrape.com)
const navigateCache = new Map(); // url -> { result, timestamp }
const NAVIGATE_CACHE_TTL_MS = 120_000; // 2 minutes

function getCachedNavigate(url) {
  const entry = navigateCache.get(url);
  if (entry && (Date.now() - entry.timestamp) < NAVIGATE_CACHE_TTL_MS) {
    return entry.result;
  }
  navigateCache.delete(url);
  return null;
}

function setCachedNavigate(url, result) {
  navigateCache.set(url, { result, timestamp: Date.now() });
  // Evict old entries
  if (navigateCache.size > 50) {
    const now = Date.now();
    for (const [key, val] of navigateCache) {
      if (now - val.timestamp > NAVIGATE_CACHE_TTL_MS) navigateCache.delete(key);
    }
  }
}

// ─── Cross-endpoint URL dedup ────────────────────────────────────────────────
// Tracks every successful URL fetch across ALL endpoints (/read, /navigate, /proxy).
// When a model tries the same URL via a different endpoint, returns the cached
// result immediately with a firm hint — prevents endpoint-hopping loops.
const urlFetchLog = new Map(); // normalized url -> { result, endpoint, timestamp }
const URL_FETCH_LOG_TTL_MS = 120_000; // 2 minutes

function logUrlFetch(url, endpoint, result) {
  const key = url.replace(/\/$/, '');
  const existing = urlFetchLog.get(key);
  // Only store if this result has more content than what we already have
  const newSize = result.content?.length || result.contentSize || 0;
  const existingSize = existing?.result?.content?.length || existing?.result?.contentSize || 0;
  if (!existing || newSize > existingSize) {
    urlFetchLog.set(key, { result, endpoint, timestamp: Date.now() });
  }
  // Evict old entries
  if (urlFetchLog.size > 50) {
    const now = Date.now();
    for (const [k, v] of urlFetchLog) {
      if (now - v.timestamp > URL_FETCH_LOG_TTL_MS) urlFetchLog.delete(k);
    }
  }
}

function getUrlFetchLog(url, currentEndpoint) {
  const key = url.replace(/\/$/, '');
  const entry = urlFetchLog.get(key);
  if (!entry || (Date.now() - entry.timestamp) > URL_FETCH_LOG_TTL_MS) {
    urlFetchLog.delete(key);
    return null;
  }
  // Only block if a DIFFERENT endpoint already fetched this URL
  if (entry.endpoint === currentEndpoint) return null;
  return entry;
}

// ─── Interactive Session Management ──────────────────────────────────────────

const MAX_SESSIONS = 20;
const SESSION_IDLE_TIMEOUT_MS = 2 * 60 * 1000;  // 2 minutes
const SESSION_MAX_AGE_MS = 30 * 60 * 1000;       // 30 minutes

/**
 * Session store: persistent browser contexts keyed by sessionId.
 * Each session holds a BrowserContext, pages, element refs, and timestamps.
 * @type {Map<string, { context: import('playwright').BrowserContext, pages: import('playwright').Page[], elementRefs: Map<string, {role: string, name: string}>, lastContent: string|null, lastContentFormat: string|null, lastRawSnapshot: string|null, lastActivity: number, createdAt: number }>}
 */
const sessions = new Map();

/** Get or create a session. Returns { session, isNew }. */
async function getOrCreateSession(sessionId) {
  if (sessions.has(sessionId)) {
    const session = sessions.get(sessionId);
    session.lastActivity = Date.now();
    return { session, isNew: false };
  }

  // Close stale sessions (>60s idle) to prevent old conversations from blocking new ones
  const now = Date.now();
  for (const [id, s] of sessions) {
    if (now - s.lastActivity > 60_000) {
      await closeSession(id);
    }
  }

  // Evict if at capacity (LRU — remove oldest lastActivity)
  if (sessions.size >= MAX_SESSIONS) {
    let oldestId = null;
    let oldestTime = Infinity;
    for (const [id, s] of sessions) {
      if (s.lastActivity < oldestTime) {
        oldestTime = s.lastActivity;
        oldestId = id;
      }
    }
    if (oldestId) await closeSession(oldestId);
  }

  // Restore saved cookies/localStorage if available
  const storagePath = join(STORAGE_DIR, `${sessionId}.json`);
  let storageState;
  try {
    const data = await readFile(storagePath, 'utf-8');
    storageState = JSON.parse(data);
  } catch {
    // No saved state — start fresh
  }

  const context = await browser.newContext({
    ...DEFAULT_CONTEXT_OPTIONS,
    ...(storageState ? { storageState } : {}),
  });
  const page = await context.newPage();
  const session = {
    context,
    pages: [page],
    elementRefs: new Map(),
    lastContent: null,
    lastContentFormat: null,
    lastRawSnapshot: null,
    lastActivity: Date.now(),
    createdAt: Date.now(),
    visitedUrls: new Map(), // url → visit count
  };

  // Handle popups/new tabs (OAuth flows, target="_blank" links)
  context.on('page', (newPage) => {
    session.pages.push(newPage);
    newPage.once('close', () => {
      session.pages = session.pages.filter(p => p !== newPage);
    });
  });

  sessions.set(sessionId, session);
  return { session, isNew: true };
}

/** Close and clean up a session. Auto-saves cookies/localStorage to disk. */
async function closeSession(sessionId) {
  const session = sessions.get(sessionId);
  if (!session) return false;
  sessions.delete(sessionId);
  // Save storage state (cookies + localStorage) for future sessions
  try {
    const state = await session.context.storageState();
    if (state.cookies.length > 0 || state.origins.length > 0) {
      const storagePath = join(STORAGE_DIR, `${sessionId}.json`);
      await writeFile(storagePath, JSON.stringify(state), 'utf-8');
    }
  } catch {
    // Best-effort — don't fail the close
  }
  try { await session.context.close(); } catch {}
  return true;
}

/** Periodic cleanup of idle/expired sessions. */
function cleanupSessions() {
  const now = Date.now();
  for (const [id, session] of sessions) {
    if (now - session.lastActivity > SESSION_IDLE_TIMEOUT_MS ||
        now - session.createdAt > SESSION_MAX_AGE_MS) {
      closeSession(id);
    }
  }
}

/** Get the active page for a session (last page in the list). */
function getActivePage(session) {
  return session.pages[session.pages.length - 1];
}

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

/** Max content size for page content (chars). Kept in sync with proxy limit
 * to avoid context blowup during multi-step browsing (10+ calls per turn). */
const MAX_TEXT_CONTENT = 8_000;

/** Max content size for /read endpoint (Jina markdown is already compact). */
const MAX_READ_CONTENT = 12_000;
const JINA_TIMEOUT_MS = 10_000; // 10s timeout for Jina Reader API

/** Default User-Agent for outbound requests (proxy, Jina). */
const DEFAULT_USER_AGENT = 'Mozilla/5.0 (compatible; ZeroClaw/1.0; +https://startclaw.ai)';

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
    .replace(/^Please fill out this field\.?\s*$/gm, '')  // browser validation tooltips
    .replace(/^(Sign in|Log in|Subscribe|GET THE MAGAZINE)\s*$/gim, '') // CTA text
    .replace(/^(GO|Search|Search the site)\s*$/gim, '') // search button/label text
    .trim();
}

/**
 * Extract a subtree from an indented YAML-like a11y snapshot by role name.
 * Returns the content inside the matched role block (children only),
 * or null if the role isn't found.
 */
function extractSubtree(snapshot, roleName, { onlySingleton = false } = {}) {
  const lines = snapshot.split('\n');
  const matches = [];

  // Find all occurrences of this role
  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(new RegExp(`^(\\s*)- ${roleName}`));
    if (match) {
      matches.push({ idx: i, indent: match[1].length });
    }
  }

  if (matches.length === 0) return null;

  // If onlySingleton: only extract when there's exactly ONE instance at the
  // shallowest indent level. Multiple siblings = cards/items, not a wrapper.
  let target;
  if (onlySingleton) {
    const minIndent = Math.min(...matches.map(m => m.indent));
    const atMinIndent = matches.filter(m => m.indent === minIndent);
    if (atMinIndent.length !== 1) return null; // multiple articles = cards, skip
    target = atMinIndent[0];
  } else {
    target = matches[0];
  }

  // Collect all lines belonging to this subtree (deeper indentation)
  const result = [];
  for (let i = target.idx + 1; i < lines.length; i++) {
    const lineIndent = lines[i].match(/^(\s*)/)[1].length;
    if (lines[i].trim() === '') { result.push(''); continue; }
    if (lineIndent <= target.indent) break; // back to same or higher level
    result.push(lines[i]);
  }
  return result.length > 0 ? result.join('\n') : null;
}

/**
 * Strip sections by heading text — removes everything from the heading line
 * to the next heading at the same or higher level. Useful for stripping
 * "References", "See also", "External links", "Contents" on Wikipedia etc.
 */

/** Roles whose entire subtrees are page chrome — strip completely. */
const CHROME_ROLES = ['banner', 'navigation', 'contentinfo', 'complementary'];

/**
 * Interactive roles — the bot can only READ pages, not click/type.
 * All interactive elements are noise. Strip these as subtrees so their
 * children (icons, labels inside buttons) are also removed.
 */
const INTERACTIVE_ROLES = [
  'search', 'form',                          // form containers
  'button', 'textbox', 'searchbox', 'combobox', // inputs
  'checkbox', 'radio', 'switch',             // toggles
  'slider', 'spinbutton',                    // range inputs
  'menubar', 'menu', 'menuitem',             // menus
  'toolbar', 'tablist',                      // toolbars/tabs
  'dialog',                                  // modals/popups
];

/** Patterns for noise nodes to remove (line-level). */
const NOISE_PATTERNS = [
  /^\s*- img\s*$/,                           // nameless images (icons, decorations)
  /^\s*- img ".*"$/,                         // named images (redundant when inside a link with same name)
  /^\s*-\s*'img ".*"'$/,                    // named images with single-quote wrapper
  /^\s*- separator\s*$/,                     // decorative separators
  /^\s*- presentation\s*$/,                  // presentation-only nodes
  /^\s*- none\s*$/,                          // no role
  /^\s*- link "Skip to .*"/i,               // skip-to-content links
  /^\s*- link "Visit .* homepage"/i,         // "Visit X's homepage"
  /^\s*- link "Visit .*'s (Facebook|Instagram|Pinterest|TikTok|YouTube|Twitter|Flipboard|LinkedIn)"/i,
  /^\s*- text: Follow Us\s*$/i,             // social follow CTAs
  /^\s*- text: [•|]\s*$/,                   // separator characters (•, |)
  /^\s*- paragraph: "\d+"\s*$/,              // vote counts wrapped in paragraph
  /^\s*- alert:\s*$/,                        // alert containers (e.g., site warnings)
  /^\s*- paragraph:\s+$/,                    // empty/whitespace-only paragraphs
  /^\s*- paragraph:[\s\uf005]+$/,            // star rating paragraphs (unicode stars)
  /^\s*- paragraph:.*\uf00c\s*In stock\s*$/, // "In stock" availability (noise)
  /^\s*- strong: Warning!\s*$/,              // warning labels
  /^\s*- text: This is a demo website.*$/,   // demo site disclaimers
];

/**
 * Compact an accessibility tree snapshot aggressively:
 * 1. Extract main/article content subtree if present (skip all chrome)
 * 2. Strip banner, navigation, contentinfo, complementary subtrees
 * 3. Remove nameless images, separators, search boxes, social links
 * 4. Collapse redundant nesting (link "X" > text: X → link "X")
 * 5. Truncate long repeated lists (show first 10 + count)
 */
function compactA11yTree(snapshot) {
  // Step 0: Try to extract just the main content area
  const mainContent = extractSubtree(snapshot, 'main') ?? extractSubtree(snapshot, 'article', { onlySingleton: true });
  let working = mainContent ?? snapshot;


  // Step 1: Strip chrome subtrees entirely (only if we didn't already extract main)
  if (!mainContent) {
    for (const role of CHROME_ROLES) {
      working = stripSubtreeByRole(working, role);
    }
  }

  // Step 1b: Strip all interactive element subtrees (bot can only read, not click)
  for (const role of INTERACTIVE_ROLES) {
    working = stripSubtreeByRole(working, role);
  }

  // Step 2: Remove noise lines
  let lines = working.split('\n');
  lines = lines.filter(line => {
    for (const pattern of NOISE_PATTERNS) {
      if (pattern.test(line)) return false;
    }
    return true;
  });

  // Step 3: Remove meaningless wrappers (generic, paragraph, empty table structures)
  lines = lines.filter(line => !/^\s*- generic:\s*$/.test(line));
  lines = lines.filter(line => !/^\s*- paragraph:\s*$/.test(line));
  lines = lines.filter(line => !/^\s*- table:\s*$/.test(line));
  lines = lines.filter(line => !/^\s*- rowgroup:\s*$/.test(line));
  lines = lines.filter(line => !/^\s*- row:\s*$/.test(line));
  lines = lines.filter(line => !/^\s*- cell:\s*$/.test(line));
  lines = lines.filter(line => !/^\s*- cell\s*$/.test(line));

  // Step 4: Collapse "link X > text: X" redundancy and shorten StaticText
  let result = lines.join('\n');
  result = result.replace(/- StaticText: /g, '- ');
  // Collapse: link "Text":\n  - text: Text  →  link "Text"
  result = result.replace(/^(\s*- link "[^"]+"):\n\s*- text: [^\n]+$/gm, '$1');

  // Step 5: Truncate repeated list items (more than 10 in a list)
  result = truncateRepeatedItems(result);

  // Step 6: Final cleanup
  result = result
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return result;
}

/**
 * Remove an entire subtree for a given role from the snapshot.
 * Handles indentation-based nesting.
 */
function stripSubtreeByRole(snapshot, roleName) {
  const lines = snapshot.split('\n');
  const result = [];
  let skipping = false;
  let skipIndent = -1;

  for (const line of lines) {
    if (skipping) {
      const indent = line.match(/^(\s*)/)[1].length;
      if (line.trim() === '' || indent > skipIndent) continue; // still in subtree
      skipping = false;
      skipIndent = -1;
    }

    const match = line.match(new RegExp(`^(\\s*)- ${roleName}`));
    if (match) {
      skipping = true;
      skipIndent = match[1].length;
      continue;
    }

    result.push(line);
  }

  return result.join('\n');
}

/**
 * Truncate repeated list items: if a list has >30 items at the same
 * indentation level, keep first 30 and add "...and N more items".
 */
function truncateRepeatedItems(text) {
  const lines = text.split('\n');
  const result = [];
  const MAX_ITEMS = 15;

  // Track consecutive listitem counts at each indent level
  let currentIndent = -1;
  let itemCount = 0;
  let skipping = false;
  let skipIndent = -1;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const listitemMatch = line.match(/^(\s*)- listitem/);

    if (listitemMatch) {
      const indent = listitemMatch[1].length;
      if (indent === currentIndent) {
        itemCount++;
        if (itemCount > MAX_ITEMS) {
          if (!skipping) {
            skipping = true;
            skipIndent = indent;
          }
          continue;
        }
      } else {
        // New indent level — finish any pending truncation
        if (skipping) {
          result.push(' '.repeat(skipIndent) + `  ...and ${itemCount - MAX_ITEMS} more items`);
          skipping = false;
        }
        currentIndent = indent;
        itemCount = 1;
      }
    } else {
      const lineIndent = line.match(/^(\s*)/)[1].length;
      if (skipping) {
        if (line.trim() === '' || lineIndent > skipIndent) continue; // child of skipped item
        // Done skipping — emit count and continue
        result.push(' '.repeat(skipIndent) + `  ...and ${itemCount - MAX_ITEMS} more items`);
        skipping = false;
        skipIndent = -1;
        currentIndent = -1;
        itemCount = 0;
      } else if (line.trim() !== '' && lineIndent <= currentIndent) {
        // Non-listitem at same/shallower indent = left this list group, reset counter
        currentIndent = -1;
        itemCount = 0;
      }
    }

    if (!skipping) {
      result.push(line);
    }
  }

  // Handle trailing truncation
  if (skipping) {
    result.push(' '.repeat(skipIndent) + `  ...and ${itemCount - MAX_ITEMS} more items`);
  }

  return result.join('\n');
}

/**
 * Build an interactive a11y tree: keeps interactive elements, assigns [eN] refs.
 * Refs are stable across snapshots when previousRefs is provided — elements
 * matched by role+name keep their ref IDs, new elements get new IDs.
 * Returns { tree: string, elementRefs: Map<string, { role, name }> }.
 */
function compactA11yTreeInteractive(snapshot, previousRefs = null) {
  // Step 0: Try to extract main content area
  const mainContent = extractSubtree(snapshot, 'main') ?? extractSubtree(snapshot, 'article', { onlySingleton: true });
  let working = mainContent ?? snapshot;


  // Step 1: For interactive mode, extract clickable links from chrome subtrees
  // before stripping them. This preserves sidebar/nav links the bot needs to click.
  let chromeLinks = '';
  if (!mainContent) {
    for (const role of CHROME_ROLES) {
      const subtree = extractSubtree(snapshot, role);
      if (subtree) {
        const links = subtree.split('\n')
          .filter(l => /^\s*- link "/.test(l))
          .map(l => l.replace(/^\s+/, '  '))  // normalize indent
          .slice(0, 20);  // cap at 20 links per chrome section
        if (links.length > 0) {
          chromeLinks += links.join('\n') + '\n';
        }
      }
      working = stripSubtreeByRole(working, role);
    }
  } else {
    // Even with main content, grab sidebar links from complementary
    const sidebar = extractSubtree(snapshot, 'complementary');
    if (sidebar) {
      const links = sidebar.split('\n')
        .filter(l => /^\s*- link "/.test(l))
        .map(l => l.replace(/^\s+/, '  '))
        .slice(0, 20);
      if (links.length > 0) {
        chromeLinks = links.join('\n') + '\n';
      }
    }
  }

  // Append extracted chrome links at the end
  if (chromeLinks) {
    working = working + '\n- navigation links:\n' + chromeLinks;
  }

  // Step 2: Remove noise lines
  let lines = working.split('\n');
  lines = lines.filter(line => {
    for (const pattern of NOISE_PATTERNS) {
      if (pattern.test(line)) return false;
    }
    return true;
  });

  // Step 3: Remove meaningless wrappers
  lines = lines.filter(line => !/^\s*- generic:\s*$/.test(line));
  lines = lines.filter(line => !/^\s*- paragraph:\s*$/.test(line));
  lines = lines.filter(line => !/^\s*- paragraph:\s+$/.test(line));  // whitespace-only paragraphs
  lines = lines.filter(line => !/^\s*- table:\s*$/.test(line));
  lines = lines.filter(line => !/^\s*- rowgroup:\s*$/.test(line));
  lines = lines.filter(line => !/^\s*- row:\s*$/.test(line));
  lines = lines.filter(line => !/^\s*- cell:\s*$/.test(line));
  lines = lines.filter(line => !/^\s*- cell\s*$/.test(line));

  // Step 4: Collapse redundancy
  let result = lines.join('\n');
  result = result.replace(/- StaticText: /g, '- ');
  result = result.replace(/^(\s*- link "[^"]+"):\n\s*- text: [^\n]+$/gm, '$1');

  // Step 4b: Remove duplicate links with same name within a listitem
  // After image stripping, link wrappers may be childless or have only a heading duplicate.
  {
    const rlines = result.split('\n');
    const deduped = [];
    for (let i = 0; i < rlines.length; i++) {
      // Match link lines (with or without single-quote wrapper, with or without trailing colon)
      const linkMatch = rlines[i].match(/^(\s*)-\s*'?link "([^"]+)"'?\s*:?\s*$/);
      if (linkMatch) {
        const indent = linkMatch[1].length;
        const name = linkMatch[2];
        // Check if next line is a child of this link — if not, it's now childless (image was stripped)
        const nextLine = rlines[i + 1];
        const nextIndent = nextLine ? nextLine.match(/^(\s*)/)?.[1].length ?? 0 : 0;
        const isChildless = !nextLine || nextLine.trim() === '' || nextIndent <= indent;
        // Check if a heading with same name follows within 5 lines
        let hasDupeInHeading = false;
        for (let j = i + 1; j < Math.min(i + 5, rlines.length); j++) {
          if (rlines[j].includes(`heading`) && rlines[j].includes(`"${name.slice(0, 20)}`)) {
            hasDupeInHeading = true;
            break;
          }
          if (/^\s*- listitem/.test(rlines[j])) break;
        }
        if (isChildless && hasDupeInHeading) continue; // skip childless duplicate link
      }
      deduped.push(rlines[i]);
    }
    result = deduped.join('\n');
  }

  // Step 4c: Collapse heading with single child link into one line
  // "heading "Title" [level=3]:\n  - link "Title"" → "heading "Title" [level=3]"
  result = result.replace(/^(\s*-\s*'?heading "[^"]+"(?:\s*\[level=\d+\])?'?):\n\s*-\s*(?:\[e\d+\] )?'?link "[^"]+"'?\s*$/gm, '$1');

  // Step 5: Truncate repeated list items
  result = truncateRepeatedItems(result);

  // Step 6: Assign [eN] refs — stable across snapshots via role:name matching
  const elementRefs = new Map();
  const interactivePattern = new RegExp(
    `^(\\s*- )(${INTERACTIVE_ROLES.join('|')}|link)(\\s|\\b)(.*)$`
  );

  // Build reverse lookup from previous refs: "role:name" → [refId, ...]
  // Track usage counts to handle duplicates (e.g., multiple "link upvote")
  const prevByKey = new Map();
  if (previousRefs) {
    for (const [refId, ref] of previousRefs) {
      const key = `${ref.role}:${ref.name}`;
      if (!prevByKey.has(key)) prevByKey.set(key, []);
      prevByKey.get(key).push(refId);
    }
  }
  const usedPrevRefs = new Set();
  // Track next available ref number (continue from previous max)
  let nextRefNum = 0;
  if (previousRefs) {
    for (const refId of previousRefs.keys()) {
      const num = parseInt(refId.slice(1), 10);
      if (num >= nextRefNum) nextRefNum = num + 1;
    }
  }

  const finalLines = result.split('\n').map(line => {
    const match = line.match(interactivePattern);
    if (match) {
      const role = match[2];
      const nameMatch = match[0].match(/"([^"]+)"/);
      const name = nameMatch ? nameMatch[1] : '';

      // Try to reuse a previous ref ID for this role:name
      let refId;
      const key = `${role}:${name}`;
      const candidates = prevByKey.get(key);
      if (candidates) {
        const available = candidates.find(id => !usedPrevRefs.has(id));
        if (available) {
          refId = available;
          usedPrevRefs.add(refId);
        }
      }
      if (!refId) {
        refId = `e${nextRefNum++}`;
      }

      elementRefs.set(refId, { role, name });
      return `${match[1]}[${refId}] ${match[2]}${match[3]}${match[4]}`;
    }
    return line;
  });

  const tree = finalLines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return { tree, elementRefs };
}

/**
 * Build a Playwright locator from an element ref.
 * Uses role-based selectors for reliability.
 */
function buildLocator(page, ref) {
  const { role, name } = ref;
  if (name) {
    return page.getByRole(role, { name, exact: false });
  }
  return page.getByRole(role);
}

/**
 * Resilient page.goto — tries domcontentloaded first, falls back to commit + settle on timeout.
 * Heavy SPAs (GitHub, etc.) may not fire domcontentloaded within the timeout.
 */
async function resilientGoto(page, url, waitUntil = 'domcontentloaded') {
  try {
    return await page.goto(url, { waitUntil, timeout: TIMEOUT_MS });
  } catch (err) {
    if (err.message?.includes('Timeout') && waitUntil !== 'commit') {
      console.log(`[resilientGoto] domcontentloaded timeout for ${url}, retrying with commit + settle`);
      const response = await page.goto(url, { waitUntil: 'commit', timeout: TIMEOUT_MS });
      // Give JS a moment to render
      await page.waitForTimeout(2000);
      return response;
    }
    throw err;
  }
}

// ─── Session Endpoint Handlers ───────────────────────────────────────────────

/** POST /session/navigate — navigate within a persistent session. */
async function handleSessionNavigate(body) {
  const { sessionId = 's1', url, waitUntil = 'domcontentloaded', selector } = body;
  if (!url) throw new Error('Missing required field: url');

  // Cross-endpoint dedup: if /read or /navigate already fetched this URL, return that data
  const priorSessionFetch = getUrlFetchLog(url, '/session/navigate');
  if (priorSessionFetch) {
    return { ...priorSessionFetch.result, hint: `Already fetched via ${priorSessionFetch.endpoint}. STOP fetching this URL. Use this data to answer NOW.` };
  }

  const { session, isNew } = await getOrCreateSession(sessionId);
  const page = getActivePage(session);

  // Block re-navigation to URLs already visited — return cached content instead
  const normalizedUrl = url.replace(/\/$/, '');
  const visitCount = session.visitedUrls.get(normalizedUrl) || 0;
  if (visitCount >= 1) {
    session.visitedUrls.set(normalizedUrl, visitCount + 1);
    // Return cached content if we have it for this exact URL
    const currentPageUrl = page.url().replace(/\/$/, '');
    if (currentPageUrl === normalizedUrl && session.lastContent) {
      return {
        title: await page.title(),
        url: page.url(),
        content: session.lastContent,
        format: 'cached',
        hint: 'You already visited this URL. This is the SAME content from before. Extract what you need and respond. Do NOT re-navigate here again.',
      };
    }
    return {
      error: `You already visited "${url}". Use the data from your earlier response. Do NOT re-navigate to the same URL. Respond with what you have or navigate somewhere new.`,
    };
  }
  session.visitedUrls.set(normalizedUrl, visitCount + 1);

  const response = await resilientGoto(page, url, waitUntil);
  const status = response?.status() ?? 0;

  // Early return for error pages — stop the bot from retrying
  if (status >= 400) {
    return {
      title: await page.title(),
      url: page.url(),
      status,
      error: `Page returned HTTP ${status}. STOP — do NOT retry or construct alternative URLs. Tell the user what happened and respond immediately.`,
    };
  }

  await dismissConsent(page);
  if (selector) await page.waitForSelector(selector, { timeout: TIMEOUT_MS });

  return await takeInteractiveSnapshot(session, page);
}

/** POST /session/click — click an element by ref. */
async function handleSessionClick(body) {
  const { sessionId = 's1', ref } = body;
  if (!ref) throw new Error('Missing required field: ref');

  const session = sessions.get(sessionId);
  if (!session) throw new Error(`Session "${sessionId}" not found. Call /session/navigate first.`);
  session.lastActivity = Date.now();

  const elemRef = session.elementRefs.get(ref);
  if (!elemRef) throw new Error(`Element ref "${ref}" not found. Take a new snapshot to get current refs.`);

  const page = getActivePage(session);
  const locator = buildLocator(page, elemRef);

  await locator.first().click({ timeout: TIMEOUT_MS });
  // Wait for navigation or DOM update
  await page.waitForLoadState('domcontentloaded', { timeout: 5000 }).catch(() => {});

  return await takeInteractiveSnapshot(session, page);
}

/** POST /session/type — type text into an element by ref. */
async function handleSessionType(body) {
  const { sessionId = 's1', ref, text, pressEnter = false } = body;
  if (!ref) throw new Error('Missing required field: ref');
  if (text === undefined) throw new Error('Missing required field: text');

  const session = sessions.get(sessionId);
  if (!session) throw new Error(`Session "${sessionId}" not found. Call /session/navigate first.`);
  session.lastActivity = Date.now();

  const elemRef = session.elementRefs.get(ref);
  if (!elemRef) throw new Error(`Element ref "${ref}" not found. Take a new snapshot to get current refs.`);

  const page = getActivePage(session);
  const locator = buildLocator(page, elemRef);

  try {
    await locator.first().fill(text, { timeout: TIMEOUT_MS });
  } catch (err) {
    if (err.message && err.message.includes('not an <input>')) {
      // Find text input refs to suggest
      const inputRefs = [];
      for (const [refId, refData] of session.elementRefs) {
        if (refData.role === 'textbox' || refData.role === 'searchbox' || refData.role === 'combobox') {
          inputRefs.push(`[${refId}] ${refData.role}${refData.name ? ' "' + refData.name + '"' : ''}`);
        }
      }
      const suggestion = inputRefs.length > 0
        ? ` Try these input refs instead: ${inputRefs.slice(0, 5).join(', ')}`
        : '';
      return {
        error: `Element [${ref}] is not a text input — cannot type into it.${suggestion} Do NOT retry with the same ref.`,
      };
    }
    throw err;
  }

  if (pressEnter) {
    await locator.first().press('Enter');
    await page.waitForLoadState('domcontentloaded', { timeout: 5000 }).catch(() => {});
  }

  return await takeInteractiveSnapshot(session, page);
}

/** POST /session/select — select an option from a dropdown by ref. */
async function handleSessionSelect(body) {
  const { sessionId = 's1', ref, value } = body;
  if (!ref) throw new Error('Missing required field: ref');
  if (!value) throw new Error('Missing required field: value');

  const session = sessions.get(sessionId);
  if (!session) throw new Error(`Session "${sessionId}" not found. Call /session/navigate first.`);
  session.lastActivity = Date.now();

  const elemRef = session.elementRefs.get(ref);
  if (!elemRef) throw new Error(`Element ref "${ref}" not found. Take a new snapshot to get current refs.`);

  const page = getActivePage(session);
  const locator = buildLocator(page, elemRef);

  await locator.first().selectOption(value, { timeout: TIMEOUT_MS });

  return await takeInteractiveSnapshot(session, page);
}

/** POST /session/snapshot — get current page state without navigating. */
async function handleSessionSnapshot(body) {
  const { sessionId = 's1' } = body;

  const session = sessions.get(sessionId);
  if (!session) throw new Error(`Session "${sessionId}" not found. Call /session/navigate first.`);
  session.lastActivity = Date.now();

  const page = getActivePage(session);
  return await takeInteractiveSnapshot(session, page);
}

/** POST /session/screenshot — take a screenshot of the current session page. */
async function handleSessionScreenshot(body) {
  const { sessionId = 's1', fullPage = false, selector } = body;

  const session = sessions.get(sessionId);
  if (!session) throw new Error(`Session "${sessionId}" not found. Call /session/navigate first.`);
  session.lastActivity = Date.now();

  const page = getActivePage(session);

  let screenshot;
  if (selector) {
    const element = await page.$(selector);
    screenshot = element
      ? await element.screenshot({ type: 'png' })
      : await page.screenshot({ type: 'png', fullPage });
  } else {
    screenshot = await page.screenshot({ type: 'png', fullPage });
  }

  const filename = `screenshot_${randomUUID().slice(0, 8)}.png`;
  const filepath = join(SCREENSHOTS_DIR, filename);
  await writeFile(filepath, screenshot);

  return {
    title: await page.title(),
    url: page.url(),
    file: `/screenshots/${filename}`,
    hint: 'Screenshot saved. Include the file path in your reply so the user can see it.',
  };
}

/** POST /session/tabs — list open tabs, switch active tab. */
async function handleSessionTabs(body) {
  const { sessionId = 's1', switchTo } = body;

  const session = sessions.get(sessionId);
  if (!session) throw new Error(`Session "${sessionId}" not found. Call /session/navigate first.`);
  session.lastActivity = Date.now();

  // Filter out closed pages
  session.pages = session.pages.filter(p => !p.isClosed());

  if (switchTo !== undefined) {
    if (switchTo < 0 || switchTo >= session.pages.length) {
      throw new Error(`Tab index ${switchTo} out of range (0-${session.pages.length - 1})`);
    }
    // Move target tab to end (making it "active")
    const [tab] = session.pages.splice(switchTo, 1);
    session.pages.push(tab);
    // Take snapshot of newly active tab
    return await takeInteractiveSnapshot(session, getActivePage(session));
  }

  // List all tabs
  const tabs = await Promise.all(session.pages.map(async (p, i) => ({
    index: i,
    title: await p.title().catch(() => ''),
    url: p.url(),
    active: i === session.pages.length - 1,
  })));
  return { tabs, activeTab: session.pages.length - 1 };
}

/** POST /session/wait — wait for navigation/network after an action (e.g. OAuth redirect). */
async function handleSessionWait(body) {
  const { sessionId = 's1', event = 'load', timeout = 10000 } = body;

  const session = sessions.get(sessionId);
  if (!session) throw new Error(`Session "${sessionId}" not found. Call /session/navigate first.`);
  session.lastActivity = Date.now();

  const page = getActivePage(session);
  const waitTimeout = Math.min(timeout, TIMEOUT_MS);

  if (event === 'navigation') {
    await page.waitForURL(/.*/, { timeout: waitTimeout }).catch(() => {});
  } else {
    await page.waitForLoadState(event, { timeout: waitTimeout }).catch(() => {});
  }

  return await takeInteractiveSnapshot(session, page);
}

/** DELETE /session — close a session and free resources. */
async function handleSessionClose(body) {
  const { sessionId = 's1' } = body;
  const closed = await closeSession(sessionId);
  return { closed, sessionId };
}

/**
 * Extract headings from compacted a11y tree.
 * Returns array of { level, text } for heading lines.
 */
function extractHeadings(tree) {
  const headings = [];
  for (const line of tree.split('\n')) {
    const match = line.match(/- heading "([^"]+)"(?:\s*\[level=(\d+)\])?/);
    if (match) {
      headings.push({ level: parseInt(match[2] || '2', 10), text: match[1] });
    }
  }
  return headings;
}

/**
 * Build a compact summary from the full interactive tree.
 * Returns headings outline + interactive element refs only (~300-800 chars).
 */
function buildSummary(tree, elementRefs) {
  const headings = extractHeadings(tree);
  const lines = [];

  // Heading outline
  if (headings.length > 0) {
    lines.push('## Page outline');
    for (const h of headings.slice(0, 15)) {
      lines.push(`${'  '.repeat(Math.max(0, h.level - 1))}- ${h.text}`);
    }
    if (headings.length > 15) {
      lines.push(`  ...and ${headings.length - 15} more headings`);
    }
  }

  // Interactive elements
  if (elementRefs.size > 0) {
    lines.push('');
    lines.push('## Interactive elements');
    let count = 0;
    for (const [refId, ref] of elementRefs) {
      if (count >= 30) {
        lines.push(`...and ${elementRefs.size - 30} more elements`);
        break;
      }
      const label = ref.name ? `${ref.role} "${ref.name}"` : ref.role;
      lines.push(`[${refId}] ${label}`);
      count++;
    }
  }

  return lines.join('\n');
}

/**
 * Diff two element ref Maps. Returns { added, removed, unchanged } counts
 * and lists of added/removed elements.
 */
function diffElementRefs(oldRefs, newRefs) {
  const oldKeys = new Set();
  for (const [, ref] of oldRefs) oldKeys.add(`${ref.role}:${ref.name}`);
  const newKeys = new Set();
  for (const [, ref] of newRefs) newKeys.add(`${ref.role}:${ref.name}`);

  const added = [];
  const removed = [];
  let unchanged = 0;

  for (const [refId, ref] of newRefs) {
    const key = `${ref.role}:${ref.name}`;
    if (oldKeys.has(key)) {
      unchanged++;
    } else {
      added.push({ ref: refId, role: ref.role, name: ref.name });
    }
  }
  for (const [refId, ref] of oldRefs) {
    const key = `${ref.role}:${ref.name}`;
    if (!newKeys.has(key)) {
      removed.push({ ref: refId, role: ref.role, name: ref.name });
    }
  }

  return { added, removed, unchanged };
}

/**
 * Build a compact diff summary showing only what changed.
 */
function buildDiffSummary(diff, newElementRefs) {
  const lines = [];

  if (diff.removed.length > 0) {
    lines.push('## Removed');
    for (const el of diff.removed.slice(0, 10)) {
      const label = el.name ? `${el.role} "${el.name}"` : el.role;
      lines.push(`- ${label}`);
    }
    if (diff.removed.length > 10) lines.push(`...and ${diff.removed.length - 10} more`);
  }

  if (diff.added.length > 0) {
    lines.push('## Added');
    for (const el of diff.added.slice(0, 15)) {
      const label = el.name ? `${el.role} "${el.name}"` : el.role;
      lines.push(`[${el.ref}] ${label}`);
    }
    if (diff.added.length > 15) lines.push(`...and ${diff.added.length - 15} more`);
  }

  if (lines.length === 0) {
    lines.push('No element changes.');
  }

  return lines.join('\n');
}

/**
 * Inject visible text for elements that convey info via CSS only (invisible to a11y tree).
 *
 * Generalized approach — handles any site, not just specific patterns:
 * 1. CSS ::before/::after pseudo-element content (icons, labels, symbols)
 * 2. title attributes on elements with no visible text
 * 3. data-* attributes with semantic names (rating, score, value, count, etc.)
 * 4. Icon font elements (<i>, <span>) with no text but meaningful classes
 *
 * aria-label on non-interactive elements (like <p>, <div>) doesn't appear in the
 * Playwright a11y tree, so we inject actual text content instead.
 */
async function injectAccessibleLabels(page) {
  try {
    await page.evaluate(() => {
      const MARKER = 'data-a11y-injected';
      const NUMBER_WORDS = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

      // Helper: mark element and all descendants so later passes skip them
      function markTree(el) {
        el.setAttribute(MARKER, '1');
        for (const child of el.querySelectorAll('*')) child.setAttribute(MARKER, '1');
      }

      // --- 1. Rating/score class patterns (must run FIRST to suppress icon children) ---
      // Catches: "star-rating Three", "rating-4", "stars-3of5", "score-high", etc.
      document.querySelectorAll('[class*="rating"], [class*="stars"], [class*="score"], [class*="review"]').forEach((el) => {
        if (el.hasAttribute(MARKER)) return;
        const classes = Array.from(el.classList).join(' ').toLowerCase();
        // Try to extract a number from class names (e.g., "star-rating three" → 3)
        let rating = null;
        for (const [word, num] of Object.entries(NUMBER_WORDS)) {
          if (classes.includes(word)) { rating = num; break; }
        }
        // Also try numeric patterns: "rating-4", "stars3", "rating_5"
        if (rating === null) {
          const numMatch = classes.match(/(?:rating|stars?|score)[_-]?(\d(?:\.\d)?)/);
          if (numMatch) rating = parseFloat(numMatch[1]);
        }
        if (rating !== null) {
          el.textContent = `★${rating}/5`;
          markTree(el); // mark children (icon <i> elements) so step 4 skips them
          return;
        }
        // Fallback: try data-* attributes
        const val = el.dataset.rating || el.dataset.score || el.dataset.value || el.dataset.stars;
        if (val !== undefined && val !== '' && el.textContent.trim().length === 0) {
          el.textContent = `★${val}`;
          markTree(el);
        }
      });

      // --- 2. CSS ::before/::after pseudo-element content ---
      const allElements = document.querySelectorAll('*');
      for (const el of allElements) {
        if (el.hasAttribute(MARKER)) continue;
        if (el.children.length > 3) continue;
        const text = el.textContent.trim();
        if (text.length > 20) continue;

        for (const pseudo of ['::before', '::after']) {
          const style = window.getComputedStyle(el, pseudo);
          let content = style.getPropertyValue('content');
          if (!content || content === 'none' || content === 'normal' || content === '""') continue;
          content = content.replace(/^["']|["']$/g, '');
          if (!content || content.length === 0) continue;
          if (/^[\s·•–—:|\-/\\,;.…►▸▾▼▲◄◀→←↑↓»«#\u00a0]+$/.test(content)) continue;
          if (/^[\uE000-\uF8FF\uF000-\uF0FF]+$/.test(content)) continue;
          if (text.includes(content)) continue;
          el.textContent = (text ? text + ' ' : '') + content;
          el.setAttribute(MARKER, '1');
          break;
        }
      }

      // --- 3. title attribute → visible text (non-interactive elements with no text) ---
      document.querySelectorAll('[title]').forEach((el) => {
        if (el.hasAttribute(MARKER)) return;
        const tag = el.tagName.toLowerCase();
        if (['a', 'button', 'input', 'select', 'textarea', 'img'].includes(tag)) return;
        if (el.textContent.trim().length > 0) return;
        const title = el.getAttribute('title');
        if (title && title.length > 0 && title.length < 200) {
          el.textContent = title;
          el.setAttribute(MARKER, '1');
        }
      });

      // --- 4. data-* attributes with semantic values (remaining unprocessed elements) ---
      const SEMANTIC_ATTRS = ['rating', 'score', 'value', 'count', 'stars', 'grade', 'rank',
        'price', 'cost', 'amount', 'total', 'percent', 'percentage', 'status', 'state', 'level', 'progress'];
      document.querySelectorAll('[class*="progress"], [class*="status"], [class*="level"], [class*="badge"]').forEach((el) => {
        if (el.hasAttribute(MARKER)) return;
        if (el.textContent.trim().length > 0) return;
        for (const attr of SEMANTIC_ATTRS) {
          const val = el.dataset[attr];
          if (val !== undefined && val !== '') {
            el.textContent = `${attr}: ${val}`;
            el.setAttribute(MARKER, '1');
            return;
          }
        }
      });

      // --- 5. Icon-font elements (skip if parent already handled in step 1) ---
      document.querySelectorAll('i, span.icon, span[class*="icon-"], i[class*="fa-"], i[class*="bi-"], i[class*="material-icon"]').forEach((el) => {
        if (el.hasAttribute(MARKER)) return;
        if (el.textContent.trim().length > 0) return;
        const classes = Array.from(el.classList);
        for (const cls of classes) {
          const match = cls.match(/(?:fa|bi|icon|material)[_-](.+)/);
          if (match) {
            const name = match[1].replace(/[-_]/g, ' ');
            if (['lg', 'sm', 'xs', 'fw', 'li', 'ul', 'ol', 'spin', 'pulse', 'fixed', 'stack'].includes(name)) continue;
            el.textContent = `[${name}]`;
            el.setAttribute(MARKER, '1');
            break;
          }
        }
      });
    });
  } catch {
    // Non-critical — proceed without labels
  }
}

/**
 * Take an interactive snapshot with diff detection.
 *
 * 1. If raw a11y snapshot is identical to previous → return "no_change" (~100 chars)
 * 2. If page changed but same URL + similar elements → return diff summary
 * 3. If new page or major change → return full summary
 *
 * Full content included in every navigate/click response.
 */
async function takeInteractiveSnapshot(session, page) {
  const title = await page.title();
  const pageUrl = page.url();

  // Inject accessible labels for CSS-only content (e.g., star ratings)
  await injectAccessibleLabels(page);

  // Take raw snapshot
  let rawSnapshot = null;
  try {
    rawSnapshot = await page.locator('body').ariaSnapshot();
    if (rawSnapshot && rawSnapshot.length <= 50) rawSnapshot = null;
  } catch {
    // Fall through to text
  }

  // Fast path: raw snapshot unchanged → skip all processing
  if (rawSnapshot && session.lastRawSnapshot && rawSnapshot === session.lastRawSnapshot) {
    return {
      format: 'no_change',
      hint: 'Page unchanged. Same [eN] refs still valid.',
    };
  }

  let fullContent;
  let contentFormat;

  if (rawSnapshot) {
    const { tree, elementRefs } = compactA11yTreeInteractive(rawSnapshot, session.elementRefs);
    const oldRefs = session.elementRefs;
    session.elementRefs = elementRefs;
    fullContent = tree.slice(0, MAX_TEXT_CONTENT);
    contentFormat = 'interactive_a11y_tree';

    // Store raw snapshot for future diff
    session.lastRawSnapshot = rawSnapshot;

    // Diff path: same URL + had previous refs → return diff instead of full summary
    const urlChanged = session.lastUrl && session.lastUrl !== pageUrl;
    session.lastUrl = pageUrl;
    if (!urlChanged && oldRefs.size > 0 && session.lastContent) {
      const diff = diffElementRefs(oldRefs, elementRefs);
      const totalChanges = diff.added.length + diff.removed.length;
      const changeRatio = totalChanges / Math.max(1, oldRefs.size);

      // Store updated content for /session/read-content
      session.lastContent = fullContent;
      session.lastContentFormat = contentFormat;

      // If <30% of elements changed, return compact diff instead of full summary
      if (changeRatio < 0.3) {
        const diffSummary = buildDiffSummary(diff, elementRefs);
        return {
          title,
          url: pageUrl,
          diff: diffSummary,
          format: 'diff',
          elementCount: elementRefs.size,
          unchanged: diff.unchanged,
          fullContentSize: fullContent.length,
          hint: totalChanges === 0
            ? 'Content updated but same interactive elements. Same [eN] refs still valid.'
            : 'Some elements changed. Previous [eN] refs for unchanged elements still valid.',
        };
      }
    }
  }

  if (!fullContent) {
    // Text fallback
    const rawText = await page.evaluate(() => {
      const mainEl = document.querySelector('main') ?? document.querySelector('article')
        ?? document.querySelector('[role="main"]');
      if (mainEl && mainEl.innerText.trim().length > 100) {
        const cloned = mainEl.cloneNode(true);
        const stripInMain = ['nav', 'script', 'style', 'noscript', 'iframe', 'svg',
          'form', '[role="navigation"]', '[role="search"]', '.cookie-banner',
          '.sidebar', '.ad', '.ads', '.advertisement', '.social-share'];
        for (const sel of stripInMain) {
          cloned.querySelectorAll(sel).forEach(el => el.remove());
        }
        return cloned.innerText;
      }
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
    fullContent = cleanText(rawText).slice(0, MAX_TEXT_CONTENT);
    contentFormat = 'text';
    session.elementRefs = new Map();
    session.lastRawSnapshot = null;
  }

  // Full summary path (first snapshot or major page change)
  session.lastContent = fullContent;
  session.lastContentFormat = contentFormat;
  session.lastSentFormat = null;

  // For small-to-medium pages, return full compact tree so the bot has all data
  // (prices, descriptions, etc.) without needing a second call.
  // For large pages, return the heading+elements summary to save tokens.
  const FULL_TREE_THRESHOLD = 6000;
  if (fullContent.length <= FULL_TREE_THRESHOLD) {
    session.lastSentFormat = 'full';
    return {
      title,
      url: pageUrl,
      content: fullContent,
      format: 'full',
      elementCount: session.elementRefs.size,
      hint: session.elementRefs.size > 0
        ? 'Use [eN] refs to interact.'
        : 'No interactive elements found on this page.',
    };
  }

  const summary = buildSummary(fullContent, session.elementRefs);

  return {
    title,
    url: pageUrl,
    summary,
    format: 'summary',
    elementCount: session.elementRefs.size,
    fullContentSize: fullContent.length,
    hint: session.elementRefs.size > 0
      ? 'Use [eN] refs to interact. Respond with the data you have.'
      : 'No interactive elements found on this page.',
  };
}

/** POST /session/read-content — returns last snapshot content (avoid wasting the iteration). */
async function handleSessionReadContent(body) {
  const { sessionId = 's1' } = body;

  const session = sessions.get(sessionId);
  if (!session) throw new Error(`Session "${sessionId}" not found. Call /session/navigate first.`);

  session.lastActivity = Date.now();

  // Return last stored content so the iteration isn't wasted
  if (session.lastContent) {
    return {
      content: session.lastContent,
      format: 'text',
      hint: 'This is the same content from your last navigate/click. No need to call this endpoint separately.',
    };
  }

  // No content yet — take a fresh snapshot
  const page = getActivePage(session);
  return await takeInteractiveSnapshot(session, page);
}

/**
 * Navigate to a URL and return structured page content.
 *
 * Modes:
 *   - "content" (default): full page content via ariaSnapshot → Jina fallback for large pages
 *   - "interactive": only buttons, links, inputs (~90% smaller, for form/click tasks)
 *
 * Falls back to cleaned innerText if the accessibility tree is too small (< 50 chars).
 * Large pages (>6K chars) automatically fetch clean markdown via Jina Reader.
 */
async function handleNavigate(body) {
  const { url, waitUntil = 'domcontentloaded', selector, format = 'auto', mode = 'content' } = body;
  if (!url) throw new Error('Missing required field: url');

  // Cross-endpoint dedup: if /read or /proxy already fetched this URL, return that data
  const priorNavFetch = getUrlFetchLog(url, '/navigate');
  if (priorNavFetch) {
    return { ...priorNavFetch.result, hint: `Already fetched via ${priorNavFetch.endpoint}. STOP fetching this URL. Use this data to answer NOW.` };
  }

  // Block if a session already has this URL loaded — use session data instead
  const normalizedNavUrl = url.replace(/\/$/, '');
  for (const [sid, session] of sessions) {
    if (session.visitedUrls && session.visitedUrls.has(normalizedNavUrl) && session.lastContent) {
      return {
        error: `You already have this page in session "${sid}". Use the data from your session response. Do NOT fetch the same URL again with /navigate.`,
      };
    }
  }

  // Return cached result if same URL was fetched recently
  const cached = getCachedNavigate(url);
  if (cached) {
    return { ...cached, hint: 'Cached result — you already fetched this URL. Use this data to answer. Do NOT fetch it again.' };
  }

  const context = await browser.newContext(DEFAULT_CONTEXT_OPTIONS);
  const page = await context.newPage();
  try {
    await resilientGoto(page, url, waitUntil);
    await dismissConsent(page);
    if (selector) {
      await page.waitForSelector(selector, { timeout: TIMEOUT_MS });
    }
    const title = await page.title();
    const pageUrl = page.url();

    let content;
    let contentFormat;
    let originalSize;

    // Inject accessible labels for CSS-only content (e.g., star ratings)
    await injectAccessibleLabels(page);

    // Interactive mode: return only clickable/input elements (buttons, links, inputs, selects)
    // ~90% smaller than full snapshot — use when the model wants to see what it can interact with.
    if (mode === 'interactive') {
      try {
        const snapshot = await page.locator('body').ariaSnapshot();
        if (snapshot && snapshot.length > 50) {
          originalSize = snapshot.length;
          const lines = snapshot.split('\n');
          const interactiveRoles = ['button', 'link', 'textbox', 'searchbox', 'combobox', 'checkbox', 'radio', 'switch', 'slider', 'select', 'option', 'menuitem', 'tab'];
          const interactiveLines = lines.filter(line => {
            const trimmed = line.trimStart();
            return trimmed.startsWith('- ') && interactiveRoles.some(role => trimmed.startsWith(`- ${role} `) || trimmed.startsWith(`- ${role}:`));
          });
          content = interactiveLines.join('\n').slice(0, MAX_TEXT_CONTENT);
          contentFormat = 'interactive';
        }
      } catch {
        // fall through
      }
      if (!content) content = '(no interactive elements found)';
      const result = { title, url: pageUrl, content, format: contentFormat || 'interactive', originalSize };
      setCachedNavigate(url, result);
      logUrlFetch(url, '/navigate', result);
      return result;
    }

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
        // Prefer <main> or <article> content — skip all page chrome
        const mainEl = document.querySelector('main') ?? document.querySelector('article')
          ?? document.querySelector('[role="main"]');
        if (mainEl && mainEl.innerText.trim().length > 100) {
          // Even within main, strip nested nav/ads/forms/search
          const cloned = mainEl.cloneNode(true);
          const stripInMain = ['nav', 'script', 'style', 'noscript', 'iframe', 'svg',
            'form', '[role="navigation"]', '[role="search"]', '.cookie-banner',
            '.sidebar', '.ad', '.ads', '.advertisement', '.social-share',
            '.related-posts'];
          for (const sel of stripInMain) {
            cloned.querySelectorAll(sel).forEach(el => el.remove());
          }
          return cloned.innerText;
        }

        // Fallback: remove nav, footer, header, scripts, styles, ads, sidebars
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

    // For large pages, try Jina Reader for clean markdown (tables, articles).
    // Falls back to heading outline + truncated ariaSnapshot if Jina fails.
    const NAVIGATE_SUMMARY_THRESHOLD = 6000;
    if (content.length > NAVIGATE_SUMMARY_THRESHOLD && contentFormat === 'accessibility_tree') {
      // Try Jina first — returns clean markdown with full tables
      // Skip if Jina returns very little (JS-rendered page) — fall through to ariaSnapshot
      const jina = await fetchJina(url, MAX_READ_CONTENT);
      if (jina && jina.contentSize >= 500) {
        const result = {
          title: jina.title || title,
          url: pageUrl,
          content: jina.content,
          format: 'markdown',
          originalSize: jina.originalSize,
          ...(jina.truncated ? { truncated: true } : {}),
        };
        setCachedNavigate(url, result);
        logUrlFetch(url, '/navigate', result);
        return result;
      }

      // Jina failed — extract markdown from DOM directly via page.evaluate()
      const domMarkdown = await page.evaluate(() => {
        // Find main content container
        const mainSelectors = ['main', 'article', '[role="main"]', '.mw-parser-output', '#bodyContent', '#content', '.post-content', '.entry-content', '.article-body'];
        let root = null;
        for (const sel of mainSelectors) {
          root = document.querySelector(sel);
          if (root) break;
        }
        if (!root) root = document.body;

        // Clone and strip non-content elements
        const clone = root.cloneNode(true);
        const removeSelectors = ['nav', 'footer', 'header', 'script', 'style', 'noscript', 'iframe', 'svg',
          '[role="navigation"]', '[role="banner"]', '[role="contentinfo"]', '[role="complementary"]',
          '.sidebar', '.navbox', '.mw-editsection', '.reference', '.reflist', '.catlinks', '.sistersitebox',
          '.toc', '.cookie-banner', '.ad', '.ads', '.advertisement', '.social-share', '.related-posts',
          '.mw-jump-link', '.mw-indicators', '#coordinates', '.noprint'];
        for (const sel of removeSelectors) {
          clone.querySelectorAll(sel).forEach(el => el.remove());
        }

        const parts = [];

        function processNode(node) {
          if (node.nodeType === Node.TEXT_NODE) {
            const text = node.textContent.trim();
            if (text) parts.push(text);
            return;
          }
          if (node.nodeType !== Node.ELEMENT_NODE) return;

          const tag = node.tagName.toLowerCase();

          // Headings
          if (/^h[1-6]$/.test(tag)) {
            const level = parseInt(tag[1]);
            const text = node.textContent.trim();
            if (text) parts.push('\n' + '#'.repeat(level) + ' ' + text + '\n');
            return;
          }

          // Tables → markdown pipe format
          if (tag === 'table') {
            const rows = node.querySelectorAll('tr');
            if (rows.length === 0) return;
            const tableRows = [];
            for (const row of rows) {
              const cells = row.querySelectorAll('th, td');
              const rowData = Array.from(cells).map(c => c.textContent.trim().replace(/\|/g, '\\|').replace(/\n+/g, ' '));
              if (rowData.some(c => c)) tableRows.push('| ' + rowData.join(' | ') + ' |');
              // Add separator after header row (first row with <th>)
              if (row.querySelector('th') && tableRows.length === 1) {
                tableRows.push('| ' + rowData.map(() => '---').join(' | ') + ' |');
              }
            }
            if (tableRows.length > 0) parts.push('\n' + tableRows.join('\n') + '\n');
            return;
          }

          // Lists
          if (tag === 'ul' || tag === 'ol') {
            const items = node.querySelectorAll(':scope > li');
            items.forEach((li, i) => {
              const prefix = tag === 'ol' ? `${i + 1}. ` : '- ';
              parts.push(prefix + li.textContent.trim().replace(/\n+/g, ' '));
            });
            parts.push('');
            return;
          }

          // Paragraphs
          if (tag === 'p') {
            const text = node.textContent.trim();
            if (text) parts.push(text + '\n');
            return;
          }

          // Block elements — recurse
          if (['div', 'section', 'main', 'article', 'aside', 'figure', 'figcaption', 'blockquote', 'dl', 'dd', 'dt'].includes(tag)) {
            for (const child of node.childNodes) {
              processNode(child);
            }
            return;
          }

          // Inline/other — just get text
          const text = node.textContent.trim();
          if (text) parts.push(text);
        }

        for (const child of clone.childNodes) {
          processNode(child);
        }

        return parts.join('\n').replace(/\n{3,}/g, '\n\n').trim();
      });

      const domContent = domMarkdown.slice(0, MAX_READ_CONTENT);
      const result = {
        title,
        url: pageUrl,
        content: domContent,
        format: 'markdown',
        originalSize: domMarkdown.length,
        ...(domMarkdown.length > MAX_READ_CONTENT ? { truncated: true } : {}),
      };
      setCachedNavigate(url, result);
      logUrlFetch(url, '/navigate', result);
      return result;
    }

    const result = {
      title,
      url: pageUrl,
      content,
      format: contentFormat,
      ...(originalSize > MAX_TEXT_CONTENT ? { truncated: true, originalSize } : {}),
    };
    setCachedNavigate(url, result);
    logUrlFetch(url, '/navigate', result);
    return result;
  } finally {
    await context.close();
  }
}

/** POST /screenshot — navigate to URL and take a PNG screenshot. */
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
    await resilientGoto(page, url, waitUntil);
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
      hint: 'Screenshot saved. Include the file path in your reply so the user can see it.',
    };
  } finally {
    await context.close();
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
    // Strip URL-type fields that are never useful (GitHub API, etc.)
    if (key.endsWith('_url') || key === 'avatar_url' || key === 'node_id' || key === 'gravatar_id') continue;
    // Skip URL string values in fields like "followers_url", "gists_url", etc.
    if (typeof val === 'string' && val.startsWith('https://api.') && key !== 'url' && key !== 'html_url') continue;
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
/**
 * POST /search — web search via Jina Search API (s.jina.ai).
 * Returns top 5 results with title, URL, and description snippet.
 */
async function handleSearch(body) {
  const { query, num = 5 } = body;
  if (!query) throw new Error('Missing required field: query');

  const cacheKey = `search:${query}`;
  const cached = getCachedNavigate(cacheKey);
  if (cached) {
    return { ...cached, hint: 'Cached search result. Use this data to answer. Do NOT search again.' };
  }

  const searchUrl = `https://s.jina.ai/${encodeURIComponent(query)}`;
  const searchHeaders = {
    'Accept': 'application/json',
    'User-Agent': DEFAULT_USER_AGENT,
    'X-Retain-Images': 'none',
    'X-Retain-Links': 'none',
  };
  const apiKey = process.env.JINA_API_KEY;
  if (apiKey) {
    searchHeaders['Authorization'] = `Bearer ${apiKey}`;
  }

  try {
    const https = await import('node:https');
    const response = await new Promise((resolve, reject) => {
      const req = https.request(searchUrl, {
        method: 'GET',
        headers: searchHeaders,
        timeout: TIMEOUT_MS,
      }, (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf-8') });
        });
      });
      req.on('error', reject);
      req.on('timeout', () => { req.destroy(); reject(new Error('Jina Search timeout')); });
      req.end();
    });

    if (response.status !== 200) {
      return { error: `Search failed (${response.status}). Try a different query.`, query };
    }

    const parsed = JSON.parse(response.body);
    const results = (parsed.data || []).slice(0, num).map((r, i) => ({
      rank: i + 1,
      title: r.title || '',
      url: r.url || '',
      snippet: (r.description || r.content || '').slice(0, 300),
    }));

    const result = { query, results, count: results.length };
    setCachedNavigate(cacheKey, result);
    return result;
  } catch (err) {
    console.error(`[handleSearch] ${query}: ${err.message}`);
    return { error: `Search failed: ${err.message}`, query };
  }
}

/**
 * Fetch clean markdown for a URL via Jina Reader API.
 * Returns { title, content, originalSize } or null on failure.
 * Used as a shared helper by /read, /navigate (large page fallback), and /proxy (HTML fallback).
 */
async function fetchJina(url, maxChars = MAX_READ_CONTENT, options = {}) {
  const jinaUrl = `https://r.jina.ai/${url}`;
  const jinaHeaders = {
    'Accept': 'application/json',
    'User-Agent': DEFAULT_USER_AGENT,
    'X-Return-Format': 'markdown',
    // Target main content, strip nav/chrome/noise
    'X-Target-Selector': 'main,article,[role="main"],.mw-parser-output,#bodyContent',
    'X-Remove-Selector': 'nav,.sidebar,.navbox,.mw-editsection,.reference,.reflist,.catlinks,.sistersitebox,.toc,footer,header,[role="navigation"],[role="banner"],[role="complementary"]',
    // Strip images and simplify links to plain text — saves ~50% tokens
    'X-Retain-Images': 'none',
    'X-Retain-Links': 'text',
  };
  // Optional: wait for a CSS selector before extracting (SPAs, dynamic content)
  if (options.waitForSelector) {
    jinaHeaders['X-Wait-For-Selector'] = options.waitForSelector;
  }
  // Optional: pass cookies for authenticated pages
  if (options.cookies) {
    jinaHeaders['X-Set-Cookie'] = options.cookies;
  }
  // Optional: override target selector
  if (options.targetSelector) {
    jinaHeaders['X-Target-Selector'] = options.targetSelector;
  }
  const apiKey = process.env.JINA_API_KEY;
  if (apiKey) {
    jinaHeaders['Authorization'] = `Bearer ${apiKey}`;
  }

  try {
    const https = await import('node:https');
    const response = await new Promise((resolve, reject) => {
      const req = https.request(jinaUrl, {
        method: 'GET',
        headers: jinaHeaders,
        timeout: JINA_TIMEOUT_MS,
      }, (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf-8') });
        });
      });
      req.on('error', reject);
      req.on('timeout', () => { req.destroy(); reject(new Error('Jina Reader request timeout (10s)')); });
      req.end();
    });

    if (response.status !== 200) return null;

    // Parse JSON response
    let rawContent;
    let title;
    try {
      const parsed = JSON.parse(response.body);
      rawContent = parsed.data?.content || '';
      title = parsed.data?.title || url;
    } catch {
      // Fallback: raw text response
      rawContent = response.body;
      title = url;
    }

    const originalSize = rawContent.length;

    // Light cleanup — Jina handles image/link stripping via X-Retain-* headers
    let content = rawContent
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    const truncated = content.length > maxChars;
    if (truncated) content = content.slice(0, maxChars);

    return { title, content, originalSize, contentSize: content.length, truncated };
  } catch (err) {
    console.error(`[fetchJina] ${url}: ${err.message}`);
    return null;
  }
}

/** POST /read — fetch clean markdown via Jina Reader API. */
async function handleRead(body) {
  const { url, waitForSelector, cookies, targetSelector } = body;
  if (!url) throw new Error('Missing required field: url');

  // Cross-endpoint dedup: if /navigate or /proxy already fetched this URL, return that data
  const priorFetch = getUrlFetchLog(url, '/read');
  if (priorFetch) {
    return { ...priorFetch.result, hint: `Already fetched via ${priorFetch.endpoint}. STOP fetching this URL. Use this data to answer NOW.` };
  }

  // Block if a session already has this URL loaded
  const normalizedUrl = url.replace(/\/$/, '');
  for (const [sid, session] of sessions) {
    if (session.visitedUrls && session.visitedUrls.has(normalizedUrl) && session.lastContent) {
      return {
        error: `You already have this page in session "${sid}". Use the data from your session response. Do NOT fetch the same URL again with /read.`,
      };
    }
  }

  // Return cached result
  const cacheKey = `read:${url}`;
  const cached = getCachedNavigate(cacheKey);
  if (cached) {
    return { ...cached, hint: 'Cached result — you already fetched this URL. Use this data to answer. Do NOT fetch it again.' };
  }

  const jinaOptions = {};
  if (waitForSelector) jinaOptions.waitForSelector = waitForSelector;
  if (cookies) jinaOptions.cookies = cookies;
  if (targetSelector) jinaOptions.targetSelector = targetSelector;
  const jina = await fetchJina(url, MAX_READ_CONTENT, jinaOptions);
  if (!jina) {
    return { error: 'Jina Reader failed. Use POST /navigate as fallback.', url };
  }

  const result = {
    title: jina.title,
    url,
    content: jina.content,
    format: 'markdown',
    originalSize: jina.originalSize,
    contentSize: jina.contentSize,
    ...(jina.truncated ? { truncated: true } : {}),
    // Hint when Jina returns very little content — likely a JS-rendered page
    ...(jina.contentSize < 500 ? { hint: 'Very little content extracted — this is likely a JavaScript-rendered page. Use POST /navigate with {"url": "..."} instead to get full content.' } : {}),
  };
  setCachedNavigate(cacheKey, result);
  if (jina.contentSize >= 500) logUrlFetch(url, '/read', result);
  return result;
}

async function handleProxy(body) {
  const { url, method = 'GET', headers = {}, data } = body;
  if (!url) throw new Error('Missing required field: url');

  // Cross-endpoint dedup: if /read or /navigate already fetched this URL, return that data
  if (method === 'GET') {
    const priorProxyFetch = getUrlFetchLog(url, '/proxy');
    if (priorProxyFetch) {
      return { ...priorProxyFetch.result, hint: `Already fetched via ${priorProxyFetch.endpoint}. STOP fetching this URL. Use this data to answer NOW.` };
    }
  }

  // Block /proxy for URLs already loaded in a session — use session data instead
  const normalizedProxyUrl = url.replace(/\/$/, '');
  for (const [, session] of sessions) {
    if (session.visitedUrls && session.visitedUrls.has(normalizedProxyUrl)) {
      return {
        error: `You already have this page open in a browser session. Use the session data you already received instead of /proxy. Do NOT retry.`,
        url,
      };
    }
  }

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
        'User-Agent': DEFAULT_USER_AGENT,
        'Accept': '*/*',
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
    let parsed = JSON.parse(response.body);

    // Composio action discovery: strip heavy schema fields, keep only name + description
    // Skip compactJson — the result is already minimal and we need ALL items (not capped at MAX_ARRAY_ITEMS)
    if (url.includes('/api/v2/actions') && parsed.items && Array.isArray(parsed.items) && parsed.items[0]?.parameters) {
      responseBody = JSON.stringify({
        totalItems: parsed.items.length,
        items: parsed.items.map(a => ({ name: a.name, description: (a.description || '').slice(0, 120) })),
      });
    } else {
      const compact = compactJson(parsed);
      responseBody = JSON.stringify(compact);
    }
    compacted = responseBody.length < originalSize;
  } catch {
    // Not JSON — check if it's HTML; auto-convert via Jina instead of rejecting
    if (response.body.trimStart().startsWith('<') || (response.body.includes('<html') || response.body.includes('<!DOCTYPE'))) {
      const jina = await fetchJina(url, MAX_PROXY_RESPONSE);
      if (jina) {
        return {
          status: response.status,
          body: jina.content,
          format: 'markdown',
          originalSize: jina.originalSize,
          contentSize: jina.contentSize,
          ...(jina.truncated ? { truncated: true } : {}),
        };
      }
      return {
        error: 'This URL returns HTML and Jina Reader could not parse it. Use POST /navigate instead.',
        url,
      };
    }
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
        interactiveSessions: sessions.size,
        maxSessions: MAX_SESSIONS,
        browserConnected: browser?.isConnected() ?? false,
      }),
    );
    return;
  }

  if (!authenticate(req, res)) return;

  if (req.method !== 'POST' && !(req.method === 'DELETE' && req.url === '/session/close')) {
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
      case '/proxy':
        result = await handleProxy(body);
        break;
      case '/read':
        result = await handleRead(body);
        break;
      case '/search':
        result = await handleSearch(body);
        break;
      // Interactive session endpoints
      case '/session/navigate':
        result = await handleSessionNavigate(body);
        break;
      case '/session/click':
        result = await handleSessionClick(body);
        break;
      case '/session/type':
        result = await handleSessionType(body);
        break;
      case '/session/select':
        result = await handleSessionSelect(body);
        break;
      case '/session/snapshot':
        result = await handleSessionSnapshot(body);
        break;
      case '/session/screenshot':
        result = await handleSessionScreenshot(body);
        break;
      case '/session/read-content':
        result = await handleSessionReadContent(body);
        break;
      case '/session/tabs':
        result = await handleSessionTabs(body);
        break;
      case '/session/wait':
        result = await handleSessionWait(body);
        break;
      case '/session/close':
        result = await handleSessionClose(body);
        break;
      default:
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          error: `Unknown endpoint "${req.url}". Available: /navigate, /read, /search, /screenshot, /proxy, /session/navigate, /session/click, /session/type, /session/select, /session/snapshot, /session/screenshot, /session/tabs, /session/wait, /session/close. Do NOT invent endpoints.`,
        }));
        return;
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(result));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[${req.url}] Error: ${message}`);
    // Return 200 with error field so the bot sees the message (HTTP 500 gets swallowed)
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: message + ' Do NOT retry the same call.' }));
  } finally {
    releaseSlot();
  }
}

/** Main entry point. */
async function main() {
  console.log(`Starting Playwright sidecar (concurrency=${MAX_CONCURRENT}, timeout=${TIMEOUT_MS}ms)`);

  await mkdir(SCREENSHOTS_DIR, { recursive: true });
  await mkdir(STORAGE_DIR, { recursive: true });

  browser = await chromium.launch({
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  });
  console.log(`Chromium launched: ${browser.version()}`);

  // Clean up idle/expired sessions every 60 seconds
  setInterval(cleanupSessions, 60_000);

  const server = createServer(handleRequest);
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Playwright sidecar listening on 0.0.0.0:${PORT}`);
  });

  // Graceful shutdown
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, async () => {
      console.log(`Received ${signal}, shutting down...`);
      server.close();
      // Close all interactive sessions
      for (const id of sessions.keys()) {
        await closeSession(id).catch(() => {});
      }
      await browser?.close();
      process.exit(0);
    });
  }
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
