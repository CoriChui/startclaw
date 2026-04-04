import { upsertItem, type TrendItem } from '../db.js';

const GITHUB_API = 'https://api.github.com';
const HEADERS: Record<string, string> = {
  Accept: 'application/vnd.github+json',
  'User-Agent': 'trend-pipeline/0.1',
};

if (process.env.GITHUB_TOKEN) {
  HEADERS['Authorization'] = `Bearer ${process.env.GITHUB_TOKEN}`;
}

interface GHRepo {
  full_name: string;
  html_url: string;
  description: string | null;
  stargazers_count: number;
  forks_count: number;
  language: string | null;
  topics: string[];
  created_at: string;
  pushed_at: string;
}

/** Collect trending AI repos from GitHub (created in last 7 days, sorted by stars). */
export async function collectGitHub(): Promise<TrendItem[]> {
  console.log('[GitHub] Collecting trending repos...');

  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString().split('T')[0];
  const queries = [
    // AI/ML
    `created:>${weekAgo} topic:ai stars:>50`,
    `created:>${weekAgo} topic:llm stars:>50`,
    `created:>${weekAgo} topic:machine-learning stars:>50`,
    `created:>${weekAgo} (agent OR rag OR "language model" OR "code assistant") in:description stars:>100`,
    // Dev tools & infra
    `created:>${weekAgo} topic:developer-tools stars:>100`,
    `created:>${weekAgo} topic:cli stars:>200`,
  ];

  const seen = new Set<string>();
  const items: TrendItem[] = [];

  for (const q of queries) {
    try {
      const url = `${GITHUB_API}/search/repositories?q=${encodeURIComponent(q)}&sort=stars&order=desc&per_page=20`;
      const res = await fetch(url, { headers: HEADERS });

      if (!res.ok) {
        console.warn(`[GitHub] Search failed (${res.status}): ${q}`);
        continue;
      }

      const data = (await res.json()) as { items: GHRepo[] };

      for (const repo of data.items) {
        if (seen.has(repo.full_name)) continue;
        seen.add(repo.full_name);

        const daysOld = Math.max(1, (Date.now() - new Date(repo.created_at).getTime()) / 86400000);
        const starsPerDay = repo.stargazers_count / daysOld;

        const item: TrendItem = {
          id: `gh:${repo.full_name}`,
          source: 'github',
          title: repo.full_name,
          url: repo.html_url,
          description: repo.description ?? undefined,
          score: Math.round(starsPerDay * 10) / 10,
          tags: repo.topics?.slice(0, 5),
          metadata: {
            stars: repo.stargazers_count,
            forks: repo.forks_count,
            language: repo.language,
            starsPerDay: Math.round(starsPerDay * 10) / 10,
            pushedAt: repo.pushed_at,
          },
        };

        items.push(item);
        upsertItem(item);
      }

      // Rate limit courtesy
      await new Promise((r) => setTimeout(r, 1000));
    } catch (e) {
      console.error(`[GitHub] Error: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  console.log(`[GitHub] Collected ${items.length} repos`);
  return items;
}
