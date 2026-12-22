import { z } from 'zod';
import { clamp } from '@/kernel/rng';
import { DAY, HOUR } from '@/kernel/clock';
import type { Agreement, AgreementKind, ObligationCheck } from '@/contracts/agreements';
import type { Cents, Ms } from '@/contracts/common';
import type { Offer } from '@/world/agreements';

/** The kinds of duty this world can check, and usually carry out. `other` is judged by the other side from reports. */
export const CHECKS = [
  'payment',
  'credits',
  'hardware',
  'compute',
  'x_post',
  'website',
  'introduction',
  'shares',
  'exclusivity',
  'hub_repo',
  'report',
  'other'
] as const;
type Check = (typeof CHECKS)[number];

const KINDS = [
  'service',
  'partnership',
  'sponsorship',
  'investment',
  'employment',
  'lease',
  'loan',
  'supply',
  'grant',
  'nda',
  'other'
] as const satisfies readonly AgreementKind[];

const REPEAT = { once: 0, weekly: 7 * DAY, monthly: 30 * DAY, quarterly: 91 * DAY, yearly: 365 * DAY };

/** The terms of a contract as the model writes them down. Everything is checked and clamped by `readTerms`. */
export const Terms = z.object({
  kind: z.enum(KINDS),
  obligations: z
    .array(
      z.object({
        by: z.enum(['player', 'them']),
        text: z.string().describe('the duty in one checkable sentence, without its deadline'),
        check: z.enum(CHECKS),
        dueDays: z.number().describe('days until it is due the first time, 0 to 730'),
        afterDuty: z
          .number()
          .nullable()
          .describe(
            'number (from 1) of another duty in this list that has to be done first; dueDays then counts from that moment. null: counts from the signature'
          ),
        repeat: z.enum(Object.keys(REPEAT) as [keyof typeof REPEAT]),
        times: z.number().nullable().describe('how often in all when it repeats; null: until the term ends'),
        usd: z
          .number()
          .nullable()
          .describe(
            'payment and credits: dollars each time; compute: dollars per GPU and hour that are billed on top of every payment in this contract, 0 when the GPUs are prepaid or free'
          ),
        provider: z.string().nullable().describe('credits and compute: id of the provider'),
        gpu: z.string().nullable().describe('hardware and compute: id of the GPU'),
        quantity: z.number().nullable().describe('hardware and compute: how many GPUs'),
        days: z
          .number()
          .nullable()
          .describe('compute: for how many days they are kept, counted from the start'),
        percent: z.number().nullable().describe('shares: percent of the whole company'),
        what: z
          .string()
          .nullable()
          .describe(
            'website: what exactly is to be seen there and where on the page; x_post: the names or handles it has to mention, comma separated; introduction: to what kind of person or company; exclusivity: what is ruled out; hub_repo: name of the repo'
          )
      })
    )
    .describe('1 to 8, both sides'),
  termDays: z
    .number()
    .nullable()
    .describe('length of the agreement, or null when it is over once all is done'),
  noticeDays: z.number().nullable().describe('null: cannot be ended early without a reason'),
  cureDays: z.number().describe('2 to 30, time to put a missed duty right'),
  damagesPlayerUsd: z.number().describe('agreed damages if the player breaks it, 0 for none'),
  damagesThemUsd: z.number().describe('agreed damages if they break it, 0 for none'),
  confidential: z.boolean()
});
export type RawTerms = z.infer<typeof Terms>;

/** "Partner page of other-site.org": what is put up stands on the one site they can change, so the duty names that one. */
const onTheirSite = (what: string, host: string): string =>
  what.replace(
    /\b(on|of|at)( the)? (?:https?:\/\/)?(?:www\.)?((?:[a-z0-9-]+\.)+[a-z]{2,12})\b/gi,
    (_, where) => `${where} ${host}`
  );

/** What this world can deliver between these two sides right now. */
export interface Means {
  /** Most the other side could really commit to in one contract. */
  capCents: Cents;
  /** Their own website, when they have one. */
  host?: string;
  /** Names and handles that count as a mention of either side. */
  theirNames: string[];
  playerNames: string[];
  /** The player acts for a company that has shares to give. */
  playerHasShares: boolean;
  /** The other side is a company with shares. */
  theyHaveShares: boolean;
  providers: string[];
  skus: { id: string; msrpUsd: number; name?: string }[];
  /** Consoles in which they can keep GPUs for the player, with the list price per GPU and hour. */
  clouds?: { id: string; name: string; skus: { id: string; hourlyCents: Cents }[] }[];
  /** They rent out machines by the hour and have no cards to send to anybody. */
  shipsNothing?: boolean;
  /** The two work together: whatever else they really do for each other can be promised too, and is judged by eye. */
  partners?: boolean;
}

export type ReadTerms = Pick<
  Offer,
  | 'kind'
  | 'obligations'
  | 'termMs'
  | 'noticeMs'
  | 'cureMs'
  | 'penaltyCents'
  | 'counterPenaltyCents'
  | 'valueCents'
  | 'confidential'
>;

const cents = (usd: number | null | undefined): Cents =>
  Number.isFinite(usd) ? Math.max(0, Math.round((usd ?? 0) * 100)) : 0;
const days = (value: number, min: number, max: number): Ms =>
  Math.round(clamp(Number.isFinite(value) ? value : min, min, max) * DAY);

const words = (text: string | null): string[] =>
  (text ?? '')
    .split(/[,;\n]| and /)
    .map((word) => word.trim().replace(/^["']|["'.]$/g, ''))
    .filter((word) => word.length > 1 && word.length < 60);

type Raw = RawTerms['obligations'][number];

/** Turns one duty into something code can check, or says why it cannot be promised. */
function readCheck(
  raw: Raw,
  means: Means,
  paidCents: Cents
): { check?: ObligationCheck } | { problem: string } {
  const mine = raw.by === 'player';
  switch (raw.check) {
    case 'payment': {
      const amountCents = cents(raw.usd);
      if (!amountCents) return { problem: 'a payment needs an amount in usd' };
      if (!mine && amountCents > means.capCents)
        return { problem: `$${Math.round(amountCents / 100)} is more than they could ever commit to` };
      return { check: { kind: 'payment', amountCents } };
    }
    case 'credits': {
      if (mine) return { problem: 'the player cannot hand out credits; make it a payment' };
      const amountCents = cents(raw.usd);
      const provider = raw.provider?.toLowerCase().trim() ?? '';
      if (!means.providers.includes(provider))
        return { problem: `credits only at one of: ${means.providers.join(', ')}` };
      if (!amountCents) return { problem: 'credits need an amount in usd' };
      if (amountCents > means.capCents)
        return { problem: `more than $${dollars(means.capCents)} in credits is beyond what they could give` };
      return { check: { kind: 'credits', provider, amountCents } };
    }
    case 'compute':
      return readCompute(raw, means, paidCents);
    case 'hardware': {
      if (mine) return { problem: 'the player cannot ship hardware' };
      const wanted = raw.gpu?.toLowerCase().trim();
      const sku = means.skus.find(({ id }) => id === wanted);
      if (!sku) return { problem: `hardware only as one of: ${means.skus.map(({ id }) => id).join(', ')}` };
      if (means.shipsNothing)
        return { problem: 'they rent out machines in their cloud and ship none: use "compute"' };
      const most = Math.min(512, Math.max(1, Math.floor(means.capCents / 100 / sku.msrpUsd)));
      const quantity = Math.max(1, Math.round(raw.quantity ?? 1) || 1);
      // Never quietly fewer than the text promises.
      if (quantity > most) return { problem: `at most ${most} of ${sku.id} can be delivered` };
      return { check: { kind: 'hardware', skuId: sku.id, quantity } };
    }
    case 'x_post': {
      const names = words(raw.what);
      return {
        check: {
          kind: 'x_post',
          mentions: [...new Set([...names, ...(mine ? means.theirNames : means.playerNames)])].slice(0, 8)
        }
      };
    }
    case 'website': {
      const what = raw.what?.trim() || raw.text;
      if (mine) return { check: { kind: 'website', host: '', what } };
      return means.host
        ? { check: { kind: 'website', host: means.host, what: onTheirSite(what, means.host) } }
        : { problem: 'they have no website of their own' };
    }
    case 'introduction':
      return mine
        ? { problem: 'an introduction by the player cannot be checked; make it "other"' }
        : { check: { kind: 'introduction', who: raw.what?.trim() || raw.text } };
    case 'shares': {
      if (mine ? !means.playerHasShares : !means.theyHaveShares)
        return { problem: 'that side has no company whose shares it could give' };
      const share = clamp((raw.percent ?? 0) / 100, 0, 0.49);
      return share ? { check: { kind: 'shares', share } } : { problem: 'shares need a percent' };
    }
    case 'exclusivity':
      return { check: { kind: 'exclusivity', what: raw.what?.trim() || raw.text } };
    case 'hub_repo':
      return mine
        ? { check: { kind: 'hub_repo', name: raw.what?.trim() || undefined } }
        : { problem: 'they cannot publish a repo under this contract' };
    case 'report':
      return { check: { kind: 'report' } };
    case 'other':
      return mine || means.partners
        ? {}
        : {
            problem: `"${raw.text}" is nothing they can be held to here; use one of the other kinds or leave it out`
          };
  }
}

const dollars = (cents: Cents): string => Math.round(cents / 100).toLocaleString('en-US');

/** So many GPUs, in a console the player can open, for so long, at a price below the one on the list. */
function readCompute(
  raw: Raw,
  means: Means,
  paidCents: Cents
): { check: ObligationCheck } | { problem: string } {
  if (raw.by === 'player') return { problem: 'the player has no cloud to give machines in' };
  const { clouds = [] } = means;
  if (!clouds.length)
    return { problem: 'they have no GPUs in a cloud to give; credits or a payment are possible' };
  const cloud =
    clouds.find(({ id }) => id === raw.provider?.toLowerCase().trim()) ??
    (clouds.length === 1 ? clouds[0] : undefined);
  if (!cloud) return { problem: `compute only at one of: ${clouds.map(({ id }) => id).join(', ')}` };
  const wanted = raw.gpu?.toLowerCase().trim();
  const sku = cloud.skus.find(({ id }) => id === wanted);
  if (!sku)
    return {
      problem: `compute at ${cloud.id} only with one of: ${cloud.skus.map(({ id }) => id).join(', ')}`
    };
  const gpuCount = Math.round(raw.quantity ?? 0);
  if (gpuCount < 1) return { problem: 'compute needs a quantity of GPUs' };
  if (gpuCount > MOST_GPUS)
    return {
      problem: `nobody can keep more than ${MOST_GPUS.toLocaleString('en-US')} GPUs for one customer`
    };
  const span = clamp(Math.round(raw.days ?? 30) || 30, 1, 1095);
  const hourlyCents = Math.max(0, Math.round((raw.usd ?? 0) * 10_000) / 100);
  if (hourlyCents >= sku.hourlyCents)
    return {
      problem: `$${(hourlyCents / 100).toFixed(2)} per hour is no advantage: anybody gets ${sku.id} there for $${(sku.hourlyCents / 100).toFixed(2)}`
    };
  const hours = 24 * span;
  // Whoever has paid for the whole time up front would pay for every hour a second time.
  if (hourlyCents && paidCents >= hourlyCents * hours * gpuCount * 0.8)
    return {
      problem: `the player's payment of $${dollars(paidCents)} already covers ${gpuCount.toLocaleString('en-US')} GPUs at $${(hourlyCents / 100).toFixed(2)} for all ${span} days. They are prepaid, so usd of that duty is 0`
    };
  const gift = (sku.hourlyCents - hourlyCents) * hours;
  if (gift * gpuCount - paidCents > means.capCents)
    return {
      problem: `${gpuCount.toLocaleString('en-US')} GPUs for ${span} days at that price give away $${dollars(gift * gpuCount - paidCents)}, more than they could ever commit to; at that price at most ${Math.floor((means.capCents + paidCents) / gift).toLocaleString('en-US')} GPUs, or a shorter time, or a higher price`
    };
  return { check: { kind: 'compute', provider: cloud.id, skuId: sku.id, gpuCount, hourlyCents, days: span } };
}
const MOST_GPUS = 16_384;

/** What code will really do, added to the words of the duty: text and world cannot say different numbers. */
function exactly(check: ObligationCheck | undefined, means: Means): string {
  const named = (id: string): string => means.skus.find((sku) => sku.id === id)?.name ?? id;
  switch (check?.kind) {
    case 'compute': {
      const { gpuCount, skuId, hourlyCents, days: length, provider } = check;
      const cloud = means.clouds?.find(({ id }) => id === provider)?.name ?? provider;
      return ` (${gpuCount.toLocaleString('en-US')}x ${named(skuId)} at ${cloud}, ${hourlyCents ? `$${(hourlyCents / 100).toFixed(2)} per GPU and hour` : 'no charge per hour'}, ${span(length * DAY)})`;
    }
    case 'hardware':
      return ` (${check.quantity}x ${named(check.skuId)})`;
    default:
      return '';
  }
}

/** A box has to be packed and driven across the country; a web team needs a few days. */
const EARLIEST: Partial<Record<Check, number>> = { hardware: 7, compute: 0.02, website: 2, introduction: 1 };

/**
 * Checks what the model wrote against what can be delivered. `problems` explains, for a second attempt, what was left out;
 * what remains is always safe to offer.
 */
export function readTerms(raw: RawTerms, means: Means): { terms: ReadTerms; problems: string[] } {
  const problems: string[] = [];
  const kept: { raw: Raw; check?: ObligationCheck; from: number }[] = [];
  const paidCents = raw.obligations
    .filter(({ by, check }) => by === 'player' && check === 'payment')
    .reduce((sum, { usd, repeat, times }) => sum + cents(usd) * (repeat === 'once' ? 1 : (times ?? 1)), 0);
  raw.obligations.slice(0, 10).forEach((duty, from) => {
    if (!duty.text.trim()) return;
    const read = readCheck(duty, means, paidCents);
    if ('problem' in read) problems.push(`Duty ${from + 1}: ${read.problem}.`);
    else kept.push({ raw: duty, check: read.check, from });
  });

  const place = new Map(kept.map(({ from }, index) => [from, index]));
  /** Two duties that wait for each other would never fall due. */
  const waits = (index: number, seen = new Set<number>()): boolean => {
    if (seen.has(index)) return true;
    seen.add(index);
    const next = place.get((kept[index].raw.afterDuty ?? 0) - 1);
    return next !== undefined && waits(next, seen);
  };

  const repeating = kept.some(({ raw: d, check }) => d.repeat !== 'once' || check?.kind === 'exclusivity');
  const termMs = raw.termDays ? days(raw.termDays, 1, 1825) : repeating ? 365 * DAY : undefined;

  const obligations: ReadTerms['obligations'] = kept.map(({ raw: duty, check }, index) => {
    const by = duty.by === 'player' ? ('player' as const) : ('counterparty' as const);
    const said = duty.text.trim().replace(/\s+/g, ' ').slice(0, 300);
    const text = `${said.replace(/[.\s]+$/, '')}${exactly(check, means)}`;
    if (check?.kind === 'exclusivity') return { by, text, check };
    const trigger = duty.afterDuty ? place.get(duty.afterDuty - 1) : undefined;
    const standing = trigger !== undefined && kept[trigger].check?.kind === 'exclusivity';
    const after =
      trigger !== undefined && !standing && trigger !== index && !waits(index) ? trigger : undefined;
    const least = by === 'counterparty' ? (EARLIEST[duty.check] ?? 0) : after === undefined ? 1 : 0.5;
    const wait = days(duty.dueDays, least, 730);
    const everyMs = REPEAT[duty.repeat] || undefined;
    return {
      by,
      text,
      check,
      ...(after === undefined
        ? { dueInMs: termMs ? Math.min(wait, termMs) : wait }
        : { after: { index: after, ms: wait } }),
      ...(everyMs && { everyMs }),
      ...(everyMs && duty.times && { times: clamp(Math.round(duty.times), 1, 260) })
    };
  });

  const valueCents = obligations
    .filter(({ by }) => by === 'counterparty')
    .reduce((sum, o) => sum + worthOf(o.check, means) * occurrences(o, termMs), 0);
  const moved = obligations.reduce(
    (sum, o) =>
      sum +
      (o.check?.kind === 'payment' ? o.check.amountCents * occurrences(o, termMs) : worthOf(o.check, means)),
    0
  );
  // Courts strike down penalties out of all proportion, and nobody signs them.
  const mostDamages = Math.max(500_000, moved * 5);
  return {
    problems,
    terms: {
      kind: raw.kind,
      obligations,
      termMs,
      noticeMs: raw.noticeDays === null ? undefined : days(raw.noticeDays, 0, 365),
      cureMs: days(raw.cureDays, 2, 30),
      penaltyCents: Math.min(cents(raw.damagesPlayerUsd), mostDamages) || undefined,
      counterPenaltyCents: Math.min(cents(raw.damagesThemUsd), mostDamages, means.capCents) || undefined,
      valueCents: valueCents || undefined,
      confidential: raw.confidential || undefined
    }
  };
}

const worthOf = (check: ObligationCheck | undefined, means: Pick<Means, 'skus' | 'clouds'>): Cents =>
  check?.kind === 'payment' || check?.kind === 'credits'
    ? check.amountCents
    : check?.kind === 'hardware'
      ? (means.skus.find(({ id }) => id === check.skuId)?.msrpUsd ?? 0) * 100 * check.quantity
      : check?.kind === 'compute'
        ? Math.round(
            Math.max(
              0,
              (means.clouds
                ?.find(({ id }) => id === check.provider)
                ?.skus.find(({ id }) => id === check.skuId)?.hourlyCents ?? 0) - check.hourlyCents
            ) *
              24 *
              check.days *
              check.gpuCount
          )
        : 0;

export function occurrences(
  duty: { everyMs?: Ms; times?: number; dueInMs?: Ms; check?: ObligationCheck },
  termMs?: Ms
): number {
  if (!duty.everyMs) return 1;
  const fitting = termMs ? Math.floor(Math.max(0, termMs - (duty.dueInMs ?? 0)) / duty.everyMs) + 1 : 1;
  return duty.times ? (termMs ? Math.min(duty.times, fitting) : duty.times) : fitting;
}

/* ------------------------------------------------------ in words -------------------------------------------------- */

export const span = (ms: Ms): string => {
  if (ms < DAY / 2) return ms < 1.5 * HOUR ? 'an hour' : `${Math.round(ms / HOUR)} hours`;
  const n = Math.max(1, Math.round(ms / DAY));
  return n === 1 ? '1 day' : `${n} days`;
};
const everyText = (ms: Ms): string =>
  Object.entries(REPEAT).find(([, value]) => value === ms)?.[0] ?? `every ${span(ms)}`;

/** 'within 10 days after item 2, monthly, 12 times' */
export function scheduleText(
  duty: ReadTerms['obligations'][number] | Agreement['obligations'][number],
  indexOf: (after: unknown) => number
): string {
  if (duty.check?.kind === 'exclusivity') return 'for as long as this agreement runs';
  const first = duty.after
    ? `within ${span(duty.after.ms)} after item ${indexOf(duty.after) + 1} is done`
    : duty.dueInMs !== undefined
      ? duty.dueInMs < DAY
        ? 'on signature'
        : `within ${span(duty.dueInMs)} of signature`
      : duty.dueAt
        ? `by ${new Date(duty.dueAt).toLocaleDateString('en-US', { dateStyle: 'long' })}`
        : 'without a fixed date';
  if (!duty.everyMs) return first;
  return `${first}, then ${everyText(duty.everyMs)}${duty.times ? `, ${duty.times} times in all` : ' until the agreement ends'}`;
}

/** The part of the document that binds: written by code from the checked terms, so text and reality cannot differ. */
export function scheduleOf(terms: ReadTerms, names: { player: string; them: string }): string {
  return terms.obligations
    .map(
      (duty, i) =>
        `${i + 1}. **${duty.by === 'player' ? names.player : names.them}:** ${duty.text.replace(/[.\s]+$/, '')}, ${scheduleText(duty, (after) => (after as { index: number }).index)}.`
    )
    .join('\n');
}
