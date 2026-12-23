import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { cancelTask, pendingTasks, runDueTasks, schedule } from '@/kernel/scheduler';
import { provide, tryService } from '@/kernel/services';
import { agreements, getAgreement, offerAgreement, signAgreement } from '@/world/agreements';
import { actors, getActor } from '@/world/actors';
import { activeEmployees, companies, currentCompany, saveCompany } from '@/world/company';
import { mail } from '@/world/comms';
import { headlines } from '@/world/headlines';
import { journal } from '@/world/journal';
import { money, openAccount } from '@/world/money';
import { player } from '@/world/player';
import { powersOf } from '@/world/powers';
import { startPeople } from './index';
import { fullyDiluted, shareOf } from './captable';
import { proposeInterview } from './interviews';
import { inventInvestors, putOffer, readRound, readSafe } from './investors';
import { postJob } from './jobs';
import { makeOffer, offerBlock } from './offers';
import {
  changeSetup,
  draftRows,
  firstPaydays,
  isUnpaid,
  nextRun,
  setUpPayroll,
  submitRun,
  totalsOf,
  unpaidWages
} from './payroll';
import {
  candidateOf,
  candidatesFor,
  funding,
  hiring,
  linkedin,
  memberOf,
  members,
  payroll,
  staff,
  threads,
  work
} from './state';
import { receive, send } from './threads';
import { letGo, resign } from './staff';
import { assign, workById } from './tasks';
import { addDays, dayAt, dayKey, momentOf } from './worktime';
import type { Company } from '@/contracts/company';
import type { Player } from '@/contracts/identity';
import type { WorkItem } from '@/contracts/workforce';
import type { NewJob } from './jobs';

interface Ask {
  task: string;
  prompt: string;
}
const json = vi.hoisted(() => vi.fn());
vi.mock('@/brain', () => ({
  brain: { json, text: async () => 'Cleaned.' },
  brainAvailable: () => true,
  BrainError: class extends Error {}
}));

let now = Date.UTC(2026, 3, 6, 17); // Monday, ten in the morning in San Francisco
vi.spyOn(clock, 'now').mockImplementation(() => now);

/** Lets the world run in steps, the way it does in an open tab. */
async function pass(ms: number, step = 2 * HOUR): Promise<void> {
  const until = now + ms;
  while (now < until) {
    now = Math.min(until, now + step);
    for (let i = 0; i < 4; i++) {
      runDueTasks(now);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }
}
/** The tab was closed all the time. */
async function away(ms: number): Promise<void> {
  now += ms;
  for (let i = 0; i < 60; i++) {
    runDueTasks(now);
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

const person = (ref: string, n: number) => ({
  ref,
  name: `${['Kim', 'Lou', 'Max', 'Noa', 'Oli', 'Pat', 'Quinn', 'Ray'][n % 8]} Tester`,
  picture: 'woman',
  age: 31,
  place: 'Oakland, CA',
  headline: 'Data Engineer',
  current: 'Data Engineer at Brightwell Logistics',
  years: 6,
  asksUsd: 150_000,
  pitch: 'hi',
  truth: 'Built the pipeline alone.',
  voice: 'dry'
});
let verdict: object = {};
let wire: object = {};
let planned: object = { decision: 'start', hours: 6, clarity: 0.9, question: '' };

function reply({ task, prompt }: Ask): unknown {
  const refs = [...prompt.matchAll(/^<(a\d+)>/gm)].map((m) => m[1]);
  switch (task) {
    case 'people.applicants':
      return { people: refs.map(person), appeal: 0.8 };
    case 'people.plan':
      return planned;
    case 'people.recruiter':
      return {
        name: 'Rory Tester',
        picture: 'man',
        age: 40,
        place: 'Austin, TX',
        agency: 'Quillfeather Search',
        voice: 'brisk',
        feePercent: 20,
        subject: 'Your data engineer',
        email: 'I have two people in mind.'
      };
    case 'people.investors':
      return {
        people: Array.from({ length: 5 }, (_, i) => ({
          ...person('', i),
          firm: `Lumen Row ${i}`,
          domain: `lumenrow${i}.test`,
          role: 'Partner',
          kind: i % 2 ? 'venture capital' : 'seed fund',
          minUsd: 100_000,
          maxUsd: 3_000_000,
          thesis: 'Tools.'
        }))
      };
    case 'people.verdict':
      return verdict;
    case 'people.wire':
      return wire;
    default:
      return task.startsWith('people.work')
        ? { report: 'Done, see the file.', files: [], posts: [] }
        : {
            decision: 'ignore',
            delayMinutes: 1,
            messages: [],
            reaction: null,
            memory: null,
            sentimentDelta: 0,
            conduct: 'fine',
            actions: []
          };
  }
}

const job: NewJob = {
  title: 'Data Engineer',
  department: 'Data',
  workplace: 'Remote',
  location: '',
  type: 'Full-time',
  salaryMinCents: 15_000_000,
  salaryMaxCents: 18_000_000,
  description: 'Own our pipelines. '.repeat(40),
  skills: ['SQL'],
  questions: ['Why us?'],
  dailyBudgetCents: 0,
  source: null
};
const company: Company = {
  id: 'co',
  name: 'Tidepool',
  legalName: 'Tidepool, Inc.',
  type: 'C Corporation',
  state: 'Delaware',
  status: 'active',
  sector: 'AI',
  description: 'Small models.',
  filedAt: 0,
  incorporatedAt: 0,
  ein: '12-3456789',
  sharesAuthorized: 10_000_000,
  holders: [{ name: 'Alex Rivera', shares: 8_000_000, class: 'common' }]
};

const TASKS = [
  'people.applicants',
  'people.recruiter',
  'people.bring',
  'people.interviewMissed',
  'people.interviewSoon',
  'people.ponder',
  'people.start',
  'people.read',
  'people.day',
  'people.payDeadline',
  'people.payReminder',
  'people.payday',
  'people.wageClaim',
  'people.gustoFee',
  'people.plan',
  'people.finish',
  'people.closing',
  'people.verdict',
  'people.wire',
  'people.investorUpdate',
  'people.backFromLeave',
  'agreements.due',
  'agreements.expire'
] as const;

let account: string;
let stop: (() => void) | undefined;
const agency = { stir: vi.fn() };

function reset(balanceCents = 100_000_000): void {
  now = Date.UTC(2026, 3, 6, 17);
  for (const type of TASKS) for (const { id } of pendingTasks(type)) cancelTask(id);
  for (const slice of [actors, agreements, companies, mail, money, journal, headlines]) slice.reset();
  for (const slice of [funding, hiring, linkedin, members, payroll, staff, threads, work]) slice.reset();
  player.set(
    (s) =>
      void (s.me = {
        firstName: 'Alex',
        lastName: 'Rivera',
        home: { timezone: 'America/Los_Angeles', city: 'San Francisco', countryCode: 'US' }
      } as Player)
  );
  saveCompany(company);
  account = openAccount({
    kind: 'checking',
    institution: 'mercury',
    owner: 'business',
    name: 'Business',
    balanceCents
  }).id;
  planned = { decision: 'start', hours: 6, clarity: 0.9, question: '' };
}
beforeAll(() => {
  json.mockImplementation(async (ask: Ask) => reply(ask));
  provide('agency', agency as never);
});
beforeEach(() => {
  stop?.();
  reset();
  agency.stir.mockClear();
  stop = startPeople();
});
afterAll(() => stop?.());

const useful =
  (id: string) =>
  (candidateId: string, power: string, args = {}) => {
    const c = candidateOf(candidateId)!;
    const found = powersOf(getActor(c.actorId)!, 'talk').find((p) => p.id === power);
    expect(found, `${id}: ${power}`).toBeTruthy();
    return found!.run(args);
  };
const act = useful('candidate');

const payday = () => firstPaydays()[0];
const withPayroll = () =>
  expect(setUpPayroll({ accountId: account, plan: 'simple', firstPayday: payday() })).toEqual({ ok: true });

async function hire(startInDays = 7, signingCents = 0): Promise<string> {
  const posted = postJob(job);
  if (!posted.ok) throw new Error(posted.message);
  await pass(2 * DAY);
  const [c] = candidatesFor(posted.job.id);
  const sent = makeOffer(c.id, {
    salaryCents: 15_600_000,
    equityBps: 50,
    signingCents,
    startDay: dayKey(addDays(dayAt(now), startInDays)),
    validDays: 6,
    note: ''
  });
  expect(sent).toEqual({ ok: true });
  await act(c.id, 'accept_offer');
  await pass((startInDays + 1) * DAY);
  return activeEmployees()[0].id;
}

describe('hiring', () => {
  it('brings applicants over time, invites, offers, hires', async () => {
    const posted = postJob(job);
    if (!posted.ok) throw new Error();
    expect(candidatesFor(posted.job.id)).toHaveLength(0);
    await pass(2 * DAY);
    const people = candidatesFor(posted.job.id);
    expect(people.length).toBeGreaterThan(3);
    expect(people.length).toBeLessThan(60);
    expect(people.every((c) => c.appliedAt > posted.job.postedAt && c.appliedAt <= now)).toBe(true);
    expect(hiring.get().jobs[posted.job.id].appeal).toBeGreaterThan(0.6);

    const [c] = people;
    proposeInterview(c.id, momentOf(addDays(dayAt(now), 1), 10), 30, '');
    expect(candidateOf(c.id)?.stage).toBe('interview');
    await act(c.id, 'propose_time', { amount: 24 });
    await act(c.id, 'accept_interview');
    const interview = candidateOf(c.id)!.interviews[0];
    expect(interview.status).toBe('confirmed');
    expect(interview.at).toBe(momentOf(addDays(dayAt(now), 2), 10));
    // The player does not come.
    await pass(4 * DAY);
    expect(candidateOf(c.id)!.interviews[0].status).toBe('missed');
    expect(getActor(c.actorId)!.relation.sentiment).toBeLessThan(-10);
  });

  it('refuses offers the company cannot make', async () => {
    expect(offerBlock()?.why).toBe('payroll');
    withPayroll();
    expect(offerBlock({ salaryCents: 15_600_000, signingCents: 0 })).toBeNull();
    money.set((s) => void (s.accounts[account].balanceCents = 400_000));
    expect(offerBlock({ salaryCents: 15_600_000, signingCents: 0 })?.why).toBe('cash');
    companies.set((s) => void (s.items.co.status = 'dissolved'));
    expect(offerBlock()?.why).toBe('company');
  });

  it('starts people on their first day, with options and a personnel file', async () => {
    withPayroll();
    const joined = vi.fn();
    const off = bus.on('employee.joined', joined);
    const id = await hire();
    off();
    expect(joined).toHaveBeenCalledOnce();
    const [e] = activeEmployees();
    expect(e.skills.data).toBeGreaterThan(0);
    expect(shareOf(currentCompany()!.holders, getActor(e.actorId)!.name)).toBeCloseTo(0.005, 4);
    expect(staff.get().files[id].state).toBe('CA');
  });
});

describe('recruiters', () => {
  it('write once, and send people only for a fee', async () => {
    withPayroll();
    const posted = postJob(job);
    if (!posted.ok) throw new Error();
    schedule('people.recruiter', { jobId: posted.job.id }, { in: HOUR });
    await pass(4 * HOUR);
    const rory = Object.values(actors.get().byId).find(({ name }) => name === 'Rory Tester')!;
    expect(memberOf(rory.id)?.recruiter).toEqual({ agency: 'Quillfeather Search', feePart: 0.2 });
    const power = powersOf(rory, 'talk').find(({ id }) => id === 'send_candidates')!;
    expect(power.allow!({ amount: 60, text: '1: seniors' })).not.toBe(true);
    expect(power.allow!({ amount: 18, text: '1: seniors' })).toBe(true);
    await power.run({ amount: 18, text: '1: seniors' });
    await pass(2 * DAY);
    const sent = candidatesFor(posted.job.id).filter(({ source }) => source === 'recruiter');
    expect(sent).toHaveLength(2);
    expect(sent.every((c) => c.feePart === 0.18 && c.broughtBy === rory.id)).toBe(true);
  });
});

describe('payroll', () => {
  it('pays every two weeks and catches up after weeks away', async () => {
    withPayroll();
    await hire();
    changeSetup({ autopilot: true });
    const before = money.get().accounts[account].balanceCents;
    await away(10 * 7 * DAY);
    const paid = payroll.get().runs.filter((r) => r.status === 'paid');
    expect(paid.length).toBeGreaterThanOrEqual(4);
    // Two weeks apart, each paid on its own payday and not on the day the player came back.
    const days = paid.map((r) => r.payday).sort();
    expect(new Set(days).size).toBe(days.length);
    expect(paid.every((r) => r.paidAt! < now - DAY || r.paidAt! <= now)).toBe(true);
    expect(new Set(paid.map((r) => dayKey(dayAt(r.paidAt!)))).size).toBe(paid.length);
    const cost = payroll
      .get()
      .runs.filter((r) => r.submittedAt)
      .reduce((sum, r) => sum + totalsOf(r.rows).debitCents, 0);
    const fees = money
      .get()
      .txns.filter((t) => t.memo === 'FEE')
      .reduce((sum, t) => sum - t.amountCents, 0);
    expect(before - money.get().accounts[account].balanceCents).toBe(cost + fees);
    expect(unpaidWages().cents).toBe(0);
    expect(nextRun()!.deadline).toBeGreaterThan(now);
  });

  it('has consequences when it is missed', async () => {
    withPayroll();
    const id = await hire();
    await pass(12 * DAY, 6 * HOUR);
    await pass(12 * DAY, 6 * HOUR);
    expect(unpaidWages().cents).toBeGreaterThan(0);
    const [e] = activeEmployees();
    expect(e.morale).toBeLessThan(0.45);
    expect(getActor(e.actorId)!.relation.sentiment).toBeLessThan(-20);
    await pass(20 * DAY, 12 * HOUR);
    // What they do about it is up to them; they are reminded as long as nothing comes.
    const reminded = agency.stir.mock.calls.filter(([{ about }]) => /has not paid them/.test(about));
    expect(reminded.length).toBeGreaterThan(2);
    expect(reminded[0][0].actorIds).toEqual([e.actorId]);
    expect(id).toBe(e.id);
  });

  it('is quiet again once the late pay is on its way, and owes the sign-on bonus only once', async () => {
    withPayroll();
    await hire(7, 400_000);
    await pass(12 * DAY, 6 * HOUR);
    await pass(12 * DAY, 6 * HOUR);
    const late = payroll.get().runs.find(isUnpaid)!;
    expect(late.rows[0].bonusCents).toBe(400_000);
    expect(draftRows(nextRun()!)[0].bonusCents).toBe(0);
    for (const { id } of payroll.get().runs.filter(isUnpaid)) expect(submitRun(id)).toEqual({ ok: true });
    expect(isUnpaid(payroll.get().runs.find(({ id }) => id === late.id)!)).toBe(false);
    expect(unpaidWages().arrivesAt).toBeGreaterThan(clock.now());
    await pass(5 * DAY, 6 * HOUR);
    expect(unpaidWages().cents).toBe(0);
    expect(draftRows(nextRun()!)[0].bonusCents).toBe(0);
  });

  it('pays the last days and the severance at once', async () => {
    withPayroll();
    const id = await hire();
    letGo(id, 'No money', 4);
    expect(activeEmployees()).toHaveLength(0);
    const final = payroll.get().runs.find((r) => r.kind === 'dismissal')!;
    expect(final.status).toBe('processing');
    expect(final.rows[0].bonusCents).toBe(Math.round((15_600_000 / 52) * 4));
    // Nothing had vested after a week.
    expect(currentCompany()!.holders).toHaveLength(1);
  });
});

describe('signing bonus', () => {
  it('comes back in part when somebody quits within the year', async () => {
    withPayroll();
    const id = await hire(7, 1_200_000);
    await pass(20 * DAY);
    staff.set((d) => void delete d.files[id].signingCents);
    const before = money.get().txns.length;
    resign(activeEmployees()[0], 'another job', 0);
    const back = money.get().txns.find(({ memo }) => memo === 'Signing bonus returned');
    expect(money.get().txns.length).toBeGreaterThan(before);
    expect(back!.amountCents).toBeGreaterThan(1_050_000);
    expect(back!.amountCents).toBeLessThan(1_200_000);
  });
});

describe('work', () => {
  it('is done in office hours, one thing after the other', async () => {
    withPayroll();
    const id = await hire();
    const done: WorkItem[] = [];
    const off = bus.on('work.done', (w) => void done.push(w));
    const first = assign(id, { title: 'Dedupe the chat logs', detail: 'All of them.' })!;
    const second = assign(id, { title: 'Write a data dictionary', detail: 'One page.' })!;
    expect(first.skill).toBe('data');
    await pass(HOUR, 10 * 60_000);
    expect(workById(first.id)?.startedAt).toBeTruthy();
    expect(workById(second.id)?.startedAt).toBeUndefined();
    await pass(6 * DAY);
    off();
    expect(done.map((w) => w.title)).toEqual(['Dedupe the chat logs', 'Write a data dictionary']);
    expect(done[0].quality).toBeGreaterThan(0.4);
    expect(done[1].startedAt).toBeGreaterThanOrEqual(done[0].doneAt!);
  });
  it('waits for an answer, and takes the same task as the answer', async () => {
    withPayroll();
    const id = await hire();
    planned = { decision: 'ask', hours: 1, clarity: 0.2, question: 'Which logs?' };
    const item = assign(id, { title: 'Clean the logs', detail: '' })!;
    await pass(DAY);
    expect(workById(item.id)).toMatchObject({ status: 'blocked', result: 'Which logs?' });
    planned = { decision: 'start', hours: 2, clarity: 0.9, question: '' };
    expect(assign(id, { title: 'Clean the logs', detail: 'The March ones.' })?.id).toBe(item.id);
    await pass(3 * DAY);
    expect(workById(item.id)?.status).toBe('done');
    expect(work.get().items).toHaveLength(1);
  });
});

describe('investors', () => {
  it('read what investors write', () => {
    expect(readSafe(250_000, 'cap $6M, discount 20%. Conditions: monthly updates')).toEqual({
      investCents: 25_000_000,
      capCents: 600_000_000,
      discount: 0.2,
      conditions: 'monthly updates'
    });
    expect(readSafe(250_000, 'post-money valuation cap of $6,000,000')).toMatchObject({
      capCents: 600_000_000
    });
    expect(readSafe(250_000, 'on good terms')).toContain('cap');
    expect(readRound(2_000_000, 'pre-money $8M, pool 10%, board seat')).toMatchObject({
      preMoneyCents: 800_000_000,
      optionPool: 0.1,
      boardSeat: true
    });
  });

  it('decide within days once their questions are asked, with terms in the paper or a plain no', async () => {
    const [seed, vc] = await inventInvestors(2);
    linkedin.set((state) => {
      state.connections[seed] = now;
      state.connections[vc] = now;
    });
    const talk = (id: string): void => {
      for (let i = 0; i < 4; i++) {
        receive(id, 'And one more question.');
        send(id, 'Here is the answer.', { quiet: true });
      }
    };
    receive(seed, 'Who pays you?');
    send(seed, 'Nine customers.', { quiet: true });
    expect(pendingTasks('people.verdict')).toHaveLength(0);
    talk(seed);
    verdict = {
      because: 'Everybody renews.',
      in: true,
      terms: {
        instrument: 'safe',
        amount_usd: 150_000,
        cap_or_pre_money_usd: 3_000_000,
        discount_percent: 20,
        pool_percent: 0,
        board_seat: false,
        conditions: 'monthly numbers'
      },
      message: 'In for 150 at a 3 cap. The paper comes by DocuSign.'
    };
    expect(pendingTasks('people.verdict')).toHaveLength(1);
    await pass(5 * DAY);
    expect(funding.get().deals).toMatchObject([
      {
        investorId: seed,
        kind: 'safe',
        status: 'offered',
        capCents: 300_000_000,
        conditions: 'monthly numbers'
      }
    ]);
    expect(threads.get().byId[seed].messages.at(-1)?.text).toContain('In for 150');

    // The money waits for the condition, and comes when they are content.
    const { id, agreementId } = funding.get().deals[0];
    const deal = () => funding.get().deals.find((d) => d.id === id)!;
    wire = { because: 'the March numbers are missing', decision: 'hold', message: 'Where are the numbers?' };
    signAgreement(agreementId, 'Alex Rivera');
    await pass(9 * DAY);
    expect(deal()).toMatchObject({ status: 'signed', held: { because: 'the March numbers are missing' } });
    expect(threads.get().byId[seed].messages.at(-1)?.text).toContain('Where are the numbers');
    wire = { because: 'the numbers are there', decision: 'send', message: null };
    send(seed, 'Here they are.', { quiet: true });
    await pass(2 * DAY);
    expect(deal().status).toBe('closed');

    verdict = {
      because: 'Too small for a fund.',
      in: false,
      terms: null,
      message: 'We pass. Too small for us.'
    };
    talk(vc);
    await pass(5 * DAY);
    expect(memberOf(vc)?.investor?.status).toBe('passed');
    talk(vc);
    expect(pendingTasks('people.verdict')).toHaveLength(0);
  });

  it('wire the money some days after the signature, and SAFEs convert in the next round', async () => {
    const [seed, vc] = await inventInvestors(2);
    expect(memberOf(seed)?.investor?.firm).toBe('Lumen Row 0');
    putOffer(seed, 'safe', 500_000, 'cap $5M');
    const safe = funding.get().deals[0];
    const balance = money.get().accounts[account].balanceCents;
    signAgreement(safe.agreementId, 'Alex Rivera');
    expect(money.get().accounts[account].balanceCents).toBe(balance);
    await pass(9 * DAY);
    expect(money.get().accounts[account].balanceCents).toBe(balance + 50_000_000);
    expect(getAgreement(safe.agreementId)?.status).toBe('completed');
    expect(currentCompany()!.holders.at(-1)).toMatchObject({ name: 'Lumen Row 0', class: 'safe', shares: 0 });

    putOffer(vc, 'priced', 2_000_000, 'pre-money $8M, pool 10%, board seat');
    signAgreement(funding.get().deals[1].agreementId, 'Alex Rivera');
    await pass(16 * DAY);
    const { holders, valuationCents } = currentCompany()!;
    expect(valuationCents).toBe(1_000_000_000);
    expect(shareOf(holders, 'Lumen Row 1')).toBeCloseTo(0.2, 3);
    expect(shareOf(holders, 'Option pool')).toBeCloseTo(0.1, 3);
    // A tenth of everything except the new money, and the pool that comes out of the old holders dilutes it as well.
    expect(shareOf(holders, 'Lumen Row 0')).toBeGreaterThan(0.065);
    expect(fullyDiluted(holders)).toBeLessThanOrEqual(currentCompany()!.sharesAuthorized);
    expect(funding.get().safes).toHaveLength(0);
    expect(pendingTasks('people.closing')).toHaveLength(0);

    // Whoever holds preferred shares has a say when the whole company is sold, and is asked again until they answer.
    const shareholders = tryService('shareholders')!;
    const agreementId = offerAgreement({
      kind: 'acquisition',
      title: 'Sale of the company',
      counterpartyId: seed,
      counterpartyName: 'Coralstone',
      text: 'All shares.',
      obligations: [],
      owner: 'market'
    }).id;
    const companyId = currentCompany()!.id;
    shareholders.askForSale({
      agreementId,
      companyId,
      buyer: 'Coralstone',
      cents: 300_000_000,
      at: clock.now()
    });
    expect(shareholders.consentTo(agreementId)).toEqual({ state: 'waiting' });
    // Less than the round valued it at: they take the two million back before anybody else gets a cent.
    expect(shareholders.split(companyId, 300_000_000)['Lumen Row 1']).toBe(200_000_000);
    const say = (id: string) => powersOf(getActor(vc)!).find((p) => p.id === id);
    expect(say('block_sale')?.allow?.({ text: '' })).toBe('say why');
    await say('block_sale')!.run({ text: 'Too early, and far too cheap.' });
    expect(shareholders.consentTo(agreementId)).toEqual({
      state: 'refused',
      by: 'Lumen Row 1',
      why: 'Too early, and far too cheap.'
    });
    expect(pendingTasks('people.saleReminder')).toHaveLength(0);
    await say('consent_to_sale')!.run({ text: 'Fine.' });
    expect(shareholders.consentTo(agreementId)).toEqual({ state: 'free' });
    expect(powersOf(getActor(seed)!).some((p) => p.id === 'block_sale')).toBe(false);
  });
});
