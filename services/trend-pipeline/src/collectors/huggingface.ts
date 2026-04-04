import { upsertItem, type TrendItem } from '../db.js';

const HF_API = 'https://huggingface.co/api';

interface HFModel {
  id: string;
  author?: string;
  likes: number;
  downloads: number;
  tags?: string[];
  pipeline_tag?: string;
  createdAt?: string;
  lastModified?: string;
}

/** Collect trending models from HuggingFace (sorted by recent likes). */
export async function collectHuggingFace(): Promise<TrendItem[]> {
  console.log('[HuggingFace] Collecting trending models...');
  const items: TrendItem[] = [];

  try {
    // Trending models — sorted by likes, recent
    const res = await fetch(`${HF_API}/models?sort=likes7d&direction=-1&limit=25&full=false`, {
      headers: { 'User-Agent': 'trend-pipeline/0.1' },
    });

    if (!res.ok) {
      console.warn(`[HuggingFace] API returned ${res.status}`);
      return items;
    }

    const models = (await res.json()) as HFModel[];

    for (const model of models) {
      const item: TrendItem = {
        id: `hf:${model.id}`,
        source: 'huggingface',
        title: model.id,
        url: `https://huggingface.co/${model.id}`,
        description: model.pipeline_tag ?? undefined,
        score: model.likes,
        tags: model.tags?.filter((t) => !t.startsWith('arxiv:')).slice(0, 5),
        metadata: {
          likes: model.likes,
          downloads: model.downloads,
          author: model.author,
          pipelineTag: model.pipeline_tag,
          createdAt: model.createdAt,
        },
      };

      items.push(item);
      upsertItem(item);
    }
  } catch (e) {
    console.error(`[HuggingFace] Error: ${e instanceof Error ? e.message : String(e)}`);
  }

  console.log(`[HuggingFace] Collected ${items.length} models`);
  return items;
}
