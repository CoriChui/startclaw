import cron from 'node-cron';
import { collectGitHub } from './collectors/github.js';
import { collectArxiv } from './collectors/arxiv.js';
import { collectHuggingFace } from './collectors/huggingface.js';
import { collectHackerNews } from './collectors/hackernews.js';
import { collectReddit } from './collectors/reddit.js';
import { collectProductHunt } from './collectors/producthunt.js';
import { buildDigest } from './digest.js';
import { sendTelegram } from './telegram.js';

const CRON_SCHEDULE = process.env.CRON_SCHEDULE || '0 */6 * * *';
const isOnce = process.argv.includes('--once');

async function runPipeline(): Promise<void> {
  const start = Date.now();
  console.log(`\n${'='.repeat(60)}`);
  console.log(`[Pipeline] Starting collection — ${new Date().toISOString()}`);
  console.log('='.repeat(60));

  // Collect from all sources in parallel
  const results = await Promise.allSettled([
    collectGitHub(),
    collectArxiv(),
    collectHuggingFace(),
    collectHackerNews(),
    collectReddit(),
    collectProductHunt(),
  ]);

  for (const r of results) {
    if (r.status === 'rejected') {
      console.error(`[Pipeline] Collector failed: ${r.reason}`);
    }
  }

  // Build and send digest
  const digest = buildDigest(24);
  if (digest) {
    console.log(`[Pipeline] Digest built — ${digest.itemCount} items`);
    await sendTelegram(digest.text);
  } else {
    console.log('[Pipeline] No items to digest');
  }

  const elapsed = ((Date.now() - start) / 1000).toFixed(1);
  console.log(`[Pipeline] Done in ${elapsed}s\n`);
}

async function main(): Promise<void> {
  console.log('🔍 AI Trend Pipeline v0.1');
  console.log(`   Schedule: ${isOnce ? 'one-shot' : CRON_SCHEDULE}`);
  console.log(
    `   Telegram: ${process.env.TELEGRAM_BOT_TOKEN ? 'configured' : 'not set (preview mode)'}`,
  );

  if (isOnce) {
    await runPipeline();
    process.exit(0);
  }

  // Run once on startup
  await runPipeline();

  // Then schedule
  cron.schedule(CRON_SCHEDULE, () => {
    void runPipeline();
  });

  console.log(`[Scheduler] Cron active — next run per schedule: ${CRON_SCHEDULE}`);
}

void main().catch((e) => {
  console.error('Fatal:', e);
  process.exit(1);
});
