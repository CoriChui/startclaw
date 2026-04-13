import { insertPainPost, type PainPost } from '../ideas-db.js';

const HN_API = 'https://hn.algolia.com/api/v1';

const PAIN_PHRASES = [
  'is there a tool',
  'wish there was',
  'pay for something',
  'pay someone to',
  'anyone know of a tool',
  'looking for something that',
  'way to automatically',
  'hate that I have to manually',
  'still doing this manually',
  'why is there no',
];

interface HNHit {
  objectID: string;
  title: string;
  url: string | null;
  story_text: string | null;
  points: number;
  num_comments: number;
  created_at: string;
  author: string;
}

interface HNComment {
  objectID: string;
  comment_text: string | null;
  points: number | null;
  author: string;
}

/** Fetch top comments for an HN story. */
async function fetchTopComments(storyId: string, limit = 5): Promise<string> {
  try {
    const url = `${HN_API}/search?tags=comment,story_${storyId}&hitsPerPage=${limit}`;
    const res = await fetch(url);
    if (!res.ok) return '';

    const data = (await res.json()) as { hits: HNComment[] };
    return data.hits
      .filter((c) => c.comment_text)
      .map((c) => {
        // Strip HTML tags from HN comments
        const text = c
          .comment_text!.replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        return text.slice(0, 300);
      })
      .join('\n---\n');
  } catch {
    return '';
  }
}

/** Search HN for a pain phrase. Focuses on Ask HN and regular stories. */
async function searchHN(phrase: string): Promise<PainPost[]> {
  const posts: PainPost[] = [];

  // Search past 6 months
  const sixMonthsAgo = Math.floor((Date.now() - 180 * 86400000) / 1000);

  for (const tag of ['ask_hn', 'story']) {
    try {
      const query = encodeURIComponent(phrase);
      const url = `${HN_API}/search?query=${query}&tags=${tag}&numericFilters=created_at_i>${sixMonthsAgo}&hitsPerPage=5`;
      const res = await fetch(url);
      if (!res.ok) continue;

      const data = (await res.json()) as { hits: HNHit[] };

      for (const hit of data.hits) {
        // Skip low-engagement
        if (hit.points < 5 && hit.num_comments < 3) continue;

        posts.push({
          id: `hn:${hit.objectID}`,
          source: 'hn',
          sourceUrl: `https://news.ycombinator.com/item?id=${hit.objectID}`,
          title: hit.title,
          body:
            hit.story_text
              ?.replace(/<[^>]+>/g, ' ')
              .replace(/\s+/g, ' ')
              .trim()
              .slice(0, 1500) ?? '',
          upvotes: hit.points,
        });
      }

      await sleep(200);
    } catch (e) {
      console.warn(`[Pain-HN] "${phrase}" (${tag}): ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  return posts;
}

/** Collect pain-point posts from Hacker News. */
export async function collectPainHN(): Promise<PainPost[]> {
  console.log('[Pain-HN] Collecting pain-point posts...');
  const allPosts: PainPost[] = [];
  const seen = new Set<string>();

  for (const phrase of PAIN_PHRASES) {
    const posts = await searchHN(phrase);

    for (const post of posts) {
      if (seen.has(post.id)) continue;
      seen.add(post.id);
      allPosts.push(post);
    }
  }

  // Sort by engagement and take top 20
  const sorted = allPosts.sort((a, b) => b.upvotes - a.upvotes).slice(0, 20);

  // Fetch comments for top posts
  for (const post of sorted) {
    const storyId = post.id.replace('hn:', '');
    post.comments = await fetchTopComments(storyId);
    await sleep(300);
  }

  // Persist to DB
  let inserted = 0;
  for (const post of sorted) {
    if (insertPainPost(post)) inserted++;
  }

  console.log(
    `[Pain-HN] Found ${allPosts.length} posts, top ${sorted.length} kept, ${inserted} new`,
  );
  return sorted;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
