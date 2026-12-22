import { MINUTE } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import type { Ms } from '@/contracts/common';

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
  /** People and companies answer after `replyAfter` instead of when they really would, see `pace.ts`. */
  hurry: false,
  /** How long an answer then takes, 0 for at once. Kept while `hurry` is off, for the button. */
  replyAfter: MINUTE as Ms,
  /** Let Claude use Anthropic's web search tool ($10 per 1,000 searches) when free sources have no answer. */
  allowWebSearch: true,
  units: 'auto' as 'auto' | 'metric' | 'imperial',
  /** Once a day the phone puts the world into a file on the player's real device before it installs a new version. */
  fileBeforeUpdate: true,
  /** Really, not in the time of the world: when the last file was made, and until when the phone does not ask for one. */
  fileSavedAt: 0 as Ms,
  fileAskAt: 0 as Ms
}));

/** Kept apart so it can never end up in a world export. */
export const secrets = createSlice('secrets', () => ({ anthropicKey: '', xBearerToken: '' }), {
  secret: true
});
