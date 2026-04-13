import {
  getUnscoredIdeas,
  updateIdeaScores,
  getLearningsContext,
  type Idea,
  type IdeaScores,
} from './ideas-db.js';

const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY ?? '';
const MODEL = process.env.PAIN_SCORER_MODEL || 'claude-3-haiku-20240307';

const CLASSIFIER_PROMPT = `You are a STRICT evaluator deciding whether a post represents a genuine, buildable, monetizable product opportunity. Most posts are NOT worth building — your default should be "skip". Only rare, high-signal posts deserve "build".

Post title: {title}
Post body: {body}
Top comments (if any): {comments}
Upvotes: {upvotes}

Score each dimension 0-10. Be harsh — a 7+ should be rare and well-justified. Return ONLY valid JSON:

{
  "pain_score": <0=no real pain, 5=moderate frustration, 8+=someone is blocked or losing money>,
  "specificity": <0=vague wish, 5=general category, 8+=concrete enough to write a PRD today>,
  "audience_size": <0=only this person, 5=small niche, 8+=widespread problem across industries>,
  "wtp_signals": <0=no evidence anyone would pay, 5=implied by context, 8+=explicit dollar amounts or current paid workarounds mentioned>,
  "verdict": "build" | "archive" | "skip",
  "product_idea": <one sentence — what specific SaaS product would solve this>,
  "target_user": <who has this pain — be specific about role and context>
}

CRITICAL scoring rules:
- wtp_signals MUST be 0 if nobody mentions paying, pricing, budgets, or current paid tools
- wtp_signals MUST be 0 if the post is just asking for recommendations (asking ≠ willing to pay)
- pain_score MUST be below 5 for "Show HN" or "I built" posts (these are showcases, not pain)
- pain_score MUST be below 5 for general discussion, opinions, or rants without a specific unmet need
- specificity MUST be below 5 if you can't describe exactly what the product does in one sentence
- audience_size MUST be below 3 if this is a personal/one-off situation

Verdict rules (ALL conditions must be met):
- "build": pain_score >= 7 AND specificity >= 6 AND wtp_signals >= 5 AND the post describes a SPECIFIC problem that a new SaaS could solve AND there is CONCRETE evidence of willingness to pay (not just frustration)
- "archive": pain_score >= 5, interesting but missing specificity OR wtp evidence
- "skip": everything else — this is the DEFAULT. When in doubt, skip.

Auto-skip (verdict must be "skip"):
- "Show HN" or "I built" posts (showcases, not pain)
- Posts asking for recommendations with no pain expression
- Meta/community discussion posts
- Posts about personal life, education, career advice
- Rants without actionable product needs
{learnings}`;

interface ClassifierResponse {
  pain_score: number;
  specificity: number;
  audience_size: number;
  wtp_signals: number;
  verdict: 'build' | 'archive' | 'skip';
  product_idea: string;
  target_user: string;
}

/** Call Claude API to classify a single post. */
async function classifyPost(idea: Idea): Promise<IdeaScores | null> {
  const learnings = getLearningsContext();
  const prompt = CLASSIFIER_PROMPT.replace('{title}', idea.title)
    .replace('{body}', idea.body || '(no body)')
    .replace('{comments}', idea.comments || '(no comments)')
    .replace('{upvotes}', String(idea.upvotes))
    .replace('{learnings}', learnings);

  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 512,
        messages: [{ role: 'user', content: prompt }],
      }),
    });

    if (!res.ok) {
      const err = await res.text();
      console.error(`[Scorer] API error ${res.status}: ${err}`);
      return null;
    }

    const data = (await res.json()) as {
      content: Array<{ type: string; text: string }>;
    };

    const text = data.content.find((c) => c.type === 'text')?.text;
    if (!text) return null;

    // Extract JSON from response (handle potential markdown wrapping)
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      console.warn(`[Scorer] No JSON found in response for ${idea.id}`);
      return null;
    }

    const parsed = JSON.parse(jsonMatch[0]) as ClassifierResponse;

    return {
      painScore: clamp(parsed.pain_score, 0, 10),
      specificity: clamp(parsed.specificity, 0, 10),
      audience: clamp(parsed.audience_size, 0, 10),
      wtpSignals: clamp(parsed.wtp_signals, 0, 10),
      verdict: parsed.verdict,
      productIdea: parsed.product_idea,
      targetUser: parsed.target_user,
    };
  } catch (e) {
    console.error(`[Scorer] Failed for ${idea.id}: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}

/** Score all unscored ideas using Claude pain classifier. */
export async function scorePainPosts(): Promise<{
  scored: number;
  buildVerdict: number;
}> {
  if (!ANTHROPIC_API_KEY) {
    console.warn('[Scorer] ANTHROPIC_API_KEY not set — skipping scoring');
    return { scored: 0, buildVerdict: 0 };
  }

  const unscored = getUnscoredIdeas(50);
  console.log(`[Scorer] Scoring ${unscored.length} unscored ideas...`);

  let scored = 0;
  let buildVerdict = 0;
  let consecutiveErrors = 0;

  for (const idea of unscored) {
    const scores = await classifyPost(idea);
    if (!scores) {
      consecutiveErrors++;
      if (consecutiveErrors >= 3) {
        console.error('[Scorer] 3 consecutive errors — aborting scoring');
        break;
      }
      continue;
    }

    consecutiveErrors = 0;
    updateIdeaScores(idea.id, scores);
    scored++;

    if (scores.verdict === 'build') buildVerdict++;

    // Log high-signal results
    if (scores.painScore >= 7) {
      console.log(
        `[Scorer] HIGH SIGNAL: "${idea.title.slice(0, 60)}" — pain=${scores.painScore} wtp=${scores.wtpSignals} → ${scores.verdict}`,
      );
    }

    // Rate limit: ~1 req/sec to be safe with Anthropic API
    await sleep(1000);
  }

  console.log(
    `[Scorer] Scored ${scored}/${unscored.length} — ${buildVerdict} with "build" verdict`,
  );
  return { scored, buildVerdict };
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
