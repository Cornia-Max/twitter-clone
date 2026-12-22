import type { Id } from '@/contracts/common';

export interface LabEntry {
  id: Id;
  /** Key into the brand registry; labs without one get their site's own icon. */
  brand: string;
  name: string;
  domain: string;
  xHandle?: string;
  chatHost?: string;
  /** What OpenRouter calls them. */
  vendors: string[];
  /** How loud the world gets when they ship, 0..1. */
  fame: number;
}

const lab = (
  id: Id,
  brand: string,
  name: string,
  domain: string,
  vendors: string,
  fame: number,
  more: Pick<LabEntry, 'xHandle' | 'chatHost'> = {}
): LabEntry => ({ id, brand, name, domain, vendors: vendors.split(' '), fame, ...more });

/** Names and handles are those of `src/world/orgs.ts`: that is how the rest of the world recognises who shipped. */
export const LABS: LabEntry[] = [
  lab('anthropic', 'anthropic', 'Anthropic', 'anthropic.com', 'anthropic', 1, {
    xHandle: 'AnthropicAI',
    chatHost: 'claude.ai'
  }),
  lab('openai', 'openai', 'OpenAI', 'openai.com', 'openai', 1, {
    xHandle: 'OpenAI',
    chatHost: 'chatgpt.com'
  }),
  lab('google', 'google', 'Google DeepMind', 'deepmind.google', 'google', 0.95, {
    xHandle: 'GoogleDeepMind',
    chatHost: 'gemini.google.com'
  }),
  lab('xai', 'grok', 'xAI', 'x.ai', 'x-ai', 0.8, { xHandle: 'spacexsi', chatHost: 'grok.com' }),
  lab('meta', 'meta', 'Meta AI', 'ai.meta.com', 'meta meta-llama', 0.75, {
    xHandle: 'AIatMeta',
    chatHost: 'meta.ai'
  }),
  lab('deepseek', 'deepseek', 'DeepSeek', 'deepseek.com', 'deepseek', 0.75, {
    xHandle: 'deepseek_ai',
    chatHost: 'chat.deepseek.com'
  }),
  lab('mistral', 'mistral', 'Mistral AI', 'mistral.ai', 'mistralai', 0.5, {
    xHandle: 'MistralAI',
    chatHost: 'chat.mistral.ai'
  }),
  lab('qwen', 'qwen.ai', 'Qwen', 'qwen.ai', 'qwen', 0.6, {
    xHandle: 'Alibaba_Qwen',
    chatHost: 'chat.qwen.ai'
  }),
  lab('moonshot', 'moonshot.ai', 'Moonshot AI', 'moonshot.ai', 'moonshotai', 0.6, {
    xHandle: 'Kimi_Moonshot',
    chatHost: 'kimi.com'
  }),
  lab('nvidia', 'nvidia', 'NVIDIA', 'nvidia.com', 'nvidia', 0.4, { xHandle: 'nvidia' }),
  lab('zai', 'z.ai', 'Z.ai', 'z.ai', 'z-ai', 0.45, { xHandle: 'Zai_org', chatHost: 'chat.z.ai' }),
  lab('minimax', 'minimax.io', 'MiniMax', 'minimax.io', 'minimax', 0.35, { xHandle: 'MiniMax__AI' }),
  lab(
    'thinky',
    'thinkingmachines.ai',
    'Thinking Machines Lab',
    'thinkingmachines.ai',
    'thinkingmachines',
    0.45,
    {
      xHandle: 'thinkymachines'
    }
  ),
  lab('cohere', 'cohere.com', 'Cohere', 'cohere.com', 'cohere', 0.25, { xHandle: 'cohere' }),
  lab('amazon', 'aws.amazon.com', 'Amazon', 'aws.amazon.com', 'amazon', 0.35, { xHandle: 'awscloud' }),
  lab('tencent', 'tencent.com', 'Tencent', 'tencent.com', 'tencent', 0.3),
  lab('xiaomi', 'mi.com', 'Xiaomi', 'mi.com', 'xiaomi', 0.3),
  lab('bytedance', 'bytedance.com', 'ByteDance', 'bytedance.com', 'bytedance-seed bytedance', 0.35),
  lab('perplexity', 'perplexity', 'Perplexity', 'perplexity.ai', 'perplexity', 0.35, {
    xHandle: 'perplexity_ai',
    chatHost: 'perplexity.ai'
  })
];

const byVendor = new Map(LABS.flatMap((entry) => entry.vendors.map((vendor) => [vendor, entry] as const)));

export const labEntry = (id: Id): LabEntry | undefined => LABS.find((entry) => entry.id === id);
/** 'anthropic/claude-opus-5.6' → Anthropic. */
export const labOfModelId = (modelId: string): LabEntry | undefined => byVendor.get(modelId.split('/')[0]);
/** The lab behind an actor of the world: by X handle, else by name. */
export const labOfActor = (actor: { name: string; handles?: { x?: string } }): LabEntry | undefined =>
  LABS.find(
    ({ xHandle, name }) =>
      (xHandle && actor.handles?.x?.toLowerCase() === xHandle.toLowerCase()) || name === actor.name
  );
