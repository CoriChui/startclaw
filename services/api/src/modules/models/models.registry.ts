export interface ModelInfo {
  id: string;
  name: string;
  provider: string;
}

export const MODEL_REGISTRY: readonly ModelInfo[] = [
  { id: 'claude', name: 'Claude', provider: 'Anthropic' },
  { id: 'gpt', name: 'GPT', provider: 'OpenAI' },
  { id: 'gemini', name: 'Gemini', provider: 'Google' },
] as const;

export const MODEL_IDS = MODEL_REGISTRY.map((m) => m.id);

export function getModelById(id: string): ModelInfo | undefined {
  return MODEL_REGISTRY.find((m) => m.id === id);
}
