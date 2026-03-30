#!/usr/bin/env node
/**
 * Model Benchmark — runs 10 queries via zeroclaw-chat.js, measures speed & quality.
 * Usage: node scripts/model-benchmark.js [port]
 */
const { execSync, execFileSync } = require('child_process');
const { writeFileSync } = require('fs');
const path = require('path');

const CHAT = path.join(__dirname, 'zeroclaw-chat.js');
const DEPLOY_ID = 'ee73da26-4945-4b62-9b64-307750579541';

function getPort() {
  try {
    const out = execSync(`docker ps --filter name=bot_${DEPLOY_ID} --format '{{.Ports}}'`, { encoding: 'utf8' });
    return out.match(/:(\d+)->/)?.[1];
  } catch { return null; }
}

function getModel() {
  try {
    return execSync(`docker exec bot_${DEPLOY_ID} grep 'default_model' /zeroclaw-data/.zeroclaw/config.toml`, { encoding: 'utf8' })
      .trim().match(/"([^"]+)"/)?.[1] || 'unknown';
  } catch { return 'unknown'; }
}

function chat(msg, port) {
  try {
    const out = execFileSync('node', [CHAT, msg, port], { encoding: 'utf8', timeout: 180_000 });
    // Extract full response after ---DONE---
    const idx = out.indexOf('---DONE---');
    if (idx >= 0) return out.slice(idx + '---DONE---\n'.length).trim();
    return out.trim();
  } catch (e) {
    return `__ERROR__: ${e.message?.slice(0, 100)}`;
  }
}

const TESTS = [
  { name: 'greeting',  msg: 'Hey',                                                          check: /hey|hello|hi|привет|help|can|browse/i,      type: 'simple' },
  { name: 'math',      msg: 'What is 847 * 23?',                                            check: /19[,.]?481/,                                  type: 'simple' },
  { name: 'bitcoin',   msg: "What's the current Bitcoin price?",                             check: /\$[\d,]+|\d+.*USD|BTC.*\d/i,                  type: 'search' },
  { name: 'salary',    msg: 'Senior Backend Engineer salary in Berlin',                      check: /€[\d,]+|\d+.*EUR|salary.*\d/i,                type: 'search' },
  { name: 'translate',  msg: "Translate 'hello world' to Russian, Japanese, Arabic",         check: /Привет|привет|こんにち|مرحبا/,                    type: 'simple' },
  { name: 'code',      msg: 'Write a Python function to check if a number is prime',        check: /def|is_prime|prime/i,                          type: 'simple' },
  { name: 'wikipedia', msg: 'Summarize the Wikipedia article about Kazakhstan',              check: /[Kk]azakhstan|Astana|kazakh/i,                type: 'search' },
  { name: 'weather',   msg: "What's the weather in Tokyo right now?",                        check: /[Tt]okyo|°|temperature|weather|rain|sun/i,    type: 'search' },
  { name: 'memory',    msg: 'My name is BenchmarkUser and I love coffee. Remember this.',    check: /remember|stored|noted|got|coffee|benchmark/i, type: 'memory' },
  { name: 'recall',    msg: "What's my name and what do I love?",                            check: /BenchmarkUser|benchmark|coffee/i,             type: 'memory' },
];

function main() {
  const port = process.argv[2] || getPort();
  if (!port) { console.error('No bot port found'); process.exit(1); }
  const model = getModel();

  console.log(`\n🧪 Model Benchmark: ${model} (port ${port})`);
  console.log('================================================\n');

  // Reset session
  try { chat('/new', port); } catch {}

  const results = [];
  for (const test of TESTS) {
    process.stdout.write(`  ${test.name.padEnd(15)} `);
    const start = Date.now();
    const resp = chat(test.msg, port);
    const ms = Date.now() - start;
    const isError = resp.startsWith('__ERROR__');
    const pass = !isError && test.check.test(resp);
    const chars = resp.length;

    results.push({ name: test.name, ms, pass, chars, type: test.type });

    if (isError) {
      console.log(`❌ ERROR ${(ms/1000).toFixed(1)}s`);
    } else if (pass) {
      console.log(`✅ ${(ms/1000).toFixed(1)}s (${chars} chars)`);
    } else {
      console.log(`❌ ${(ms/1000).toFixed(1)}s — check failed (${chars} chars)`);
    }
  }

  const passed = results.filter(r => r.pass).length;
  const avgMs = results.reduce((s, r) => s + r.ms, 0) / results.length;
  const simpleAvg = results.filter(r => r.type === 'simple').reduce((s, r) => s + r.ms, 0) / (results.filter(r => r.type === 'simple').length || 1);
  const searchAvg = results.filter(r => r.type === 'search').reduce((s, r) => s + r.ms, 0) / (results.filter(r => r.type === 'search').length || 1);
  const totalMs = results.reduce((s, r) => s + r.ms, 0);

  console.log(`\n================================================`);
  console.log(`  Model: ${model}`);
  console.log(`  Passed: ${passed}/${results.length}`);
  console.log(`  Avg: ${(avgMs/1000).toFixed(1)}s (simple: ${(simpleAvg/1000).toFixed(1)}s, search: ${(searchAvg/1000).toFixed(1)}s)`);
  console.log(`  Total: ${(totalMs/1000).toFixed(0)}s`);
  console.log(`================================================\n`);

  // Save
  const slug = model.replace(/\//g, '-');
  const outFile = path.join(__dirname, '..', '.planning', `benchmark-${slug}.txt`);
  const lines = [
    `Model: ${model}`,
    `Date: ${new Date().toISOString()}`,
    `Passed: ${passed}/${results.length}`,
    `Avg: ${Math.round(avgMs)}ms (simple: ${Math.round(simpleAvg)}ms, search: ${Math.round(searchAvg)}ms)`,
    `Total: ${totalMs}ms`,
    '',
    'test|result|ms|chars',
    ...results.map(r => `${r.name}|${r.pass ? 'PASS' : 'FAIL'}|${r.ms}|${r.chars}`),
  ];
  writeFileSync(outFile, lines.join('\n'));
  console.log(`Results saved to ${outFile}`);
}

main();
