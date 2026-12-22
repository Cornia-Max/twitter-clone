import { createSlice } from '@/kernel/slice';

export type Activity = 'calm' | 'normal' | 'busy';

/** Prices in USD per million tokens. */
export interface ModelPrice {
  input: number;
  output: number;
  /** Some models have a second rate card for long prompts. */
  longInput?: number;
  longOutput?: number;
  longAbove?: number;
}

export interface BrainModel {
  id: string;
  name: string;
  price: ModelPrice;
  supportsEffort: boolean;
}

export const settings = createSlice('settings', () => ({
  model: null as BrainModel | null,
  /** Re-pick the cheapest capable model whenever the key is checked. */
  autoCheapest: true,
  /** Every model the key can use, cheapest first. */
  availableModels: [] as BrainModel[],
  /** Hard stop for real Anthropic spend per calendar day. */
  dailyBudgetUsd: 2,
  /** How lively the world is when the player is not doing anything. */
  activity: 'normal' as Activity,
  /** People and companies answer at once instead of when they really would, see `pace.ts`. */
  hurry: false,
  /** Let Claude use Anthropic's web search tool ($10 per 1,000 searches) when free sources have no answer. */
  allowWebSearch: true,
  units: 'auto' as 'auto' | 'metric' | 'imperial'
}));

/** Kept apart so it can never end up in a world export. */
export const secrets = createSlice('secrets', () => ({ anthropicKey: '', xBearerToken: '' }), {
  secret: true
});
