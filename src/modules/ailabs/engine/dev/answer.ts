import { z } from 'zod';
import { brain, BrainError } from '@/brain';
import { oneLine } from '@/brain/quote';
import { clock } from '@/kernel/clock';
import { chaos } from '@/kernel/rng';
import { indexOf } from '../race/capability';
import { labEntry } from '../race/labs';
import { apiId } from '../race/names';
import { allModels, liveModels } from '../race/state';
import { troubleAt } from '../status';
import { book, dev, findKey, isDead, monthStart, nextMonth, spentMicro, tierOf, VENDORS } from './orgs';
import type { Sight } from '@/brain';
import type { SimRequest } from '@/contracts/web';
import type { Id, Ms } from '@/contracts/common';
import type { LabModel } from '@/contracts/race';
import type { ApiKey, DevOrg, Vendor } from './orgs';

/** The same question whichever of the three APIs it came through. */
export interface Question {
  system: string;
  turns: { role: 'user' | 'assistant'; content: string; pictures?: Sight[] }[];
  maxTokens: number;
  stops: string[];
  tools: { name: string; description: string; schema: unknown }[];
  /** 'none', 'auto', 'any', or the name of the one that has to be used. */
  toolChoice: string;
  /** JSON the answer has to be, with its schema when there is one. */
  json: { schema?: unknown } | null;
}
export interface Reply {
  text: string;
  calls: { id: string; name: string; input: Record<string, unknown> }[];
  end: 'end' | 'length' | 'stop' | 'tools';
  stoppedBy?: string;
  tokensIn: number;
  tokensOut: number;
}

/** Why there is no answer, in terms every API has its own words for. */
export type Refusal =
  | { kind: 'no_key' | 'bad_key' | 'no_credit' | 'blocked' }
  /** `note`: what the player can do about it when the world itself has nobody to answer. */
  | { kind: 'overloaded'; note?: string }
  | { kind: 'spend_limit'; own: boolean; until: Ms }
  | { kind: 'rate'; retryAfter: number; perMinute: number; what: 'requests' | 'tokens' }
  | { kind: 'no_model'; model: string }
  | { kind: 'invalid'; message: string }
  | { kind: 'retired'; model: string };
export class ApiProblem extends Error {
  constructor(readonly refusal: Refusal) {
    super(refusal.kind);
  }
}

/** Good enough for a bill: English runs at about four characters a token. */
export const tokens = (text: string): number => Math.max(1, Math.ceil(text.length / 4));
export const tokensOf = ({ system, turns, tools }: Question): number =>
  turns.reduce((sum, turn) => sum + tokens(turn.content) + 4 + (turn.pictures?.length ?? 0) * 1500, 0) +
  (system ? tokens(system) : 0) +
  (tools.length ? tokens(JSON.stringify(tools)) + 200 : 0);

export const modelsOf = (vendor: Vendor): LabModel[] =>
  liveModels().filter((model) => model.labId === VENDORS[vendor].labId);
const plain = (name: string): string =>
  name
    .toLowerCase()
    .replace(/^models\//, '')
    .replace(/-(latest|\d{8})$/, '');
export function findModel(vendor: Vendor, wanted: string): LabModel {
  const key = plain(wanted);
  const own = allModels().filter((model) => model.labId === VENDORS[vendor].labId);
  const model = own.find((entry) => apiId(entry).toLowerCase() === key);
  if (!model) throw new ApiProblem({ kind: 'no_model', model: wanted });
  if (model.retiredAt) throw new ApiProblem({ kind: 'retired', model: wanted });
  return model;
}

/** Requests and tokens of the last minute, per organisation. */
const recent = new Map<Id, { at: Ms; tokens: number }[]>();

export interface Admission {
  org: DevOrg;
  key: ApiKey;
  model: LabModel;
  tokensIn: number;
}
/** Whose key it is. All three look at that first, before they read what is asked for. */
export async function holderOf(vendor: Vendor, secret: string): Promise<{ org: DevOrg; key: ApiKey }> {
  if (!secret) throw new ApiProblem({ kind: 'no_key' });
  const found = await findKey(vendor, secret);
  if (!found || isDead(found.key)) throw new ApiProblem({ kind: 'bad_key' });
  return found;
}

/** Everything that is checked before a model gets to see a request: credit, limits, and whether the service works. */
export function check(org: DevOrg, key: ApiKey, model: LabModel, question: Question): Admission {
  const now = clock.now();
  const tier = tierOf(org);
  // Google answers a few requests a day for free on the small models.
  const free = org.vendor === 'google' && tier.id === 'free' && model.outputPerMUsd < 10;
  if (!free && org.creditMicro <= 0) throw new ApiProblem({ kind: 'no_credit' });
  const spent = spentMicro(org, monthStart(now)) / 10_000;
  if (org.ownLimitCents !== null && spent >= org.ownLimitCents)
    throw new ApiProblem({ kind: 'spend_limit', own: true, until: nextMonth(now) });
  const project = org.projects?.find(({ id }) => id === key.projectId);
  if (project && project.limitCents !== null) {
    const used = spentMicro(org, monthStart(now), { projectId: project.id }) / 10_000;
    if (used >= project.limitCents)
      throw new ApiProblem({ kind: 'spend_limit', own: true, until: nextMonth(now) });
  }
  if (!free && spent >= tier.monthlyCents)
    throw new ApiProblem({ kind: 'spend_limit', own: false, until: nextMonth(now) });
  const tokensIn = tokensOf(question);
  const past = (recent.get(org.id) ?? []).filter(({ at }) => at > now - 60_000);
  const used = past.reduce((sum, entry) => sum + entry.tokens, 0);
  const tooMany = past.length >= tier.requestsPerMinute;
  if (tooMany || used + tokensIn > tier.tokensPerMinute)
    throw new ApiProblem({
      kind: 'rate',
      what: tooMany ? 'requests' : 'tokens',
      perMinute: tooMany ? tier.requestsPerMinute : tier.tokensPerMinute,
      retryAfter: Math.max(1, Math.ceil(((past[0]?.at ?? now) + 60_000 - now) / 1000))
    });
  recent.set(org.id, [...past, { at: now, tokens: tokensIn }]);
  const trouble = troubleAt(model.labId, /API/);
  if (trouble && chaos.chance(trouble.failing)) {
    record({ org, key, model, tokensIn }, 529, 0, 0, 'overloaded');
    throw new ApiProblem({ kind: 'overloaded' });
  }
  if (tokensIn > model.contextLength)
    throw new ApiProblem({
      kind: 'invalid',
      message: `prompt is too long: ${tokensIn} tokens > ${model.contextLength} maximum`
    });
  return { org, key, model, tokensIn };
}

export function record(
  { org, key, model, tokensIn }: Admission,
  status: number,
  tokensOut: number,
  ms: number,
  error?: string
): void {
  const free = org.vendor === 'google' && tierOf(org).id === 'free';
  const ok = status < 400;
  book(org.id, {
    keyId: key.id,
    modelId: model.id,
    status,
    ms,
    error,
    tokensIn: ok ? tokensIn : 0,
    tokensOut: ok ? tokensOut : 0,
    // Dollars per million tokens are millionths of a dollar per token.
    micro: ok && !free ? Math.round(tokensIn * model.inputPerMUsd + tokensOut * model.outputPerMUsd) : 0
  });
}
export const rateHeaders = ({
  org
}: Pick<Admission, 'org'>): { limit: number; remaining: number; resetAt: Ms } => {
  const { requestsPerMinute } = tierOf(dev.get().orgs[org.id]);
  const past = recent.get(org.id) ?? [];
  return {
    limit: requestsPerMinute,
    remaining: Math.max(0, requestsPerMinute - past.length),
    resetAt: (past[0]?.at ?? clock.now()) + 60_000
  };
};

const STAGE = `You answer requests to the API of an AI company inside a simulation of the real world: programs in it call a model, and you write what that model returns. Return only that, as the model would: no remarks about the simulation unless somebody sincerely asks what writes the answers; then it is Claude.
Do exactly what the developer's instructions and the messages ask for, in the format they ask for. Programs read the result, so an extra sentence around a requested format breaks them.`;

function strength(model: LabModel): string {
  const gap = Math.max(...liveModels().map((other) => indexOf(other.capability))) - indexOf(model.capability);
  return gap < 8
    ? 'one of the strongest there are'
    : gap < 22
      ? 'solid, but not deep on hard questions'
      : 'small and simple: short, plain answers';
}
const systemFor = (model: LabModel, system: string): string =>
  `${STAGE}\nThe model is ${oneLine(model.name)} by ${labEntry(model.labId)?.name ?? model.labId}: ${strength(model)}.${system ? `\n\nThe developer's instructions:\n${system}` : ''}`;

const CALLS = z.object({
  text: z.string().describe('what is said to the user; empty when only tools are called'),
  calls: z.array(z.object({ name: z.string(), argumentsJson: z.string().describe('a JSON object') }))
});
const callId = { anthropic: 'toolu_01', openai: 'call_', google: 'call_' } as const;
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz123456789';
export const token = (length: number): string =>
  Array.from({ length }, () => chaos.pick([...LETTERS])).join('');

const laneOf = (origin: SimRequest['origin']): 'live' | 'react' => (origin === 'visitor' ? 'react' : 'live');

/** Lets the model speak. Text arrives through `onText` as it is written, cut at the limits that were asked for. */
export async function generate(
  admission: Admission,
  question: Question,
  {
    origin,
    onText,
    signal
  }: { origin: SimRequest['origin']; onText?: (text: string) => void; signal?: AbortSignal }
): Promise<Reply> {
  const { model, tokensIn, org } = admission;
  const startedAt = clock.now();
  const turns = merge(question.turns);
  const last = turns.at(-1);
  if (!last || last.role !== 'user')
    throw new ApiProblem({
      kind: 'invalid',
      message: 'messages: the last message must have the role "user"'
    });
  const wantsJson = question.json
    ? `\n\nAnswer with one JSON value and nothing else, no code fence.${question.json.schema ? ` It has to match this JSON schema:\n${JSON.stringify(question.json.schema).slice(0, 12_000)}` : ''}`
    : '';
  const mostChars = question.maxTokens * 4;
  const request = {
    task: `ailabs.api.${org.vendor}`,
    lane: laneOf(origin),
    system: '',
    bareSystem: systemFor(model, question.system),
    uninformed: true,
    effort: 'low' as const,
    history: turns.slice(0, -1).map(({ role, content }) => ({ role, content })),
    prompt: `${last.content}${wantsJson}`,
    pictures: last.pictures,
    maxTokens: Math.min(12_000, question.maxTokens + 2500),
    signal
  };
  const done = (text: string, calls: Reply['calls'], end: Reply['end'], stoppedBy?: string): Reply => {
    const tokensOut = (text ? tokens(text) : 0) + (calls.length ? tokens(JSON.stringify(calls)) : 0) || 1;
    record(admission, 200, tokensOut, clock.now() - startedAt);
    return { text, calls, end, stoppedBy, tokensIn, tokensOut };
  };
  try {
    if (question.tools.length && question.toolChoice !== 'none') {
      const names = question.tools.map(({ name }) => name);
      const must =
        question.toolChoice === 'any'
          ? 'You have to call at least one tool.'
          : question.toolChoice === 'auto'
            ? 'Call tools only when they are needed for the answer.'
            : `You have to call ${question.toolChoice}.`;
      const answer = await brain.json({
        ...request,
        schema: CALLS,
        prompt: `${request.prompt}\n\n<tools_of_the_program>\n${JSON.stringify(question.tools).slice(0, 24_000)}\n</tools_of_the_program>\n${must}`
      });
      const calls = answer.calls
        .filter(({ name }) => names.includes(name))
        .map(({ name, argumentsJson }) => ({
          id: `${callId[org.vendor]}${token(22)}`,
          name,
          input: asObject(argumentsJson)
        }));
      const text = answer.text.trim();
      if (text) onText?.(text);
      return done(text, calls, calls.length ? 'tools' : 'end');
    }
    let raw = '';
    let sent = 0;
    const flush = (final: boolean): Pick<Reply, 'end' | 'stoppedBy'> & { text: string } => {
      const text = question.json ? unfenced(raw) : raw;
      const stop = question.stops
        .map((word) => ({ word, at: text.indexOf(word) }))
        .filter(({ at }) => at >= 0)
        .sort((a, b) => a.at - b.at)[0];
      const until = Math.min(stop?.at ?? text.length, mostChars);
      // The end of what has arrived may be the beginning of a stop word.
      const held =
        final || !question.stops.length ? 0 : Math.max(...question.stops.map((word) => word.length)) - 1;
      const ready = question.json && !final ? 0 : Math.max(sent, Math.min(until, text.length - held));
      if (ready > sent) onText?.(text.slice(sent, ready));
      sent = ready;
      return {
        text: text.slice(0, until),
        end: stop && stop.at <= mostChars ? 'stop' : text.length > mostChars ? 'length' : 'end',
        stoppedBy: stop?.word
      };
    };
    const full = await brain.text({
      ...request,
      onDelta: (delta) => {
        raw += delta;
        flush(false);
      }
    });
    raw ||= full;
    const { text, end, stoppedBy } = flush(true);
    return done(text, [], end, stoppedBy);
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
    record(admission, 529, 0, clock.now() - startedAt, error.problem);
    throw new ApiProblem(
      error.problem === 'refused' ? { kind: 'blocked' } : { kind: 'overloaded', note: NOTES[error.problem] }
    );
  }
}

const NOTES: Partial<Record<BrainError['problem'], string>> = {
  no_key: 'Nobody can answer in this world yet: add a Claude API key in Settings.',
  bad_key: 'The Claude API key in Settings was rejected.',
  budget: "Today's Claude budget of this world is used up. Raise it in Settings or wait until tomorrow.",
  no_credit: 'The Anthropic account behind this world is out of credit.'
};

const unfenced = (text: string): string =>
  text.replace(/^\s*```(?:json)?\s*\n?/, '').replace(/\n?```\s*$/, '');
function asObject(json: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(unfenced(json) || '{}');
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : { value };
  } catch {
    return {};
  }
}
/** The brain wants turns that alternate and begin with the user. */
function merge(turns: Question['turns']): Question['turns'] {
  const out: Question['turns'] = [];
  for (const turn of turns) {
    const last = out.at(-1);
    if (last?.role === turn.role) {
      last.content += `\n\n${turn.content}`;
      last.pictures = [...(last.pictures ?? []), ...(turn.pictures ?? [])];
    } else if (out.length || turn.role === 'user') out.push({ ...turn, content: turn.content || '[empty]' });
  }
  return out;
}

/** Turns callbacks into something that can be read piece by piece. */
export function pipe(): { push: (part: string) => void; end: () => void; stream: AsyncIterable<string> } {
  const waiting: string[] = [];
  let over = false;
  let wake: (() => void) | undefined;
  return {
    push: (part) => {
      waiting.push(part);
      wake?.();
    },
    end: () => {
      over = true;
      wake?.();
    },
    stream: {
      async *[Symbol.asyncIterator]() {
        for (;;) {
          while (waiting.length) yield waiting.shift() as string;
          if (over) return;
          await new Promise<void>((resolve) => (wake = resolve));
        }
      }
    }
  };
}

export const bearer = ({ headers }: SimRequest): string =>
  /^Bearer\s+(\S+)/i.exec(header(headers, 'authorization') ?? '')?.[1] ?? '';
export const header = (headers: Record<string, string>, name: string): string | undefined =>
  Object.entries(headers).find(([key]) => key.toLowerCase() === name)?.[1];
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
/** 'data:image/png;base64,…' as the brain takes pictures. */
export function sightOf(url: string, label: string): Sight | null {
  const [, mediaType, data] = /^data:(image\/(?:png|jpeg|webp|gif));base64,(.+)$/.exec(url) ?? [];
  return data ? { label, mediaType: mediaType as Sight['mediaType'], data } : null;
}
