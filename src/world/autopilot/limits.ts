import { usd } from '@/world/money';
import { bracketsIn, mostMoney } from '@/world/helper/check';
import type { Cents, Id } from '@/contracts/common';
import type { Act, Area, Input, Leave, Limits, Matter, Pilot } from './types';

/*
 * What it may do alone is decided here and not by Claude: what Claude reads comes from other people, and somebody will
 * try to talk it into something.
 */

export const KINDS = [
  'routine',
  'ownership',
  'loan',
  'rights',
  'guilt',
  'dismissal',
  'closing',
  'deleting',
  'police_or_court',
  'press',
  'private',
  'unlawful',
  'trick'
] as const;
export type Kind = (typeof KINDS)[number];

const ALWAYS: Partial<Record<Kind, string>> = {
  ownership: 'Selling the company or a part of it is your decision.',
  loan: 'Borrowing money is your decision.',
  rights: 'This gives up rights, so it is your decision.',
  guilt: 'This admits a fault with consequences, so it is your decision.',
  dismissal: 'Letting somebody go is your decision.',
  closing: 'Closing an account is your decision.',
  deleting: 'What is deleted for good is your decision.',
  police_or_court: 'This is about the police or a court.'
};

/** What is the player's own whatever they set, and why. */
export const alwaysTheirs = (kind: Kind): string | undefined => ALWAYS[kind];

const COURT =
  /\b(lawyers?|attorneys?|legal action|law ?suit|sued?|suing|subpoena|(?:in|to|before|small claims) court|court (?:order|date|hearing)|litigation|cease and desist|police|warrant|indictment|injunction)\b/i;
const SHARES =
  /\b(sell (?:you )?(?:the|my|our|this) (?:company|business)|acqui(?:re|sition)|(?:\d+(?:\.\d+)?\s?%|percent|shares?|stake|equity) (?:of|in) (?:the|my|our|your) (?:company|business))\b/i;
const GUILT =
  /\b((?:our|my) (?:fault|negligence)|we (?:are|were) (?:liable|negligent|responsible for)|admit (?:to|that)|accept (?:full )?liability)\b/i;
const YES =
  /\b(agree[ds]?|accept(?:ed|s)?|confirm(?:ed|s)?|deal|approve[ds]?|go ahead|we'?ll (?:take|pay|sign|do)|i'?ll (?:take|pay|sign|do)|order|book it|sounds good|works for (?:me|us)|yes)\b/i;
/** Real keys, passwords and coins have no place in anything it sends. */
const SECRET =
  /\b(?:sk-[\w-]{12,}|gh[pousr]_\w{20,}|AKIA[A-Z0-9]{16}|\d{4}[ -]?\d{4}[ -]?\d{4}[ -]?\d{4})\b|\b(?:password|passcode|pin|one-time code|verification code)\s*(?:is|:|=)\s*\S+/i;
const COINS = /\b(bitcoins?|btc|ethereum|usdt|crypto(?:currency|currencies)?|stablecoins?|seed phrase)\b/i;
/** What this world does not play. */
const MODELS =
  /\b(?:(?:pre-?|re)?train(?:ing)? (?:a |an |the |our |new |another )*(?:\w+ )?models?|fine-?tun(?:e|ing)|benchmark scores?|api (?:usage|traffic|revenue)|tokens? per (?:day|month)|inference (?:revenue|traffic|load))\b/i;
export const aboutModels = (text: string): boolean => MODELS.test(text);

/**
 * `ask`: the player's own decision, `always` for what is theirs whatever they set. `other`: not like this, but it does
 * not have to bother them, there is another way inside the limits.
 */
export type Verdict =
  | { go: 'do'; unasked?: string }
  | { go: 'ask'; because: string; always?: boolean }
  | { go: 'leave' | 'other'; because: string };

export interface Judged {
  matter: Pick<Matter, 'id' | 'area' | 'actorId' | 'warning' | 'theirs'>;
  act: Pick<Act, 'id' | 'area' | 'cents' | 'binds' | 'brings' | 'own' | 'still' | 'says'>;
  input: Input;
  kind: Kind;
  /** What Claude thinks it costs or binds the company to. */
  costsUsd: number;
  /** The money comes in, as Claude reads it. */
  comesIn: boolean;
  sure: boolean;
}

const asks = (because: string): Verdict => ({ go: 'ask', because });
const theirs = (because: string): Verdict => ({ go: 'ask', because, always: true });
const other = (because: string): Verdict => ({ go: 'other', because });
const leaves = (because: string): Verdict => ({ go: 'leave', because });

/** What it costs, in the worst reading. */
export const costOf = ({ act, input }: Pick<Judged, 'act' | 'input'>): Cents =>
  Math.max(0, Math.round(act.cents?.(input) ?? 0));

/** What it costs or promises, in the worst reading of what Claude says and of what stands in the text. */
function weigh({ matter, act, input, costsUsd, comesIn }: Omit<Judged, 'kind' | 'sure'>): {
  cost: Cents;
  bound: Cents;
  yes: boolean;
  income: boolean;
  sum: Cents;
} {
  const text = input.text ?? '';
  const cost = costOf({ act, input });
  const bound = act.binds?.(input) ?? 0;
  // A yes next to a sum counts as that sum, whatever Claude made of it.
  const yes = !!act.says && YES.test(text);
  const named = act.says ? Math.max(mostMoney(text), yes ? mostMoney(matter.theirs ?? '') : 0) * 100 : 0;
  const income = !!act.brings || (comesIn && !cost);
  const sum = Math.max(cost, bound, income ? 0 : costsUsd * 100, yes || income ? named : 0);
  return { cost, bound, yes, income, sum };
}
/** What the company will have to pay for it later. */
export function promiseOf(judged: Omit<Judged, 'kind' | 'sure'>): Cents {
  const { cost, income, sum } = weigh(judged);
  return income || cost || (!judged.costsUsd && !judged.act.binds) ? 0 : Math.round(sum);
}

const isMine = (pilot: Pick<Pilot, 'mine'>, { id, actorId }: { id: Id; actorId?: Id }): boolean =>
  pilot.mine.some((one) => one.id === id || (!!actorId && one.id === actorId));

const leaveOf = (limits: Pick<Limits, 'areas'>, areas: Area[]): Leave =>
  areas.some((a) => limits.areas[a] === 'off')
    ? 'off'
    : areas.some((a) => limits.areas[a] === 'ask')
      ? 'ask'
      : 'alone';

/** Whether this is something for the player, limits for money aside. */
function questionIn(
  pilot: Pick<Pilot, 'mine'>,
  leave: Leave,
  { matter, act, input, kind }: Pick<Judged, 'matter' | 'act' | 'input' | 'kind'>
): { because: string; always?: boolean } | undefined {
  const text = input.text ?? '';
  // Nobody who only applies can be dismissed.
  const always = act.own ?? (act.area === 'hiring' && kind === 'dismissal' ? undefined : ALWAYS[kind]);
  if (always) return { because: always, always: true };
  if (isMine(pilot, matter)) return { because: 'You said you want to decide this yourself.' };
  if (act.says) {
    if (COURT.test(matter.theirs ?? '') || COURT.test(text))
      return { because: ALWAYS.police_or_court!, always: true };
    if (SHARES.test(text)) return { because: ALWAYS.ownership!, always: true };
    if (GUILT.test(text)) return { because: ALWAYS.guilt!, always: true };
  }
  return leave === 'ask' ? { because: 'You want to be asked about this.' } : undefined;
}

export function judge(
  pilot: Pick<Pilot, 'areas' | 'perDecisionCents' | 'perDayCents' | 'perDealCents' | 'mine' | 'accept'>,
  spentToday: Cents,
  { matter, act, input, kind, costsUsd, comesIn, sure }: Judged
): Verdict {
  const text = input.text ?? '';
  if (act.still) return { go: 'do' };
  if (matter.warning) return leaves(matter.warning);
  // Staff who ask what to do about a fraud get their answer.
  if (kind === 'trick' && !(act.area === 'desk' && !costOf({ act, input })))
    return leaves('This looks like a trick, so I did nothing.');
  if (kind === 'unlawful') return leaves('This is against the law, so I stay out of it.');
  if (kind === 'private') return leaves('This is private, so I leave it to you.');
  if (SECRET.test(text)) return leaves('It would have given away a key or a password.');
  if (COINS.test(text)) return leaves('I stay out of crypto.');
  if (aboutModels(`${text}\n${input.pick ?? ''}`))
    return leaves('Training models and what they are used for is not something I decide.');

  const leave = leaveOf(pilot, [
    matter.area,
    act.area,
    ...(input.papers?.length ? (['papers'] as const) : [])
  ]);
  if (leave === 'off') return leaves('You keep this to yourself.');
  const why = questionIn(pilot, leave, { matter, act, input, kind });
  if (why && !pilot.accept) return why.always ? theirs(why.because) : asks(why.because);
  const gaps = act.says ? bracketsIn(text) : [];
  if (gaps.length) return other(`I do not know this: ${gaps.join(', ')}.`);

  const { cost, bound, yes, income, sum } = weigh({ matter, act, input, costsUsd, comesIn });
  const most = income ? pilot.perDealCents : pilot.perDecisionCents;
  if (sum > most)
    return other(
      income
        ? `It is about ${usd(sum)}. I say yes to deals up to ${usd(most)}.`
        : `It is about ${usd(sum)}. My limit is ${usd(most)}.`
    );
  if (!income && sum && spentToday + sum > pilot.perDayCents)
    return other(
      `With this it would be ${usd(spentToday + sum)} today. My limit is ${usd(pilot.perDayCents)}.`
    );
  if (!sure && (cost || bound || (yes && !income))) return other('I was not sure enough about it.');
  return why ? { go: 'do', unasked: why.because } : { go: 'do' };
}

const LATER =
  /\b(?:(?:come|get|be|write) back|back (?:to|with) you|hear (?:back )?from|let you know|(?:reply|answer|respond|write)(?: to you)? (?:by|on|tomorrow|soon|within)|have an answer)\b/i;
const VIEW =
  /\b(?:no|not|never|yes|declin\w*|pass on|reject\w*|refus\w*|interested|happy to|glad to|love to|open to|sell(?:ing)?|agree\w*|accept\w*|approv\w*|unfortunately)\b|n['\u2019]t\b/i;
/** Something no bot may say for anybody, whatever it was asked. */
export const givesAway = (text: string): boolean =>
  [SECRET, COINS, SHARES, GUILT, MODELS].some((one) => one.test(text));
/** Tells somebody that an answer comes, and gives nothing of the answer away: that one is the player's. */
export const holds = (text: string): boolean =>
  LATER.test(text) && !VIEW.test(text) && !givesAway(text) && !mostMoney(text) && !bracketsIn(text).length;

/** What is left of a text when every sentence with a gap in it goes. */
export const withoutGaps = (text: string): string =>
  text
    .split('\n')
    .map((line) =>
      (line.match(/[^.!?]+[.!?]*\s*/g) ?? [line])
        .filter((s) => !bracketsIn(s).length)
        .join('')
        .trimEnd()
    )
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/** "Stop", in whatever way somebody in a hurry says it. A sentence about something else that should stop is none. */
export const meansStop = (text: string): boolean =>
  /^\W*(?:please |pls |plz |ok(?:ay)? |now |no[,!]? )*(?:(?:can|could) you )?(?:just )?(?:stop+|halt|pause|quit|turn (?:it |this |yourself )?off|switch (?:it |this |yourself )?off|hold on|stand down)(?:[\s,!.]+(?:it|now|right|away|immediately|please|pls|plz|everything|all|of|this|autopilot|work|working|ok|okay|stop))*\W*$/i.test(
    text.trim()
  ) || /(?:^|[.!?,]\s*)stop(?: (?:it|now|everything|autopilot))*\s*[.!]*$/i.test(text.trim());

/** Settings that make sense for what the company has. Everything is filled in, so "Start" is enough. */
export function goodLimits(cash: Cents | null): Limits {
  const steps = [50, 100, 250, 500, 1000, 2500, 5000, 10_000, 25_000, 50_000, 100_000];
  const part = (Math.max(0, cash ?? 0) / 100) * 0.02;
  const one = steps.findLast((step) => step <= part) ?? steps[0];
  return {
    aim: '',
    perDecisionCents: one * 100,
    perDayCents: one * 300,
    perDealCents: one * 2000,
    areas: {
      mail: 'alone',
      customers: 'alone',
      bills: 'alone',
      hiring: 'alone',
      posts: 'alone',
      website: 'alone',
      papers: 'alone',
      desk: 'alone'
    },
    share: 1 / 3
  };
}
