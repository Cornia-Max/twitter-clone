import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { onTask, schedule } from '@/kernel/scheduler';
import { closeClaim } from '@/world/agreements';
import { deliverEmail } from '@/world/comms';
import { companies, saveCompany } from '@/world/company';
import { publishHeadline } from '@/world/headlines';
import { record } from '@/world/journal';
import { charge, usd } from '@/world/money';
import { playerName } from '@/world/player';
import { cardsOf, give, setAccount, setCard } from '../accounts';
import { atHour, addBankingDays } from '../calendar';
import { changeDebt, sendToCollections } from '../collections';
import { longDate, secureMessage } from '../notice';
import { addScoreEvent } from '../score';
import { bank } from '../state';
import { attorneysFor, caseNumber, courtFor, judgeOf, trusteeFor } from './cast';
import { arrangeMeeting, sweepCash } from './course';
import { schedulesOf, separateCompany } from './estate';
import { courtMail, enter, tellCreditors } from './papers';
import { COUNSELING_FEE, FILING_FEE, meansTest, WAIVER_INCOME, YEARS_BETWEEN_DISCHARGES } from './rules';
import { caseOf, court, isRunning } from './state';
import type { Cents, Ms } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';
import type { BankruptcyCase, Creditor, Debtor, Petition, Schedules } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'bank.counseling': { payer: string };
  }
}

export const changePetition = (patch: Partial<Petition>): void =>
  court.set((s) => {
    s.petition = { debtor: 'person', chapter: 7, reason: '', ...s.petition, ...patch };
  });

/** The briefing with a credit counselor that people need before they may file. It takes an hour. */
export function startCounseling(source: PaySource): string | null {
  const paid = charge({
    source,
    amountCents: COUNSELING_FEE,
    merchant: 'Credit Counseling Agency',
    memo: 'Pre-filing briefing',
    category: 'legal'
  });
  if (!paid.ok) return paid.message;
  changePetition({ counseling: { startedAt: clock.now() } });
  schedule('bank.counseling', { payer: playerName() }, { in: HOUR, key: 'bank.counseling' });
  return null;
}
onTask('bank.counseling', ({ payer }, task) => {
  const petition = court.get().petition;
  if (!petition?.counseling || petition.counseling.certificate) return;
  const certificate = `${courtFor('person').id.toUpperCase()}-CC-${String(task.at).slice(3, 12)}`;
  changePetition({ counseling: { ...petition.counseling, certificate } });
  deliverEmail({
    from: { name: 'Credit Counseling Agency', email: 'certificates@creditcounseling-agency.org' },
    subject: 'Your certificate of counseling',
    text: `Certificate number: ${certificate}\n\n${payer} received an individual briefing that complied with 11 U.S.C. 109(h) and 111 on ${longDate(task.at)}. It is valid for 180 days and was sent to the court's filing system.`,
    category: 'primary',
    provenance: 'fictional',
    at: task.at
  });
});

/** What stands in the way of filing right now, in the order of the form. Empty when it can be filed. */
export async function obstacles(petition: Petition): Promise<string[]> {
  const now = clock.now();
  const { debtor, chapter } = petition;
  const { cases } = court.get();
  const list: string[] = [];
  if (cases.some((c) => c.debtor === debtor && isRunning(c)))
    list.push('A case of this debtor is already open.');
  if (debtor === 'company') {
    if (!separateCompany()) list.push('There is no registered company that could file on its own.');
    if (!petition.attorneyId)
      list.push('A company cannot represent itself in federal court. Choose an attorney.');
  } else {
    const { certificate } = petition.counseling ?? {};
    if (!certificate) list.push('People have to complete a credit counseling briefing before they file.');
    if (chapter === 7) {
      const last = cases.find((c) => c.debtor === 'person' && c.stage === 'discharged');
      if (last && now - last.filedAt < YEARS_BETWEEN_DISCHARGES * 365 * DAY)
        list.push(
          `You received a discharge in a case filed on ${longDate(last.filedAt)}. A second one is possible eight years later.`
        );
      const test = meansTest(await schedulesOf('person'));
      if (!test.passed)
        list.push(
          `The means test is not passed: your income leaves ${usd(test.leftCents)} a month for creditors. Chapter 11 is still open to you.`
        );
    }
  }
  if (petition.reason.trim().length < 20) list.push('Describe what led to this.');
  return list;
}

/** Everything the debtor owes becomes a claim in the case, and collecting it stops: the automatic stay. */
function stay(creditors: Creditor[], debtor: Debtor, number: string, at: Ms): void {
  const closed = creditors.filter(({ kind }) => kind === 'card' || kind === 'loan');
  if (closed.length)
    secureMessage({
      subject: 'We received notice of your bankruptcy',
      text: `The court told us about case ${number}. We closed ${closed.map((c) => `${c.basis.replace(/^Credit card /, '')} (${usd(c.cents)})`).join(' and ')}. The balance is part of the case: we stop all calls, letters and automatic payments for it, and you do not have to pay us directly.`,
      at,
      mail: true
    });
  for (const c of creditors) {
    if (c.kind === 'card') {
      give(c.ref, {
        amountCents: c.cents,
        merchant: `INCLUDED IN BANKRUPTCY ${number}`,
        category: 'loan',
        at
      });
      setAccount(c.ref, { status: 'closed' });
      for (const card of cardsOf(c.ref)) setCard(card.id, { frozen: true });
    } else if (c.kind === 'overdraft')
      give(c.ref, {
        amountCents: c.cents,
        merchant: `INCLUDED IN BANKRUPTCY ${number}`,
        category: 'loan',
        at
      });
    else if (c.kind === 'loan') {
      const loan = bank.get().loans[c.ref];
      if (!loan) continue;
      give(loan.accountId, {
        amountCents: c.cents,
        merchant: `INCLUDED IN BANKRUPTCY ${number}`,
        category: 'loan',
        at
      });
      setAccount(loan.accountId, { status: 'closed' });
      bank.set((s) => void (s.loans[c.ref].status = 'closed'));
      // Whoever guaranteed the loan has to pay it now.
      if (loan.guaranteed && debtor === 'company')
        sendToCollections({
          original: c.name,
          reference: `Guarantee of ${loan.name}`,
          owner: 'personal',
          amountCents: c.cents,
          at
        });
    } else if (c.kind === 'debt') changeDebt(c.ref, { stage: 'stayed' });
    else if (c.kind === 'claim') closeClaim(c.ref, 'dismissed', `Stayed by bankruptcy case ${number}`, at);
  }
}

/** Somebody poor who files alone may ask for it. Whoever pays a lawyer can pay the court. */
export const mayAskForWaiver = (petition: Petition, schedules: Pick<Schedules, 'incomeCents'>): boolean =>
  petition.debtor === 'person' &&
  petition.chapter === 7 &&
  !petition.attorneyId &&
  schedules.incomeCents * 12 < WAIVER_INCOME;

/** `source` may be missing when there is nothing to pay. */
export async function filePetition(source: PaySource | null): Promise<BankruptcyCase | string> {
  const { petition } = court.get();
  if (!petition) return 'There is no petition to file.';
  const problem = (await obstacles(petition))[0];
  if (problem) return problem;
  const { debtor, chapter, reason } = petition;
  const company = debtor === 'company' ? separateCompany() : null;
  const schedules = await schedulesOf(debtor);
  const seat = courtFor(debtor);
  const attorney = attorneysFor(seat).find((a) => a.id === petition.attorneyId);
  const name = company?.legalName ?? playerName();

  const waived = !!petition.waiveFee && mayAskForWaiver(petition, schedules);
  if (!source && !waived) return 'Choose how you pay the filing fee.';

  if (attorney && source) {
    const retained = charge({
      source,
      amountCents: attorney.feeCents[chapter],
      merchant: attorney.firm,
      memo: `Chapter ${chapter} representation`,
      category: 'legal'
    });
    if (!retained.ok) return `${attorney.firm} was not paid. ${retained.message}`;
  }
  if (source && !waived) {
    const paid = charge({
      source,
      amountCents: FILING_FEE[chapter],
      merchant: 'U.S. COURTS PAY.GOV',
      memo: `Chapter ${chapter} filing fee`,
      category: 'legal'
    });
    if (!paid.ok) return `The filing fee was not paid. ${paid.message}`;
  }

  const now = clock.now();
  const id = newId('bk');
  const trustee = trusteeFor(id, seat);
  const number = caseNumber(id, seat, chapter, now);
  const meetingAt = atHour(addBankingDays(now + 29 * DAY, 1), 10);
  const item: BankruptcyCase = {
    id,
    debtor,
    companyId: company?.id,
    name,
    chapter,
    court: seat.name,
    courtId: seat.id,
    number,
    judge: judgeOf(seat.id, id),
    trusteeId: trustee.id,
    trustee: trustee.name,
    attorney,
    reason,
    filedAt: now,
    stage: 'filed',
    schedules,
    meetingAt,
    meetings: 0,
    estateCents: 0,
    plans: 0,
    votes: [],
    paidMonths: 0,
    missedMonths: 0,
    nextAt: meetingAt + 2 * HOUR,
    docket: []
  };
  court.set((s) => {
    s.cases.unshift(item);
    s.petition = null;
  });
  const owed = schedules.creditors.reduce((s, c) => s + c.cents, 0);
  enter(
    id,
    `Chapter ${chapter} Voluntary Petition for ${debtor === 'company' ? 'Non-Individual' : 'Individual'}. ${waived ? 'Fee waiver requested' : `Fee Amount ${usd(FILING_FEE[chapter])}`}. Filed by ${name.replace(/\.$/, '')}.`,
    `${name} states:\n\n${reason}`,
    now
  );
  enter(id, 'Schedules A/B, D and E/F, Statement of Financial Affairs', undefined, now);
  if (waived)
    enter(
      id,
      'Order Granting Application to Waive the Chapter 7 Filing Fee',
      `The debtor cannot pay the fee in installments. It is waived. The court may order payment if the administration of the estate shows that the waiver was unwarranted.`,
      now
    );
  const notice = {
    title: `Notice of Chapter ${chapter} Bankruptcy Case, Meeting of Creditors`,
    text: `A case was filed on ${longDate(now)}. An automatic stay is in force: creditors may not demand payment, sue, garnish or repossess.\n\nMeeting of creditors: ${longDate(meetingAt)}, 10:00 AM Eastern, by video. The debtor must attend.\nTrustee: ${trustee.name}\nJudge: ${item.judge}`
  };
  enter(id, notice.title, notice.text, now + MINUTE);
  stay(schedules.creditors, debtor, number, now);

  if (chapter === 7) sweepCash(id, now);
  if (company)
    saveCompany(
      { ...companies.get().items[company.id], status: chapter === 7 ? 'chapter7' : 'chapter11' },
      'bankruptcy'
    );
  if (debtor === 'person')
    addScoreEvent({ at: now, kind: 'bankruptcy', text: `Chapter ${chapter} bankruptcy, case ${number}` });
  courtMail(item, notice, now);
  record({
    text: `${name} filed for chapter ${chapter} bankruptcy in the ${seat.name} (case ${number}) with debts of ${usd(owed)}. ${reason.slice(0, 200)}`,
    public: true,
    weight: 0.95,
    at: now
  });
  publishHeadline({
    title: `${name} files for Chapter ${chapter} bankruptcy`,
    facts: `${name} filed for chapter ${chapter} protection in the U.S. Bankruptcy Court for the ${seat.name}, case ${number}. The petition lists ${countOf(schedules.creditors)} owed ${usd(owed)} and assets of ${usd(schedules.assets.reduce((s, a) => s + a.cents, 0))}. In the petition the debtor says: "${reason.slice(0, 280)}"`,
    kind: 'bankruptcy',
    about: 'player',
    importance: Math.min(0.75, 0.08 + Math.log10(Math.max(1, owed / 100_000)) * 0.12),
    url: `https://${seat.host}/${number}`,
    tags: ['bankruptcy', `chapter ${chapter}`],
    at: now
  });
  tellCreditors(
    item,
    `${name}, who owes you money, filed for chapter ${chapter} bankruptcy (case ${number}). You are listed as a creditor and may not collect while the case is open.`
  );
  bus.emit('bank.bankruptcy', { case: caseOf(id)!, event: 'filed' });
  await arrangeMeeting(id);
  return caseOf(id)!;
}

/** Several unpaid bills of one company are one creditor. */
export function countOf(creditors: Creditor[]): string {
  const n = new Set(creditors.map(({ name }) => name)).size;
  return `${n} ${n === 1 ? 'creditor' : 'creditors'}`;
}

/** What it costs today to file this petition. */
export function filingCosts(petition: Petition): { label: string; cents: Cents }[] {
  const attorney = attorneysFor(courtFor(petition.debtor)).find((a) => a.id === petition.attorneyId);
  return [
    {
      label: `Chapter ${petition.chapter} filing and administrative fee${petition.waiveFee ? ', waiver requested' : ''}`,
      cents: petition.waiveFee ? 0 : FILING_FEE[petition.chapter]
    },
    ...(attorney
      ? [
          {
            label: `${attorney.firm}, ${petition.chapter === 7 ? 'flat fee' : 'retainer'}`,
            cents: attorney.feeCents[petition.chapter]
          }
        ]
      : [])
  ];
}
