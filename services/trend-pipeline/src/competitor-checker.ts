import {
  getIdeasForCompetitorCheck,
  updateCompetitorScore,
  fillCombinedScoreWithoutCompetitor,
} from './ideas-db.js';

const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY ?? '';
const MODEL = process.env.PAIN_SCORER_MODEL || 'claude-3-haiku-20240307';

// SearXNG: local dev on port 8888, Docker on searxng:8080
const SEARXNG_URL = process.env.SEARXNG_URL || 'http://localhost:8888';

interface SearchResult {
  title: string;
  url: string;
  snippet: string;
}

/** Search via SearXNG (self-hosted, free, no API key). */
async function searchSearXNG(query: string, num = 10): Promise<SearchResult[]> {
  try {
    const url = `${SEARXNG_URL}/search?q=${encodeURIComponent(query)}&format=json&categories=general&language=en&pageno=1`;
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(10000),
    });

    if (!res.ok) {
      console.warn(`[Competitors] SearXNG returned ${res.status}`);
      return [];
    }

    const data = (await res.json()) as {
      results?: Array<{ title: string; url: string; content: string }>;
    };

    return (data.results ?? []).slice(0, num).map((r) => ({
      title: r.title || '',
      url: r.url || '',
      snippet: (r.content || '').slice(0, 300),
    }));
  } catch (e) {
    console.warn(`[Competitors] SearXNG error: ${e instanceof Error ? e.message : String(e)}`);
    return [];
  }
}

/** Check if SearXNG is reachable. */
async function isSearXNGAvailable(): Promise<boolean> {
  try {
    const res = await fetch(`${SEARXNG_URL}/healthz`, {
      signal: AbortSignal.timeout(3000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** Grade SERP results using Claude to determine competitor strength. */
async function gradeCompetitors(
  productIdea: string,
  directResults: SearchResult[],
  fundedResults: SearchResult[],
): Promise<number> {
  const prompt = `You are evaluating how strong the existing competition is for a product idea.

Product idea: ${productIdea}

Direct solution search results:
${directResults.length > 0 ? directResults.map((r) => `- ${r.title} (${r.url}): ${r.snippet}`).join('\n') : '(no results found)'}

Funded competitor search results (ProductHunt / Crunchbase):
${fundedResults.length > 0 ? fundedResults.map((r) => `- ${r.title} (${r.url}): ${r.snippet}`).join('\n') : '(no results found)'}

Score the competition 0-10 and return ONLY a JSON object:

{
  "competitor_score": <number 0-10>,
  "reason": <one sentence explaining your score>
}

Scoring guide:
- 0-3: No real solution exists, or only vague/tangential results → HIGH OPPORTUNITY
- 4-6: Weak solutions exist (basic tools, plugins, workarounds) → opportunity if done better
- 7-10: Strong funded competitors with reviews on G2/Capterra, or a free open-source tool already solves it well → SKIP

Auto-skip signals (score 8+):
- VC-funded competitor with active reviews
- Free open-source tool that fully solves the problem
- Results show well-known SaaS product specifically for this`;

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
        max_tokens: 256,
        messages: [{ role: 'user', content: prompt }],
      }),
    });

    if (!res.ok) return 5;

    const data = (await res.json()) as {
      content: Array<{ type: string; text: string }>;
    };

    const text = data.content.find((c) => c.type === 'text')?.text;
    if (!text) return 5;

    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return 5;

    const parsed = JSON.parse(jsonMatch[0]) as {
      competitor_score: number;
      reason: string;
    };

    console.log(`[Competitors] Score: ${parsed.competitor_score}/10 — ${parsed.reason}`);

    return Math.max(0, Math.min(10, parsed.competitor_score));
  } catch {
    return 5;
  }
}

/** Check competitors for all ideas that passed pain scoring with "build" verdict. */
export async function checkCompetitors(): Promise<number> {
  const ideas = getIdeasForCompetitorCheck();

  if (ideas.length === 0) {
    console.log('[Competitors] No ideas to check');
    return 0;
  }

  if (!ANTHROPIC_API_KEY) {
    console.warn('[Competitors] ANTHROPIC_API_KEY not set — skipping competitor grading');
    for (const idea of ideas) {
      fillCombinedScoreWithoutCompetitor(idea.id);
    }
    return ideas.length;
  }

  // Check if SearXNG is available
  const searxngUp = await isSearXNGAvailable();
  if (!searxngUp) {
    console.warn('[Competitors] SearXNG not reachable — computing scores without competitor data');
    for (const idea of ideas) {
      fillCombinedScoreWithoutCompetitor(idea.id);
    }
    return ideas.length;
  }

  console.log(`[Competitors] Checking ${ideas.length} ideas via SearXNG...`);
  let checked = 0;

  for (const idea of ideas) {
    if (!idea.productIdea) continue;

    // Extract short keywords (first ~60 chars to avoid overly long queries)
    const keywords = idea.productIdea
      .replace(/[^a-zA-Z0-9\s]/g, '')
      .trim()
      .split(/\s+/)
      .slice(0, 8)
      .join(' ');

    // Query 1: direct solution search
    const directResults = await searchSearXNG(`${keywords} tool OR software OR SaaS`);
    await sleep(300);

    // Query 2: funded player check
    const fundedResults = await searchSearXNG(
      `${keywords} site:producthunt.com OR site:crunchbase.com OR site:g2.com`,
    );
    await sleep(300);

    // Grade with Claude
    const score = await gradeCompetitors(idea.productIdea, directResults, fundedResults);
    updateCompetitorScore(idea.id, score);
    checked++;

    await sleep(500);
  }

  console.log(`[Competitors] Checked ${checked}/${ideas.length} ideas`);
  return checked;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
