import { insertPainPost, type PainPost } from '../ideas-db.js';
import { BRIGHT_DATA_AVAILABLE, fetchViaBrightData } from './bright-data.js';

const REDDIT_CLIENT_ID = process.env.REDDIT_CLIENT_ID ?? '';
const REDDIT_CLIENT_SECRET = process.env.REDDIT_CLIENT_SECRET ?? '';

const SUBREDDITS = [
  'entrepreneur',
  'SaaS',
  'productivity',
  'webdev',
  'smallbusiness',
  'freelance',
  'startups',
  'nocode',
  'selfhosted',
  'automation',
];

const PAIN_PHRASES = [
  'is there a tool that',
  "I'd pay for something that",
  "I'd pay someone to",
  'wish there was a way to',
  "why doesn't * exist",
  'anyone know of a tool that',
  'looking for something that can',
  'does anyone know a way to automatically',
  'I hate that I have to manually',
  'still doing this manually',
];

const USER_AGENT = 'trend-pipeline:v0.2 (by /u/startclaw)';

// OAuth token cache
let oauthToken: string | null = null;
let tokenExpiresAt = 0;

/** Get an OAuth app-only access token (client_credentials grant). */
async function getAccessToken(): Promise<string | null> {
  if (!REDDIT_CLIENT_ID || !REDDIT_CLIENT_SECRET) return null;

  // Reuse cached token if still valid
  if (oauthToken && Date.now() < tokenExpiresAt) return oauthToken;

  try {
    const credentials = Buffer.from(`${REDDIT_CLIENT_ID}:${REDDIT_CLIENT_SECRET}`).toString(
      'base64',
    );
    const res = await fetch('https://www.reddit.com/api/v1/access_token', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${credentials}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': USER_AGENT,
      },
      body: 'grant_type=client_credentials',
    });

    if (!res.ok) {
      console.warn(`[Pain-Reddit] OAuth token request failed: ${res.status}`);
      return null;
    }

    const data = (await res.json()) as { access_token: string; expires_in: number };
    oauthToken = data.access_token;
    // Refresh 60s before expiry
    tokenExpiresAt = Date.now() + (data.expires_in - 60) * 1000;
    console.log('[Pain-Reddit] OAuth token acquired');
    return oauthToken;
  } catch (e) {
    console.warn(`[Pain-Reddit] OAuth error: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}

interface RedditSearchResult {
  data: {
    children: Array<{
      data: {
        id: string;
        title: string;
        selftext: string;
        score: number;
        num_comments: number;
        permalink: string;
        created_utc: number;
        author: string;
        subreddit: string;
      };
    }>;
  };
}

/** Fetch from Reddit — OAuth if available, else public JSON with Bright Data fallback. */
async function redditFetch(path: string): Promise<Response> {
  const token = await getAccessToken();

  if (token) {
    // OAuth: oauth.reddit.com, 60 req/min
    return fetch(`https://oauth.reddit.com${path}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        'User-Agent': USER_AGENT,
      },
    });
  }

  // Public JSON API — heavily rate-limited and typically 403s from datacenter IPs
  const url = `https://www.reddit.com${path}`;
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  if (res.ok) return res;

  // Blocked by anti-bot → retry via Bright Data Web Unlocker (raw format preserves JSON)
  if (BRIGHT_DATA_AVAILABLE && (res.status === 403 || res.status === 429 || res.status >= 500)) {
    const bd = await fetchViaBrightData(url);
    if (bd) return new Response(bd.body, { status: 200 });
  }

  return res;
}

/** Fetch top comments for a Reddit post. */
async function fetchTopComments(permalink: string, limit = 5): Promise<string> {
  try {
    const res = await redditFetch(`${permalink}.json?limit=${limit}&depth=1`);
    if (!res.ok) return '';

    const data = (await res.json()) as Array<{
      data: {
        children: Array<{
          data: { body?: string; score?: number };
        }>;
      };
    }>;

    if (data.length < 2) return '';

    const comments = data[1].data.children
      .filter((c) => c.data.body)
      .sort((a, b) => (b.data.score ?? 0) - (a.data.score ?? 0))
      .slice(0, limit)
      .map((c) => c.data.body!.slice(0, 300));

    return comments.join('\n---\n');
  } catch {
    return '';
  }
}

/** Search a subreddit for a specific pain phrase. */
async function searchSubreddit(subreddit: string, phrase: string): Promise<PainPost[]> {
  const posts: PainPost[] = [];

  try {
    const query = encodeURIComponent(`"${phrase}"`);
    const res = await redditFetch(
      `/r/${subreddit}/search.json?q=${query}&restrict_sr=1&sort=new&t=year&limit=5`,
    );

    if (!res.ok) {
      if (res.status === 429) {
        console.warn(`[Pain-Reddit] Rate limited on r/${subreddit}, backing off 30s`);
        await sleep(30000);
      }
      return posts;
    }

    const data = (await res.json()) as RedditSearchResult;

    for (const child of data.data.children) {
      const p = child.data;

      // Skip very old posts (> 6 months)
      const ageMonths = (Date.now() / 1000 - p.created_utc) / (30 * 24 * 3600);
      if (ageMonths > 6) continue;

      // Skip low-engagement posts
      if (p.score < 3 && p.num_comments < 2) continue;

      posts.push({
        id: `reddit:${p.id}`,
        source: 'reddit',
        sourceUrl: `https://www.reddit.com${p.permalink}`,
        title: p.title,
        body: p.selftext.slice(0, 1500),
        upvotes: p.score,
      });
    }
  } catch (e) {
    console.warn(
      `[Pain-Reddit] r/${subreddit} "${phrase}": ${e instanceof Error ? e.message : String(e)}`,
    );
  }

  return posts;
}

/** Collect pain-point posts from Reddit. */
export async function collectPainReddit(): Promise<PainPost[]> {
  console.log('[Pain-Reddit] Collecting pain-point posts...');

  const useOAuth = !!(REDDIT_CLIENT_ID && REDDIT_CLIENT_SECRET);
  const auth = useOAuth
    ? 'OAuth (60 req/min)'
    : BRIGHT_DATA_AVAILABLE
      ? 'public API + Bright Data fallback'
      : 'public API (usually blocked from datacenter IPs)';
  console.log(`[Pain-Reddit] Auth: ${auth}`);

  // With OAuth we can go much faster
  const searchDelay = useOAuth ? 500 : 2000;
  const commentDelay = useOAuth ? 300 : 1200;

  const allPosts: PainPost[] = [];
  const seen = new Set<string>();

  for (const subreddit of SUBREDDITS) {
    for (const phrase of PAIN_PHRASES) {
      const posts = await searchSubreddit(subreddit, phrase);

      for (const post of posts) {
        if (seen.has(post.id)) continue;
        seen.add(post.id);
        allPosts.push(post);
      }

      await sleep(searchDelay);
    }
  }

  // Fetch top comments for the most promising posts (top 30 by upvotes)
  const sorted = allPosts.sort((a, b) => b.upvotes - a.upvotes).slice(0, 30);
  for (const post of sorted) {
    const permalink = new URL(post.sourceUrl).pathname;
    post.comments = await fetchTopComments(permalink);
    await sleep(commentDelay);
  }

  // Persist to DB
  let inserted = 0;
  for (const post of sorted) {
    if (insertPainPost(post)) inserted++;
  }

  console.log(
    `[Pain-Reddit] Found ${allPosts.length} posts, top ${sorted.length} kept, ${inserted} new`,
  );
  return sorted;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
