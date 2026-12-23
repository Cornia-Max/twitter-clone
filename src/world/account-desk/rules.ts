import { clock, DAY } from '@/kernel/clock';
import { clamp } from '@/kernel/rng';
import { currentCompany } from '../company';
import { hurried } from '../pace';
import { playerName } from '../player';
import { fileOf, isApproved, isDecided } from './files';
import { machinesOf } from './machines';
import { asksForFunds, fundsOnFile } from './proof';
import { usd } from '../money';
import type { CustomerFile, CustomerInvoice, Requirement } from '@/contracts/account-desk';
import type { Actor } from '@/contracts/actors';
import type { Decision, Matter } from './work';

/* What a decision may not do, whoever made it: say one thing and do another. */

export const REOPENS = new Set<Decision['status']>(['open', 'review', 'declined']);
/** Files in a mail. */
const SENT = /\[Attachment/;

type Asked = Decision['ask'][number];
type Point = Requirement | Asked;

/** The record a decision is about: for a new matter one with an empty list. */
export const baseOf = (decision: Decision, file: CustomerFile | undefined): CustomerFile | undefined =>
  file && decision.newMatter && isDecided(file)
    ? { ...file, requirements: [], listedAt: undefined, status: 'open' }
    : file;

/** The lines of a new matter were numbered after those of the old one; from here on they begin with one. */
export function renumbered(decision: Decision, file: CustomerFile | undefined): Decision {
  const offset = baseOf(decision, file) === file ? 0 : (file?.requirements.length ?? 0);
  return offset
    ? {
        ...decision,
        checks: decision.checks.flatMap((one) => (one.n > offset ? [{ ...one, n: one.n - offset }] : []))
      }
    : decision;
}

/** What was asked for before and what is asked for now, in the order of the numbers in `checks`. */
export const listOf = (decision: Decision, file: CustomerFile | undefined): Point[] => [
  ...(file?.requirements ?? []),
  ...(file?.listedAt ? [] : decision.ask)
];
const stateOf = (one: Point): Requirement['state'] => ('state' in one ? one.state : 'missing');

/** Every point with where it stands after this decision. Money only counts when it is there. */
const after = (
  decision: Decision,
  file: CustomerFile | undefined
): { one: Point; n: number; state: Requirement['state']; checked?: Decision['checks'][number] }[] =>
  listOf(decision, file).map((one, i) => {
    const checked = decision.checks.find(({ n }) => Math.round(n) === i + 1);
    const known = stateOf(one);
    // 'Missing' says that nothing new came. It takes nothing back.
    const state = !checked || checked.state === 'missing' || one.kind === 'money' ? known : checked.state;
    return { one, n: i + 1, state, checked };
  });
const isMoney = ({ kind }: Point): boolean => kind === 'money';

export function standing(
  decision: Decision,
  file: CustomerFile | undefined
): { here: string[]; wrong: string[]; open: string[] } {
  const all = after(decision, file);
  return {
    here: all.filter(({ state }) => ['received', 'accepted'].includes(state)).map(({ one }) => one.text),
    wrong: all
      .filter(({ state }) => state === 'rejected')
      .map(({ one, checked }) => `${one.text}${checked?.why ? ` (${checked.why})` : ''}`),
    open: all.filter(({ state }) => state === 'missing').map(({ one }) => one.text)
  };
}

/** The order form of the seller, asked of a customer who was never sent one. */
const OWN_FORM =
  /\b(signed?|signature|countersigned|completed?|executed)\b.{0,40}\b(order form|service order|contract|agreement|terms|msa|quote|application)\b|\b(order form|service order|contract|agreement|msa)\b.{0,30}\b(signed|signature|countersigned)\b/i;
export const ownForm = ({ text, kind }: { text: string; kind: string }): boolean =>
  kind === 'paper' && OWN_FORM.test(text) && !/\b(lease|supplier|existing|current|other|your)\b/i.test(text);

/** "The due date moves to the 29th", "you have until Friday to pay". */
const MORE_TIME =
  /\b(due|payment|invoice|deadline|pay)\b[^.]{0,60}\b(mov(es?|ed|ing)|extend(s|ed)?|push(es|ed)?|extension|more time)\b|\b(extend(s|ed)?|extension|more time|moves?d?)\b[^.]{0,60}\b(due|payment|invoice|deadline|pay)\b|\buntil [^.]{2,24} to pay\b/i;

const MACHINES = /\b(gpus?|[abh][12]00s?|nodes?|clusters?)\b/i;

/** "Still being priced", "the total will show when it is ready": said without a day, it never comes. */
const UNFINISHED =
  /\b(?:still|currently|now) (?:being )?(?:pric|work|calculat|prepar|check)(?:ed|ing)\b|\bnot (?:yet )?(?:finished|ready|priced)\b|\bno (?:total|price|quote) (?:is out |is there )?yet\b|\b(?:when|once|as soon as) (?:it|they|that|the \w+)(?: is| are|'s) (?:ready|priced|finished|done)\b/i;

/** "Startup rate, below the list price": no figure, and nothing in the account costs less for it. */
const VAGUE_PRICE = /\b(?:below|lower|reduced|discount\w*|cheaper|special|startup|preferred)\b/i;
const PRICE = /\b(?:price|rate|plan|discount|fee|tariff)\b/i;

const FIGURE = /\$\s?([\d,]+(?:\.\d+)?)\s?(k|m|million)?\b/gi;
/** The largest sum somebody names, in cents. */
const mostOf = (text: string): number =>
  Math.max(
    0,
    ...[...text.matchAll(FIGURE)].map(
      ([, digits, unit]) =>
        Number(digits.replace(/,/g, '')) * 100 * (!unit ? 1 : unit.toLowerCase() === 'k' ? 1000 : 1_000_000)
    )
  );

/** Everything in a decision that cannot stand, in words for one second look. */
/** Somebody who sets down that a bill is paid must not write the same bill again by that. */
const paidAlready = (
  bill: Decision['invoices'][number],
  decision: Decision,
  file: CustomerFile | undefined
): CustomerInvoice | undefined =>
  file?.invoices.find(
    ({ status, number, kind, amountCents, paidAt }) =>
      status === 'paid' &&
      (bill.text.includes(number) ||
        (!decision.newMatter &&
          kind === 'deposit' &&
          bill.kind === 'deposit' &&
          Math.abs(amountCents - bill.usd * 100) < 100 &&
          clock.now() - (paidAt ?? 0) < 60 * DAY))
  );

export function faultsOf(decision: Decision, matter: Matter, seen: string, wrote: boolean): string[] {
  const { product, actor, possible } = matter;
  const known = fileOf(actor.id);
  if (!decision.concerns && !known) return [];
  const file = baseOf(decision, known);
  const all = after(decision, file);
  const names = (of: typeof all): string => of.map(({ one }) => one.text).join('; ');
  const never = all.filter(({ one, state }) => !isMoney(one) && state === 'missing');
  const unpaid = all.filter(({ one, state }) => isMoney(one) && state !== 'accepted');
  const unsaid = all.filter(
    ({ one, state, checked }) => ['answer', 'website'].includes(one.kind) && state === 'missing' && !checked
  );
  const fresh = all.filter(
    ({ one, state }) => one.kind === 'paper' && stateOf(one) !== 'accepted' && state !== 'missing'
  );
  const needsYes = decision.changes.some(
    ({ abilityId }) => possible.find(({ id }) => id === abilityId)?.approvedOnly
  );
  const funds = fundsOnFile(known);
  const wantsFunds =
    !!funds &&
    (decision.ask.some(asksForFunds) ||
      all.some(({ one, state }) => state === 'rejected' && asksForFunds(one))) &&
    mostOf(`${decision.tell} ${decision.reason ?? ''}`) <= funds.cents;
  const again = known?.status === 'approved' && !decision.newMatter && REOPENS.has(decision.status);
  return [
    again &&
      (wrote
        ? `They are an approved customer, so the status cannot become ${decision.status}. If they want something new or more, newMatter is true and status is about that; otherwise status is unchanged and you say what you do about their message.`
        : 'They are an approved customer: status stays unchanged.'),
    decision.status === 'declined' &&
      never.length > 0 &&
      `Nobody is turned down for something that has not come yet: ${names(never)}. Status is open; say what has arrived, what it is worth, and what you still wait for.`,
    decision.status === 'review' &&
      never.length > 0 &&
      `A review begins when everything is there. Still missing: ${names(never)}. Status is open.`,
    unpaid.length > 0 &&
      !never.length &&
      !decision.invoices.length &&
      !['closed', 'frozen'].includes(decision.status) &&
      !product?.instead?.includes('give_payment_details') &&
      !file?.invoices.some(({ status }) => status === 'open') &&
      `"${unpaid[0].one.text}" waits for money, but there is no invoice, so the customer has no way to pay. Put it under invoices now, with the whole amount by your real prices, or decide without it.`,
    wrote &&
      unsaid.length > 0 &&
      `checks says nothing about ${unsaid.map(({ one, n }) => `${n}. ${one.text}`).join('; ')}. Read all their messages again: whatever they have said about it is accepted.`,
    decision.terms.some(
      ({ label, value }) =>
        PRICE.test(`${label} ${value}`) && VAGUE_PRICE.test(`${label} ${value}`) && !/\d/.test(value)
    ) &&
      `A lower price without a figure is none. Name the percentage or the price, in terms and in tell${possible.some(({ id }) => /plan_price|price_for_new_plan/.test(id)) ? ', and put it under changes, or it costs what it always did' : ''}; or grant none and say why.`,
    ...decision.invoices.map((bill) => {
      const paid = paidAlready(bill, decision, known);
      return (
        !!paid &&
        `${paid.number} is paid already. Nobody is billed for it a second time: leave it out of invoices, and out of the letter as something to pay.`
      );
    }),
    wantsFunds &&
      `The bank letter on file shows ${usd(funds.cents)}. That covers this, so nobody is asked for another one and none is turned down: that point is accepted, or left out of ask, and you go on with what follows.`,
    decision.ask.some(ownForm) &&
      `"${decision.ask.find(ownForm)!.text}" is a paper of your own side: they do not have it and it was not sent, so it is nothing to ask for. Leave it out of ask. Your side sends it through DocuSign once what it needs is known, and tell says so.`,
    possible.some(({ id }) => id === 'move_due_date') &&
      !decision.changes.some(({ abilityId }) => abilityId === 'move_due_date') &&
      MORE_TIME.test(
        [
          decision.tell,
          decision.notice,
          ...decision.terms.map(({ label, value }) => `${label} ${value}`),
          ...decision.promises.map(({ text }) => text)
        ].join('. ')
      ) &&
      'More time to pay is only real with move_due_date under changes. Without it everything goes on as on the old day, so either it is there or nobody is told so.',
    possible.some(({ id }) => id === 'hand_over_machines') &&
      (decision.status === 'approved' || (isApproved(known) && decision.bookings.length > 0)) &&
      MACHINES.test(
        [file?.subject, decision.subject, ...decision.bookings.map(({ what }) => what)].join(' ')
      ) &&
      !decision.invoices.length &&
      !machinesOf(known).length &&
      !decision.changes.some(({ abilityId }) => abilityId === 'hand_over_machines') &&
      'Machines are only there on the first day when they were set up: hand_over_machines under changes, with the card, the days and the number, and no line in bookings for them. If they have to pay something first, the invoice for it goes out now.',
    !decision.promises.length &&
      !decision.invoices.length &&
      all.every(({ state }) => state !== 'missing') &&
      (decision.status === 'unchanged' ? known?.status : decision.status) !== 'review' &&
      !known?.promises.some(({ status }) => status === 'open') &&
      UNFINISHED.test([decision.tell, decision.reason, decision.notice, decision.letter?.text].join('. ')) &&
      'You say that something of yours is still being worked on, and nothing here will ever finish it. Work it out now from what your organisation really charges and name the figures, or say plainly that it will not come and where they get it themselves.',
    needsYes &&
      !isApproved(known) &&
      decision.status !== 'approved' &&
      'The contract goes to approved customers only. Either everything is there and status is approved with this very decision, or there is no contract yet.',
    !hurried() &&
      fresh.length > 1 &&
      (SENT.test(seen) || !!file?.handed?.length) &&
      known?.status !== 'review' &&
      ['approved', 'declined'].includes(decision.status) &&
      'Several papers have only just arrived and nobody checks them in the same minute. Status is review with the reviewDays it really takes there; no contract, no invoice and no terms before it is over. Say that everything is there and when they hear from you.'
  ].filter((one): one is string => !!one);
}

/** Papers nobody sent have not arrived, and nobody decides about a list that has gaps, whatever was made of it. */
export function honest(decision: Decision, file: CustomerFile | undefined, seen: string): Decision {
  const list = listOf(decision, file);
  const registered = currentCompany()?.status === 'active';
  // On the page the player says which point a file is for. A file for none of them can be for any.
  const loose = SENT.test(seen) || !!file?.handed?.some(({ requirementId, url }) => url && !requirementId);
  const checks = decision.checks.filter(({ n, state }) => {
    const one = list[Math.round(n) - 1];
    if (!one || state === 'missing') return false;
    if (one.kind !== 'paper' || stateOf(one) !== 'missing') return true;
    return loose || (state === 'accepted' && registered);
  });
  const now = after({ ...decision, checks }, file).filter(({ one }) => !isMoney(one));
  const early =
    (decision.status === 'review' && now.some(({ state }) => ['missing', 'rejected'].includes(state))) ||
    // Whoever has sent something for every point can be told no. Whoever has not is waited for.
    (decision.status === 'declined' && now.some(({ state }) => state === 'missing'));
  if (file?.status === 'approved' && REOPENS.has(decision.status))
    return { ...decision, checks, status: 'unchanged', reason: null, letter: null };
  if (!early) return { ...decision, checks };
  return { ...decision, checks, status: file && !decision.newMatter ? 'unchanged' : 'open', reason: null };
}

const wordsOf = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [];

/**
 * Which line a check is about is told by the words of the line. A number alone is easily that of another list,
 * and then the tax number is what stands there about the website.
 */
export function placed(decision: Decision, file: CustomerFile | undefined): Decision {
  const list = everyLine(decision, file);
  const placeOf = ({ n, line }: Decision['checks'][number]): number => {
    const words = wordsOf(line ?? '');
    if (!words.length) return n;
    const shares = list.map(({ text }) => {
      const own = wordsOf(text);
      return (
        own.filter((word) => words.includes(word)).length / Math.max(1, Math.min(own.length, words.length))
      );
    });
    // Two lines can read alike: then the number decides.
    const best = Math.max(0, ...shares);
    if (shares[Math.round(n) - 1] === best && best >= 0.5) return n;
    return best < 0.6 ? 0 : shares.indexOf(best) + 1;
  };
  return {
    ...decision,
    checks: decision.checks.map((one) => ({ ...one, n: placeOf(one) })).filter(({ n }) => n > 0)
  };
}

/** The lines as whoever decided saw them: those of the record, then those asked for now. */
const everyLine = (decision: Decision, file: CustomerFile | undefined): Point[] => [
  ...(file?.requirements ?? []),
  ...(file?.listedAt && !decision.newMatter ? [] : decision.ask)
];

const WISH =
  /\b(?:free|discounts?|cheaper|(?:lower|higher|better|raised?|more|bigger)\b.*\b(?:price|rate|limit|tier|quota|plan|storage)|upgrade[ds]?|refund(?:ed)?|raised? (?:the |a |our |your )?\w+)\b/i;
/** "Free months of Premium" is what they came for, not what your side needs from them: on the list it could never arrive. */
export function withoutWishes(decision: Decision, said: string): Decision {
  const spoken = new Set(wordsOf(said));
  const wished = ({ kind, text }: Asked): boolean => {
    if (!['money', 'answer'].includes(kind) || !WISH.test(text)) return false;
    const words = wordsOf(text);
    return words.length > 1 && words.filter((word) => spoken.has(word)).length / words.length >= 0.6;
  };
  const ask = decision.ask.filter((one) => !wished(one));
  return ask.length === decision.ask.length ? decision : { ...decision, ask };
}

/** Whoever copied out what the customer said about a point cannot call it missing in the same breath. */
export function heard(decision: Decision, file: CustomerFile | undefined, said: string): Decision {
  const spoken = same(said);
  const list = everyLine(decision, file);
  return {
    ...decision,
    checks: decision.checks.map((one) => {
      const point = list[Math.round(one.n) - 1];
      if (one.state !== 'missing' || point?.kind !== 'answer') return one;
      const words = same(one.words ?? '');
      const why =
        words.length > 1 && spoken.includes(words) ? one.words!.trim() : plainlyThere(point.text, said);
      return why ? { ...one, state: 'accepted', why } : one;
    })
  };
}

const STREET =
  /\b\d{1,5}\s+(?:[\p{L}\d.'-]+\s+){0,4}(?:st|street|ave|avenue|rd|road|blvd|boulevard|dr|drive|ln|lane|way|broadway|plaza|square|court|ct)\b[^\n?!]{0,60}/iu;

/** Where they are and what their business is called is seen without reading between the lines. */
function plainlyThere(asked: string, said: string): string | undefined {
  const company = currentCompany();
  const name = company?.status === 'active' ? company.legalName || company.name : undefined;
  const wantsName =
    /\b(business|company|legal|entity|organi[sz]ation)('s)? name\b|\bname of (the|your) (business|company)\b/i;
  if (/\b(e-?mail|web|ip|wallet)\b/i.test(asked)) return undefined;
  if (/\baddress\b/i.test(asked)) {
    const street = STREET.exec(said)?.[0].trim();
    return street && [wantsName.test(asked) && name, street].filter(Boolean).join(', ');
  }
  return wantsName.test(asked) && !/\b(sign|title|and)\b/i.test(asked) ? name : undefined;
}

const same = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/** What a look at the record would leave behind, put within its limits. */
export function within(decision: Decision, file: CustomerFile | undefined): Decision {
  const known = file?.requirements ?? [];
  const asked = file?.listedAt ? [] : decision.ask;
  const ask = asked
    .filter(
      ({ text }, i) =>
        text.trim() &&
        !ownForm(asked[i]) &&
        !known.some((one) => same(one.text) === same(text)) &&
        asked.findIndex((one) => same(one.text) === same(text)) === i
    )
    .slice(0, 9);
  /** What was left out of the list takes its checks with it, and the lines behind it move up. */
  const placeOf = (n: number): number => {
    if (n <= known.length) return n;
    const at = ask.indexOf(asked[n - known.length - 1]);
    return at < 0 ? 0 : known.length + at + 1;
  };
  return {
    ...decision,
    ask,
    checks: decision.checks
      .map((one) => ({ ...one, n: placeOf(Math.round(one.n)) }))
      .filter(({ n, state }) => n > 0 && state !== 'missing'),
    terms: decision.terms.filter(({ label, value }) => label.trim() && value.trim()).slice(0, 6),
    invoices: decision.invoices
      .filter((one) => one.usd > 0 && one.usd < 1e9 && !paidAlready(one, decision, file))
      .slice(0, 2),
    bookings: decision.bookings.filter(({ what }) => what.trim()).slice(0, 3),
    promises: decision.promises
      .filter(({ text }) => text.trim())
      .slice(0, 2)
      .map((one) => ({ ...one, days: clamp(one.days, 0.02, 60) })),
    reviewDays: decision.reviewDays === null ? null : clamp(decision.reviewDays, 0.05, 45)
  };
}

/* ------------------------------------------- when the words did not fit the deed ---------------------------------- */

export const plainly = (decision: Decision, file: CustomerFile | undefined): string => {
  const { here, wrong, open } = standing(decision, file);
  return [
    ['unchanged', 'open'].includes(decision.status)
      ? 'Nothing is decided yet, so say neither yes nor no.'
      : `Status: ${decision.status}${decision.reason ? `, ${decision.reason}` : ''}.`,
    here.length > 0 && `Arrived: ${here.join('; ')}.`,
    wrong.length > 0 && `Not accepted: ${wrong.join('; ')}.`,
    open.length > 0 && `Still waited for: ${open.join('; ')}.`
  ]
    .filter(Boolean)
    .join(' ');
};

/** The confirmation every such office sends by itself, for when nobody there wrote one that fits what was done. */
export function plainLetter(
  decision: Decision,
  file: CustomerFile | undefined,
  actor: Actor
): { subject: string; text: string } {
  const { here, wrong, open } = standing(decision, file);
  const rows = (title: string, all: string[]): string | false =>
    all.length > 0 && `${title}\n${all.map((one) => `- ${one}`).join('\n')}`;
  return {
    subject: decision.subject ?? file?.subject ?? 'Your request',
    text: [
      `Hello ${playerName().split(' ')[0]},`,
      'Thank you, your message has arrived.',
      rows('We have:', here),
      rows('We could not accept:', wrong),
      rows('We are still waiting for:', open),
      decision.status === 'review' &&
        'Everything is there. We are checking it now and write to you when we have decided.',
      decision.status === 'approved' && 'You are approved.',
      decision.status === 'declined' && `We cannot go ahead with this. ${decision.reason ?? ''}`.trim(),
      `${file?.contact ? `${file.contact.name}\n` : ''}${actor.name}`
    ]
      .filter(Boolean)
      .join('\n\n')
  };
}
