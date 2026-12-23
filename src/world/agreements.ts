import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { cancelTask, isScheduled, onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { createSlice } from '@/kernel/slice';
import { getActor, noteAbout } from './actors';
import { deliverEmail } from './comms';
import { companyAddress, roleIn } from './inname';
import { charge, credit, debit, money, usd } from './money';
import type { Agreement, AgreementEvent, Claim, Obligation } from '@/contracts/agreements';
import type { ChargeResult, MoneyAccount, PaySource, TxnCategory } from '@/contracts/money';
import type { Cents, Id, Ms } from '@/contracts/common';
import type {} from '@/contracts/events';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'agreements.expire': { id: Id };
    'agreements.due': { id: Id; obligationId: Id };
    'agreements.cure': { id: Id; obligationId: Id };
    'agreements.end': { id: Id };
    'agreements.claim': { id: Id };
    'agreements.judgment': { id: Id };
  }
}

/** Contracts the player was offered or signed. A deadline that passes has consequences whether or not anyone is looking. */
export const agreements = createSlice('agreements', () => ({ items: {} as Record<Id, Agreement> }), {
  compact: (s) => {
    const all = Object.values(s.items).sort((a, b) => b.offeredAt - a.offeredAt);
    if (all.length <= 300) return s;
    const kept = all.filter(
      (a, index) =>
        index < 200 || a.status === 'signed' || (a.claim && isOpen(a.claim)) || (a.owed && isOpen(a.owed))
    );
    return { items: Object.fromEntries(kept.map((a) => [a.id, a])) };
  }
});

const CURE: Ms = 5 * DAY;
const TIME_TO_PAY: Ms = 14 * DAY;
const COURT_DATE: Ms = 21 * DAY;
/** A judge decides after the hearing, so whoever shows up can still change the outcome. */
const DELIBERATION: Ms = 4 * HOUR;
/** Filing fee and service, added to what a court orders. */
export const COURT_COSTS: Cents = 43_500;

export const isOpen = (claim: Claim): boolean => claim.status === 'open' || claim.status === 'sued';
/** A promise not to do something has no moment at which it is done. */
export const isStanding = ({ check }: Pick<Obligation, 'check'>): boolean => check?.kind === 'exclusivity';

export const getAgreement = (id: Id): Agreement | undefined => agreements.get().items[id];
export const useAgreement = (id: Id): Agreement | undefined =>
  agreements.use((s) => ({ agreement: s.items[id] })).agreement;
export const useAgreements = (): Agreement[] =>
  agreements.use(({ items }) => Object.values(items).sort((a, b) => b.offeredAt - a.offeredAt));
export const agreementsWith = (actorId: Id): Agreement[] =>
  Object.values(agreements.get().items).filter(({ counterpartyId }) => counterpartyId === actorId);

const dutyOf = (agreement: Agreement | undefined, obligationId: Id): Obligation | undefined =>
  agreement?.obligations.find((o) => o.id === obligationId);

/** Changes one agreement, writes the log line and tells everyone. */
function update(
  id: Id,
  event: AgreementEvent,
  at: Ms,
  line: string,
  change: (draft: Agreement) => void,
  obligationId?: Id
): Agreement {
  agreements.set((s) => {
    const agreement = s.items[id];
    change(agreement);
    agreement.log.push({ at, text: line });
  });
  const agreement = agreements.get().items[id];
  bus.emit('agreement.changed', { agreement, event, obligationId });
  return agreement;
}

const changeDuty = (draft: Agreement, id: Id, change: (o: Obligation) => void): void => {
  const duty = draft.obligations.find((o) => o.id === id);
  if (duty) change(duty);
};

/** A formal letter from the other side: these are form letters in reality too, so code writes them from the contract. */
function letter(agreement: Agreement, at: Ms, subject: string, paragraphs: string[]): void {
  // Nobody writes lawyers' letters about a handshake: they say it themselves, see the `deals` module.
  if (agreement.handshake) return;
  deliverEmail({
    to: (agreement.companyId && companyAddress(agreement.companyId)) || undefined,
    from: {
      name: agreement.counterpartyName,
      email: agreement.counterpartyEmail ?? 'notices@docusign.net'
    },
    actorId: agreement.counterpartyId,
    subject,
    text: [...paragraphs, `Regarding: ${agreement.title}`, agreement.counterpartyName].join('\n\n'),
    category: 'primary',
    important: true,
    provenance: getActor(agreement.counterpartyId)?.real ? 'simulated' : 'fictional',
    at
  });
}

const day = (at: Ms): string => new Date(at).toLocaleDateString('en-US', { dateStyle: 'long' });

type NewObligation = Omit<
  Obligation,
  'id' | 'status' | 'after' | 'done' | 'metAt' | 'cureBy' | 'evidence'
> & {
  /** Position of the other duty in the same list. */
  after?: { index: number; ms: Ms };
};
export type Offer = Omit<
  Agreement,
  | 'id'
  | 'status'
  | 'offeredAt'
  | 'obligations'
  | 'log'
  | 'signedAt'
  | 'signedName'
  | 'endedAt'
  | 'claim'
  | 'owed'
  | 'paid'
  | 'brokenBy'
  | 'noticeBy'
> & { obligations: NewObligation[]; at?: Ms };

function withIds(obligations: NewObligation[]): Obligation[] {
  const ids = obligations.map(() => newId('obl'));
  return obligations.map(({ after, ...o }, i) => ({
    ...o,
    id: ids[i],
    ...(after && ids[after.index] && after.index !== i && { after: { id: ids[after.index], ms: after.ms } }),
    status: 'open'
  }));
}

/** Puts a contract in front of the other party. They sign (or decline) it in DocuSign; until then nothing binds. */
export function offerAgreement({ obligations, at = clock.now(), ...offer }: Offer): Agreement {
  const id = newId('agr');
  const sender = offer.sentBy === 'player' ? 'you' : offer.counterpartyName;
  // A new draft takes the old one off the table; a signed contract stays in force until its successor is signed.
  const previous = offer.previousId ? getAgreement(offer.previousId) : undefined;
  const previousId = previous?.status === 'offered' ? (previous.previousId ?? previous.id) : previous?.id;
  agreements.set((s) => {
    s.items[id] = {
      ...offer,
      previousId,
      id,
      obligations: withIds(obligations),
      status: 'offered',
      offeredAt: at,
      log: [{ at, text: `Sent by ${sender}` }]
    };
  });
  if (offer.expiresAt) schedule('agreements.expire', { id }, { at: offer.expiresAt, key: `expire:${id}` });
  const agreement = agreements.get().items[id];
  if (previous?.status === 'offered') withdrawAgreement(previous.id, 'Replaced by a new version', at);
  bus.emit('agreement.changed', { agreement, event: 'offered' });
  return agreement;
}

const watch = (id: Id, { id: obligationId, dueAt }: Obligation): void => {
  if (dueAt)
    schedule('agreements.due', { id, obligationId }, { at: dueAt, key: `due:${id}:${obligationId}` });
};

/** What a document really says, read before it is signed: a contract the player wrote themselves starts without duties. */
export function defineTerms(
  id: Id,
  { obligations, ...terms }: Partial<Omit<Offer, 'at' | 'owner' | 'counterpartyId' | 'sentBy' | 'previousId'>>
): void {
  if (getAgreement(id)?.status !== 'offered') return;
  agreements.set((s) => {
    Object.assign(s.items[id], terms, obligations && { obligations: withIds(obligations) });
  });
}

/** Both sides are bound from now on. For a contract the player sent, call it when the other side signs. */
export function signAgreement(id: Id, signedName: string, at: Ms = clock.now()): Agreement | null {
  const offered = getAgreement(id);
  if (offered?.status !== 'offered' || (offered.expiresAt && offered.expiresAt < at)) return null;
  cancelTask(`expire:${id}`);
  const line =
    offered.sentBy === 'player' ? `Signed by ${offered.counterpartyName}` : `Signed by ${signedName}`;
  const agreement = update(id, 'signed', at, line, (draft) => {
    draft.status = 'signed';
    draft.signedAt = at;
    draft.signedName = signedName;
    if (draft.termMs && !draft.endsAt) draft.endsAt = at + draft.termMs;
    for (const duty of draft.obligations)
      if (duty.dueInMs !== undefined && !duty.dueAt && !duty.after) duty.dueAt = at + duty.dueInMs;
  });
  if (agreement.previousId)
    endAgreement(agreement.previousId, 'terminated', `Replaced by "${agreement.title}"`, at);
  // Read again: whoever heard about the signature may have done their first duty on the spot.
  const running = agreements.get().items[id];
  if (running.status === 'signed') {
    running.obligations.filter(({ status }) => status === 'open').forEach((o) => watch(id, o));
    if (running.endsAt) schedule('agreements.end', { id }, { at: running.endsAt, key: `end:${id}` });
  }
  return running;
}

/** Whoever received it says no. */
export function declineAgreement(id: Id, reason?: string, at: Ms = clock.now()): void {
  if (getAgreement(id)?.status !== 'offered') return;
  cancelTask(`expire:${id}`);
  update(id, 'declined', at, reason ? `Declined: ${reason}` : 'Declined', (draft) => {
    draft.status = 'declined';
  });
}

/** Whoever sent it takes it back before it was signed. */
export function withdrawAgreement(id: Id, reason?: string, at: Ms = clock.now()): void {
  if (getAgreement(id)?.status !== 'offered') return;
  cancelTask(`expire:${id}`);
  update(id, 'withdrawn', at, reason ? `Voided: ${reason}` : 'Voided', (draft) => {
    draft.status = 'withdrawn';
  });
}

/* ------------------------------------------------------- duties --------------------------------------------------- */

const finished = (o: Obligation): boolean => o.status === 'met' || o.status === 'waived' || isStanding(o);

/** What was waiting for this duty falls due now. Money owed per delivery comes back with every delivery. */
function release(draft: Agreement, trigger: Obligation, at: Ms): void {
  for (const duty of draft.obligations) {
    if (duty.after?.id !== trigger.id || duty.status === 'waived') continue;
    if (duty.status === 'open' && duty.dueAt) continue;
    duty.status = 'open';
    // After a skip the other side did its part days ago. The player hears of it only now, so their time starts now.
    duty.dueAt = (duty.by === 'player' ? Math.max(at, clock.now()) : at) + duty.after.ms;
  }
}

function afterChange(before: Agreement, now: Agreement, at: Ms): void {
  const old = new Map(before.obligations.map((o) => [o.id, o.dueAt]));
  for (const duty of now.obligations)
    if (duty.status === 'open' && duty.dueAt && duty.dueAt !== old.get(duty.id)) watch(now.id, duty);
  if (!now.endsAt && now.obligations.every(finished))
    endAgreement(now.id, 'completed', 'Everything agreed was done', at);
}

const lateNote = ({ text }: Obligation): string => `Not done in time: ${text}`;

/** Called by the module that can tell: the post is up, the money arrived. Also puts a missed one right in time. */
export function meetObligation(
  id: Id,
  obligationId: Id,
  note?: string,
  how: { at?: Ms; evidence?: string; amountCents?: Cents } = {}
): void {
  const agreement = getAgreement(id);
  const obligation = dutyOf(agreement, obligationId);
  if (agreement?.status !== 'signed' || !obligation) return;
  if (obligation.status === 'met' || obligation.status === 'waived' || isStanding(obligation)) return;
  const { at = clock.now(), evidence } = how;
  cancelTask(`due:${id}:${obligationId}`);
  cancelTask(`cure:${id}:${obligationId}`);
  const done = (obligation.done ?? 0) + 1;
  const { dueAt, everyMs, times, check, after } = obligation;
  const upcoming = dueAt && everyMs && !(times && done >= times) ? dueAt + everyMs : undefined;
  const beforeEnd = upcoming && agreement.endsAt && upcoming > agreement.endsAt ? undefined : upcoming;
  const trigger = after && dutyOf(agreement, after.id);
  const next =
    beforeEnd ??
    (after && !everyMs && (trigger?.done ?? 0) > done ? (trigger?.metAt ?? at) + after.ms : undefined);
  const updated = update(
    id,
    'met',
    at,
    note ?? `Done: ${obligation.text}`,
    (draft) => {
      changeDuty(draft, obligationId, (o) => {
        o.status = next ? 'open' : 'met';
        o.done = done;
        o.metAt = at;
        delete o.cureBy;
        if (evidence) o.evidence = evidence;
        if (next) o.dueAt = next;
        release(draft, o, at);
      });
      // It had arrived in time after all: the deadline passed before word of it got here.
      if (obligation.status === 'missed' && dueAt && at <= dueAt)
        draft.log = draft.log.filter((entry) => entry.text !== lateNote(obligation) || entry.at < dueAt);
      if (check?.kind === 'payment') {
        draft.paid ??= { byPlayer: 0, byCounterparty: 0 };
        draft.paid[obligation.by === 'player' ? 'byPlayer' : 'byCounterparty'] +=
          how.amountCents ?? check.amountCents;
      }
    },
    obligationId
  );
  afterChange(agreement, updated, at);
}

/** The side it was owed to lets it go. */
export function waiveObligation(id: Id, obligationId: Id, note?: string, at: Ms = clock.now()): void {
  const agreement = getAgreement(id);
  const obligation = dutyOf(agreement, obligationId);
  if (agreement?.status !== 'signed' || !obligation || finished(obligation)) return;
  cancelTask(`due:${id}:${obligationId}`);
  cancelTask(`cure:${id}:${obligationId}`);
  const updated = update(
    id,
    'waived',
    at,
    note ?? `No longer required: ${obligation.text}`,
    (draft) =>
      changeDuty(draft, obligationId, (o) => {
        o.status = 'waived';
        release(draft, o, at);
      }),
    obligationId
  );
  afterChange(agreement, updated, at);
}

/** More time. Also lifts a default that was already declared. */
export function extendObligation(
  id: Id,
  obligationId: Id,
  dueAt: Ms,
  note?: string,
  at: Ms = clock.now()
): void {
  const agreement = getAgreement(id);
  const obligation = dutyOf(agreement, obligationId);
  if (agreement?.status !== 'signed' || !obligation || finished(obligation) || dueAt <= at) return;
  cancelTask(`cure:${id}:${obligationId}`);
  const updated = update(
    id,
    'extended',
    at,
    note ?? `New deadline ${day(dueAt)}: ${obligation.text}`,
    (draft) =>
      changeDuty(draft, obligationId, (o) => {
        o.status = 'open';
        o.dueAt = dueAt;
        delete o.cureBy;
      }),
    obligationId
  );
  afterChange(agreement, updated, at);
}

/** The time to put something right starts running for the player. */
function declareDefault(agreement: Agreement, obligation: Obligation, at: Ms, what: string): void {
  const { id, cureMs = CURE, penaltyCents, title, counterpartyId } = agreement;
  const cureBy = at + cureMs;
  noteAbout(counterpartyId, `The player missed a contract deadline: ${obligation.text}`, -8, 0);
  agreements.set((s) => changeDuty(s.items[id], obligation.id, (o) => void (o.cureBy = cureBy)));
  letter(agreement, at, `Notice of default: ${title}`, [
    what,
    `You have until ${day(cureBy)} to put this right. If it is not, the agreement ends for breach${penaltyCents ? ` and damages of ${usd(penaltyCents)} become payable` : ''}.`
  ]);
  schedule(
    'agreements.cure',
    { id, obligationId: obligation.id },
    { at: cureBy, key: `cure:${id}:${obligation.id}` }
  );
}

/** What counted as done is undone: the post was deleted, the logo is gone. */
export function reopenObligation(id: Id, obligationId: Id, what: string, at: Ms = clock.now()): void {
  const agreement = getAgreement(id);
  const obligation = dutyOf(agreement, obligationId);
  if (agreement?.status !== 'signed' || !obligation?.done || obligation.status === 'missed') return;
  cancelTask(`due:${id}:${obligationId}`);
  const updated = update(
    id,
    'reopened',
    at,
    what,
    (draft) =>
      changeDuty(draft, obligationId, (o) => {
        o.status = 'missed';
        o.done = (o.done ?? 1) - 1;
        delete o.evidence;
      }),
    obligationId
  );
  if (obligation.by === 'player') declareDefault(updated, obligation, at, what);
}

/** A contract the player signed as the head of a company is paid from that company's books, never from their own card. */
export function paysFromBooks({ companyId }: Pick<Agreement, 'companyId'>): string | undefined {
  return roleIn(companyId)?.name;
}

function pay(agreement: Agreement, request: Parameters<typeof charge>[0]): ChargeResult {
  const name = paysFromBooks(agreement);
  const { amountCents, merchant, memo, category, ref, at = clock.now() } = request;
  if (!name) return charge(request);
  const companyId = agreement.companyId!;
  const what = `${merchant}: ${memo ?? agreement.title}`;
  if (!tryService('hq')?.book({ companyId, cents: -amountCents, what, kind: 'other', at }))
    return {
      ok: false,
      reason: 'insufficient_funds',
      message: `${name} does not have ${usd(amountCents)} in cash.`
    };
  const accountId = `books:${companyId}`;
  return {
    ok: true,
    txn: {
      id: newId('txn'),
      accountId,
      at,
      amountCents: -amountCents,
      merchant,
      memo,
      category,
      status: 'posted',
      ref
    }
  };
}

/** The player pays what is due under the contract. */
export function payObligation(id: Id, obligationId: Id, source: PaySource, at?: Ms): ChargeResult {
  const agreement = getAgreement(id);
  const obligation = dutyOf(agreement, obligationId);
  if (
    agreement?.status !== 'signed' ||
    obligation?.by !== 'player' ||
    obligation.check?.kind !== 'payment' ||
    finished(obligation)
  )
    return { ok: false, reason: 'not_found', message: 'There is nothing to pay.' };
  const { amountCents } = obligation.check;
  const result = pay(agreement, {
    source,
    amountCents,
    merchant: agreement.counterpartyName,
    memo: agreement.title,
    category: CATEGORY[agreement.kind] ?? 'other',
    ref: `agreement:${id}`,
    at
  });
  if (result.ok)
    meetObligation(id, obligationId, `You paid ${usd(amountCents)}: ${obligation.text}`, {
      evidence: result.txn.id,
      at: result.txn.at
    });
  return result;
}
const CATEGORY: Partial<Record<Agreement['kind'], TxnCategory>> = {
  sponsorship: 'marketing',
  investment: 'investment',
  acquisition: 'investment',
  loan: 'loan',
  settlement: 'legal',
  supply: 'hardware'
};

/* -------------------------------------------------------- ends ---------------------------------------------------- */

/** Ends it without a breach: it ran out, or one side gave notice as the contract allows. */
export function endAgreement(
  id: Id,
  status: 'completed' | 'terminated',
  note: string,
  at: Ms = clock.now()
): void {
  const agreement = getAgreement(id);
  if (agreement?.status !== 'signed') return;
  stopWatching(agreement);
  update(id, status, at, note, (draft) => {
    draft.status = status;
    draft.endedAt = at;
  });
}

/** Ordinary notice, as the contract allows. False when it can only be ended for cause. */
export function giveNotice(id: Id, by: 'player' | 'counterparty', at: Ms = clock.now()): boolean {
  const agreement = getAgreement(id);
  if (agreement?.status !== 'signed' || agreement.noticeMs === undefined || agreement.noticeBy) return false;
  const endsAt = Math.min(agreement.endsAt ?? Infinity, at + agreement.noticeMs);
  const who = by === 'player' ? 'You' : agreement.counterpartyName;
  const updated = update(id, 'notice', at, `${who} gave notice. It ends on ${day(endsAt)}`, (draft) => {
    draft.endsAt = endsAt;
    draft.noticeBy = by;
  });
  schedule('agreements.end', { id }, { at: endsAt, key: `end:${id}` });
  if (by === 'counterparty')
    letter(updated, at, `Notice of termination: ${agreement.title}`, [
      `${agreement.counterpartyName} ends this agreement with the notice it provides for. The last day is ${day(endsAt)}. Whatever falls due until then remains due.`
    ]);
  return true;
}

function stopWatching(agreement: Agreement): void {
  cancelTask(`end:${agreement.id}`);
  for (const { id } of agreement.obligations) {
    cancelTask(`due:${agreement.id}:${id}`);
    cancelTask(`cure:${agreement.id}:${id}`);
  }
}

/** Whoever misses one instalment of a settlement owes all that are left. */
const unpaid = (agreement: Agreement, by: Obligation['by']): Cents =>
  agreement.obligations.reduce((sum, o) => {
    if (o.by !== by || o.status !== 'missed' || o.check?.kind !== 'payment') return sum;
    const left = agreement.kind === 'settlement' && o.times ? Math.max(1, o.times - (o.done ?? 0)) : 1;
    return sum + o.check.amountCents * left;
  }, 0);

/** The player broke it: a deadline that was never made good, or something the contract forbids. Damages fall due. */
export function breachAgreement(id: Id, what: string, at: Ms = clock.now()): void {
  const agreement = getAgreement(id);
  if (agreement?.status !== 'signed') return;
  stopWatching(agreement);
  const { penaltyCents = 0, counterpartyId, counterpartyName, title } = agreement;
  const arrears = unpaid(agreement, 'player');
  const amountCents = penaltyCents + arrears;
  // After a handshake there is no paper to sue on: what is left is a former friend with a long memory.
  const claim: Claim | undefined =
    amountCents && !agreement.handshake
      ? { amountCents, reason: what, dueAt: at + TIME_TO_PAY, status: 'open' }
      : undefined;
  noteAbout(counterpartyId, `The player broke our contract "${title}": ${what}`, -25, 0);
  const broken = update(id, 'breached', at, `Terminated for breach: ${what}`, (draft) => {
    draft.status = 'breached';
    draft.brokenBy = 'player';
    draft.endedAt = at;
    draft.claim = claim;
  });
  letter(broken, at, `Termination of ${title}`, [
    `${counterpartyName} terminates this agreement with immediate effect because of a material breach: ${what}`,
    claim
      ? `Under the agreement you owe ${usd(claim.amountCents)}${arrears && penaltyCents ? ` (${usd(arrears)} overdue and ${usd(penaltyCents)} agreed damages)` : ''}. Payment is due by ${day(claim.dueAt)}. If it is not received by then, we will file a claim in court without further notice.`
      : 'We reserve all rights.'
  ]);
  if (claim) schedule('agreements.claim', { id }, { at: claim.dueAt, key: `claim:${id}` });
}

/* ---------------------------------------- when the other side does not deliver ------------------------------------- */

/** The player sets a deadline for something the other side owes. After it they may end the agreement and claim. */
export function demandPerformance(id: Id, obligationId: Id, at: Ms = clock.now()): Ms | null {
  const agreement = getAgreement(id);
  const obligation = dutyOf(agreement, obligationId);
  if (agreement?.status !== 'signed' || obligation?.by !== 'counterparty') return null;
  if (obligation.status !== 'missed' || obligation.cureBy) return obligation.cureBy ?? null;
  const cureBy = at + (agreement.cureMs ?? CURE);
  update(
    id,
    'notice',
    at,
    `You demanded by ${day(cureBy)}: ${obligation.text}`,
    (draft) => changeDuty(draft, obligationId, (o) => void (o.cureBy = cureBy)),
    obligationId
  );
  return cureBy;
}

/** What the other side would owe if the player ended it now: arrears, the unearned part of what was paid, damages. */
export function dueToPlayer(agreement: Agreement): {
  arrears: Cents;
  refund: Cents;
  damages: Cents;
  total: Cents;
} {
  const theirs = agreement.obligations.filter(
    (o) => o.by === 'counterparty' && o.check?.kind !== 'payment' && !isStanding(o) && o.status !== 'waived'
  );
  const delivered = theirs.filter(({ done }) => done).length;
  const arrears = unpaid(agreement, 'counterparty');
  const refund = theirs.length
    ? Math.round(((agreement.paid?.byPlayer ?? 0) * (theirs.length - delivered)) / theirs.length)
    : 0;
  const damages = agreement.counterPenaltyCents ?? 0;
  return { arrears, refund, damages, total: arrears + refund + damages };
}

/** The other side broke it: the player ends it and demands what they are owed. */
export function claimBreach(id: Id, what: string, at: Ms = clock.now()): Agreement | null {
  const agreement = getAgreement(id);
  if (!agreement || agreement.owed || agreement.claim) return null;
  if (!['signed', 'completed', 'terminated'].includes(agreement.status)) return null;
  stopWatching(agreement);
  const { total } = dueToPlayer(agreement);
  return update(id, 'breached', at, `You ended it for breach: ${what}`, (draft) => {
    draft.status = 'breached';
    draft.brokenBy = 'counterparty';
    draft.endedAt ??= at;
    if (total) draft.owed = { amountCents: total, reason: what, dueAt: at + TIME_TO_PAY, status: 'open' };
  });
}

/** Where money under this contract arrives: the company's account when it signed, otherwise the player's own. */
export function receivingAccount({ companyId }: Pick<Agreement, 'companyId'>): MoneyAccount | undefined {
  const usable = Object.values(money.get().accounts).filter(
    ({ kind, status }) => (kind === 'checking' || kind === 'savings') && status === 'active'
  );
  const own = usable.filter(({ owner }) => owner === (companyId ? 'business' : 'personal'));
  return (own.length ? own : usable).sort(
    (a, b) => a.kind.localeCompare(b.kind) || a.openedAt - b.openedAt
  )[0];
}

/** The other side pays what it owes the player, or the smaller sum both settled for. */
export function payOwed(id: Id, amountCents?: Cents, at: Ms = clock.now()): boolean {
  const agreement = getAgreement(id);
  const owed = agreement?.owed;
  const books = agreement && paysFromBooks(agreement) ? agreement.companyId : undefined;
  const account = agreement && receivingAccount(agreement);
  if (!owed || !isOpen(owed) || !(account || books)) return false;
  const sum = Math.min(amountCents ?? owed.amountCents, owed.amountCents);
  const what = `${agreement.counterpartyName}: settlement of ${agreement.title}`;
  if (books) tryService('hq')?.book({ companyId: books, cents: sum, what, kind: 'other', at });
  else if (account)
    credit({
      accountId: account.id,
      amountCents: sum,
      merchant: agreement.counterpartyName,
      memo: `Settlement of ${agreement.title}`,
      category: 'income',
      ref: `agreement:${id}`,
      at
    });
  closeOwed(
    id,
    sum < owed.amountCents ? 'settled' : 'paid',
    `${agreement.counterpartyName} paid ${usd(sum)}`,
    at
  );
  return true;
}

/** The player took it to court. The `law` module runs the case and reports back through `closeOwed`. */
export function sueForOwed(id: Id, at: Ms = clock.now()): void {
  const agreement = getAgreement(id);
  if (agreement?.owed?.status !== 'open') return;
  update(id, 'suing', at, `You sued for ${usd(agreement.owed.amountCents)}`, (draft) => {
    if (draft.owed) draft.owed.status = 'sued';
  });
}

/** The player's claim is over: a court decided, or it was dropped. Money is moved by the caller. */
export function closeOwed(
  id: Id,
  status: 'paid' | 'settled' | 'dismissed' | 'levied',
  note: string,
  at: Ms = clock.now()
): void {
  const owed = getAgreement(id)?.owed;
  if (!owed || !isOpen(owed)) return;
  update(id, 'owed_closed', at, note, (draft) => {
    if (draft.owed) draft.owed.status = status;
  });
}

/* ------------------------------------------------- claims and settlements ----------------------------------------- */

/** A smaller sum that would end the dispute, offered by the creditor or the debtor. */
export function offerSettlement(
  id: Id,
  side: 'claim' | 'owed',
  amountCents: Cents,
  note: string,
  at: Ms = clock.now()
): boolean {
  const dispute = getAgreement(id)?.[side];
  if (!dispute || !isOpen(dispute) || amountCents <= 0 || amountCents >= dispute.amountCents) return false;
  update(id, 'settlement', at, note, (draft) => {
    const open = draft[side];
    if (open) open.settleForCents = Math.round(amountCents);
  });
  return true;
}

/** The player pays what is demanded, by card or from an account. */
export function payClaim(id: Id, source: PaySource): ChargeResult {
  const agreement = getAgreement(id);
  const claim = agreement?.claim;
  if (!agreement || !claim || !isOpen(claim))
    return { ok: false, reason: 'not_found', message: 'There is nothing to pay.' };
  const amountCents = claim.settleForCents ?? claim.amountCents;
  const result = pay(agreement, {
    source,
    amountCents,
    merchant: agreement.counterpartyName,
    memo: `Settlement of ${agreement.title}`,
    category: 'legal',
    ref: `agreement:${id}`
  });
  if (result.ok) closeClaim(id, claim.settleForCents ? 'settled' : 'paid', `Paid ${usd(amountCents)}`);
  return result;
}

/** Ends the dispute another way: settled for less, dismissed by the court. A settlement is paid by the caller. */
export function closeClaim(
  id: Id,
  status: 'paid' | 'settled' | 'dismissed' | 'levied',
  note: string,
  at: Ms = clock.now()
): void {
  const claim = getAgreement(id)?.claim;
  if (!claim || !isOpen(claim)) return;
  cancelTask(`claim:${id}`);
  cancelTask(`judgment:${id}`);
  update(id, 'claim_closed', at, note, (draft) => {
    if (draft.claim) draft.claim.status = status;
  });
}

/* ------------------------------------------------------ deadlines ------------------------------------------------- */

onTask('agreements.expire', ({ id }, task) => {
  if (getAgreement(id)?.status !== 'offered') return;
  update(id, 'expired', task.at, 'The offer expired', (draft) => {
    draft.status = 'expired';
  });
});

/**
 * After an absence everything of that time comes due at once. Whoever makes the other side do its part gets the chance to
 * say what was done back then before it counts as missed. The second time around the task is no longer old.
 */
const catchingUp = (task: { at: Ms }): boolean => clock.now() - task.at > 5 * MINUTE;

onTask('agreements.end', ({ id }, task) => {
  const agreement = getAgreement(id);
  if (agreement?.status !== 'signed') return;
  const { endsAt = task.at, obligations } = agreement;
  const unsettled = obligations.some(
    (o) => o.by === 'counterparty' && o.status === 'open' && !!o.dueAt && o.dueAt <= endsAt
  );
  if (unsettled && catchingUp(task)) return { retryIn: 4 * MINUTE };
  // Running out does not forgive what was already in default.
  const missed = obligations.find((o) => o.by === 'player' && o.status === 'missed');
  if (missed) return breachAgreement(id, missed.text, endsAt);
  if (agreement.noticeBy) endAgreement(id, 'terminated', 'Ended after notice', endsAt);
  else endAgreement(id, 'completed', 'Ran out as agreed', endsAt);
});

const beingRead = (obligationId: Id): boolean =>
  isScheduled(`review:${obligationId}`) || isScheduled(`early:${obligationId}`);

onTask('agreements.due', ({ id, obligationId }, task) => {
  const agreement = getAgreement(id);
  const obligation = dutyOf(agreement, obligationId);
  if (agreement?.status !== 'signed' || obligation?.status !== 'open' || isStanding(obligation)) return;
  const at = obligation.dueAt ?? task.at;
  if (at > clock.now()) return;
  if (obligation.by === 'counterparty' && catchingUp(task)) return { retryIn: 2 * MINUTE };
  // Somebody is still reading what the player sent for it: no notice of default before they are through.
  if (obligation.by === 'player' && beingRead(obligationId)) return { retryIn: MINUTE };
  const missed = update(
    id,
    'missed',
    at,
    lateNote(obligation),
    (draft) => changeDuty(draft, obligationId, (o) => void (o.status = 'missed')),
    obligationId
  );
  // What the other side misses is for the player to act on; the module that made the deal makes them deliver late.
  if (obligation.by === 'player')
    declareDefault(
      missed,
      obligation,
      at,
      `The following was due on ${day(at)} and has not been done: ${obligation.text}`
    );
});

onTask('agreements.cure', ({ id, obligationId }, task) => {
  const obligation = dutyOf(getAgreement(id), obligationId);
  if (obligation?.status === 'missed') breachAgreement(id, obligation.text, task.at);
});

onTask('agreements.claim', ({ id }, task) => {
  const agreement = getAgreement(id);
  if (agreement?.claim?.status !== 'open') return;
  const hearingAt = task.at + COURT_DATE;
  const sued = update(id, 'sued', task.at, `Sued for ${usd(agreement.claim.amountCents)}`, (draft) => {
    if (!draft.claim) return;
    draft.claim.status = 'sued';
    draft.claim.hearingAt = hearingAt;
  });
  // Where there are real courts the papers are served and the dates are theirs.
  if (tryService('law')) {
    agreements.set((s) => void delete s.items[id].claim?.hearingAt);
    return;
  }
  letter(sued, task.at, `Summons: ${agreement.counterpartyName} v. ${agreement.signedName ?? 'you'}`, [
    `We have filed a claim for ${usd(agreement.claim.amountCents)} plus costs. The hearing is on ${day(hearingAt)}. If nobody appears for you, the court can decide without you.`,
    'You can still pay or offer a settlement before that date.'
  ]);
  schedule('agreements.judgment', { id }, { at: hearingAt + DELIBERATION, key: `judgment:${id}` });
});

/** Where a court order can reach money: the fullest account of the side that signed. */
function attachable(agreement: Agreement): MoneyAccount | undefined {
  const accounts = Object.values(money.get().accounts).filter(
    ({ kind, status }) => (kind === 'checking' || kind === 'savings') && status !== 'closed'
  );
  const owner = agreement.companyId ? 'business' : 'personal';
  const own = accounts.filter((account) => account.owner === owner);
  return (own.length ? own : accounts).sort((a, b) => b.balanceCents - a.balanceCents)[0];
}

// Nobody settled, paid or won in court before the judge decided.
onTask('agreements.judgment', ({ id }, task) => {
  const agreement = getAgreement(id);
  const claim = agreement?.claim;
  if (!agreement || claim?.status !== 'sued') return;
  const total = claim.amountCents + COURT_COSTS;
  const account = attachable(agreement);
  if (account)
    debit({
      accountId: account.id,
      amountCents: total,
      merchant: `Court levy: ${agreement.counterpartyName}`,
      memo: `Judgment, ${agreement.title}`,
      category: 'legal',
      ref: `agreement:${id}`,
      at: task.at
    });
  closeClaim(id, 'levied', `Default judgment: ${usd(total)} including costs`, task.at);
});
