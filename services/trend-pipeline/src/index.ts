import cron from 'node-cron';
import { collectGitHub } from './collectors/github.js';
import { collectArxiv } from './collectors/arxiv.js';
import { collectHuggingFace } from './collectors/huggingface.js';
import { collectHackerNews } from './collectors/hackernews.js';
import { collectReddit } from './collectors/reddit.js';
import { collectProductHunt } from './collectors/producthunt.js';
import { buildDigest } from './digest.js';
import { sendTelegram } from './telegram.js';
import { runIdeasPipeline } from './ideas-pipeline.js';

const CRON_SCHEDULE = process.env.CRON_SCHEDULE || '0 */6 * * *';
const IDEAS_CRON_SCHEDULE = process.env.IDEAS_CRON_SCHEDULE || '0 7 * * *'; // Daily at 7am
const isOnce = process.argv.includes('--once');
const isIdeasOnce = process.argv.includes('--ideas-once');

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
  console.log('🔍 AI Trend Pipeline v0.2');
  console.log(`   Trends schedule: ${isOnce ? 'one-shot' : CRON_SCHEDULE}`);
  console.log(`   Ideas schedule:  ${isIdeasOnce ? 'one-shot' : IDEAS_CRON_SCHEDULE}`);
  console.log(
    `   Telegram: ${process.env.TELEGRAM_BOT_TOKEN ? 'configured' : 'not set (preview mode)'}`,
  );
  console.log(
    `   Pain scorer: ${process.env.ANTHROPIC_API_KEY ? 'configured' : 'not set (scoring disabled)'}`,
  );
  console.log(
    `   Competitor check: ${process.env.GOOGLE_CSE_API_KEY ? 'configured' : 'not set (will skip)'}`,
  );

  // One-shot modes
  if (isOnce) {
    await runPipeline();
    process.exit(0);
  }

  if (isIdeasOnce) {
    await runIdeasPipeline();
    process.exit(0);
  }

  // Run trends on startup
  await runPipeline();

  // Schedule trends
  cron.schedule(CRON_SCHEDULE, () => {
    void runPipeline();
  });

  // Schedule ideas pipeline
  cron.schedule(IDEAS_CRON_SCHEDULE, () => {
    void runIdeasPipeline();
  });

  console.log(`[Scheduler] Cron active:`);
  console.log(`   Trends: ${CRON_SCHEDULE}`);
  console.log(`   Ideas:  ${IDEAS_CRON_SCHEDULE}`);
}

void main().catch((e) => {
  console.error('Fatal:', e);
  process.exit(1);
});
