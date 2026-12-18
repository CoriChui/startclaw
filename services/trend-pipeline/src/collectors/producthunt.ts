import { upsertItem, type TrendItem } from '../db.js';

const PH_API = 'https://api.producthunt.com/v2/api/graphql';
const PH_API_KEY = process.env.PH_API_KEY ?? '';
const PH_API_SECRET = process.env.PH_API_SECRET ?? '';

let accessToken: string | null = null;

async function getToken(): Promise<string> {
  if (accessToken) return accessToken;
  if (!PH_API_KEY || !PH_API_SECRET) throw new Error('PH_API_KEY and PH_API_SECRET must be set');

  const res = await fetch('https://api.producthunt.com/v2/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: PH_API_KEY,
      client_secret: PH_API_SECRET,
      grant_type: 'client_credentials',
    }),
  });

  if (!res.ok) throw new Error(`PH token failed: ${res.status}`);
  const data = (await res.json()) as { access_token: string };
  accessToken = data.access_token;
  return accessToken;
}

interface PHNode {
  id: string;
  name: string;
  tagline: string;
  url: string;
  votesCount: number;
  commentsCount: number;
  topics: { edges: Array<{ node: { name: string } }> };
}

/** Collect today's top products from Product Hunt via GraphQL API. */
export async function collectProductHunt(): Promise<TrendItem[]> {
  console.log('[PH] Collecting product launches...');
  const items: TrendItem[] = [];

  try {
    const token = await getToken();

    const query = `{
      posts(order: VOTES, first: 20) {
        edges {
          node {
            id
            name
            tagline
            url
            votesCount
            commentsCount
            topics(first: 3) {
              edges { node { name } }
            }
          }
        }
      }
    }`;

    const res = await fetch(PH_API, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ query }),
    });

    if (!res.ok) {
      console.warn(`[PH] GraphQL returned ${res.status}`);
      return items;
    }

    const data = (await res.json()) as {
      data: { posts: { edges: Array<{ node: PHNode }> } };
    };

    for (const edge of data.data.posts.edges) {
      const p = edge.node;
      const topics = p.topics.edges.map((e) => e.node.name);

      const item: TrendItem = {
        id: `ph:${p.id}`,
        source: 'producthunt' as TrendItem['source'],
        title: p.name,
        url: p.url,
        description: p.tagline,
        score: p.votesCount,
        tags: topics.slice(0, 3),
        metadata: {
          votes: p.votesCount,
          comments: p.commentsCount,
          topics,
        },
      };
      items.push(item);
      upsertItem(item);
    }
  } catch (e) {
    console.warn(`[PH] Error: ${e instanceof Error ? e.message : String(e)}`);
  }

  console.log(`[PH] Collected ${items.length} products`);
  return items;
}
