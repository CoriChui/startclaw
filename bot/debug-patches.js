const fs = require("fs");
const path = require("path");
const distDir = "/usr/local/lib/node_modules/openclaw/dist";

// =============================================================================
// FIX 1: Increase Playwright connectOverCDP timeouts (5s/7s/9s → 20s/25s/30s)
//
// The first connectOverCDP call in Docker takes 24-35s due to cold-start
// overhead. The default 5s + 2s*attempt timeouts cause all 3 retries to fail.
// =============================================================================
const pwAiFiles = fs.readdirSync(distDir).filter(f => f.startsWith("pw-ai-") && f.endsWith(".js"));
let fix1Count = 0;
for (const f of pwAiFiles) {
  const p = path.join(distDir, f);
  const content = fs.readFileSync(p, "utf8");
  if (content.includes("const timeout = 5e3 + attempt * 2e3;")) {
    fs.writeFileSync(p, content.replace(
      "const timeout = 5e3 + attempt * 2e3;",
      "const timeout = 20e3 + attempt * 5e3;"
    ));
    fix1Count++;
  }
}
console.log("FIX 1: Playwright connectOverCDP timeouts increased in " + fix1Count + "/" + pwAiFiles.length + " pw-ai files");

// =============================================================================
// FIX 2: Increase browser action timeouts (20s → 60s)
//
// The embedded agent's fetchBrowserJson has a 20s timeout for browser actions
// like navigate, snapshot, screenshot. With the Playwright cold-start taking
// 24-35s, these always time out. Increase to 60s for safety margin.
// =============================================================================
const subFiles = fs.readdirSync(distDir).filter(f => f.startsWith("subagent-registry-") && f.endsWith(".js"));
let fix2Count = 0;
for (const sf of subFiles) {
  const p = path.join(distDir, sf);
  let sub = fs.readFileSync(p, "utf8");
  const start = sub.indexOf("async function browserNavigate(");
  const end = sub.indexOf("async function persistBrowserProxyFiles(");
  if (start !== -1 && end !== -1) {
    const before = sub.substring(0, start);
    const block = sub.substring(start, end);
    const after = sub.substring(end);
    sub = before + block.replace(/timeoutMs: 2e4/g, "timeoutMs: 60e3") + after;
    fs.writeFileSync(p, sub);
    fix2Count++;
  }
}
console.log("FIX 2: browser action timeouts increased (20s → 60s) in " + fix2Count + "/" + subFiles.length + " subagent-registry files");

// =============================================================================
// FIX 3: WhatsApp 515 disconnect not detected during QR pairing
//
// waitForWaConnection rejects with `update.lastDisconnect` which has shape
// { error: { output: { statusCode: 515 } } }. But getStatusCode() only checks
// err?.output?.statusCode — missing the .error nesting. This means the 515
// restart logic in waitForWebLogin never triggers, causing QR pairing to fail.
//
// Fix: patch getStatusCode to also check err?.error?.output?.statusCode.
// =============================================================================
const oldGetStatusCode = 'function getStatusCode(err) {\n\treturn err?.output?.statusCode ?? err?.status;\n}';
const newGetStatusCode = 'function getStatusCode(err) {\n\treturn err?.output?.statusCode ?? err?.error?.output?.statusCode ?? err?.status;\n}';
const sessionFiles = fs.readdirSync(distDir).filter(f => f.startsWith("session-") && f.endsWith(".js"));
let fix3Count = 0;
for (const sf of sessionFiles) {
  const sfPath = path.join(distDir, sf);
  let content = fs.readFileSync(sfPath, "utf8");
  if (content.includes(oldGetStatusCode)) {
    content = content.replace(oldGetStatusCode, newGetStatusCode);
    fs.writeFileSync(sfPath, content);
    fix3Count++;
  }
}
console.log("FIX 3: getStatusCode patched in " + fix3Count + "/" + sessionFiles.length + " session files");

console.log("All patches applied!");
