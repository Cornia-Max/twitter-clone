import { mirror } from '@/mirror';
import { tryService } from '@/kernel/services';
import { useMirror } from '@/mirror/use-mirror';
import type { MirrorState } from '@/mirror/use-mirror';
import type { AiModelItem } from '@/contracts/mirror';
import type { LabModel } from '@/contracts/race';

const VENDORS: Record<string, string> = { xai: 'xAI', zai: 'Z.ai', qwen: 'Qwen', kimi: 'MoonshotAI' };

/** A model that came out in this world, as the site lists it from its first day. */
const listed = (model: LabModel, vendor: string): AiModelItem => ({
  id: model.id,
  name: model.name,
  vendor,
  createdAt: model.releasedAt,
  contextLength: model.contextLength,
  inputPerMUsd: model.inputPerMUsd,
  outputPerMUsd: model.outputPerMUsd,
  description: model.blurb,
  modalities: ['text'],
  openWeights: model.openWeights
});

/** The real list with what this world changed about it: new models, other prices, weights that were given away. */
export function withThisWorld(real: AiModelItem[], race = tryService('race')): AiModelItem[] {
  const models = race?.models() ?? [];
  if (!real.length || !models.length) return real;
  const here = new Map(models.map((model) => [model.id, model]));
  const known = new Set(real.map(({ id }) => id));
  const vendorOf = ({ id, labId }: LabModel): string =>
    real.find((one) => one.id.split('/')[0] === id.split('/')[0])?.vendor ??
    VENDORS[labId] ??
    race?.labs().find((lab) => lab.id === labId)?.name ??
    id.split('/')[0];
  return [
    ...models
      .filter(
        ({ id, provenance, retiredAt, labId }) =>
          provenance === 'simulated' && !retiredAt && labId !== 'player' && !known.has(id)
      )
      .map((model) => listed(model, vendorOf(model))),
    ...real.flatMap((one) => {
      const model = here.get(one.id);
      if (!model?.changedAt && !model?.license) return [one];
      if (model.retiredAt && model.changedAt) return [];
      return [
        {
          ...one,
          ...(model.changedAt && {
            inputPerMUsd: model.inputPerMUsd,
            outputPerMUsd: model.outputPerMUsd
          }),
          ...(model.license && { openWeights: true })
        }
      ];
    })
  ];
}
export const catalogue = async (): Promise<AiModelItem[]> => withThisWorld(await mirror.aiModels());

export const useModels = (): MirrorState<AiModelItem[]> =>
  useMirror(catalogue, [
    tryService('race')
      ?.models()
      .filter(({ provenance, changedAt }) => provenance === 'simulated' || changedAt).length ?? 0
  ]);

export const isFree = (m: AiModelItem): boolean => !m.inputPerMUsd && !m.outputPerMUsd;

/** 'Anthropic: Claude Sonnet 4.5', as the site writes it. */
export const fullName = (m: AiModelItem): string => `${m.vendor}: ${m.name}`;

/** Where the makers of models live, for their icon. The part before the slash of a model id. */
const HOMES: Record<string, string> = {
  openai: 'openai.com',
  anthropic: 'anthropic.com',
  google: 'gemini.google.com',
  qwen: 'qwen.ai',
  mistralai: 'mistral.ai',
  deepseek: 'deepseek.com',
  'z-ai': 'z.ai',
  meta: 'meta.com',
  'meta-llama': 'meta.com',
  nvidia: 'nvidia.com',
  'x-ai': 'x.ai',
  minimax: 'minimax.io',
  tencent: 'tencent.com',
  moonshotai: 'moonshot.ai',
  cohere: 'cohere.com',
  perplexity: 'perplexity.ai',
  xiaomi: 'mi.com',
  thinkingmachines: 'thinkingmachines.ai',
  sakana: 'sakana.ai',
  amazon: 'aws.amazon.com',
  upstage: 'upstage.ai',
  'bytedance-seed': 'bytedance.com',
  bytedance: 'bytedance.com',
  stepfun: 'stepfun.com',
  baidu: 'baidu.com',
  liquid: 'liquid.ai',
  microsoft: 'microsoft.com',
  'ibm-granite': 'ibm.com',
  nousresearch: 'nousresearch.com',
  writer: 'writer.com',
  morph: 'morphllm.com',
  relace: 'relace.ai',
  'inference-net': 'inference.net',
  fireworks: 'fireworks.ai',
  rekaai: 'reka.ai',
  'prime-intellect': 'primeintellect.ai',
  perceptron: 'perceptron.inc',
  reflection: 'reflection.ai'
};
export const homeOf = (author: string): string | undefined => HOMES[author];

export interface Endpoint {
  provider: string;
  tag: string;
  contextLength: number;
  maxOutput: number | null;
  inputPerMUsd: number;
  outputPerMUsd: number;
  cacheReadPerMUsd: number | null;
  /** Percent over the last day; null when it is not published. */
  uptime: number | null;
  quantization: string | null;
  parameters: string[];
}
export interface Endpoints {
  inputs: string[];
  outputs: string[];
  list: Endpoint[];
}

const number = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};
const words = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
const perMillion = (value: unknown): number => Math.round(number(value) * 1e10) / 1e4;

/** Reads the answer of /api/v1/models/<id>/endpoints. */
export function readEndpoints(json: string): Endpoints | null {
  try {
    const data = (JSON.parse(json) as { data?: Record<string, unknown> }).data;
    if (!data || !Array.isArray(data.endpoints)) return null;
    const shape = (data.architecture ?? {}) as Record<string, unknown>;
    return {
      inputs: words(shape.input_modalities),
      outputs: words(shape.output_modalities),
      list: (data.endpoints as Record<string, unknown>[]).map((e) => {
        const pricing = (e.pricing ?? {}) as Record<string, unknown>;
        const uptime = e.uptime_last_1d ?? e.uptime_last_30m;
        return {
          provider: String(e.provider_name ?? 'Unknown'),
          tag: String(e.tag ?? ''),
          contextLength: number(e.context_length),
          maxOutput: e.max_completion_tokens ? number(e.max_completion_tokens) : null,
          inputPerMUsd: perMillion(pricing.prompt),
          outputPerMUsd: perMillion(pricing.completion),
          cacheReadPerMUsd: pricing.input_cache_read ? perMillion(pricing.input_cache_read) : null,
          uptime: typeof uptime === 'number' ? uptime : null,
          quantization:
            typeof e.quantization === 'string' && e.quantization !== 'unknown' ? e.quantization : null,
          parameters: words(e.supported_parameters)
        };
      })
    };
  } catch {
    return null;
  }
}

const known = new Map<string, Endpoints>();

/** A model of this world is served by whoever made it. */
const fromItsMaker = (model: LabModel): Endpoints => ({
  inputs: ['text'],
  outputs: ['text'],
  list: [
    {
      provider:
        tryService('race')
          ?.labs()
          .find(({ id }) => id === model.labId)?.name ?? model.id.split('/')[0],
      tag: model.id.split('/')[0],
      contextLength: model.contextLength,
      maxOutput: null,
      inputPerMUsd: model.inputPerMUsd,
      outputPerMUsd: model.outputPerMUsd,
      cacheReadPerMUsd: null,
      uptime: null,
      quantization: null,
      parameters: []
    }
  ]
});

/** The companies that serve a model today, from the real catalogue. Null when it cannot be asked right now. */
export async function endpointsOf(modelId: string): Promise<Endpoints | null> {
  const cached = known.get(modelId);
  if (cached) return cached;
  const own = tryService('race')?.model(modelId);
  if (own?.provenance === 'simulated') return fromItsMaker(own);
  const path = modelId.split('/').map(encodeURIComponent).join('/');
  const answer = await mirror.raw(`https://openrouter.ai/api/v1/models/${path}/endpoints`).catch(() => null);
  const read = answer ? readEndpoints(answer.body) : null;
  if (read) known.set(modelId, read);
  return read;
}

export const knownProvider = (model: AiModelItem): string =>
  known.get(model.id)?.list[0]?.provider ?? model.vendor;

/** `openrouter/auto` picks a recent all-round model that costs little. */
export function autoModel(models: AiModelItem[]): AiModelItem | undefined {
  const fits = models.filter(
    (m) =>
      /^(anthropic|openai|google)\//.test(m.id) &&
      m.inputPerMUsd > 0 &&
      m.inputPerMUsd <= 3 &&
      !/cyber|image|audio|tts/i.test(m.id)
  );
  return (fits.length ? fits : models).toSorted((a, b) => b.createdAt - a.createdAt)[0];
}

export const findModel = (models: AiModelItem[], id: string): AiModelItem | undefined =>
  id === 'openrouter/auto'
    ? autoModel(models)
    : (models.find((m) => m.id === id) ??
      models.find((m) => m.id === id.replace(/:(nitro|floor|online|exacto)$/, '')));
