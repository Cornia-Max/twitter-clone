import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { actorCard, getActor } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { activeEmployees, companies, endEmployment, saveCompany } from '@/world/company';
import { mail } from '@/world/comms';
import { holdingOf, setHolding } from '@/world/holdings';
import { publishHeadline } from '@/world/headlines';
import { recall, record } from '@/world/journal';
import { cancelSubscription, money, resolveSource, usd } from '@/world/money';
import { getPlayer } from '@/world/player';
import { accountOf, give, mainAccount, setAccount, setCard, take } from '../accounts';
import { addBankingDays, atHour, monthsLater } from '../calendar';
import { changeDebt } from '../collections';
import { longDate } from '../notice';
import { bank } from '../state';
import { assetsOf, monthlyFlow, protect } from './estate';
import { collect, courtMail, enter, revive, tellCreditors } from './papers';
import { confirmation, distribute, EXEMPTION, liquidationPercent, monthlyPlanPayment } from './rules';
import { caseOf, changeCase, court, isRunning } from './state';
import type { Ability } from '@/contracts/actors';
import type { Cents, Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Visit } from '@/contracts/outside';
import type { Asset, BankruptcyCase, Vote } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'bank.case': { caseId: Id };
  }
}

export const MEETING = 'bankruptcy.meeting';
/** The debtor has this long to come up with a plan of their own, and this many tries. */
const PLAN_TIME = 120 * DAY;
const MOST_PLANS = 3;

const next = (id: Id, at: Ms): void => {
  changeCase(id, (c) => void (c.nextAt = at));
  schedule('bank.case', { caseId: id }, { at, key: `case:${id}` });
};
/** Files something and tells the debtor. */
function rule(id: Id, title: string, text: string, at: Ms): void {
  enter(id, title, text, at);
  courtMail(caseOf(id)!, { title, text }, at);
}

/* ------------------------------------------------ chapter 7: the estate ------------------------------------------- */

/** From the moment of filing, cash above the exemptions belongs to the estate. */
export function sweepCash(id: Id, at: Ms): void {
  const c = caseOf(id);
  if (!c) return;
  let taken = 0;
  for (const asset of c.schedules.assets) {
    const account = asset.kind === 'cash' ? accountOf(asset.ref) : undefined;
    const cents = Math.min(asset.cents - asset.exemptCents, account?.balanceCents ?? 0);
    if (!account || cents <= 0) continue;
    take(account.id, {
      amountCents: cents,
      merchant: `TRUSTEE ${c.trustee.toUpperCase()}`,
      memo: `Case ${c.number}`,
      category: 'legal',
      ref: `case:${id}`,
      at
    });
    taken += cents;
  }
  if (!taken) return;
  changeCase(id, (d) => void (d.estateCents += taken));
  enter(id, `Notice of Turnover: ${usd(taken)} from bank accounts of the debtor`, undefined, at);
}

function winDown(c: BankruptcyCase, at: Ms): void {
  if (c.debtor !== 'company') return;
  for (const employee of activeEmployees())
    endEmployment(employee.id, 'fired', `${c.name} is being liquidated in chapter 7.`);
  for (const sub of Object.values(money.get().subscriptions))
    if (sub.status !== 'canceled' && resolveSource(sub.source).account?.owner === 'business')
      cancelSubscription(sub.id);
  // Whatever still came in since the filing goes to the estate as well.
  let late = 0;
  for (const account of Object.values(money.get().accounts)) {
    if (account.owner !== 'business' || account.status === 'closed') continue;
    if (account.balanceCents > 0) {
      late += account.balanceCents;
      take(account.id, {
        amountCents: account.balanceCents,
        merchant: `TRUSTEE ${c.trustee.toUpperCase()}`,
        category: 'legal',
        ref: `case:${c.id}`,
        at
      });
    }
    setAccount(account.id, { status: 'closed' });
    for (const card of Object.values(money.get().cards))
      if (card.accountId === account.id) setCard(card.id, { frozen: true });
  }
  changeCase(c.id, (d) => void (d.estateCents += late));
}

/** The trustee sells what the law does not protect. */
async function sellAssets(c: BankruptcyCase, at: Ms): Promise<void> {
  const sold: string[] = [];
  let proceeds = 0;
  for (const asset of c.schedules.assets) {
    const free = asset.cents - asset.exemptCents;
    if (free <= 0) continue;
    if (asset.kind === 'shares') {
      const holding = holdingOf(asset.ref);
      if (!holding) continue;
      const price =
        holding.ticker && holding.shares
          ? await tryService('market')
              ?.quote(holding.ticker)
              .catch(() => null)
          : null;
      // Listed shares bring the market price; a stake in a private company goes to whoever takes it quickly.
      const value = price ? price.priceCents * holding.shares! : Math.round(asset.cents * 0.4);
      const part = Math.min(1, free / asset.cents);
      setHolding({
        ...holding,
        share: holding.share * (1 - part),
        shares: holding.shares && Math.floor(holding.shares * (1 - part)),
        control: holding.seat ? holding.control : part >= 0.5 ? false : holding.control
      });
      proceeds += Math.round(value * part);
      sold.push(`${asset.name}: ${usd(Math.round(value * part))}`);
    } else if (asset.kind === 'company') {
      // Nobody buys the shares of a small private company. The company itself buys them back while it has the money.
      const paid = collect(
        'company',
        Math.min(free, debtsOf(c)),
        `TRUSTEE ${c.trustee.toUpperCase()} SHARE BUYBACK`,
        at
      );
      if (paid) sold.push(`${asset.name}: ${usd(paid)}, paid by the company for its own shares`);
      proceeds += paid;
    } else if (asset.kind === 'thing') {
      proceeds += free;
      sold.push(`${asset.name}: ${usd(free)}`);
    }
  }
  if (!proceeds) return;
  changeCase(c.id, (d) => void (d.estateCents += proceeds));
  rule(c.id, 'Report of Sale by Trustee', sold.join('\n'), at);
}

const debtsOf = (c: BankruptcyCase): Cents =>
  c.schedules.creditors.reduce((s, k) => s + k.cents - k.receivedCents, 0);

/** One creditor gets money: its own books here have to show it. */
function payCreditor(c: BankruptcyCase, creditorId: Id, cents: Cents, at: Ms): void {
  const creditor = c.schedules.creditors.find((k) => k.id === creditorId);
  if (!creditor || cents <= 0) return;
  changeCase(
    c.id,
    (d) => void (d.schedules.creditors.find((k) => k.id === creditorId)!.receivedCents += cents)
  );
  if (creditor.kind === 'tax') {
    const [entity, year] = creditor.ref.split(':');
    bank.set((s) => {
      s.taxPayments.unshift({
        id: `${c.id}:${creditorId}:${at}`,
        at,
        entity: entity === 'corporation' ? 'corporation' : 'person',
        year: Number(year),
        kind: 'balance',
        amountCents: cents,
        confirmation: `CASE ${c.number}`
      });
    });
  }
}

function payOut(c: BankruptcyCase, at: Ms): void {
  const fresh = caseOf(c.id)!;
  const { feeCents, paid, leftCents } = distribute(fresh.estateCents, fresh.schedules.creditors);
  for (const [creditorId, cents] of paid) payCreditor(fresh, creditorId, cents, at);
  changeCase(c.id, (d) => void (d.estateCents = 0));
  const lines = fresh.schedules.creditors.map(
    (k) => `${k.name}: ${usd(paid.get(k.id) ?? 0)} of ${usd(k.cents)}`
  );
  rule(
    c.id,
    fresh.estateCents ? "Trustee's Final Report and Distribution" : "Trustee's Report of No Distribution",
    fresh.estateCents
      ? `Collected: ${usd(fresh.estateCents)}\nCompensation of the trustee: ${usd(feeCents)}\n\n${lines.join('\n')}${leftCents ? `\n\nReturned to the debtor: ${usd(leftCents)}` : ''}`
      : 'There is no property available for distribution to creditors above what the law exempts.',
    at
  );
  if (leftCents) {
    const to = mainAccount('personal') ?? mainAccount();
    if (to)
      give(to.id, {
        amountCents: leftCents,
        merchant: `TRUSTEE ${c.trustee.toUpperCase()}`,
        memo: 'Surplus of the estate',
        category: 'refund',
        at
      });
  }
}

/* ----------------------------------------------------- the end ---------------------------------------------------- */

function end(id: Id, stage: 'discharged' | 'completed' | 'dismissed' | 'closed', at: Ms): void {
  changeCase(id, (c) => {
    c.stage = stage;
    c.closedAt = at;
    c.nextAt = Infinity;
  });
  const c = caseOf(id)!;
  if (stage !== 'dismissed')
    for (const k of c.schedules.creditors) {
      const billId = k.kind === 'bill' ? k.ref : bank.get().debts[k.ref]?.billId;
      if (k.kind === 'debt') changeDebt(k.ref, { stage: 'discharged', closedAt: at, nextAt: Infinity });
      if (billId && k.rank !== 'priority') tryService('local')?.close(billId, 'discharged', at);
    }
  bus.emit('bank.bankruptcy', {
    case: c,
    event: stage === 'dismissed' ? 'dismissed' : stage === 'closed' ? 'closed' : 'discharged'
  });
}

export function dismiss(id: Id, why: string, at: Ms = clock.now()): void {
  const c = caseOf(id);
  if (!c || !['filed', 'liquidation', 'plan', 'voting', 'confirmed'].includes(c.stage)) return;
  rule(id, 'Order Dismissing Case', `${why}\n\nThe automatic stay ends. Creditors may collect again.`, at);
  end(id, 'dismissed', at);
  revive(c, at);
  if (c.estateCents) {
    const to = mainAccount(c.debtor === 'company' ? 'business' : 'personal');
    if (to)
      give(to.id, {
        amountCents: c.estateCents,
        merchant: 'TRUSTEE, CASE DISMISSED',
        category: 'refund',
        at
      });
    changeCase(id, (d) => void (d.estateCents = 0));
  }
  const company = c.companyId ? companies.get().items[c.companyId] : undefined;
  if (company) saveCompany({ ...company, status: 'active' });
  record({ text: `The bankruptcy case of ${c.name} was dismissed: ${why}`, public: true, weight: 0.6, at });
  tellCreditors(
    c,
    `The bankruptcy case of ${c.name} was dismissed. You can collect what they owe you again.`
  );
}

export function convert(id: Id, why: string, at: Ms = clock.now()): void {
  const c = caseOf(id);
  if (c?.chapter !== 11 || !['filed', 'plan', 'voting', 'confirmed'].includes(c.stage)) return;
  changeCase(id, (d) => {
    d.chapter = 7;
    d.stage = 'liquidation';
    d.plan = undefined;
  });
  rule(
    id,
    'Order Converting Case to Chapter 7',
    `${why}\n\nThe trustee takes over everything that is not exempt and sells it.`,
    at
  );
  const company = c.companyId ? companies.get().items[c.companyId] : undefined;
  if (company) {
    saveCompany({ ...company, status: 'chapter7' }, 'bankruptcy');
    publishHeadline({
      title: `${c.name} to be liquidated after failed restructuring`,
      facts: `The U.S. Bankruptcy Court for the ${c.court} converted case ${c.number} of ${c.name} from chapter 11 to chapter 7. ${why}`,
      kind: 'bankruptcy',
      about: 'player',
      importance: 0.15,
      tags: ['bankruptcy', 'chapter 7'],
      at
    });
  }
  void refreshAssets(id, at);
  bus.emit('bank.bankruptcy', { case: caseOf(id)!, event: 'converted' });
  next(id, addBankingDays(at + 28 * DAY, 0, 14));
}
/** Months may have gone by since the schedules were filed. */
async function refreshAssets(id: Id, at: Ms): Promise<void> {
  const assets = await assetsOf(caseOf(id)!.debtor);
  changeCase(id, (d) => {
    const things = d.schedules.assets.filter(({ kind }) => kind === 'thing');
    d.schedules.assets = protect(d.debtor, [...assets, ...things]);
  });
  sweepCash(id, at);
}

/* --------------------------------------------------- the meeting --------------------------------------------------- */

export async function arrangeMeeting(id: Id): Promise<void> {
  const c = caseOf(id);
  if (!c) return;
  next(id, c.meetingAt + 2 * HOUR);
  const outside = tryService('outside');
  if (!outside) return;
  const home = getPlayer()?.home;
  const place = await outside.nearest('court').catch(() => null);
  if (!place && !home) return;
  const visit = outside.arrange({
    kind: MEETING,
    title: `Meeting of creditors, case ${c.number}`,
    place: place ?? { ...home!, id: 'home', name: 'By video', kind: 'home' },
    at: c.meetingAt,
    until: c.meetingAt + 90 * MINUTE,
    withIds: [c.trusteeId, c.attorney?.actorId].filter((x): x is Id => !!x),
    situation: situationOf(c),
    note: `The trustee ${c.trustee} asks about the petition and the schedules in chapter ${c.chapter} case ${c.number}. You answer under oath.`,
    ref: id,
    byVideo: true
  });
  changeCase(id, (d) => void (d.visitId = visit.id));
}

const CONTINUED = 'Meeting of Creditors Continued';

function largePayments(c: BankruptcyCase): string {
  const { accounts, txns } = money.get();
  const owner = c.debtor === 'company' ? 'business' : 'personal';
  return txns
    .filter(
      (t) =>
        t.at > c.filedAt - 180 * DAY &&
        t.amountCents <= -20_000 &&
        t.status === 'posted' &&
        t.category !== 'fees' &&
        accounts[t.accountId]?.owner === owner
    )
    .sort((a, b) => a.amountCents - b.amountCents)
    .slice(0, 8)
    .map((t) => `${longDate(t.at)} ${t.merchant}${t.memo ? ` (${t.memo})` : ''} ${usd(-t.amountCents)}`)
    .join('; ');
}

function lettersWith(c: BankruptcyCase): string {
  const address = getActor(c.trusteeId)?.handles.email;
  return mail
    .get()
    .items.filter((m) => m.at > c.filedAt && [m.from, ...m.to].some(({ email }) => email === address))
    .slice(0, 6)
    .map(
      (m) =>
        `${longDate(m.at)} from ${m.from.name}: ${m.text.replace(/\s+/g, ' ').slice(0, 300)}${m.attachments?.length ? ` [attached: ${m.attachments.map((a) => a.name).join(', ')}]` : ''}`
    )
    .join(' / ');
}

const situationOf = (c: BankruptcyCase): string =>
  `Meeting of creditors under section 341 in the chapter ${c.chapter} case of ${c.name}, by video. The trustee ${c.trustee} runs it, puts the debtor under oath and asks: are the schedules complete, what led to this, where did the money go, was anything sold or given away, is money expected.${c.attorney ? ` The debtor's attorney ${c.attorney.name} is there and helps when a question is unfair.` : ''} It is short, dry and serious; a handful of questions, then the trustee concludes or wants to see more.
From the petition: "${c.reason.slice(0, 500)}"
Schedules: assets ${c.schedules.assets.map((a) => `${a.name} ${usd(a.cents)}`).join('; ') || 'none'}. Creditors ${c.schedules.creditors.map((k) => `${k.name} ${usd(k.cents)} (${k.basis})`).join('; ') || 'none'}. Income ${usd(c.schedules.incomeCents)} and expenses ${usd(c.schedules.expensesCents)} a month.
Largest payments of the last six months, from the statements the trustee has: ${largePayments(c) || 'none'}.
Asked for at the first meeting: ${c.docket.findLast((entry) => entry.title === CONTINUED)?.text ?? 'this is the first meeting'}
Mail between them since: ${lettersWith(c) || 'none'}`;

function heldMeeting(id: Id, at: Ms, objection?: string): void {
  const c = caseOf(id);
  if (c?.stage !== 'filed') return;
  enter(id, 'Meeting of Creditors Held and Concluded', undefined, at);
  if (objection) rule(id, 'Objection to Discharge by Trustee', objection, at);
  changeCase(id, (d) => {
    d.meetings += 1;
    d.meetingHeldAt = at;
    d.objection = objection;
    d.stage = d.chapter === 7 ? 'liquidation' : 'plan';
  });
  if (c.chapter === 7) next(id, addBankingDays(at + 28 * DAY, 0, 14));
  else next(id, c.filedAt + PLAN_TIME);
}

function continueMeeting(id: Id, why: string, now: Ms): void {
  const at = atHour(addBankingDays(now + 13 * DAY, 1), 10);
  const address = getActor(caseOf(id)!.trusteeId)?.handles.email;
  changeCase(id, (d) => {
    d.meetings += 1;
    d.meetingAt = at;
    d.visitId = undefined;
  });
  rule(
    id,
    CONTINUED,
    `${why}\n\nThe meeting continues on ${longDate(at)}, 10:00 AM Eastern, by video. If the debtor does not appear, the case can be dismissed.${address ? ` Documents go to the trustee before that day: ${address}` : ''}`,
    now
  );
  void arrangeMeeting(id);
}

function meetingAbilities(visit: Visit): Ability[] {
  const id = visit.ref;
  const c = caseOf(id);
  if (!id || c?.stage !== 'filed') return [];
  return [
    {
      id: 'conclude_meeting',
      what: 'The trustee has asked everything and concludes the meeting. The case goes on as filed.',
      run: () => {
        heldMeeting(id, clock.now());
        return `The meeting of creditors in the case of ${c.name} was held and concluded.`;
      }
    },
    {
      id: 'continue_meeting',
      what: 'The trustee is missing documents or clear answers and continues the meeting two weeks later. At most once. text: what has to be brought.',
      allow: ({ text }) =>
        c.meetings > 0 ? 'it was already continued once' : text ? true : 'say what is missing',
      run: ({ text = '' }) => {
        continueMeeting(id, text, clock.now());
        return `The meeting of creditors in the case of ${c.name} was continued: ${text}`;
      }
    },
    {
      id: 'add_property',
      what: `Something the player owns is missing in the schedules and comes up here: it goes into Schedule B. text: what it is, in a few words. amount: what it would bring used, in dollars. The law leaves the debtor property worth ${usd(EXEMPTION)} in all${c.debtor === 'company' ? ', but a company nothing' : ''}; only what goes beyond that is taken and sold.`,
      allow: ({ text, amount }) =>
        !text
          ? 'say what it is'
          : amount && amount > 0 && amount < 5_000_000
            ? true
            : 'it needs a value in dollars',
      run: ({ text = '', amount = 0 }) => {
        const cents = Math.round(amount * 100);
        changeCase(id, (d) => {
          const thing = { id: `thing:${d.docket.length}`, kind: 'thing', name: text, cents, exemptCents: 0 };
          d.schedules.assets = protect(d.debtor, [...d.schedules.assets, { ...thing, ref: text } as Asset]);
        });
        const added = caseOf(id)!.schedules.assets.at(-1)!;
        const taken = added.cents - added.exemptCents;
        rule(id, 'Amended Schedule A/B', `Added: ${text}, ${usd(cents)}`, clock.now());
        return `${text}, worth ${usd(cents)}, was added to Schedule B. ${taken ? `${usd(taken)} of it is not exempt and goes to the creditors.` : 'It is exempt: the debtor keeps it.'}`;
      }
    },
    {
      id: 'object_to_discharge',
      what: `Only when the player admitted or was caught hiding assets, lying under oath or making money disappear: the trustee concludes and objects to the discharge, so the debts stay. text: the grounds, one or two sentences. What the bank records in the hands of the trustee show: ${recall({ about: `${c.name} money paid sold loan`, limit: 8, everything: true }).join(' ')}`,
      allow: ({ text }) => (text ? true : 'an objection needs grounds'),
      run: ({ text = '' }) => {
        heldMeeting(id, clock.now(), text);
        return `The trustee objected to the discharge of ${c.name}: ${text}`;
      }
    }
  ];
}

export function watchMeetings(): Unsubscribe {
  let stop: Unsubscribe | undefined;
  let stopped = false;
  // The other modules are starting too: their services are there a moment later.
  queueMicrotask(() => {
    if (!stopped) stop = tryService('outside')?.outcomes(MEETING, meetingAbilities);
  });
  const ended = bus.on('visit.ended', ({ visit }) => {
    // Everybody was there and nobody said the closing words: that is a meeting that was held.
    if (
      visit.kind === MEETING &&
      visit.status === 'done' &&
      visit.ref &&
      caseOf(visit.ref)?.visitId === visit.id
    )
      heldMeeting(visit.ref, clock.now());
  });
  return () => {
    stopped = true;
    stop?.();
    ended();
  };
}

/* --------------------------------------------- chapter 11: plan and vote ------------------------------------------- */

/** What the business really has left every month, counting nothing that was only a one-off. */
export function freeCash(c: BankruptcyCase): Cents {
  const { incomeCents, expensesCents } = monthlyFlow(c.debtor);
  const cash = Object.values(money.get().accounts)
    .filter((a) => (a.owner === 'business') === (c.debtor === 'company') && a.status !== 'closed')
    .reduce((s, a) => s + Math.max(0, a.balanceCents), 0);
  return Math.max(0, incomeCents - expensesCents) + Math.round(cash / 24);
}
export const leastPercent = (c: BankruptcyCase): number => Math.ceil(liquidationPercent(c.schedules));
export const planPayment = (c: BankruptcyCase, percent: number, months: number): Cents =>
  monthlyPlanPayment(c.schedules.creditors, percent, months);

export function submitPlan(id: Id, input: { percent: number; months: number; text: string }): string | null {
  const c = caseOf(id);
  if (!c || c.chapter !== 11 || c.stage !== 'plan')
    return 'A plan can be filed after the meeting of creditors.';
  if (c.plans >= MOST_PLANS) return 'The time in which only you can propose a plan has ended.';
  if (input.percent < 1 || input.percent > 100 || input.months < 6 || input.months > 60)
    return 'Offer 1 to 100 percent over 6 to 60 months.';
  if (input.text.trim().length < 40) return 'Explain how the business will be able to pay this.';
  const at = clock.now();
  const monthlyCents = planPayment(c, input.percent, input.months);
  changeCase(id, (d) => {
    d.plan = { ...input, submittedAt: at, monthlyCents };
    d.plans += 1;
    d.votes = [];
    d.stage = 'voting';
  });
  rule(
    id,
    `Chapter 11 Plan of Reorganization${c.plans ? ` (${['', 'First', 'Second'][c.plans]} Amended)` : ''}`,
    `Unsecured creditors receive ${input.percent}% of their claims over ${input.months} months, secured and priority claims in full. Monthly payment: ${usd(monthlyCents)}.\n\n${input.text}\n\nBallots are due on ${longDate(at + 28 * DAY)}.`,
    at
  );
  next(id, addBankingDays(at + 28 * DAY, 0, 11));
  return null;
}

const VOTERS = `Creditors vote on a plan of reorganization in a chapter 11 case. For each creditor decide how they vote and why, from their own position: what they get under the plan against what they would get in a liquidation, whether the story is believable given the books, how they were treated so far, and whether they want this customer to survive. Banks and collectors are cold about it. People can be angry, loyal or tired. reason: one sentence in their own words.`;
const Ballots = z.object({
  votes: z.array(z.object({ ref: z.string(), accepts: z.boolean(), reason: z.string() }))
});

async function vote(c: BankruptcyCase, at: Ms): Promise<void | { retryIn: Ms }> {
  const plan = c.plan!;
  // Whoever is paid in full anyway has no vote.
  const voters = c.schedules.creditors.filter((k) => k.rank === 'unsecured').slice(0, 14);
  const least = liquidationPercent(c.schedules);
  let votes: Vote[] = [];
  if (voters.length) {
    if (!brainAvailable('react')) return { retryIn: HOUR };
    try {
      const { votes: cast } = await brain.json({
        task: 'bank.plan-vote',
        lane: 'react',
        system: VOTERS,
        schema: Ballots,
        prompt: `${worldBrief({ news: 2, insider: true })}
<plan>
${c.name} offers ${plan.percent}% over ${plan.months} months, ${usd(plan.monthlyCents)} a month in total. In a liquidation unsecured creditors would get about ${least.toFixed(0)}%.
Books: income ${usd(monthlyFlow(c.debtor).incomeCents)}, expenses ${usd(monthlyFlow(c.debtor).expensesCents)} a month.
How they explain it: ${plan.text.slice(0, 1500)}
</plan>
${voters
  .map((k, i) => {
    const actor = k.actorId ? getActor(k.actorId) : undefined;
    return `<creditor ref="c${i + 1}">${k.name}, owed ${usd(k.cents)}: ${k.basis}.${actor ? `\n${actorCard(actor)}` : ''}</creditor>`;
  })
  .join('\n')}`
      });
      votes = voters.map((k, i) => {
        const ballot = cast.find((b) => Number(b.ref.replace(/\D/g, '')) === i + 1);
        return {
          creditorId: k.id,
          name: k.name,
          cents: k.cents,
          accepts: ballot?.accepts ?? false,
          reason: ballot?.reason ?? 'No ballot was returned.'
        };
      });
    } catch (error) {
      if (error instanceof BrainError) return { retryIn: 30 * MINUTE };
      throw error;
    }
  }
  const problem = confirmation({ votes, plan, schedules: c.schedules, freeCashCents: freeCash(c) });
  changeCase(c.id, (d) => void (d.votes = votes));
  const tally = `${votes.filter((v) => v.accepts).length} of ${votes.length} voting creditors accepted.\n\n${votes.map((v) => `${v.name}, ${usd(v.cents)}: ${v.accepts ? 'accepts' : 'rejects'}. ${v.reason}`).join('\n')}`;
  if (problem) {
    const why = {
      too_little: `The plan pays less than a liquidation would (${least.toFixed(0)}%).`,
      not_feasible: `The debtor has about ${usd(freeCash(c))} a month to spare and the plan needs ${usd(plan.monthlyCents)}.`,
      rejected:
        'The class of unsecured creditors did not accept: it takes two thirds of the amount and more than half of the creditors.'
    }[problem];
    rule(c.id, 'Order Denying Confirmation of Plan', `${why}\n\n${tally}`, at);
    if (caseOf(c.id)!.plans >= MOST_PLANS) return convert(c.id, 'No plan could be confirmed.', at);
    changeCase(c.id, (d) => void (d.stage = 'plan'));
    return next(c.id, Math.max(c.filedAt + PLAN_TIME, at + 30 * DAY));
  }
  rule(
    c.id,
    'Order Confirming Chapter 11 Plan',
    `The plan is confirmed. The first payment of ${usd(plan.monthlyCents)} is due on ${longDate(monthsLater(at, 1))}.\n\n${tally}`,
    at
  );
  changeCase(c.id, (d) => {
    d.stage = 'confirmed';
    d.confirmedAt = at;
  });
  const company = c.companyId ? companies.get().items[c.companyId] : undefined;
  if (company) saveCompany({ ...company, status: 'active' });
  publishHeadline({
    title: `${c.name} wins court approval to emerge from Chapter 11`,
    facts: `The U.S. Bankruptcy Court for the ${c.court} confirmed the plan of ${c.name} (case ${c.number}). Unsecured creditors get ${plan.percent}% over ${plan.months} months.`,
    kind: 'bankruptcy',
    about: 'player',
    importance: 0.18,
    tags: ['bankruptcy', 'chapter 11'],
    at
  });
  record({
    text: `The court confirmed the chapter 11 plan of ${c.name}: ${plan.percent}% over ${plan.months} months.`,
    public: true,
    weight: 0.7,
    at
  });
  bus.emit('bank.bankruptcy', { case: caseOf(c.id)!, event: 'confirmed' });
  next(c.id, monthsLater(at, 1, undefined, 9));
}

function planMonth(c: BankruptcyCase, at: Ms): void {
  const plan = c.plan!;
  const wanted = plan.monthlyCents * (1 + c.missedMonths);
  const paid = collect(c.debtor, wanted, `CHAPTER 11 PLAN ${c.number}`, at);
  const short = wanted - paid;
  if (short > 0) {
    const missed = c.missedMonths + 1;
    changeCase(c.id, (d) => void (d.missedMonths = missed));
    if (missed >= 3) return convert(c.id, 'The debtor missed three payments under the confirmed plan.', at);
    rule(
      c.id,
      'Notice of Default under Confirmed Plan',
      `The payment of ${usd(wanted)} due on ${longDate(at)} was not made in full; ${usd(short)} is missing. After a third default creditors will ask the court to convert the case to chapter 7.`,
      at
    );
  } else
    changeCase(c.id, (d) => {
      d.missedMonths = 0;
      d.paidMonths += 1 + c.missedMonths;
    });
  const total =
    c.schedules.creditors.reduce(
      (s, k) => s + (k.rank === 'unsecured' ? (k.cents * plan.percent) / 100 : k.cents),
      0
    ) || 1;
  for (const k of c.schedules.creditors)
    payCreditor(
      c,
      k.id,
      Math.floor((paid * (k.rank === 'unsecured' ? (k.cents * plan.percent) / 100 : k.cents)) / total),
      at
    );
  if (caseOf(c.id)!.paidMonths < plan.months) return next(c.id, monthsLater(at, 1, undefined, 9));
  rule(
    c.id,
    'Final Decree Closing Chapter 11 Case',
    'All payments under the plan were made. What the plan did not cover is discharged.',
    at
  );
  end(c.id, 'completed', at);
  record({
    text: `${c.name} completed its chapter 11 plan and is free of its old debts.`,
    public: true,
    weight: 0.7,
    at
  });
}

/* ------------------------------------------------------- the course ------------------------------------------------ */

onTask('bank.case', async ({ caseId }, task) => {
  const c = caseOf(caseId);
  if (!c) return;
  const at = task.at;
  if (c.stage === 'filed') {
    // Nobody came. Without the outside world the trustee works from the papers.
    if (!tryService('outside')) return heldMeeting(caseId, at);
    if (
      tryService('outside')!
        .visits()
        .some((v) => v.id === c.visitId && v.status === 'here')
    )
      return { retryIn: 15 * MINUTE };
    if (c.meetings === 0)
      return continueMeeting(caseId, 'The debtor did not appear.', Math.max(at, clock.now()));
    return dismiss(caseId, 'The debtor failed to appear at the meeting of creditors.', at);
  }
  if (c.stage === 'liquidation') {
    if (c.closedAt) return;
    const report = c.docket.some((d) => d.title.startsWith("Trustee's"));
    if (!report) {
      winDown(c, at);
      await sellAssets(c, at);
      payOut(c, at);
      // Sixty days after the meeting for objections, then the discharge.
      return next(caseId, addBankingDays(Math.max(at + 7 * DAY, (c.meetingHeldAt ?? at) + 60 * DAY), 0, 14));
    }
    return finishLiquidation(c, at);
  }
  if (c.stage === 'plan')
    return convert(caseId, 'The debtor did not propose a plan that could be confirmed in time.', at);
  if (c.stage === 'voting') return vote(c, at);
  if (c.stage === 'confirmed') return planMonth(c, at);
});

function finishLiquidation(c: BankruptcyCase, at: Ms): void {
  if (c.debtor === 'company') {
    rule(
      c.id,
      'Final Decree, Case Closed',
      `${c.name} was liquidated. A company receives no discharge; it ends here.`,
      at
    );
    end(c.id, 'closed', at);
    const company = c.companyId ? companies.get().items[c.companyId] : undefined;
    if (company) saveCompany({ ...company, status: 'dissolved' }, 'dissolved');
    return void record({
      text: `${c.name} was liquidated in chapter 7 and no longer exists.`,
      public: true,
      weight: 0.8,
      at
    });
  }
  if (c.objection) {
    rule(
      c.id,
      'Judgment Denying Discharge',
      `${c.objection}\n\nThe debts of the debtor are not discharged. The case is closed.`,
      at
    );
    changeCase(c.id, (d) => void (d.estateCents = 0));
    end(c.id, 'dismissed', at);
    revive(caseOf(c.id)!, at);
    return void record({
      text: `The court denied ${c.name} a discharge: ${c.objection}`,
      public: true,
      weight: 0.8,
      at
    });
  }
  rule(
    c.id,
    'Order of Discharge',
    `${c.name} is granted a discharge under 11 U.S.C. section 727. Creditors may never again collect the debts listed in this case. Taxes of the last three years are not covered.`,
    at
  );
  end(c.id, 'discharged', at);
  record({
    text: `The court discharged the debts of ${c.name}. A new start, with a bankruptcy on the credit report for ten years.`,
    public: true,
    weight: 0.8,
    at
  });
}

export const runningCase = (): BankruptcyCase | undefined =>
  court.get().cases.find((c) => isRunning(c) || c.stage === 'confirmed');
