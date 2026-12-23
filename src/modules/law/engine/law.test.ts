import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { cancelTask, pendingTasks, runDueTasks } from '@/kernel/scheduler';
import { provide, service } from '@/kernel/services';
import { accountsState } from '@/world/accounts-state';
import { actors, getActor, rememberActor } from '@/world/actors';
import {
  agreements,
  breachAgreement,
  getAgreement,
  meetObligation,
  offerAgreement,
  signAgreement
} from '@/world/agreements';
import { mail, sendEmail } from '@/world/comms';
import { headlines } from '@/world/headlines';
import { journal, record } from '@/world/journal';
import { money, openAccount } from '@/world/money';
import { persona } from '@/world/personas';
import { player } from '@/world/player';
import { powersOf } from '@/world/powers';
import { hostContent } from '@/world/published';
import { applyForEnforcement, filePaper, payJudgment, startClaim } from './actions';
import { authorityFor, openInquiry, authorityActor } from './authorities';
import { approveDraft, openMarket, proposeEngagement, signEngagement } from './counsel';
import { courtFor, docketNumber } from './courts';
import { openDeadlines } from './docket';
import { numberOf } from './grievance';
import { absent, hearingOutcomes } from './hearing';
import { startLaw } from './index';
import { acceptProposal, postJob } from './jobs';
import { outstanding } from './money';
import { acceptOffer, makeOffer, partsIn } from './settle';
import { caseOf, law } from './state';
import { stepKey } from './steps';
import type { Ability, Actor } from '@/contracts/actors';
import type { Id } from '@/contracts/common';
import type { LegalCase } from '@/contracts/law';
import type { Visit } from '@/contracts/outside';
import type { BankruptcyCase } from '@/modules/bank/engine/bankruptcy/types';
import type { Removal } from '@/world/published';

const brain = vi.hoisted(() => ({
  key: true,
  calls: [] as { task: string; prompt: string }[],
  answers: {} as Record<string, (prompt: string) => unknown>
}));
vi.mock('@/brain', () => {
  class BrainError extends Error {
    constructor(
      readonly problem: string,
      message = problem
    ) {
      super(message);
    }
  }
  return {
    BrainError,
    brainAvailable: () => brain.key,
    brain: {
      json: async ({ task, prompt }: { task: string; prompt: string }) => {
        if (!brain.key) throw new BrainError('no_key');
        brain.calls.push({ task, prompt });
        const answer = brain.answers[task]?.(prompt);
        if (!answer) throw new Error(`no answer for ${task}`);
        return answer;
      }
    }
  };
});
vi.mock('@/mirror', () => ({
  mirror: { domain: async (name: string) => ({ name, registered: false }), xProfile: async () => null }
}));

const quiet = { thinking: '', moves: [], letter: null };
const move = (id: string, amount: number | null = null, text: string | null = null) => ({
  ...quiet,
  moves: [{ id, amount, text }]
});
const verdict = (more: object = {}) => ({
  weighing: '',
  winner: 'claimant',
  amountUsd: 5000,
  costsUsd: 400,
  orders: [],
  reasons: 'The record shows that the work was delivered and not paid.',
  ...more
});

const settle = async (): Promise<void> => {
  for (let i = 0; i < 12; i++) {
    runDueTasks(clock.now());
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
};
/** Lives through the days one by one, as somebody who opens the phone every day. */
const live = async (days: number): Promise<void> => {
  for (let i = 0; i < days; i++) {
    vi.setSystemTime(Date.now() + DAY);
    await settle();
  }
};
/** The world was closed for that long. */
const away = async (days: number): Promise<void> => {
  vi.setSystemTime(Date.now() + days * DAY);
  await settle();
  await settle();
};

const file = (id: Id): LegalCase => {
  const found = caseOf(id);
  if (!found) throw new Error('no case');
  return found;
};
const balance = (): number => Object.values(money.get().accounts).reduce((sum, a) => sum + a.balanceCents, 0);
const power = (actor: Actor, id: string) => powersOf(actor).find((p) => p.id === id);
const suit = (more: object = {}): LegalCase =>
  service('law').open({
    kind: 'civil',
    cause: 'unpaid work',
    facts:
      'Ann Lee built a website for Alex Rivera in November. Alex Rivera did not pay the invoice of $20,000.',
    demandCents: 2_000_000,
    playerIs: 'defendant',
    actorId: ann.id,
    immediately: true,
    ...more
  });

let stops: (() => void)[] = [];
let ann: Actor;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-15T18:00:00Z') });
  clock.resetOffset();
  Object.assign(brain, {
    key: true,
    calls: [],
    answers: {
      'law.paper': () => ({
        text: 'The invoice of November was never paid, although the work was accepted.',
        isThePaper: true
      }),
      'law.turn': () => quiet,
      'law.judgment': () => verdict(),
      'law.inbox': () => ({ does: 'nothing', subject: '', text: '' })
    }
  });
  for (const slice of [actors, accountsState, agreements, headlines, journal, law, mail, money])
    slice.reset();
  for (const type of [
    'law.step',
    'law.due',
    'law.pay',
    'law.bill',
    'law.inbox',
    'law.reply',
    'law.registry',
    'agreements.due',
    'agreements.claim',
    'agreements.judgment'
  ] as const)
    pendingTasks(type).forEach(({ id }) => cancelTask(id));
  player.set((s) => {
    s.me = {
      firstName: 'Alex',
      lastName: 'Rivera',
      birthday: '1998-04-12',
      phone: '+1 (415) 555-0142',
      carrier: 'Mirror',
      home: {
        lat: 0,
        lon: 0,
        city: 'San Francisco',
        region: 'California',
        country: 'United States',
        countryCode: 'US',
        timezone: 'America/Los_Angeles'
      },
      startingCapitalCents: 0,
      createdAt: 0,
      setupComplete: true
    };
  });
  accountsState.set((s) => {
    s.accounts.g = {
      id: 'g',
      service: 'google',
      displayName: 'Alex Rivera',
      email: 'alex@gmail.com',
      via: 'password',
      twoFactor: false,
      createdAt: 0
    };
    s.current.google = 'g';
  });
  openAccount({ kind: 'checking', institution: 'chase', name: 'Checking', balanceCents: 10_000_000 });
  ann = rememberActor({
    ...persona('ann'),
    name: 'Ann Lee',
    location: 'San Francisco, California',
    relation: { sentiment: 0, familiarity: 30, notes: [] }
  });
  stops = startLaw();
});
afterEach(() => {
  stops.forEach((stop) => stop());
  bus.clear();
  vi.useRealTimers();
});

describe('which court', () => {
  const us = { city: 'San Francisco', region: 'California', countryCode: 'US' };
  const base = { kind: 'civil' as const, cause: 'breach of contract', demandCents: 5_000_000, home: us };

  it('follows the matter and the amount in the United States', () => {
    expect(courtFor(base).system).toBe('odyssey');
    expect(courtFor({ ...base, demandCents: 900_000 }).small).toBe(true);
    expect(courtFor({ ...base, demandCents: 900_000, injunction: true }).small).toBe(false);
    expect(courtFor({ ...base, kind: 'ip', cause: 'copyright infringement' }).host).toBe(
      'ecf.cand.uscourts.gov'
    );
    expect(courtFor({ ...base, demandCents: 9_000_000, opponentRegion: 'New York' }).system).toBe('ecf');
    expect(courtFor({ ...base, demandCents: 6_000_000, opponentRegion: 'New York' }).system).toBe('odyssey');
    expect(courtFor({ ...base, kind: 'ip', home: { ...us, city: 'Los Angeles' } }).short).toBe('C.D. Cal.');
  });

  it('follows the country', () => {
    const jm = { city: 'Kingston', region: 'Kingston', countryCode: 'JM' };
    expect(courtFor({ ...base, home: jm, demandCents: 300_000 }).id).toBe('jm.parish');
    expect(courtFor({ ...base, home: jm }).name).toMatch(/Supreme Court/);
    expect(courtFor({ ...base, home: jm, kind: 'employment' }).id).toBe('jm.idt');
    const gb = { city: 'Leeds', region: 'England', countryCode: 'GB' };
    expect(courtFor({ ...base, home: gb, demandCents: 500_000 }).id).toBe('gb.county.small');
    expect(courtFor({ ...base, home: gb, demandCents: 50_000_000 }).name).toBe('High Court of Justice');
    expect(courtFor({ ...base, home: { ...gb, region: 'Scotland' } }).name).toBe('Sheriff Court');
    expect(
      courtFor({
        ...base,
        home: { city: 'Berlin', region: 'Berlin', countryCode: 'DE' },
        demandCents: 200_000
      }).name
    ).toBe('Amtsgericht');
  });

  it('numbers cases the way that court does', () => {
    const at = Date.UTC(2026, 11, 22);
    const number = (court: ReturnType<typeof courtFor>): string => docketNumber(court, 'case_1', at, 'civil');
    expect(number(courtFor({ ...base, kind: 'ip' }))).toMatch(/^3:26-cv-\d{5}$/);
    expect(number(courtFor({ ...base, home: { city: 'Kingston', region: '', countryCode: 'JM' } }))).toMatch(
      /^SU2026CV\d{5}$/
    );
  });
});

describe('being sued', () => {
  it('begins with a letter, and goes to court only when they decide so', async () => {
    const { id } = suit({ immediately: false });
    await settle();
    expect(file(id).stage).toBe('demand');
    expect(mail.get().items[0]?.subject).toMatch(/Ann Lee v\. Alex Rivera/);
    expect(openDeadlines(file(id), 'defendant')[0]?.kind).toBe('demand');
    expect(headlines.get().items).toHaveLength(0);
    brain.answers['law.turn'] = () => move('drop_the_case');
    await live(18);
    expect(file(id)).toMatchObject({ stage: 'closed', docket: '', outcome: { result: 'dismissed' } });
  });

  it('files, serves and enters a default judgment on silence, then takes the money', async () => {
    const { id } = suit();
    await live(1);
    expect(file(id).stage).toBe('filed');
    expect(file(id).docket).toMatch(/2026-CV-\d{6}/);
    expect(file(id).entries.find((e) => e.kind === 'complaint')?.text).toContain('$20,000');
    expect(headlines.get().items[0]?.kind).toBe('legal');
    await live(8);
    expect(file(id).servedAt).toBeDefined();
    const answer = openDeadlines(file(id), 'defendant').find((d) => d.kind === 'answer');
    expect(Math.round(((answer?.dueAt ?? 0) - (file(id).servedAt ?? 0)) / DAY)).toBeGreaterThanOrEqual(30);
    await live(36);
    expect(file(id).judgment).toMatchObject({ winner: 'plaintiff', amountCents: 2_000_000, byDefault: true });
    expect(brain.calls.some(({ task }) => task === 'law.judgment')).toBe(false);
    const before = balance();
    const owed = outstanding(file(id));
    await live(45);
    expect(balance()).toBe(before - owed);
    expect(file(id)).toMatchObject({ stage: 'closed', outcome: { result: 'default' } });
  });

  it('keeps the dates when the world was closed for months', async () => {
    const { id } = suit();
    await live(9);
    const answer = openDeadlines(file(id), 'defendant').find((d) => d.kind === 'answer');
    await away(120);
    const { judgment, entries } = file(id);
    expect(judgment?.at).toBe(answer?.dueAt);
    expect(
      entries.every(({ at }, i) => i === 0 || at >= entries[i - 1].at || entries[i].kind === 'summons')
    ).toBe(true);
  });

  it('works without Claude: papers from the form, no default for either side by accident', async () => {
    brain.key = false;
    const { id } = suit({ immediately: false });
    await settle();
    expect(file(id).entries[0]?.text).toContain('$20,000');
    const theirs = suit({ playerIs: 'plaintiff', facts: 'Ann Lee took the deposit and never delivered.' });
    await live(50);
    expect(file(theirs.id).entries.some(({ kind }) => kind === 'answer')).toBe(true);
    expect(file(theirs.id).judgment).toBeUndefined();
  });

  it('knows an answer that came before the papers were served', async () => {
    const { id } = suit();
    await settle();
    expect(
      filePaper(id, { type: 'answer', title: 'Answer', text: 'I read about this claim and deny it.' }).ok
    ).toBe(true);
    await live(40);
    expect(file(id).servedAt).toBeDefined();
    expect(file(id).deadlines.some(({ kind }) => kind === 'answer')).toBe(false);
    expect(file(id).judgment).toBeUndefined();
  });

  it('is heard, decided on the record, paid and over', async () => {
    const { id } = suit();
    await live(9);
    expect(
      filePaper(id, {
        type: 'answer',
        title: 'Answer',
        text: 'The site never worked. I told her on 20 November.'
      })
    ).toEqual({ ok: true });
    expect(filePaper(id, { type: 'answer', title: 'Answer', text: 'Once more, with feeling.' }).ok).toBe(
      false
    );
    await live(6);
    expect(file(id).stage).toBe('discovery');
    expect(file(id).hearingAt).toBeDefined();
    for (let i = 0; i < 110 && !file(id).judgment; i++) await live(1);
    const prompt = brain.calls.find(({ task }) => task === 'law.judgment')?.prompt ?? '';
    expect(prompt).toContain('The site never worked');
    expect(file(id).judgment).toMatchObject({
      winner: 'plaintiff',
      amountCents: 500_000,
      costsCents: 40_000,
      byDefault: false
    });
    const [account] = Object.values(money.get().accounts);
    const before = account.balanceCents;
    expect(payJudgment(id, { accountId: account.id })).toEqual({ ok: true });
    expect(money.get().accounts[account.id].balanceCents).toBe(before - 540_000);
    expect(file(id)).toMatchObject({ stage: 'closed', outcome: { result: 'lost', amountCents: 540_000 } });
  });

  it('lets the platform take something down when the order was not followed', async () => {
    let removal: Removal | undefined;
    const item = {
      kind: 'code' as const,
      ref: 'code:alex/northwind',
      url: 'https://github.com/alex/northwind',
      title: 'alex/northwind',
      shows: 'A copy.',
      owner: 'alex',
      at: 0
    };
    const stop = hostContent({
      id: 'github',
      name: 'GitHub',
      copyrightMail: 'copyright@github.com',
      mine: () => [item],
      find: (refOrUrl) => ([item.ref, item.url].includes(refOrUrl) && !removal ? item : null),
      takeDown: (_, why) => !!(removal = why),
      putBack: () => false
    });
    brain.answers['law.judgment'] = (prompt) =>
      verdict({
        orders: [
          { text: 'Take the repository down.', days: 7, ref: /(t\d+)[^\n]*alex\/northwind/.exec(prompt)?.[1] }
        ]
      });
    const { id } = suit({ facts: 'Alex Rivera copied the code of Ann Lee into alex/northwind.' });
    await live(9);
    filePaper(id, { type: 'answer', title: 'Answer', text: 'I deny it.' });
    for (let i = 0; i < 110 && !file(id).judgment; i++) await live(1);
    expect(removal).toBeUndefined();
    await live(12);
    stop();
    expect(file(id).orders[0]).toMatchObject({ touches: { kind: 'repo', ref: item.ref } });
    expect(removal).toMatchObject({ reason: 'court' });
    expect(removal?.noticeUrl).toContain(id);
  });

  it('never awards more than was demanded', async () => {
    brain.answers['law.judgment'] = () => verdict({ amountUsd: 9_000_000 });
    const { id } = suit();
    await live(9);
    filePaper(id, { type: 'answer', title: 'Answer', text: 'Everything is denied.' });
    await live(104);
    expect(file(id).judgment?.amountCents).toBe(2_000_000);
  });

  it('lets a judge set a default aside and rules on motions', async () => {
    brain.answers['law.motion'] = () => ({
      granted: true,
      effect: 'set_aside_default',
      days: 14,
      amountUsd: 0,
      ref: null,
      order: 'The default is set aside.'
    });
    const { id } = suit();
    await live(45);
    expect(file(id).judgment?.byDefault).toBe(true);
    expect(
      filePaper(id, {
        type: 'motion',
        title: 'Motion to Set Aside Default Judgment',
        text: 'I was in hospital in January.'
      }).ok
    ).toBe(true);
    await live(20);
    expect(file(id).judgment).toBeUndefined();
    expect(openDeadlines(file(id), 'defendant').some((d) => d.kind === 'answer')).toBe(true);
  });

  it('asks for documents and moves to compel when nothing comes', async () => {
    brain.answers['law.turn'] = (prompt) =>
      prompt.includes('timetable')
        ? move('request_documents', null, '1. All messages with Ann Lee.\n2. The acceptance of the site.')
        : quiet;
    brain.answers['law.motion'] = () => ({
      granted: true,
      effect: 'pay_costs',
      days: 14,
      amountUsd: 800,
      ref: null,
      order: 'Costs are awarded.'
    });
    const { id } = suit();
    await live(9);
    filePaper(id, { type: 'answer', title: 'Answer', text: 'Everything is denied.' });
    await live(12);
    expect(openDeadlines(file(id), 'defendant').some((d) => d.kind === 'documents')).toBe(true);
    await live(34);
    expect(file(id).entries.some((e) => e.kind === 'motion' && /Compel/.test(e.title))).toBe(true);
    const before = balance();
    await live(18);
    expect(balance()).toBe(before - 80_000);
  });

  it('settles with a contract that both sides sign', async () => {
    const { id } = suit();
    await live(9);
    const first = makeOffer(id, 'plaintiff', { amountCents: 900_000, terms: '' });
    const old = acceptOffer(id, first?.id ?? '');
    const offer = makeOffer(id, 'plaintiff', { amountCents: 700_000, terms: '' });
    expect(getAgreement(old?.id ?? '')?.status).toBe('withdrawn');
    const agreement = acceptOffer(id, offer?.id ?? '');
    expect(agreement).toMatchObject({ kind: 'settlement', owner: 'law', status: 'offered' });
    signAgreement(agreement?.id ?? '', 'Alex Rivera');
    expect(file(id)).toMatchObject({ stage: 'closed', outcome: { result: 'settled', amountCents: 700_000 } });
    expect(getAgreement(agreement?.id ?? '')?.obligations[0]).toMatchObject({ by: 'player', status: 'open' });
  });
});

describe('settlements', () => {
  it('are not broken by a promise that has no date, and one missed instalment makes the rest due', async () => {
    const { id } = suit();
    await live(9);
    const offer = makeOffer(id, 'plaintiff', {
      amountCents: 600_000,
      terms: 'in 6 monthly instalments of $1,000; the repository stays offline'
    });
    const signed = acceptOffer(id, offer?.id ?? '')?.id ?? '';
    signAgreement(signed, 'Alex Rivera');
    const [payment, promise] = getAgreement(signed)?.obligations ?? [];
    expect(payment).toMatchObject({ times: 6, check: { kind: 'payment', amountCents: 100_000 } });
    expect(promise.dueAt).toBeUndefined();
    meetObligation(signed, payment.id, 'You paid');
    await live(29);
    expect(getAgreement(signed)?.status).toBe('signed');
    await live(20);
    expect(getAgreement(signed)).toMatchObject({ status: 'breached', claim: { amountCents: 500_000 } });
  });

  it('are paid in the parts that were agreed', () => {
    expect(partsIn('in 6 monthly instalments, and the repository stays offline')).toBe(6);
    expect(partsIn('Six instalments of $1,500 each, the first in March')).toBe(6);
    expect(partsIn('The repository stays offline and all 106 files are deleted')).toBe(1);
  });
});

describe('hearings', () => {
  it('goes there, loses by absence, or gets a ruling from the bench', async () => {
    const visits: Visit[] = [];
    let abilities: ((visit: Visit) => Ability[]) | undefined;
    provide('outside', {
      arrange: (visit) => {
        const made: Visit = { ...visit, id: `v${visits.length}`, status: 'open' };
        visits.push(made);
        return made;
      },
      cancel: () => undefined,
      arrive: vi.fn(),
      takeAlong: () => undefined,
      around: vi.fn(),
      find: () => Promise.resolve([]),
      search: () => Promise.resolve([]),
      drive: vi.fn(),
      visits: () => visits,
      whereabouts: () => ({
        place: {
          id: 'x',
          name: 'Café',
          kind: 'cafe',
          lat: 0,
          lon: 0,
          city: '',
          region: '',
          country: '',
          countryCode: 'US',
          timezone: 'UTC'
        },
        since: 0
      }),
      travelTime: () => 0,
      nearest: async (kind) => ({
        id: 'c',
        name: 'Courthouse',
        kind,
        lat: 0,
        lon: 0,
        city: '',
        region: '',
        country: '',
        countryCode: 'US',
        timezone: 'UTC'
      }),
      outcomes: (kind, make) => {
        if (kind === 'law.hearing') abilities = make;
        return () => undefined;
      }
    });
    stops.push(...startLaw());
    const small = {
      demandCents: 300_000,
      facts: 'Alex Rivera did not pay the invoice of $3,000 of Ann Lee.'
    };
    const one = suit(small);
    await live(16);
    const visit = visits.find((v) => v.ref === one.id && v.kind === 'law.hearing');
    expect(visit).toMatchObject({ title: expect.stringContaining('Small claims') });
    expect(visit?.withIds.map((id) => getActor(id)?.name).some((name) => name?.startsWith('Judge'))).toBe(
      true
    );
    if (!visit) return;
    vi.setSystemTime((visit.until ?? 0) + HOUR);
    visit.status = 'missed';
    bus.emit('visit.ended', { visit, summary: '' });
    expect(file(one.id).judgment).toMatchObject({ byDefault: true, amountCents: 300_000 });

    const two = suit({ ...small, facts: 'Alex Rivera did not pay another invoice of $3,000.' });
    await live(16);
    const there = visits.find((v) => v.ref === two.id && v.kind === 'law.hearing');
    if (!there || !abilities) throw new Error('no hearing');
    there.status = 'here';
    const rule = abilities(there).find((a) => a.id === 'rule_from_the_bench');
    expect(rule?.allow?.({ amount: 99_999, text: 'x' })).not.toBe(true);
    await abilities(there)
      .find((a) => a.id === 'reserve_judgment')
      ?.run({});
    expect(rule?.allow?.({ amount: 1200, text: 'x' })).toMatch(/over/);
    cancelTask(stepKey(two.id, 'decide'));
    expect(rule?.allow?.({ amount: 1200, text: 'x' })).toBe(true);
    await rule?.run({ amount: 1200, text: 'Half of the work was delivered.' });
    expect(file(two.id).judgment).toMatchObject({
      winner: 'plaintiff',
      amountCents: 120_000,
      byDefault: false
    });
    expect(hearingOutcomes(there)).toHaveLength(0);
  });
});

describe('suing', () => {
  it('costs a fee, is answered or lost by the other side, and is enforced', async () => {
    const [account] = Object.values(money.get().accounts);
    const started = startClaim(
      {
        defendant: ann,
        kind: 'civil',
        cause: 'breach of contract',
        facts: 'Ann Lee took a deposit of $15,000 on 1 December and never started the work.',
        demandCents: 1_500_000
      },
      { accountId: account.id }
    );
    if (!started.ok) throw new Error(started.message);
    expect(money.get().accounts[account.id].balanceCents).toBe(10_000_000 - 43_500);
    await live(50);
    expect(file(started.file.id).judgment).toMatchObject({ winner: 'plaintiff', byDefault: true });
    expect(applyForEnforcement(started.file.id, { accountId: account.id }).ok).toBe(false);
    brain.answers['law.turn'] = (prompt) =>
      prompt.includes('pay_the_judgment') ? move('pay_the_judgment') : quiet;
    const before = balance();
    await live(40);
    expect(balance()).toBeGreaterThan(before);
    expect(file(started.file.id)).toMatchObject({ stage: 'closed', outcome: { result: 'won' } });
  });

  it('is dismissed when whoever sued does not come, and can be brought again', async () => {
    const [account] = Object.values(money.get().accounts);
    const claim = {
      defendant: ann,
      kind: 'civil' as const,
      cause: 'unpaid invoice',
      facts: 'Ann Lee ordered a logo on 1 December for $1,500 and never paid.',
      demandCents: 150_000
    };
    const started = startClaim(claim, { accountId: account.id });
    if (!started.ok) throw new Error(started.message);
    await live(6);
    absent(started.file.id, clock.now());
    const lost = file(started.file.id);
    expect(lost).toMatchObject({ stage: 'closed', outcome: { result: 'dismissed' } });
    expect(lost.judgment).toBeUndefined();
    expect(lost.entries.at(-1)?.title).toBe('Order of dismissal');
    expect(startClaim(claim, { accountId: account.id }).ok).toBe(true);
  });

  it('is not filed when the fee cannot be paid', () => {
    const poor = openAccount({ kind: 'checking', institution: 'chase', name: 'Empty', balanceCents: 0 });
    const result = startClaim(
      {
        defendant: ann,
        kind: 'civil',
        cause: 'damages',
        facts: 'Something that is long enough to be a claim.',
        demandCents: 1_500_000
      },
      { accountId: poor.id }
    );
    expect(result.ok).toBe(false);
    expect(service('law').cases()).toHaveLength(0);
  });
});

describe('contracts', () => {
  it('takes over when somebody sues over a contract, and hands the end back', async () => {
    const { id } = offerAgreement({
      kind: 'service',
      title: 'Design work',
      counterpartyId: ann.id,
      counterpartyName: 'Ann Lee',
      owner: 'test',
      text: 'Ann designs. Alex pays.',
      penaltyCents: 4_000_000,
      obligations: [{ by: 'player', text: 'Pay' }]
    });
    signAgreement(id, 'Alex Rivera');
    breachAgreement(id, 'Alex did not pay');
    await live(16);
    const [found] = service('law').cases();
    expect(getAgreement(id)?.claim?.status).toBe('sued');
    expect(found).toMatchObject({
      agreementId: id,
      playerIs: 'defendant',
      demandCents: getAgreement(id)?.claim?.amountCents
    });
    expect(pendingTasks('agreements.judgment')).toHaveLength(0);
    await live(90);
    expect(file(found.id).stage).toBe('closed');
    expect(getAgreement(id)?.claim?.status).toBe('levied');
  });
});

describe('grievances', () => {
  it('gives the power to sue only to people something really happened to', async () => {
    const bob = rememberActor({ ...persona('bob'), name: 'Bob Stone' });
    expect(power(ann, 'sue')).toBeUndefined();
    record({ text: 'Alex Rivera has lunch with Ann Lee and praises her work.', who: [ann.id], weight: 0.5 });
    expect(power(ann, 'sue')).toBeUndefined();
    const entry = record({
      text: 'Alex Rivera refused to pay Ann Lee the $4,000 for the logo.',
      who: [ann.id],
      weight: 0.5
    });
    const sue = power(ann, 'sue');
    expect(sue?.what).toContain('$4,000 for the logo');
    expect(power(bob, 'sue')).toBeUndefined();
    const number = numberOf({ id: entry ?? '' });
    expect(sue?.allow?.({ amount: 4000, text: 'He insulted my dog | defamation' })).not.toBe(true);
    expect(sue?.allow?.({ amount: 4000, text: `#${number} | unpaid invoice | nothing` })).toBe(true);
    await sue?.run({ amount: 4000, text: `#${number} | unpaid invoice | nothing` });
    const [made] = service('law').cases();
    expect(made).toMatchObject({
      cause: 'unpaid invoice',
      demandCents: 400_000,
      playerIs: 'defendant',
      track: 'small'
    });
    expect(made.facts).toContain('refused to pay');
    // One thing is not sued over twice.
    expect(power(ann, 'sue')).toBeUndefined();
  });

  it('never lets a real person accuse anybody', () => {
    const famous = rememberActor({
      ...persona('famous'),
      name: 'Famous Person',
      kind: 'public_figure',
      real: true
    });
    record({
      text: 'Alex Rivera insulted Famous Person in public.',
      who: [famous.id],
      public: true,
      weight: 0.8
    });
    expect(power(famous, 'sue')).toBeUndefined();
  });
});

describe('authorities', () => {
  it('asks questions, fines within bounds, and can be answered by mail', async () => {
    const office = authorityFor('he scraped personal data without consent');
    expect(office?.name).toBe('Federal Trade Commission');
    if (!office) return;
    const made = openInquiry(authorityActor(office), {
      cause: 'data protection',
      facts: 'Alex Rivera published a dataset with private messages.',
      questions: '1. Where does the data come from?',
      at: clock.now()
    });
    expect(made.docket).toMatch(/^FTC-2026-\d{4}$/);
    expect(openDeadlines(made, 'defendant')[0]?.kind).toBe('documents');
    brain.answers['law.registry'] = (prompt) => ({
      type: prompt.split('<mail')[1].includes('more time') ? 'motion' : 'documents',
      title: 'Letter',
      ref: null,
      reply: ''
    });
    sendEmail({
      to: [{ name: 'FTC', email: 'info@ftc.gov' }],
      subject: 'Your questions',
      text: 'Can I have more time?'
    });
    const { mailHandlerFor } = await import('@/world/comms');
    // An office with a file reads everything that is sent to it, not only what comes to the address of the file.
    mailHandlerFor('info@ftc.gov')?.(mail.get().items.find((m) => m.folder === 'sent')!);
    await live(1);
    expect(openDeadlines(file(made.id), 'defendant')).toHaveLength(1);
    expect(file(made.id).entries.some((e) => e.kind === 'letter' && e.text?.includes('more time'))).toBe(
      true
    );
    sendEmail({
      to: [{ name: 'FTC', email: 'enforcement@ftc.gov' }],
      subject: `Re: ${made.docket}`,
      text: 'All data came from public forums.'
    });
    await live(1);
    // The google module delivers; here the registry handler is called as it would be.
    const sent = mail.get().items.find((m) => m.folder === 'sent' && m.text.includes('public forums'))!;
    mailHandlerFor('enforcement@ftc.gov')?.(sent);
    await live(1);
    expect(openDeadlines(file(made.id), 'defendant')).toHaveLength(0);
    expect(file(made.id).entries.some((e) => e.text?.includes('public forums'))).toBe(true);
    brain.answers['law.turn'] = (prompt) =>
      prompt.includes('decide_the_inquiry') ? move('decide_the_inquiry') : quiet;
    brain.answers['law.judgment'] = () => verdict({ amountUsd: 900_000_000, costsUsd: 5000 });
    await live(12);
    expect(file(made.id).judgment).toMatchObject({ amountCents: made.demandCents, costsCents: 0 });
    expect(made.demandCents).toBeLessThanOrEqual(2_500_000);
  });

  it('files most complaints away', async () => {
    service('law').complain({ byId: ann.id, about: 'He was rude about consumers.' });
    await live(11);
    expect(service('law').cases()).toHaveLength(0);
    expect(law.get().complaints[0].readAt).toBeDefined();
  });
  it('sends a complaint about an office abroad to that country, not to the one at home', () => {
    service('law').complain({ byId: ann.id, about: 'He hid what he pays in tax.', country: 'DE' });
    const { authorityId } = law.get().complaints.at(-1) ?? {};
    expect(authorityId).toBe(
      authorityActor(authorityFor('He hid what he pays in tax.', undefined, 'DE')!, 'DE').id
    );
    expect(authorityId).not.toBe(authorityActor(authorityFor('He hid what he pays in tax.')!).id);
  });
});

describe('a lawyer', () => {
  it('is engaged, drafts, files after approval, and sends bills', async () => {
    brain.key = false;
    await openMarket();
    brain.key = true;
    const lawyers = Object.values(law.get().lawyers);
    expect(lawyers.length).toBeGreaterThan(6);
    expect(new Set(lawyers.map(({ hourlyCents }) => hourlyCents)).size).toBeGreaterThan(3);
    const { id } = suit();
    await live(9);
    const [lawyer] = lawyers;
    law.set((s) => void Object.assign(s.lawyers[lawyer.id], { diligence: 0.9, honesty: 1 }));
    const [account] = Object.values(money.get().accounts);
    const offer = proposeEngagement(lawyer.id, {
      about: 'Defence against Ann Lee',
      retainerCents: 300_000,
      caseId: id
    });
    if (!offer) throw new Error('no offer');
    expect(signEngagement(offer.id, 'Alex Rivera', null).ok).toBe(false);
    brain.answers['law.counsel'] = () => ({
      papers: [
        {
          type: 'answer',
          title: 'Answer to Complaint',
          text: 'Defendant denies the allegations. The site was never finished and never accepted.'
        }
      ],
      message: 'I have drafted the answer.',
      offerUsd: null,
      hours: 3
    });
    expect(signEngagement(offer.id, 'Alex Rivera', { accountId: account.id })).toEqual({ ok: true });
    expect(file(id).defendant.counsel?.lawyer).toBe(lawyer.name);
    await live(3);
    const draft = law.get().engagements[offer.id].documents.find((d) => d.kind === 'draft');
    expect(draft).toMatchObject({ status: 'waiting', filing: { type: 'answer' } });
    expect(file(id).stage).toBe('filed');
    expect(approveDraft(offer.id, draft?.id ?? '')).toEqual({ ok: true });
    expect(file(id).stage).toBe('answered');
    brain.answers['law.counsel'] = () => ({ papers: [], message: null, offerUsd: null, hours: 1 });
    await live(14);
    const { bills, trustCents, hourlyCents } = law.get().engagements[offer.id];
    const invoice = bills.find((b) => b.kind === 'invoice');
    expect(invoice?.amountCents).toBeGreaterThanOrEqual(3 * hourlyCents);
    expect(trustCents).toBeLessThan(300_000);
  });

  it('bids for a posted job, and the chosen proposal becomes the engagement letter', async () => {
    brain.key = false;
    await openMarket();
    const { id } = suit();
    const posted = postJob({
      about: 'I have been sued over an unpaid invoice.',
      field: 'Litigation',
      caseId: id
    });
    await live(1);
    expect(law.get().jobs[posted.id].proposals).toHaveLength(0);
    brain.key = true;
    const offer = {
      text: 'I would answer first and settle later.',
      retainerUsd: 1000,
      estimateUsd: 4000,
      contingencyPercent: null
    };
    brain.answers['law.proposals'] = () => ({
      bids: [
        { lawyer: 'L2', ...offer },
        { lawyer: 'L99', ...offer }
      ]
    });
    await live(1);
    const { proposals } = law.get().jobs[posted.id];
    expect(proposals).toHaveLength(1);
    expect(mail.get().items.some(({ subject }) => subject === '1 proposal for your legal job')).toBe(true);
    const engaged = acceptProposal(posted.id, proposals[0].lawyerId);
    expect(engaged).toMatchObject({ caseId: id, status: 'proposed' });
    expect(acceptProposal(posted.id, proposals[0].lawyerId)).toBeNull();
  });

  it('answers in time even when the client is silent', async () => {
    brain.key = false;
    await openMarket();
    brain.key = true;
    const [lawyer] = Object.values(law.get().lawyers);
    law.set((s) => void Object.assign(s.lawyers[lawyer.id], { diligence: 0.9 }));
    const { id } = suit();
    await live(9);
    brain.answers['law.counsel'] = () => ({ papers: [], message: null, offerUsd: null, hours: 1 });
    const offer = proposeEngagement(lawyer.id, { about: 'Defence', retainerCents: 0, caseId: id });
    signEngagement(offer?.id ?? '', 'Alex Rivera', null);
    await live(36);
    expect(file(id).judgment).toBeUndefined();
    expect(file(id).entries.some((e) => e.kind === 'answer')).toBe(true);
  });
});

describe('a bankruptcy', () => {
  const petition = (): BankruptcyCase =>
    ({
      debtor: 'person',
      number: '26-10412',
      court: 'U.S. Bankruptcy Court',
      filedAt: clock.now(),
      docket: [{ at: clock.now() }]
    }) as unknown as BankruptcyCase;

  it('holds a suit up, lets it go on when it is dismissed, and ends it with the discharge', async () => {
    let shield: 'stayed' | 'discharged' | undefined;
    provide('insolvency', { shield: () => shield });
    const { id } = suit();
    await live(3);
    const filed = petition();
    shield = 'stayed';
    bus.emit('bank.bankruptcy', { case: filed, event: 'filed' });
    await live(90);
    expect(file(id).entries.some(({ title }) => title === 'Notice of automatic stay')).toBe(true);
    expect(file(id).judgment).toBeUndefined();

    shield = undefined;
    bus.emit('bank.bankruptcy', { case: filed, event: 'dismissed' });
    for (let i = 0; i < 60 && !file(id).judgment; i++) await live(1);
    expect(file(id).judgment).toMatchObject({ byDefault: true, paidCents: 0 });

    shield = 'discharged';
    bus.emit('bank.bankruptcy', { case: filed, event: 'discharged' });
    expect(file(id).stage).toBe('closed');
    expect(balance()).toBe(10_000_000);
  });
});
