import { collectPainReddit } from './collectors/pain-reddit.js';
import { collectPainHN } from './collectors/pain-hn.js';
import { collectPainX } from './collectors/pain-x.js';
import { collectPainIndieHackers } from './collectors/pain-indiehackers.js';
import { scorePainPosts } from './pain-scorer.js';
import { checkCompetitors } from './competitor-checker.js';
import { buildIdeasDigest } from './ideas-digest.js';
import { markAsDigested, getTodayStats } from './ideas-db.js';
import { sendTelegram } from './telegram.js';

const IDEAS_THREAD_ID = process.env.IDEAS_THREAD_ID
  ? Number(process.env.IDEAS_THREAD_ID)
  : undefined;

/** Run the full product ideas pipeline: collect → score → check → digest → send. */
export async function runIdeasPipeline(): Promise<void> {
  const start = Date.now();
  console.log(`\n${'='.repeat(60)}`);
  console.log(`[Ideas] Starting product factory pipeline — ${new Date().toISOString()}`);
  console.log('='.repeat(60));

  // Step 1: Collect pain-point posts from all sources
  console.log('\n--- Step 1: Collecting pain posts ---');
  const results = await Promise.allSettled([
    collectPainReddit(),
    collectPainHN(),
    collectPainX(),
    collectPainIndieHackers(),
  ]);

  for (const r of results) {
    if (r.status === 'rejected') {
      console.error(`[Ideas] Collector failed: ${r.reason}`);
    }
  }

  // Step 2: Score all unscored posts with Claude pain classifier
  console.log('\n--- Step 2: Pain scoring ---');
  await scorePainPosts();

  // Step 3: Check competitors for any unscored "build" verdicts
  console.log('\n--- Step 3: Competitor analysis ---');
  await checkCompetitors();

  // Step 4: Build and send digest
  console.log('\n--- Step 4: Digest ---');
  const digest = buildIdeasDigest();
  if (digest) {
    console.log(
      `[Ideas] Digest built — ${digest.itemCount} ideas, ${digest.messages.length} messages`,
    );
    for (const msg of digest.messages) {
      await sendTelegram(msg, IDEAS_THREAD_ID);
    }
    markAsDigested(digest.ideaIds);
    console.log(`[Ideas] Marked ${digest.ideaIds.length} ideas as digested`);
  } else {
    // Nothing new — send a short status message
    const stats = getTodayStats();
    const date = new Date().toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    });
    await sendTelegram(
      `💡 <b>Product Ideas</b> — ${date}\n\n` +
        `No new ideas today.\n` +
        `📥 ${stats.total} posts scraped · 🧠 ${stats.scored} scored · 🏗 ${stats.buildVerdict} build verdicts\n` +
        `<i>All scored ideas have already been sent in previous digests.</i>`,
      IDEAS_THREAD_ID,
    );
  }

  logElapsed(start);
}

function logElapsed(start: number): void {
  const elapsed = ((Date.now() - start) / 1000).toFixed(1);
  console.log(`\n[Ideas] Pipeline done in ${elapsed}s\n`);
}
