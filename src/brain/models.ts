import type { ModelPrice } from '@/world/settings';

/**
 * The Models API lists what a key can use but not what it costs, so prices live here (USD per million tokens, first
 * party API, December 2026). Unknown models fall back to their family, newest prices first.
 */
const PRICES: [RegExp, ModelPrice][] = [
  [/^claude-haiku-5-5/, { input: 0.1, output: 0.5, longInput: 0.5, longOutput: 2.5, longAbove: 100_000 }],
  [/^claude-haiku-4-5/, { input: 1, output: 5 }],
  [/^claude-sonnet-5/, { input: 2, output: 10 }],
  [/^claude-sonnet/, { input: 3, output: 15 }],
  [/^claude-opus-5-[56]/, { input: 4, output: 20 }],
  [/^claude-opus/, { input: 5, output: 25 }],
  [/^claude-(fable|mythos)-5-2/, { input: 8, output: 40 }],
  [/^claude-(fable|mythos)/, { input: 10, output: 50 }],
  [/haiku/, { input: 1, output: 5 }]
];

export function priceOf(modelId: string): ModelPrice {
  return PRICES.find(([pattern]) => pattern.test(modelId))?.[1] ?? { input: 10, output: 50 };
}

export const DEFAULT_MODEL = 'claude-haiku-5-5';

/** Web search is billed per use on top of tokens. */
export const WEB_SEARCH_USD = 0.01;

export interface TokenUsage {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  server_tool_use?: { web_search_requests?: number | null } | null;
}

export function costUsd(price: ModelPrice, usage: TokenUsage): number {
  const written = usage.cache_creation_input_tokens ?? 0;
  const read = usage.cache_read_input_tokens ?? 0;
  const long = !!price.longAbove && usage.input_tokens + written + read > price.longAbove;
  const input = long ? (price.longInput ?? price.input) : price.input;
  const output = long ? (price.longOutput ?? price.output) : price.output;
  return (
    (usage.input_tokens * input +
      written * input * 1.25 +
      read * input * 0.1 +
      usage.output_tokens * output) /
      1e6 +
    (usage.server_tool_use?.web_search_requests ?? 0) * WEB_SEARCH_USD
  );
}
