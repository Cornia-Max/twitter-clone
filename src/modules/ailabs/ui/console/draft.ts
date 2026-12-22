import { createSlice } from '@/kernel/slice';
import { clock } from '@/kernel/clock';
import { usd } from '@/world/money';
import { ApiProblem, check, findModel, generate } from '../../engine/dev/answer';
import { PLAYGROUND } from '../../engine/dev/orgs';
import { apiId } from '../../engine/race/names';
import type { Id } from '@/contracts/common';
import type { LabModel } from '@/contracts/race';
import type { Refusal } from '../../engine/dev/answer';
import type { DevOrg } from '../../engine/dev/orgs';

export interface Turn {
  role: 'user' | 'assistant';
  content: string;
}
export interface Draft {
  modelId: string;
  system: string;
  turns: Turn[];
  maxTokens: number;
}

/** What is in the playground of each organisation. */
export const drafts = createSlice('ailabs_playground', () => ({ byOrg: {} as Record<Id, Draft> }));
export const setDraft = (orgId: Id, blank: Draft, change: Partial<Draft>): void =>
  drafts.set((s) => {
    s.byOrg[orgId] = { ...(s.byOrg[orgId] ?? blank), ...change };
  });

/** Why there is no answer, and which page helps. */
export function explain(refusal: Refusal): {
  text: string;
  page?: 'billing' | 'limits' | 'status' | 'phone';
} {
  switch (refusal.kind) {
    case 'no_credit':
      return { text: 'Your credit balance is too low to run this. Buy credits to go on.', page: 'billing' };
    case 'spend_limit':
      return {
        text: `${refusal.own ? 'The spend limit you set' : 'The monthly spend limit of your tier'} is reached. It resets on ${new Date(refusal.until).toLocaleDateString('en-US', { dateStyle: 'medium', timeZone: 'UTC' })}.`,
        page: 'limits'
      };
    case 'rate':
      return {
        text: `Too many ${refusal.what} in a minute (limit ${refusal.perMinute.toLocaleString('en-US')}). Try again in ${refusal.retryAfter} s.`,
        page: 'limits'
      };
    case 'overloaded':
      return refusal.note
        ? { text: refusal.note, page: 'phone' }
        : { text: 'The API is overloaded right now. Try again in a moment.', page: 'status' };
    case 'blocked':
      return { text: 'The model declined to answer this.' };
    case 'invalid':
      return { text: refusal.message };
    case 'no_model':
    case 'retired':
      return { text: 'This model is not available any more. Choose another one.' };
    default:
      return { text: 'The request was rejected.' };
  }
}

export interface Outcome {
  text: string;
  tokensIn: number;
  tokensOut: number;
  ms: number;
}
export async function run(
  org: DevOrg,
  model: LabModel,
  { system, turns, maxTokens }: Draft,
  onText: (text: string) => void,
  signal: AbortSignal
): Promise<Outcome> {
  const question = {
    system,
    turns: turns.filter(({ content }) => content.trim()),
    maxTokens,
    stops: [],
    tools: [],
    toolChoice: 'none',
    json: null
  };
  const from = clock.now();
  const live = findModel(org.vendor, apiId(model));
  const reply = await generate(check(org, PLAYGROUND, live, question), question, {
    origin: 'app',
    onText,
    signal
  });
  return { text: reply.text, tokensIn: reply.tokensIn, tokensOut: reply.tokensOut, ms: clock.now() - from };
}
export const problemOf = (error: unknown): Refusal =>
  error instanceof ApiProblem ? error.refusal : { kind: 'overloaded' };
export const priceOf = (model: LabModel): string =>
  `${usd(Math.round(model.inputPerMUsd * 100))} in, ${usd(Math.round(model.outputPerMUsd * 100))} out per million tokens`;
