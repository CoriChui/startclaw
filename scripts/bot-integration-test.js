#!/usr/bin/env node
/**
 * Bot Integration Tests — tests the full pipeline through ZeroClaw WebSocket.
 *
 * Usage:
 *   node scripts/bot-integration-test.js [port] [--only=test_name]
 *
 * Finds bot port automatically if not specified.
 * Each test sends a message and validates the response + tool calls.
 */

const http = require('http');
const crypto = require('crypto');
const { execSync } = require('child_process');

const PORT = process.argv[2] && !process.argv[2].startsWith('--')
  ? Number(process.argv[2])
  : null;
const ONLY = process.argv.find(a => a.startsWith('--only='))?.split('=')[1];
const TIMEOUT_MS = 120_000;

// ─── WebSocket Client ──────────────────────────────────────────────────

function buildFrame(data) {
  const buf = Buffer.from(data);
  const mask = crypto.randomBytes(4);
  let header;
  if (buf.length < 126) {
    header = Buffer.alloc(6);
    header[0] = 0x81;
    header[1] = 0x80 | buf.length;
    mask.copy(header, 2);
  } else if (buf.length < 65536) {
    header = Buffer.alloc(8);
    header[0] = 0x81;
    header[1] = 0x80 | 126;
    header.writeUInt16BE(buf.length, 2);
    mask.copy(header, 4);
  } else {
    header = Buffer.alloc(14);
    header[0] = 0x81;
    header[1] = 0x80 | 127;
    header.writeBigUInt64BE(BigInt(buf.length), 2);
    mask.copy(header, 10);
  }
  const masked = Buffer.alloc(buf.length);
  for (let i = 0; i < buf.length; i++) masked[i] = buf[i] ^ mask[i % 4];
  return Buffer.concat([header, masked]);
}

function parseFrame(buf) {
  if (buf.length < 2) return null;
  const len = buf[1] & 0x7f;
  let payloadStart = 2;
  let payloadLen = len;
  if (len === 126) { payloadLen = buf.readUInt16BE(2); payloadStart = 4; }
  else if (len === 127) { payloadLen = Number(buf.readBigUInt64BE(2)); payloadStart = 10; }
  if (buf.length < payloadStart + payloadLen) return null;
  return buf.slice(payloadStart, payloadStart + payloadLen).toString();
}

function chat(message, port) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timeout after ${TIMEOUT_MS}ms`)), TIMEOUT_MS);
    const chunks = [];
    let fullResponse = '';

    const key = crypto.randomBytes(16).toString('base64');
    const req = http.request({
      hostname: 'localhost', port,
      path: '/ws/chat', method: 'GET',
      headers: { Upgrade: 'websocket', Connection: 'Upgrade', 'Sec-WebSocket-Key': key, 'Sec-WebSocket-Version': '13' },
    });

    req.on('upgrade', (_res, socket) => {
      socket.write(buildFrame(message));
      socket.on('data', (data) => {
        chunks.push(data);
        const combined = Buffer.concat(chunks);
        const text = parseFrame(combined);
        if (text) {
          chunks.length = 0;
          fullResponse += text;
          // Check for end-of-stream markers
          if (text.includes('[DONE]') || text.includes('"done":true') || text.includes('"finish_reason"')) {
            clearTimeout(timer);
            socket.end();
            resolve(fullResponse);
          }
        }
      });
      socket.on('end', () => { clearTimeout(timer); resolve(fullResponse); });
      socket.on('error', (e) => { clearTimeout(timer); reject(e); });
    });

    req.on('error', (e) => { clearTimeout(timer); reject(e); });
    req.end();
  });
}

// ─── Test Framework ────────────────────────────────────────────────────

const tests = [];
let passed = 0, failed = 0, skipped = 0;

function test(name, message, validate) {
  tests.push({ name, message, validate });
}

async function runTests(port) {
  console.log(`\n🧪 Bot Integration Tests — port ${port}\n`);

  for (const t of tests) {
    if (ONLY && t.name !== ONLY) { skipped++; continue; }

    process.stdout.write(`  ${t.name}... `);
    const start = Date.now();
    try {
      const response = await chat(t.message, port);
      const elapsed = Date.now() - start;
      const result = t.validate(response, elapsed);
      if (result === true || result === undefined) {
        passed++;
        console.log(`✅ (${(elapsed / 1000).toFixed(1)}s)`);
      } else {
        failed++;
        console.log(`❌ ${result} (${(elapsed / 1000).toFixed(1)}s)`);
        console.log(`    Response: ${response.slice(0, 200)}`);
      }
    } catch (e) {
      failed++;
      console.log(`❌ ${e.message}`);
    }
  }

  console.log(`\n  ${passed} passed, ${failed} failed, ${skipped} skipped\n`);
  process.exit(failed > 0 ? 1 : 0);
}

// ─── Tests ─────────────────────────────────────────────────────────────

// 1. Basic greeting — no tools needed
test('greeting', 'Hey', (resp, ms) => {
  if (ms > 15000) return `Too slow: ${ms}ms (expected <15s)`;
  if (resp.length < 5) return `Response too short: ${resp.length} chars`;
});

// 2. Web search — should use /search tool
test('web_search', 'What is the current Bitcoin price?', (resp, ms) => {
  if (ms > 30000) return `Too slow: ${ms}ms`;
  if (!resp.toLowerCase().includes('bitcoin') && !resp.includes('BTC') && !resp.includes('$'))
    return 'No Bitcoin/price data in response';
});

// 3. Factual search — should search, not hallucinate
test('factual_search', 'Who won the latest Super Bowl?', (resp, ms) => {
  if (ms > 30000) return `Too slow: ${ms}ms`;
  if (resp.length < 20) return 'Response too short';
});

// 4. Memory store + recall
test('memory_store', 'My name is TestUser and I work as a data scientist', (resp, ms) => {
  if (ms > 20000) return `Too slow: ${ms}ms`;
});

test('memory_recall', 'What is my name and job?', (resp, ms) => {
  if (ms > 20000) return `Too slow: ${ms}ms`;
  const lower = resp.toLowerCase();
  if (!lower.includes('testuser') && !lower.includes('test user'))
    return 'Did not recall name "TestUser"';
  if (!lower.includes('data scientist'))
    return 'Did not recall job "data scientist"';
});

// 5. Image generation
test('image_generation', 'Generate an image of a sunset over mountains', (resp, ms) => {
  if (ms > 60000) return `Too slow: ${ms}ms`;
  if (!resp.includes('IMAGE') && !resp.includes('image') && !resp.includes('generated'))
    return 'No image reference in response';
});

// 6. Multi-language — respond in user's language
test('russian_language', 'Какая погода сегодня в Москве?', (resp, ms) => {
  if (ms > 30000) return `Too slow: ${ms}ms`;
  // Should contain Cyrillic characters
  if (!/[а-яА-Я]/.test(resp)) return 'Response not in Russian';
});

// 7. Code generation
test('code_generation', 'Write a Python function that checks if a number is prime', (resp, ms) => {
  if (ms > 20000) return `Too slow: ${ms}ms`;
  if (!resp.includes('def') && !resp.includes('prime'))
    return 'No Python code in response';
});

// 8. Math — should answer directly without tools
test('math_no_tools', 'What is 847 * 23?', (resp, ms) => {
  if (ms > 15000) return `Too slow: ${ms}ms`;
  if (!resp.includes('19481') && !resp.includes('19,481'))
    return 'Wrong math answer (expected 19481)';
});

// 9. File creation
test('file_creation', 'Create a simple HTML page with a hello world heading and save it', (resp, ms) => {
  if (ms > 60000) return `Too slow: ${ms}ms`;
  if (!resp.includes('FILE') && !resp.includes('file') && !resp.includes('html') && !resp.includes('written'))
    return 'No file creation indication';
});

// 10. Composio accounts check
test('composio_accounts', 'What apps are connected to my account?', (resp, ms) => {
  if (ms > 30000) return `Too slow: ${ms}ms`;
  // Should either list apps or say none connected
  if (!resp.toLowerCase().includes('connect') && !resp.toLowerCase().includes('app') && !resp.toLowerCase().includes('integration'))
    return 'No mention of connected apps';
});

// 11. Cron list
test('cron_list', 'List my scheduled tasks', (resp, ms) => {
  if (ms > 20000) return `Too slow: ${ms}ms`;
  // Should mention cron/schedule/task
  if (!resp.toLowerCase().includes('task') && !resp.toLowerCase().includes('schedule') && !resp.toLowerCase().includes('cron') && !resp.toLowerCase().includes('no'))
    return 'No mention of tasks/schedules';
});

// 12. Slash command /new
test('slash_new', '/new', (resp, ms) => {
  if (ms > 15000) return `Too slow: ${ms}ms`;
});

// 13. Web browsing — article reading
test('article_read', 'Summarize this article: https://en.wikipedia.org/wiki/Astana', (resp, ms) => {
  if (ms > 45000) return `Too slow: ${ms}ms`;
  if (!resp.toLowerCase().includes('astana') && !resp.toLowerCase().includes('kazakhstan') && !resp.toLowerCase().includes('capital'))
    return 'No Astana/Kazakhstan content in response';
});

// 14. Search with specific data extraction
test('data_extraction', 'What is the population of Japan?', (resp, ms) => {
  if (ms > 30000) return `Too slow: ${ms}ms`;
  if (!resp.includes('12') && !resp.includes('million') && !resp.includes('000'))
    return 'No population data in response';
});

// 15. Presentation/PDF creation
test('pdf_creation', 'Create a short presentation about 3 AI trends in 2026 and send as PDF', (resp, ms) => {
  if (ms > 90000) return `Too slow: ${ms}ms`;
  if (!resp.includes('FILE') && !resp.includes('pdf') && !resp.includes('PDF') && !resp.includes('presentation'))
    return 'No PDF/file in response';
});

// ─── Main ──────────────────────────────────────────────────────────────

async function main() {
  let port = PORT;
  if (!port) {
    try {
      const output = execSync("docker ps --filter 'name=bot_' --format '{{.Ports}}' | head -1", { encoding: 'utf8' });
      const match = output.match(/:(\d+)->/);
      port = match ? Number(match[1]) : null;
    } catch {}
  }
  if (!port) {
    console.error('No bot port found. Pass port as argument or start a bot.');
    process.exit(1);
  }
  await runTests(port);
}

main().catch(e => { console.error(e); process.exit(1); });
