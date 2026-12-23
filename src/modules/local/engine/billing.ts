import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { rng } from '@/kernel/rng';
import { cancelTask, onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { getAgreement, payObligation } from '@/world/agreements';
import { noteAbout } from '@/world/actors';
import { charge } from '@/world/money';
import { cash, round, toCents } from './money';
import * as notices from './notices';
import {
  accountById,
  billById,
  billsOf,
  cycleEnd,
  homeAccounts,
  inOfficeHours,
  isUtility,
  local,
  owedOn,
  portalUrl,
  providerOf,
  rateFor,
  tariffFor
} from './state';
import { sum } from './tariffs';
import { measured, readServers } from './usage';
import type { Arrears, Bill, ComingBill } from '@/contracts/bills';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { ChargeResult, PaySource } from '@/contracts/money';
import type { Account, LocalBill } from './state';
import type { Line } from './tariffs';

type Step = 'remind' | 'due' | 'late' | 'final' | 'cut' | 'collect';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** A billing period ends: the meter is read, the bill goes out. */
    'local.cycle': { accountId: Id };
    /** The next thing that happens to a bill nobody has paid. */
    'local.bill': { billId: Id; step: Step };
    /** The crew is there, or the line is switched back on. */
    'local.reconnect': { accountId: Id };
  }
}

/** Days after the due date. */
const PATIENCE: Record<
  'supply' | 'plan' | 'home' | 'authority',
  Record<Exclude<Step, 'remind' | 'due'>, number>
> = {
  supply: { late: 1, final: 12, cut: 24, collect: 70 },
  plan: { late: 1, final: 7, cut: 14, collect: 60 },
  home: { late: 5, final: 14, cut: 45, collect: 60 },
  authority: { late: 1, final: 30, cut: 1000, collect: 60 }
};
const patienceFor = (kind: Bill['kind']): (typeof PATIENCE)['supply'] =>
  kind === 'rent' || kind === 'mortgage'
    ? PATIENCE.home
    : kind === 'tax' || kind === 'fine'
      ? PATIENCE.authority
      : kind === 'internet' || kind === 'mobile' || kind === 'other'
        ? PATIENCE.plan
        : PATIENCE.supply;

const key = (billId: Id): string => `local:bill:${billId}`;
const plan = (billId: Id, step: Step, at: Ms): void => {
  schedule('local.bill', { billId, step }, { at, key: key(billId) });
};

function change(billId: Id, edit: (draft: LocalBill) => void): LocalBill {
  local.set((s) => {
    const draft = s.bills.find(({ id }) => id === billId);
    if (draft) edit(draft);
  });
  return billById(billId) as LocalBill;
}
const announce = (bill: LocalBill): void => bus.emit('bill.changed', { bill: published(bill) });

export const editAccount = (id: Id, edit: (draft: Account) => void): void =>
  local.set((s) => {
    if (s.accounts[id]) edit(s.accounts[id]);
  });

/** What other modules see of a bill. */
export const published = ({
  id,
  issuer,
  issuerId,
  kind,
  account,
  from,
  to,
  amountCents,
  issuedAt,
  dueAt,
  status,
  paidAt,
  local: printed,
  url
}: LocalBill): Bill => ({
  id,
  issuer,
  issuerId,
  kind,
  account,
  from,
  to,
  amountCents,
  issuedAt,
  dueAt,
  status,
  paidAt,
  local: printed,
  url
});

/* ------------------------------------------------------- issuing -------------------------------------------------- */

export function openCycle(account: Account, after: Ms): void {
  schedule(
    'local.cycle',
    { accountId: account.id },
    { at: cycleEnd(account, after), key: `local:cycle:${account.id}` }
  );
}

/** Consumption of the twelve periods before, by the same meter that counts today. */
function historyOf(account: Account, to: Ms, kind = account.kind): LocalBill['history'] {
  const tariff = tariffFor(account, kind);
  if (!tariff?.unit) return [];
  return Array.from({ length: 13 }, (_, i) => {
    const end = cycleEnd(account, to - 12 * HOUR, i - 12);
    const start = cycleEnd(account, to - 12 * HOUR, i - 13);
    return { to: end, quantity: measured(account, tariff.unit, start, end, kind).quantity };
  });
}

export interface Issue {
  account: Account;
  from: Ms;
  to: Ms;
  /** Without them they follow from the tariff. */
  lines?: Line[];
  kind?: Bill['kind'];
  dueAt?: Ms;
  part?: LocalBill['part'];
  /** Paid before the game began. */
  paidAt?: Ms;
}

/** Reads the meter and prints a bill. From then on its amount never changes. */
export function issue({
  account,
  from,
  to,
  lines,
  kind = account.kind,
  dueAt,
  part,
  paidAt
}: Issue): LocalBill {
  const tariff = lines ? undefined : tariffFor(account);
  const rate = rateFor(account);
  const provider = providerOf(account);
  const days = Math.max(1, Math.round((to - from) / DAY));
  if (account.kind === 'electricity') readServers(clock.now());
  const used = tariff?.unit ? measured(account, tariff.unit, from, to) : undefined;
  const gasTariff = lines || !account.also ? undefined : tariffFor(account, account.also);
  const gas = gasTariff && measured(account, gasTariff.unit, from, to, account.also).quantity;
  const main = tariff?.lines({
    quantity: used?.quantity ?? 0,
    peakShare: used?.peakShare,
    days,
    perUsd: rate,
    fees: account.fees
  }) ?? [
    ...(account.fixed
      ? [{ section: 'Charges', label: account.fixed.label, amount: account.fixed.amount }]
      : []),
    ...account.fees.map((fee) => ({ section: 'Charges', ...fee }))
  ];
  const printed: Line[] = lines ?? [
    ...main,
    ...(gasTariff?.lines({ quantity: gas ?? 0, days, perUsd: rate }) ?? []).map((line) => ({
      ...line,
      section: line.section.startsWith('Gas') ? line.section : `Gas: ${line.section.toLowerCase()}`
    }))
  ];
  const amount = Math.max(0, sum(printed, account.currency));
  const last = billsOf(account.id).find((bill) => !bill.part && !bill.replaced);
  const previous = last?.usage?.current ?? account.meterStart;
  const bill: LocalBill = {
    id: newId('bill'),
    accountId: account.id,
    issuer: account.issuer,
    issuerId: account.issuerId,
    kind,
    account: account.number,
    from,
    to,
    amountCents: toCents(amount, account.currency, rate),
    issuedAt: to,
    dueAt: dueAt ?? dueAfter(kind, to, tariff?.dueDays),
    status: paidAt ? 'paid' : 'open',
    paidAt,
    local: { currency: account.currency, amount },
    url: provider && portalUrl(provider),
    currency: account.currency,
    perUsd: rate,
    lines: printed,
    usage: used &&
      tariff && {
        ...used,
        unit: tariff.unit,
        previous,
        current: round(previous + used.quantity, 'USD')
      },
    history: lines ? [] : historyOf(account, to),
    gas:
      gasTariff && gas !== undefined
        ? { quantity: gas, unit: gasTariff.unit, history: historyOf(account, to, account.also) }
        : undefined,
    before: last
      ? {
          total: last.local?.amount ?? 0,
          paid: last.status === 'paid' ? (last.local?.amount ?? 0) : 0
        }
      : paidAt
        ? { total: amount, paid: amount }
        : undefined,
    part,
    notified: []
  };
  local.set((s) => {
    s.bills.push(bill);
    if (!lines && s.accounts[account.id]) s.accounts[account.id].fees = [];
  });
  if (!paidAt) follow(bill, to);
  announce(bill);
  return bill;
}

/** Puts a bill on the track that ends in payment or in the dark. */
export function follow(bill: LocalBill, at: Ms): void {
  if (bill.status === 'paid' || bill.replaced) return;
  const remindAt = bill.dueAt - 3 * DAY;
  if (remindAt > at) plan(bill.id, 'remind', remindAt);
  else plan(bill.id, 'due', Math.max(at, bill.dueAt));
}

onTask('local.cycle', ({ accountId }, { at }) => {
  const account = accountById(accountId);
  if (!account || account.status === 'closed') return;
  const from = cycleEnd(account, at - 12 * HOUR, -1);
  openCycle(account, at + HOUR);
  // Nobody bills a line that was dead for the whole period, except whoever rents out the walls.
  if (account.status === 'cut' && account.since <= from && isUtility(account.kind)) return;
  // Nor does a landlord who has changed the locks.
  if (account.status === 'cut' && account.kind === 'rent') return;
  const bill = issue({ account, from: Math.max(from, account.openedAt), to: at });
  if (bill.amountCents > 0) notices.ready(account, bill, at);
  else settle(bill, at);
});

/* ------------------------------------------------------- paying --------------------------------------------------- */

const NOTHING: ChargeResult = { ok: false, reason: 'not_found', message: 'This bill has already been paid.' };

/** The payment duty of a lease this bill stands for. */
const dutyOf = (account: Account | undefined): { agreementId: Id; obligationId: Id } | undefined => {
  const agreement = account?.agreementId ? getAgreement(account.agreementId) : undefined;
  const duty = agreement?.obligations.find(
    ({ by, check, everyMs }) => by === 'player' && check?.kind === 'payment' && everyMs
  );
  return agreement?.status === 'signed' && duty
    ? { agreementId: agreement.id, obligationId: duty.id }
    : undefined;
};

export function pay(billId: Id, source: PaySource, at: Ms = clock.now()): ChargeResult {
  const bill = billById(billId);
  if (!bill || !isDueNow(bill)) return NOTHING;
  const account = accountById(bill.accountId);
  const duty = dutyOf(account);
  if (duty) {
    const paid = payObligation(duty.agreementId, duty.obligationId, source, at);
    // `agreement.changed` has settled the bill already.
    if (paid.ok && billById(billId)?.status !== 'paid') settle(bill, at);
    return paid;
  }
  const result = charge({
    source,
    amountCents: bill.amountCents,
    merchant: bill.issuer,
    memo: `Account ${bill.account}`,
    category: bill.kind === 'tax' ? 'taxes' : bill.kind === 'fine' ? 'fees' : 'utilities',
    ref: `bill:${bill.id}`,
    at
  });
  if (result.ok) settle(bill, at);
  return result;
}
const isDueNow = (bill: LocalBill): boolean => bill.status !== 'paid' && !bill.replaced;

function settle(bill: LocalBill, at: Ms): void {
  cancelTask(key(bill.id));
  const late = bill.status !== 'open';
  const paid = change(bill.id, (draft) => {
    draft.status = 'paid';
    draft.paidAt = at;
  });
  announce(paid);
  const account = accountById(bill.accountId);
  if (!account) return;
  if (bill.amountCents > 0) notices.received(account, paid, at);
  if (late && bill.issuerId) noteAbout(bill.issuerId, 'The player paid what was overdue.', 2, 0);
  restoreIfPaid(account.id, at);
}

/** Nothing is owed on a bill any more, and the money did not come here. */
export function close(billId: Id, how: 'paid' | 'discharged', at: Ms): void {
  const bill = billById(billId);
  if (!bill || !isDueNow(bill)) return;
  cancelTask(key(billId));
  announce(
    change(billId, (draft) => {
      draft.status = 'paid';
      draft.paidAt = at;
      if (how === 'discharged') draft.replaced = true;
    })
  );
  restoreIfPaid(bill.accountId, at);
}

/** Everything overdue is paid: the line comes back, for a fee and not at once. */
export function restoreIfPaid(accountId: Id, at: Ms): boolean {
  const account = accountById(accountId);
  if (account?.status !== 'cut' || owedOn(accountId).some(({ status }) => status !== 'open')) return false;
  const remote = account.kind === 'internet' || account.kind === 'mobile';
  const r = rng(`${account.id}:${account.since}`);
  const backAt = remote
    ? at + r.float(0.4, 2.5) * HOUR
    : inOfficeHours(at + r.float(2, 5) * HOUR) + r.float(1, 6) * HOUR;
  const fee = tariffFor(account)?.reconnection ?? 0;
  editAccount(accountId, (draft) => {
    draft.status = 'reconnecting';
    draft.backAt = backAt;
    if (fee) draft.fees.push({ label: 'Reconnection fee', amount: fee });
  });
  schedule('local.reconnect', { accountId }, { at: backAt, key: `local:back:${accountId}` });
  notices.reconnecting(accountById(accountId) as Account, fee, at);
  return true;
}

onTask('local.reconnect', ({ accountId }, { at }) => {
  if (accountById(accountId)?.status !== 'reconnecting') return;
  editAccount(accountId, (draft) => {
    draft.status = 'active';
    draft.since = at;
    delete draft.backAt;
  });
  notices.restored(accountById(accountId) as Account, at);
  bus.emit('local.supply', { at });
});

declare module '@/kernel/bus' {
  interface WorldEvents {
    /** Something at home was cut off or came back. */
    'local.supply': { at: Ms };
  }
}

/** When a bill for a period is due. Rent for a month is due on its first day. */
const dueAfter = (kind: Bill['kind'], issuedAt: Ms, dueDays = 21): Ms =>
  kind === 'rent' || kind === 'mortgage' ? cycleEnd({ day: 1 }, issuedAt) : issuedAt + dueDays * DAY;

const openAccounts = (): Account[] =>
  Object.values(local.get().accounts).filter(({ status }) => status !== 'closed');

export function coming(until: Ms, now: Ms = clock.now()): ComingBill[] {
  const found: ComingBill[] = [];
  for (const account of openAccounts()) {
    const bills = billsOf(account.id).filter(({ replaced }) => !replaced);
    const entry = (kind: Bill['kind'], amount: number, dueAt: Ms): void =>
      void found.push({
        issuer: account.issuer,
        kind,
        dueAt,
        amountCents: toCents(amount, account.currency, rateFor(account)),
        price: cash(amount, account.currency),
        autopay: !!account.autopay
      });
    for (const { status, kind, local: printed, dueAt } of bills)
      if (status === 'open' && dueAt <= until) entry(kind, printed?.amount ?? 0, dueAt);
    // The first rent of the game has no bill before it, but it is known.
    const usual = account.fixed?.amount ?? bills.find(({ part }) => !part)?.local?.amount;
    // A dead line is not billed; whoever rents out the walls goes on.
    if (!usual || (account.status === 'cut' && isUtility(account.kind))) continue;
    const dueDays = tariffFor(account)?.dueDays;
    for (let at = cycleEnd(account, now); ; at = cycleEnd(account, at + HOUR)) {
      const dueAt = dueAfter(account.kind, at, dueDays);
      if (dueAt > until) break;
      entry(account.kind, usual, dueAt);
    }
  }
  return found.sort((a, b) => a.dueAt - b.dueAt);
}

export function arrears(now: Ms = clock.now()): Arrears[] {
  return openAccounts()
    .flatMap((account): Arrears[] => {
      const oldest = owedOn(account.id)
        .filter(({ status }) => status !== 'open')
        .at(-1);
      if (!oldest) return [];
      const patience = patienceFor(oldest.kind);
      const cutAt = oldest.dueAt + patience.cut * DAY;
      const cut = account.status === 'cut';
      // A lease has deadlines of its own, and an authority does not cut anything off.
      const warned =
        now >= oldest.dueAt + patience.final * DAY &&
        !account.agreementId &&
        oldest.kind !== 'tax' &&
        oldest.kind !== 'fine';
      return [
        {
          billId: oldest.id,
          issuer: account.issuer,
          kind: oldest.kind,
          price: cash(oldest.local?.amount ?? 0, oldest.currency),
          dueAt: oldest.dueAt,
          stage: cut ? 'cut' : oldest.status === 'collections' ? 'collections' : warned ? 'final' : 'late',
          ...(cut ? { at: account.since } : warned && { at: cutAt })
        }
      ];
    })
    .sort((a, b) => a.dueAt - b.dueAt);
}

export function payByItself(source: PaySource): void {
  const now = clock.now();
  for (const account of openAccounts()) {
    if (!account.autopay) editAccount(account.id, (draft) => void (draft.autopay = source));
    // Their day has passed: nobody would collect them any more. What the player disputes is left alone.
    for (const bill of owedOn(account.id).reverse())
      if ((bill.status !== 'open' || bill.dueAt <= now) && (bill.holdUntil ?? 0) <= now)
        pay(bill.id, source, now);
  }
}

/* -------------------------------------------------- when nobody pays ---------------------------------------------- */

onTask('local.bill', ({ billId, step }, { at }) => {
  const bill = billById(billId);
  if (!bill || !isDueNow(bill)) return;
  const account = accountById(bill.accountId);
  if (!account) return;
  if (bill.holdUntil && bill.holdUntil > at) return plan(billId, step, bill.holdUntil);
  const owedForGood = bill.kind === 'tax' || bill.kind === 'fine';
  const shield = owedForGood ? undefined : tryService('insolvency')?.shield('person', bill.issuedAt);
  if (shield === 'discharged') return close(billId, 'discharged', at);
  if (shield === 'stayed') return plan(billId, step, at + 7 * DAY);
  const patience = patienceFor(bill.kind);
  const after = (next: Exclude<Step, 'remind' | 'due'>): void =>
    plan(billId, next, Math.max(at + HOUR, bill.dueAt + patience[next] * DAY));
  // The deadlines of a lease and what follows from missing them are watched by the contract itself.
  const leased = !!account.agreementId;
  switch (step) {
    case 'remind':
      if (!account.autopay) notices.reminder(account, bill, at);
      return plan(billId, 'due', bill.dueAt);
    case 'due': {
      if (account.autopay) {
        const result = pay(billId, account.autopay, at);
        if (result.ok) return;
        notices.autopayFailed(account, bill, result.message, at);
      }
      return after('late');
    }
    case 'late': {
      const late = change(billId, (draft) => void (draft.status = 'overdue'));
      announce(late);
      if (leased) return;
      const fee =
        account.fixed && bill.kind === 'rent'
          ? round((bill.local?.amount ?? 0) * 0.05, bill.currency)
          : bill.kind === 'tax' || bill.kind === 'fine'
            ? round((bill.local?.amount ?? 0) * 0.1, bill.currency)
            : (tariffFor(account)?.lateFee(bill.local?.amount ?? 0) ?? 0);
      if (fee)
        editAccount(account.id, (draft) => void draft.fees.push({ label: 'Late Payment Fee', amount: fee }));
      if (bill.issuerId)
        noteAbout(bill.issuerId, `The player did not pay the ${bill.kind} bill on time.`, -4, 0);
      notices.overdue(account, late, fee, at);
      if (bill.kind === 'rent' && account.issuerId)
        tryService('agency')?.stir({
          actorIds: [account.issuerId],
          about: `The rent the player owes you did not arrive. It was due on ${notices.day(bill.dueAt)}.`,
          within: DAY
        });
      return after('final');
    }
    case 'final':
      if (account.status === 'cut' && bill.kind === 'rent') return after('collect');
      // Nothing is left that could be cut off at a home one has moved out of.
      if (account.status === 'closed' && !owedForGood) return after('collect');
      notices.final(account, bill, bill.dueAt + patience.cut * DAY, at);
      return after(owedForGood ? 'collect' : 'cut');
    case 'cut':
      if (account.status === 'active') cutOffAccount(account, bill, at);
      return after('collect');
    case 'collect': {
      const lost = change(billId, (draft) => void (draft.status = 'collections'));
      announce(lost);
      notices.collections(account, lost, at);
    }
  }
});

function cutOffAccount(account: Account, bill: LocalBill, at: Ms): void {
  editAccount(account.id, (draft) => {
    draft.status = 'cut';
    draft.since = at;
  });
  notices.cut(accountById(account.id) as Account, bill, at);
  bus.emit('local.supply', { at });
}

/* --------------------------------------------- what a company can agree to ---------------------------------------- */

/** Nobody chases the bill until then. */
export function hold(billId: Id, until: Ms, dispute?: string, at: Ms = clock.now()): void {
  const bill = change(billId, (draft) => {
    draft.holdUntil = Math.max(draft.holdUntil ?? 0, until);
    if (dispute) draft.dispute = { reason: dispute, at };
  });
  announce(bill);
}

/** Takes money off the next bill, or adds it. */
export const adjust = (accountId: Id, label: string, amount: number): void =>
  editAccount(accountId, (draft) => void draft.fees.push({ label, amount }));

/** Prints a bill again after the company found it wrong. */
export function correct(
  billId: Id,
  amount: number,
  why: string,
  at: Ms = clock.now()
): LocalBill | undefined {
  const bill = billById(billId);
  const account = bill && accountById(bill.accountId);
  if (!bill || !account || !isDueNow(bill)) return undefined;
  cancelTask(key(billId));
  change(billId, (draft) => {
    draft.replaced = true;
    if (draft.dispute) draft.dispute.outcome = why;
  });
  const lines = [
    ...bill.lines,
    { section: 'Adjustments', label: why, amount: round(amount - (bill.local?.amount ?? 0), bill.currency) }
  ];
  const next = issue({
    account,
    from: bill.from,
    to: bill.to,
    lines,
    kind: bill.kind,
    dueAt: Math.max(bill.dueAt, at + 7 * DAY)
  });
  return change(next.id, (draft) => {
    draft.usage = bill.usage;
    draft.history = bill.history;
    draft.gas = bill.gas;
    draft.before = bill.before;
  });
}

/**
 * Spreads everything that is overdue over months. The old bills are replaced by instalments; the first one is due at
 * once, and paying it brings a dead line back.
 */
export function arrange(accountId: Id, months: number, at: Ms = clock.now()): LocalBill[] | string {
  const account = accountById(accountId);
  const open = owedOn(accountId).filter(({ part }) => !part);
  if (!account || !open.length) return 'nothing is owed on this account';
  if (owedOn(accountId).some(({ part }) => part)) return 'there is a payment arrangement already';
  if (account.agreementId) return 'the lease does not allow instalments';
  const parts = Math.min(12, Math.max(2, Math.round(months)));
  const total = sum(
    open.map(({ local: printed }) => ({ amount: printed?.amount ?? 0 })),
    account.currency
  );
  for (const { id } of open) {
    cancelTask(key(id));
    change(id, (draft) => void (draft.replaced = true));
  }
  const each = round(total / parts, account.currency);
  return Array.from({ length: parts }, (_, i) => {
    const amount = i === parts - 1 ? round(total - each * (parts - 1), account.currency) : each;
    const bill = issue({
      account,
      from: open[open.length - 1].from,
      to: at,
      lines: [{ section: 'Payment arrangement', label: `Instalment ${i + 1} of ${parts}`, amount }],
      dueAt: at + (2 + i * 30) * DAY,
      part: { of: parts, index: i + 1 }
    });
    // Until the first part is paid a line that was cut stays cut.
    return i === 0 && account.status === 'cut'
      ? change(bill.id, (draft) => void (draft.status = 'overdue'))
      : bill;
  });
}

/** The customer leaves: a last bill up to the day, and nothing after. */
export function closeAccount(accountId: Id, at: Ms = clock.now()): void {
  const account = accountById(accountId);
  if (!account || account.status === 'closed') return;
  cancelTask(`local:cycle:${accountId}`);
  cancelTask(`local:back:${accountId}`);
  const from = Math.max(cycleEnd(account, at, -1), account.openedAt);
  if (isUtility(account.kind) && account.status === 'active' && at - from > DAY) {
    const bill = issue({ account, from, to: at });
    notices.ready(account, bill, at, true);
  }
  editAccount(accountId, (draft) => {
    draft.status = 'closed';
    draft.since = at;
  });
}

export const cutKinds = (): Bill['kind'][] => {
  const accounts = homeAccounts();
  if (accounts.some(({ kind, status }) => (kind === 'rent' || kind === 'mortgage') && status === 'cut'))
    return ['electricity', 'gas', 'water', 'internet'];
  return accounts
    .filter(({ status, kind }) => status !== 'active' && isUtility(kind))
    .flatMap(({ kind, also }) => (also ? [kind, also] : [kind]));
};

/** Rent of leased premises is a duty of the contract and a bill at the same time: whichever is paid settles both. */
export function followLeases(): Unsubscribe {
  return bus.on('agreement.changed', ({ agreement, event, obligationId }) => {
    const account = Object.values(local.get().accounts).find(
      ({ agreementId }) => agreementId === agreement.id
    );
    if (!account) return;
    if (event === 'met') {
      const duty = agreement.obligations.find(({ id }) => id === obligationId);
      const oldest = owedOn(account.id).at(-1);
      if (duty?.check?.kind === 'payment' && duty.everyMs && oldest) settle(oldest, clock.now());
    }
    if (['terminated', 'breached', 'completed'].includes(event)) {
      for (const { id } of owedOn(account.id)) {
        // What is still owed is part of the landlord's claim now.
        cancelTask(key(id));
        change(id, (draft) => void (draft.replaced = true));
      }
      closeAccount(account.id);
      local.set(
        (s) => void (s.premises = s.premises.filter(({ agreementId }) => agreementId !== agreement.id))
      );
    }
  });
}
