import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { actors, getActor } from '@/world/actors';
import { agreements, getAgreement, signAgreement } from '@/world/agreements';
import { controls, holdings, setHolding } from '@/world/holdings';
import { journal } from '@/world/journal';
import { money, openAccount } from '@/world/money';
import { findOrg, orgActor } from '@/world/orgs';
import { player, playerName } from '@/world/player';
import { publicFacts } from '@/world/public-facts';
import { activeSeat, forTheBoard, getSeat, seats } from '@/world/seats';
import { cashOf } from './books';
import { merge, putUpForSale, windDown } from './exit';
import { countAgain, dismissDouble, join, lacksNumbers } from './opening';
import { review, vote } from './board';
import { payYourself, startSeat, stepDown, takeBack, takeSeat } from './seat';
import { put, activePeople, getFirm, getThread, hq, peopleOf, runs, staff, talks, trust } from './state';
import { startHq } from './index';
import type { MoneyAccount } from '@/contracts/money';

const brain = vi.hoisted(() => ({
  key: true,
  calls: [] as { task: string; prompt: string }[],
  answers: {} as Record<string, (prompt: string) => unknown>
}));
vi.mock('@/brain', () => {
  class BrainError extends Error {
    constructor(readonly problem: string) {
      super(problem);
    }
  }
  return {
    BrainError,
    brainAvailable: () => brain.key,
    usage: { get: () => ({ days: {} }) },
    brain: {
      research: async () => null,
      json: async ({ task, prompt }: { task: string; prompt: string }) => {
        if (!brain.key) throw new BrainError('no_key');
        brain.calls.push({ task, prompt });
        const answer = brain.answers[task]?.(prompt);
        if (!answer) throw new BrainError('bad_output');
        return answer;
      }
    }
  };
});
vi.mock('@/mirror', () => ({
  mirror: {
    wikiSummary: async () => null,
    webSearch: async () => [{ title: 'About', url: 'https://example.org/a', snippet: 'has 200 employees' }],
    news: async () => []
  }
}));

const facts = {
  description: 'A company.',
  tagline: 'Makes things',
  sector: 'AI',
  founded: '2023',
  offices: ['Hangzhou'],
  investors: [],
  products: [{ name: 'Chat', what: 'a chat' }],
  unit: 'monthly users',
  numbers: [
    { of: 'customers', value: 5_000_000, kind: 'estimate', basis: 'x', source: null },
    { of: 'revenue', value: 10_000_000, kind: 'public', basis: 'x', source: null },
    { of: 'costs', value: 9_000_000, kind: 'estimate', basis: 'x', source: null },
    { of: 'staff', value: 200, kind: 'public', basis: 'x', source: 1 },
    { of: 'cash', value: 50_000_000, kind: 'estimate', basis: 'x', source: null },
    { of: 'growthPercent', value: 2, kind: 'estimate', basis: 'x', source: null }
  ],
  servingPercent: 30,
  others: [],
  departments: [
    { name: 'Finance', count: 20 },
    { name: 'Trust & Safety', count: 30 },
    { name: 'Marketing', count: 50 }
  ],
  platform: 'ai_model',
  rules: '1. Be decent.',
  tool: 'Deck',
  accent: '#4d6bfe',
  people: ['Real Founder']
};
const someone = (name: string, title: string, department: string, boss: number | null) => ({
  name,
  title,
  department,
  boss,
  picture: 'woman',
  age: 40,
  city: 'Hangzhou',
  sinceYear: 2024,
  salaryUsd: 120_000,
  skills: ['work'],
  voice: 'short',
  stance: 'wary',
  secret: null,
  mood: 0.5,
  temper: 0.3,
  techSavvy: 0.7,
  firstMove: null
});
const member = (name: string, role: string, trust: number) => ({
  name,
  role,
  background: 'Ran something else before',
  picture: 'man',
  age: 60,
  city: 'London',
  voice: 'dry',
  interest: 'calm',
  trust,
  view: 'We will see.'
});
const DEEP = 'org:deepseek.com';
let stops: (() => void)[] = [];
let account: MoneyAccount;

const flush = async (ms = 0): Promise<void> => {
  if (ms) vi.setSystemTime(Date.now() + ms);
  for (let i = 0; i < 10; i++) {
    runDueTasks(clock.now());
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
};
/** Several answers come one after the other, each with work in between. */
const until = async (there: () => boolean): Promise<void> => {
  for (let i = 0; i < 60 && !there(); i++) await flush(1000);
  expect(there()).toBe(true);
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-15T18:00:00Z') });
  clock.resetOffset();
  hq.reset();
  staff.reset();
  talks.reset();
  trust.reset();
  money.reset();
  journal.reset();
  actors.reset();
  agreements.reset();
  holdings.reset();
  seats.reset();
  publicFacts.reset();
  Object.assign(brain, {
    key: true,
    calls: [],
    answers: {
      'hq.facts': () => facts,
      'seat.appoint': () => ({
        // Haiku once gave the name of the letter in place of the job.
        job: 'Appointment of the Chief Executive',
        salaryUsd: 1_200_000,
        sharePercent: 0.48,
        members: [
          member('Ada Quill', 'Chair', 70),
          member('Real Founder', 'Founder', 90),
          member('Tom Weir', 'Investor', 40),
          member('Ines Pardo', 'Staff', 50)
        ],
        goals: ['Win a customer by March'],
        letter: 'Welcome.',
        reason: 'The board wanted somebody new.'
      }),
      'seat.day': () => ({
        decisions: [
          {
            who: 's2',
            title: 'Pay the old supplier?',
            text: 'They want an answer.',
            hours: 5,
            otherwise: 'The supplier leaves.'
          }
        ],
        calendar: [
          {
            who: 's1',
            title: 'Round of heads',
            inMinutes: 40,
            minutes: 30,
            where: 'Room 2',
            opens: 'Shall we start?'
          }
        ]
      }),
      'hq.teams': () => ({
        teams: [
          {
            department: 'Finance',
            name: 'Billing',
            count: 6,
            office: 'Hangzhou',
            doing: 'Closing the old invoices',
            lead: { ...someone('Kai Lund', 'Lead', 'Finance', null) }
          }
        ]
      }),
      'hq.staff': () => ({
        people: [
          someone('Lin Qiao', 'Managing director', 'Marketing', null),
          someone('Real Founder', 'CTO', 'Marketing', 1),
          someone('Bao Tian', 'Head of Finance', 'Finance', 1),
          someone('Mei Sun', 'Trust & Safety lead', 'Trust & Safety', 1),
          someone(playerName(), 'Chief Executive Officer', 'Marketing', null)
        ]
      })
    }
  });
  player.set((s) => void Object.assign(s, { profile: null }));
  orgActor(findOrg('deepseek.com')!);
  account = openAccount({
    kind: 'checking',
    institution: 'Chase',
    name: 'Checking',
    balanceCents: 1_000_000_00
  });
  stops = startHq();
  expect(takeSeat(DEEP).ok).toBe(true);
  await until(() => !!getSeat(DEEP)?.board.length && getFirm(DEEP)?.stage === 'ready');
  await until(() => !!getSeat(DEEP)?.decisions.length && !!getFirm(DEEP)?.teams);
});
afterEach(() => {
  stops.forEach((stop) => stop());
  vi.useRealTimers();
});

describe('a chair in a company that exists', () => {
  it('gives control and no share, a board without real people, a letter and a contract', () => {
    const seat = activeSeat(DEEP)!;
    expect(controls(DEEP)).toBe(true);
    expect(holdings.get().items[DEEP]).toMatchObject({ share: 0, seat: { title: 'Chief Executive' } });
    expect(seat.board.map(({ id }) => getActor(id)?.name)).toEqual(['Ada Quill', 'Tom Weir', 'Ines Pardo']);
    expect(agreements.get().items[seat.agreementId!].status).toBe('offered');
    seats.set((s) => void (s.byId[DEEP].title = 'Appointment of the Chief Executive'));
    stops.push(...startSeat());
    expect(activeSeat(DEEP)?.title).toBe('Chief Executive');
    expect(getFirm(DEEP)?.stage).toBe('ready');
    expect(getFirm(DEEP)?.signedInUntil).toBeGreaterThan(clock.now());
  });

  it('never hires the player a second time, and lets go who was', () => {
    const names = (): string[] => peopleOf(getFirm(DEEP)!).map(({ id }) => getActor(id)!.name);
    expect(names()).toContain('Lin Qiao');
    expect(names()).not.toContain(playerName());
    join(getFirm(DEEP)!, someone(playerName(), 'Chief Executive Officer', 'Marketing', null) as never);
    expect(names()).toContain(playerName());
    dismissDouble(DEEP);
    expect(names()).toContain('Lin Qiao');
    expect(names()).not.toContain(playerName());
  });

  it('opens books again that took a year in yen for a month in dollars', async () => {
    expect(lacksNumbers(getFirm(DEEP)!)).toBe(false);
    hq.set((s) => {
      const firm = s.firms[DEEP];
      firm.business!.revenueCents = 1.8e14;
      firm.business!.cashCents = 1e14;
      firm.about.unit = 'yen';
    });
    expect(lacksNumbers(getFirm(DEEP)!)).toBe(true);
    await countAgain(getFirm(DEEP)!, clock.now());
    const firm = getFirm(DEEP)!;
    expect(firm.business!.revenueCents).toBe(10_000_000_00);
    expect(firm.business!.cashCents).toBe(50_000_000_00);
    expect(firm.about.unit).toBe('monthly users');
    expect(lacksNumbers(firm)).toBe(false);
    expect(journal.get().entries.at(-1)?.text).toMatch(/really takes in \$10(\.00)?M a month/);
  });

  it('puts decisions on the desk, and what nobody decides happens by itself', async () => {
    const [decision] = getSeat(DEEP)!.decisions;
    expect(getThread(decision.threadId)?.order?.asked?.otherwise).toBe('The supplier leaves.');
    await flush(6 * HOUR);
    expect(getSeat(DEEP)!.decisions[0].status).toBe('lapsed');
    expect(getThread(decision.threadId)?.order?.stage).toBe('dropped');
  });

  it('counts an answer as an answer', async () => {
    const [decision] = getSeat(DEEP)!.decisions;
    put(decision.threadId, 'player', 'Pay half.', clock.now());
    await flush(6 * HOUR);
    expect(getSeat(DEEP)!.decisions[0].status).toBe('answered');
    expect(getThread(decision.threadId)?.order?.stage).toBe('talking');
  });

  it('knows the teams and who leads them', async () => {
    const team = getFirm(DEEP)!.teams![0];
    expect(getActor(team.leadId!)?.name).toBe('Kai Lund');
    expect(activePeople(getFirm(DEEP)!).some(({ id }) => id === team.leadId)).toBe(true);
  });

  it('pays the salary into the own account and lets shares grow', async () => {
    const before = money.get().accounts[account.id].balanceCents;
    signAgreement(getSeat(DEEP)!.agreementId!, 'Me');
    const cash = cashOf(getFirm(DEEP)!)!;
    await flush(30 * DAY + 1000);
    expect(money.get().accounts[account.id].balanceCents - before).toBe(100_000_00);
    expect(holdings.get().items[DEEP].share).toBeCloseTo(0.0001, 8);
    expect(cash).toBeGreaterThan(0);
  });

  it('lets one help oneself, and the board hears of it', () => {
    const cash = cashOf(getFirm(DEEP)!)!;
    expect(payYourself(DEEP, 900_000_000_00, 'boat').ok).toBe(false);
    expect(payYourself(DEEP, 500_000_00, 'boat').ok).toBe(true);
    expect(cash - cashOf(getFirm(DEEP)!)!).toBe(500_000_00);
    expect(getSeat(DEEP)!.notes[0].text).toContain('$500,000');
  });

  it('does not let somebody sell, merge or close what belongs to others', () => {
    putUpForSale(DEEP);
    windDown(DEEP, 'Bye');
    expect(getFirm(DEEP)).not.toHaveProperty('forSaleSince');
    expect(getFirm(DEEP)?.windDownAt).toBeUndefined();
    expect(merge(DEEP, DEEP).ok).toBe(false);
  });

  it('can be given up and taken back within a day, not later', async () => {
    expect(stepDown(DEEP).ok).toBe(true);
    expect(runs(DEEP)).toBe(false);
    expect(getFirm(DEEP)?.endReason).toBe('You stepped down');
    expect(takeBack(DEEP).ok).toBe(true);
    expect(runs(DEEP)).toBe(true);
    // Leaving took the draft off the table: there is a new one to sign.
    expect(getAgreement(getSeat(DEEP)!.agreementId!)?.status).toBe('offered');
    stepDown(DEEP);
    await flush(DAY + 1000);
    expect(takeBack(DEEP).ok).toBe(false);
  });

  it('keeps what the player owned there before', () => {
    stepDown(DEEP);
    setHolding({ companyId: DEEP, name: 'DeepSeek', share: 0.1, costCents: 5, since: 1, control: false });
    takeSeat(DEEP);
    stepDown(DEEP);
    expect(holdings.get().items[DEEP]).toMatchObject({ share: 0.1, control: false });
  });

  it('warns before it votes, and a majority ends it', async () => {
    const verdict = (kind: string) => () => ({
      verdict: kind,
      members: [{ who: 'm1', trust: -30, view: 'Enough.' }],
      writer: 'm1',
      message: 'We have to talk.'
    });
    brain.answers['seat.review'] = verdict('meeting');
    await review(DEEP, clock.now());
    expect(getSeat(DEEP)!.voteAt).toBeUndefined();
    expect(getSeat(DEEP)!.warnedAt).toBeDefined();
    vi.setSystemTime(Date.now() + 2 * DAY);
    await review(DEEP, clock.now());
    expect(getSeat(DEEP)!.voteAt).toBeGreaterThan(clock.now());
    brain.answers['seat.vote'] = () => ({
      votes: [
        { who: 'm1', stays: false, why: 'No plan.' },
        { who: 'm2', stays: false, why: 'No money.' },
        { who: 'm3', stays: true, why: 'Decent.' }
      ],
      statement: 'The board thanks them.',
      message: 'It is over.'
    });
    await vote(DEEP, clock.now());
    expect(runs(DEEP)).toBe(false);
    expect(getSeat(DEEP)).toMatchObject({
      status: 'removed',
      endReason: 'The board removed you: 2 of 3 voted against you'
    });
    expect(getFirm(DEEP)?.endReason).toContain('2 of 3');
  });

  it('calls a meeting at once only for something no board can live with', async () => {
    forTheBoard(DEEP, clock.now(), 'Took the money.', 1);
    brain.answers['seat.review'] = () => ({
      verdict: 'meeting',
      members: [],
      writer: 'm1',
      message: 'Come in.'
    });
    await review(DEEP, clock.now());
    expect(getSeat(DEEP)!.voteAt).toBeGreaterThan(clock.now());
  });
});
