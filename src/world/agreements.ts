import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { cancelTask, onTask, schedule } from '@/kernel/scheduler';
import { createSlice } from '@/kernel/slice';
import { noteAbout } from './actors';
import { deliverEmail } from './comms';
import { charge, debit, money, usd } from './money';
import type { Agreement, AgreementEvent, Claim, Obligation } from '@/contracts/agreements';
import type { ChargeResult, MoneyAccount, PaySource } from '@/contracts/money';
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
      (a, index) => index < 200 || a.status === 'signed' || (a.claim && isOpen(a.claim))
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

const isOpen = (claim: Claim): boolean => claim.status === 'open' || claim.status === 'sued';

export const getAgreement = (id: Id): Agreement | undefined => agreements.get().items[id];
export const useAgreements = (): Agreement[] =>
  agreements.use(({ items }) => Object.values(items).sort((a, b) => b.offeredAt - a.offeredAt));
export const agreementsWith = (actorId: Id): Agreement[] =>
  Object.values(agreements.get().items).filter(({ counterpartyId }) => counterpartyId === actorId);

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

/** A formal letter from the other side: these are form letters in reality too, so code writes them from the contract. */
function letter(agreement: Agreement, at: Ms, subject: string, paragraphs: string[]): void {
  deliverEmail({
    from: {
      name: agreement.counterpartyName,
      email: agreement.counterpartyEmail ?? 'notices@docusign.net'
    },
    actorId: agreement.counterpartyId,
    subject,
    text: [...paragraphs, `Regarding: ${agreement.title}`, agreement.counterpartyName].join('\n\n'),
    category: 'primary',
    important: true,
    at
  });
}

const day = (at: Ms): string => new Date(at).toLocaleDateString('en-US', { dateStyle: 'long' });

type Offer = Omit<
  Agreement,
  'id' | 'status' | 'offeredAt' | 'obligations' | 'log' | 'signedAt' | 'signedName' | 'endedAt' | 'claim'
> & { obligations: Omit<Obligation, 'id' | 'status'>[]; at?: Ms };

/** Puts a contract in front of the player. They read and sign (or decline) it in DocuSign; until then nothing binds. */
export function offerAgreement({ obligations, at = clock.now(), ...offer }: Offer): Agreement {
  const id = newId('agr');
  agreements.set((s) => {
    s.items[id] = {
      ...offer,
      id,
      obligations: obligations.map((o) => ({ ...o, id: newId('obl'), status: 'open' })),
      status: 'offered',
      offeredAt: at,
      log: [{ at, text: `Sent by ${offer.counterpartyName}` }]
    };
  });
  if (offer.expiresAt) schedule('agreements.expire', { id }, { at: offer.expiresAt, key: `expire:${id}` });
  const agreement = agreements.get().items[id];
  bus.emit('agreement.changed', { agreement, event: 'offered' });
  return agreement;
}

const watch = (id: Id, { id: obligationId, dueAt }: Obligation): void => {
  if (dueAt)
    schedule('agreements.due', { id, obligationId }, { at: dueAt, key: `due:${id}:${obligationId}` });
};

export function signAgreement(id: Id, signedName: string): Agreement | null {
  const offered = getAgreement(id);
  const now = clock.now();
  if (offered?.status !== 'offered' || (offered.expiresAt && offered.expiresAt < now)) return null;
  cancelTask(`expire:${id}`);
  const agreement = update(id, 'signed', now, `Signed by ${signedName}`, (draft) => {
    draft.status = 'signed';
    draft.signedAt = now;
    draft.signedName = signedName;
  });
  agreement.obligations.forEach((obligation) => watch(id, obligation));
  if (agreement.endsAt) schedule('agreements.end', { id }, { at: agreement.endsAt, key: `end:${id}` });
  return agreement;
}

export function declineAgreement(id: Id, reason?: string): void {
  if (getAgreement(id)?.status !== 'offered') return;
  cancelTask(`expire:${id}`);
  update(id, 'declined', clock.now(), reason ? `Declined: ${reason}` : 'Declined', (draft) => {
    draft.status = 'declined';
  });
}

/** Called by the module that can tell: the post is up, the money arrived. Also puts a missed one right in time. */
export function meetObligation(id: Id, obligationId: Id, note?: string): void {
  const agreement = getAgreement(id);
  const obligation = agreement?.obligations.find((o) => o.id === obligationId);
  if (agreement?.status !== 'signed' || !obligation || obligation.status === 'waived') return;
  if (obligation.status === 'met') return;
  cancelTask(`due:${id}:${obligationId}`);
  cancelTask(`cure:${id}:${obligationId}`);
  const { dueAt, everyMs } = obligation;
  const next = dueAt && everyMs ? dueAt + everyMs : undefined;
  const updated = update(
    id,
    'met',
    clock.now(),
    note ?? `Done: ${obligation.text}`,
    (draft) => {
      const o = draft.obligations.find((item) => item.id === obligationId);
      if (!o) return;
      o.status = next ? 'open' : 'met';
      if (next) o.dueAt = next;
    },
    obligationId
  );
  const again = updated.obligations.find((o) => o.id === obligationId);
  if (next && again) watch(id, again);
  else if (updated.obligations.every(({ status }) => status === 'met' || status === 'waived'))
    if (!updated.endsAt) endAgreement(id, 'completed', 'Everything agreed was done');
}

/** Ends it without a breach: it ran out, or one side gave notice as the contract allows. */
export function endAgreement(id: Id, status: 'completed' | 'terminated', note: string): void {
  const agreement = getAgreement(id);
  if (agreement?.status !== 'signed') return;
  stopWatching(agreement);
  update(id, status, clock.now(), note, (draft) => {
    draft.status = status;
    draft.endedAt = clock.now();
  });
}

function stopWatching(agreement: Agreement): void {
  cancelTask(`end:${agreement.id}`);
  for (const { id } of agreement.obligations) {
    cancelTask(`due:${agreement.id}:${id}`);
    cancelTask(`cure:${agreement.id}:${id}`);
  }
}

/** The player broke it: a deadline that was never made good, or something the contract forbids. Damages fall due. */
export function breachAgreement(id: Id, what: string, at: Ms = clock.now()): void {
  const agreement = getAgreement(id);
  if (agreement?.status !== 'signed') return;
  stopWatching(agreement);
  const { penaltyCents, counterpartyId, counterpartyName, title } = agreement;
  const claim: Claim | undefined = penaltyCents
    ? { amountCents: penaltyCents, reason: what, dueAt: at + TIME_TO_PAY, status: 'open' }
    : undefined;
  noteAbout(counterpartyId, `The player broke our contract "${title}": ${what}`, -25, 0);
  const broken = update(id, 'breached', at, `Terminated for breach: ${what}`, (draft) => {
    draft.status = 'breached';
    draft.endedAt = at;
    draft.claim = claim;
  });
  letter(broken, at, `Termination of ${title}`, [
    `${counterpartyName} terminates this agreement with immediate effect because of a material breach: ${what}`,
    claim
      ? `Under the agreement you owe ${usd(claim.amountCents)}. Payment is due by ${day(claim.dueAt)}. If it is not received by then, we will file a claim in court without further notice.`
      : 'We reserve all rights.'
  ]);
  if (claim) schedule('agreements.claim', { id }, { at: claim.dueAt, key: `claim:${id}` });
}

/** The player pays what is demanded, by card or from an account. */
export function payClaim(id: Id, source: PaySource): ChargeResult {
  const agreement = getAgreement(id);
  const claim = agreement?.claim;
  if (!agreement || !claim || !isOpen(claim))
    return { ok: false, reason: 'not_found', message: 'There is nothing to pay.' };
  const result = charge({
    source,
    amountCents: claim.amountCents,
    merchant: agreement.counterpartyName,
    memo: `Settlement of ${agreement.title}`,
    category: 'legal',
    ref: `agreement:${id}`
  });
  if (result.ok) closeClaim(id, 'paid', `Paid ${usd(claim.amountCents)}`);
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

onTask('agreements.end', ({ id }, task) => {
  if (getAgreement(id)?.status !== 'signed') return;
  update(id, 'completed', task.at, 'Ran out as agreed', (draft) => {
    draft.status = 'completed';
    draft.endedAt = task.at;
  });
});

onTask('agreements.due', ({ id, obligationId }, task) => {
  const agreement = getAgreement(id);
  const obligation = agreement?.obligations.find((o) => o.id === obligationId);
  if (agreement?.status !== 'signed' || obligation?.status !== 'open') return;
  const missed = update(
    id,
    'missed',
    task.at,
    `Not done in time: ${obligation.text}`,
    (draft) => {
      const o = draft.obligations.find((item) => item.id === obligationId);
      if (o) o.status = 'missed';
    },
    obligationId
  );
  // The other side's own deadlines are the business of the module that made the deal.
  if (obligation.by !== 'player') return;
  const cureBy = task.at + (missed.cureMs ?? CURE);
  noteAbout(missed.counterpartyId, `The player missed a contract deadline: ${obligation.text}`, -8, 0);
  letter(missed, task.at, `Notice of default: ${missed.title}`, [
    `The following was due on ${day(task.at)} and has not been done: ${obligation.text}`,
    `You have until ${day(cureBy)} to put this right. If it is not, the agreement ends for breach${missed.penaltyCents ? ` and damages of ${usd(missed.penaltyCents)} become payable` : ''}.`
  ]);
  schedule('agreements.cure', { id, obligationId }, { at: cureBy, key: `cure:${id}:${obligationId}` });
});

onTask('agreements.cure', ({ id, obligationId }, task) => {
  const obligation = getAgreement(id)?.obligations.find((o) => o.id === obligationId);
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
