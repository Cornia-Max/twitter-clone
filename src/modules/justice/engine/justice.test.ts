import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { cancelTask, pendingTasks, runDueTasks } from '@/kernel/scheduler';
import { provide, service } from '@/kernel/services';
import { heldBy } from '@/kernel/time';
import { startLaw } from '@/modules/law/engine';
import { hearingOutcomes } from '@/modules/law/engine/hearing';
import { settlePayment } from '@/modules/law/engine/judgment';
import { law } from '@/modules/law/engine/state';
import { mail, mailHandlerFor, sendEmail } from '@/world/comms';
import { accountsState } from '@/world/accounts';
import { player, playerName } from '@/world/player';
import { startJustice } from '.';
import { finalWarning } from './calls';
import { COUNSEL, COUNTER, STATION } from './custody';
import { justice } from './state';
import type { Ability } from '@/contracts/actors';
import type { Taken } from '@/contracts/justice';
import type { Direction, OutsideService, Place, SceneSoFar, Visit } from '@/contracts/outside';

const json = vi.hoisted(() => vi.fn());
vi.mock('@/brain', () => ({
  brain: { json },
  brainAvailable: () => true,
  BrainError: class extends Error {}
}));

const home: Place = {
  id: 'home',
  name: 'Home',
  kind: 'home',
  city: 'Kingston',
  region: 'Kingston',
  country: 'Jamaica',
  countryCode: 'JM',
  lat: 18,
  lon: -76.8,
  timezone: 'America/Jamaica'
};
const station: Place = { ...home, id: 'st', name: 'Half Way Tree Police Station', kind: 'government' };
const court: Place = { ...home, id: 'ct', name: 'Parish Court', kind: 'court' };

let place = home;
let visits: Visit[] = [];
let abilities = new Map<string, (visit: Visit) => Ability[]>();
let directions = new Map<string, (visit: Visit, so: SceneSoFar) => Direction | undefined>();
let stops: (() => void)[] = [];
const takeAlong = vi.fn();
let count = 0;

/** Set while a car takes the player somewhere. */
let travellingTo: Place | undefined;
async function until(at: number): Promise<void> {
  if (at > clock.now()) clock.advance(at - clock.now() + 1);
  for (let i = 0; i < 6; i++) {
    runDueTasks(clock.now());
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}
const add = (input: Omit<Visit, 'id' | 'status'>): Visit => {
  const visit: Visit = { ...input, id: `v${++count}`, status: 'open' };
  visits.push(visit);
  return visit;
};
const outside = {
  home: () => home,
  whereabouts: () => ({ place, since: 0, ...(travellingTo && { travellingTo }) }),
  visits: () => visits,
  arrive: add,
  arrange: add,
  takeAlong,
  cancel: (id: string) => {
    const visit = visits.find((one) => one.id === id);
    if (visit) visit.status = 'cancelled';
  },
  nearest: async () => court,
  find: async () => [station],
  outcomes: (kind: string, list: (visit: Visit) => Ability[]) => {
    abilities.set(kind, list);
    return () => undefined;
  },
  direct: (kind: string, say: (visit: Visit, so: SceneSoFar) => Direction | undefined) => {
    directions.set(kind, say);
    return () => undefined;
  },
  panel: () => () => undefined
} as unknown as OutsideService;

const taken: Taken = {
  ref: 'c1:u1',
  station,
  country: 'JM',
  reason: 'creating a public mischief',
  officers: [
    {
      actorId: 'off',
      name: 'Dane Brown',
      rank: 'Constable',
      badge: '4411',
      presents: 'masculine',
      age: 'middle'
    }
  ],
  forceId: 'org:jcf.gov.jm',
  force: 'Jamaica Constabulary Force',
  maxFineCents: 1_900_000,
  facts: ['Emergency call to 119: a pizza was late.']
};
const take = async (visit: Visit, id: string, args: { amount?: number; text?: string } = {}) => {
  const ability = abilities
    .get(visit.kind)?.(visit)
    .find((one) => one.id === id);
  if (!ability) throw new Error(`no ability ${id}`);
  const allowed = ability.allow?.(args) ?? true;
  return allowed === true ? ability.run(args) : `NO: ${allowed}`;
};
const last = (kind: string): Visit => visits.findLast((one) => one.kind === kind)!;

beforeEach(async () => {
  localStorage.clear();
  const { actors } = await import('@/world/actors');
  justice.set((s) => void Object.assign(s, { file: [], custody: null, wanted: null, car: null, team: null }));
  law.set((s) => void Object.assign(s, { cases: {}, engagements: {} }));
  for (const type of [
    'justice.fetch',
    'justice.knock',
    'justice.warning',
    'justice.lawyer',
    'justice.court',
    'justice.book',
    'justice.free',
    'law.step',
    'law.due'
  ] as const)
    for (const { key } of pendingTasks(type)) if (key) cancelTask(key);
  place = home;
  visits = [];
  abilities = new Map();
  directions = new Map();
  json.mockReset();
  accountsState.set(
    (s) =>
      void (s.accounts['google:a'] = {
        id: 'google:a',
        service: 'google',
        email: 'alex@gmail.com',
        createdAt: 1
      } as never)
  );
  takeAlong.mockReset();
  player.set(
    (s) =>
      void (s.me = {
        firstName: 'Alex',
        lastName: 'Rivera',
        email: 'alex@example.com',
        phone: '+18765550101',
        home,
        setupComplete: true
      } as never)
  );
  actors.set((s) => {
    for (const id of ['off', 'org:jcf.gov.jm'])
      s.byId[id] = {
        id,
        kind: id === 'off' ? 'persona' : 'org',
        name: id === 'off' ? 'Dane Brown' : 'Jamaica Constabulary Force',
        real: false,
        simulatable: true,
        handles: {},
        interests: [],
        voice: '',
        reach: 0,
        traits: {},
        relation: { sentiment: 0, familiarity: 0, notes: [] }
      } as never;
  });
  provide('outside', outside);
  stops = [...startLaw(), ...startJustice(() => null)];
});
afterEach(() => stops.forEach((stop) => stop()));

const book = (): Visit => {
  service('justice').book(taken);
  place = station;
  return last(STATION);
};

describe('senseless emergency calls', () => {
  const call = (n: number) =>
    service('justice').misuse({ ref: `JM-${n}`, count: n, what: 'the pizza is late', dialled: '119' });

  it('are written down, answered with letters, and the fourth brings a car with a siren', async () => {
    expect([call(1), call(2), call(3)]).toEqual([null, null, null]);
    for (const task of pendingTasks('justice.warning')) await until(task.at);
    const fourth = call(4);
    expect(fourth?.priority).toBe('immediate');
    expect(fourth?.why).toMatch(/Call number 4/);
    expect(fourth?.why).toMatch(/wants the caller brought in/);
    expect(mail.get().items.filter(({ subject }) => /warning: misuse of 119/i.test(subject))).toHaveLength(2);
  });
});

describe('from the arrest to the decision', () => {
  it('reads the rights of the country, holds the player and lets a free lawyer come', async () => {
    const visit = book();
    expect(visit.arrival?.says).toMatch(/not obliged to say anything/);
    expect(service('justice').held()?.why).toMatch(/under arrest/);
    expect(directions.get(STATION)?.(visit, { turns: 0, said: 0 })?.stay).toBeTruthy();
    expect(await take(visit, 'call_duty_lawyer')).toMatch(/on the way/);
    const [job] = pendingTasks('justice.lawyer');
    await until(job.at);
    expect(last(COUNSEL)?.withIds).toHaveLength(1);
    expect(service('law').defence?.()?.how).toMatch(/free legal aid/);
  });

  it('charges, sets a day in court with the papers of the police, and the lawyer goes along', async () => {
    const visit = book();
    await take(visit, 'call_duty_lawyer');
    await take(visit, 'take_statement', { text: 'I was hungry and did not think.' });
    // Nothing is decided over the head of a lawyer who is on the way, or who has just sat down.
    const free = { amount: 0, text: 'Creating a public mischief' };
    expect(await take(visit, 'charge_and_bail', free)).toMatch(/^NO: a lawyer is on the way/);
    await until(pendingTasks('justice.lawyer')[0].at);
    directions.get(STATION)?.(visit, { turns: 4, said: 4 });
    expect(await take(visit, 'charge_and_bail', free)).toMatch(/^NO: the lawyer has just come in/);
    directions.get(STATION)?.(visit, { turns: 6, said: 5 });
    expect(
      await take(visit, 'charge_and_bail', {
        amount: 100,
        text: 'Creating a public mischief | report on Mondays'
      })
    ).toMatch(/let go until the hearing/);
    expect(service('justice').held()).toBeNull();
    const [file] = service('law').cases();
    expect(file).toMatchObject({ kind: 'criminal', title: 'The King v. Alex Rivera', stage: 'hearing' });
    expect(file.docket).toMatch(/^Information No\./);
    expect(file.defendant.counsel?.lawyer).toBeTruthy();
    expect(file.entries.map(({ title }) => title)).toEqual(
      expect.arrayContaining(['Information', 'Statement of the accused', 'Report of Constable Dane Brown'])
    );
    expect(file.hearingAt).toBeGreaterThan(clock.now() + DAY);
  });

  it('lets the judge decide only after somebody was heard, and the sentence is real', async () => {
    const visit = book();
    await take(visit, 'charge_and_bail', { amount: 0, text: 'Creating a public mischief' });
    const [file] = service('law').cases();
    await until(clock.now() + 1);
    await vi.waitFor(() => expect(last('law.hearing')).toBeTruthy());
    const day = last('law.hearing');
    expect(day.withIds).toEqual(
      expect.arrayContaining(['off', file.judge!.actorId, file.plaintiff.counsel!.actorId])
    );
    const say = directions.get('law.hearing')!;
    expect(say(day, { turns: 0, said: 0 })?.text).toMatch(/assign_duty_counsel/);
    const reasons =
      'Four calls in one day are proven by the log of the control room, and the accused did not deny them.';
    // Not on offer yet, so that nobody hears a sentence that does not count.
    await expect(take(day, 'decide_fine', { amount: 300, text: reasons })).rejects.toThrow(/no ability/);
    // Whoever has pleaded guilty is not questioned for ten rounds; "not guilty" is another matter.
    const heard = (words: string): string =>
      say(day, { turns: 5, said: 3, words: [`${playerName()}: ${words}`] })?.text ?? '';
    expect(heard('Guilty, Your Honor.')).toMatch(/the sentence NOW/);
    expect(heard('I am not guilty.')).not.toMatch(/the sentence NOW/);
    say(day, { turns: 6, said: 4 });
    expect(say(day, { turns: 6, said: 4 })?.stay).toBeTruthy();
    expect(await take(day, 'decide_fine', { amount: 9_000_000, text: reasons })).toMatch(/^NO: between/);
    expect(await take(day, 'decide_fine', { amount: 300, text: reasons })).toMatch(/fine of \$300/);
    const after = service('law').cases()[0];
    expect(after.judgment).toMatchObject({ amountCents: 30_000, winner: 'plaintiff' });
    expect(after.deadlines.map(({ kind }) => kind)).toEqual(expect.arrayContaining(['payment', 'appeal']));
    expect(hearingOutcomes(day)).toEqual([]);
    expect(service('justice').file('police')[0]).toMatchObject({ kind: 'court' });
    // Paying a fine is no confession: the way to the higher court stays open until its day has passed.
    settlePayment(after.id, 30_000, 'Card');
    const paid = service('law').cases()[0];
    expect(paid.stage).toBe('judgment');
    expect(paid.deadlines.some(({ kind, metAt }) => kind === 'appeal' && !metAt)).toBe(true);
  });

  it('decides without the player when the interview just ended', async () => {
    const visit = book();
    json.mockResolvedValue({
      decision: 'hold',
      offence: 'Creating a public mischief',
      bailUsd: 0,
      reason: 'He would not stop.'
    });
    bus.emit('visit.ended', { visit: { ...visit, status: 'done' }, summary: 'It ended in silence.' });
    await until(clock.now() + MINUTE);
    expect(justice.get().custody).toMatchObject({ where: 'cell', outcome: 'held' });
    expect(pendingTasks('justice.court')).toHaveLength(1);
  });

  it('looks for somebody who does not come to court', async () => {
    service('justice').want({ why: 'did not come to court' });
    expect(service('justice').held()).toBeNull();
    const [job] = pendingTasks('justice.fetch');
    expect(job.at).toBeLessThan(clock.now() + 15 * HOUR);
    await until(job.at);
    const [knock] = pendingTasks('justice.knock');
    await until(knock.at);
    const visit = last('justice.warrant');
    await take(visit, 'arrest_player', { text: 'the warrant' });
    expect(takeAlong).toHaveBeenCalledWith(expect.objectContaining({ id: 'st' }), 'Police car');
  });
});

describe('nothing hangs in the air', () => {
  const charged = async (amount = 0, terms = ''): Promise<void> => {
    const visit = book();
    await take(visit, 'charge_and_bail', { amount, text: `Creating a public mischief${terms}` });
    await until(clock.now() + 1);
    await vi.waitFor(() => expect(last('law.hearing')).toBeTruthy());
  };
  const theCase = () => service('law').cases()[0];
  const end = (visit: Visit, status: Visit['status'], summary = ''): void => {
    visit.status = status;
    bus.emit('visit.ended', { visit: { ...visit }, summary });
  };

  it('decides for good the second time, and nobody rings in court or in a cell', async () => {
    const visit = book();
    await take(visit, 'charge_and_hold', { amount: 0, text: 'Creating a public mischief' });
    expect(service('justice').phoneAway?.()).toBe(true);
    const id = service('law').cases()[0].id;
    await until(clock.now() + 1);
    await vi.waitFor(() => expect(last('law.hearing')).toBeTruthy());
    directions.get('law.hearing')?.(last('law.hearing'), { turns: 3, said: 2 });
    expect(await take(last('law.hearing'), 'adjourn', { amount: 14, text: 'A witness is missing.' })).toMatch(
      /adjourned/
    );
    law.set((s) => {
      const first = s.cases[id].entries.at(-1)!;
      s.cases[id].entries.push({ ...first, id: 'held', kind: 'minutes', title: 'Criminal hearing held' });
    });
    await until(clock.now() + MINUTE);
    await vi.waitFor(() =>
      expect(visits.filter(({ kind }) => kind === 'law.hearing').length).toBeGreaterThan(1)
    );
    const again = last('law.hearing');
    expect(directions.get('law.hearing')?.(again, { turns: 0, said: 0 })?.now).toMatch(/ends today/);
    expect(await take(again, 'adjourn', { amount: 14, text: 'A report is missing.' })).toMatch(/^NO: it was/);
  });

  it('gives a new day to somebody who was locked up when the case was called', async () => {
    const visit = book();
    await take(visit, 'charge_and_hold', {
      text: 'Creating a public mischief | nobody knows where they live'
    });
    await until(clock.now() + 1);
    await vi.waitFor(() => expect(last('law.hearing')).toBeTruthy());
    expect(service('justice').held()?.inside?.label).toMatch(/cell/);
    end(last('law.hearing'), 'missed');
    expect(service('justice').wanted?.()).toBeNull();
    expect(theCase().hearingAt).toBeGreaterThan(clock.now());
    expect(theCase().entries.some(({ title }) => title.startsWith('No appearance'))).toBe(false);
  });

  it('collects the bail of somebody who stays away, and lifts the warrant with a new date', async () => {
    await charged(100);
    end(last('law.hearing'), 'missed');
    expect(theCase().entries.find(({ title }) => title.startsWith('No appearance'))?.text).toMatch(
      /bail of \$100 is forfeited/
    );
    expect(theCase().bailCents).toBe(0);
    expect(service('justice').wanted?.()).toMatch(/did not come to court/);
    expect(service('law').adjourn?.(theCase().id, clock.now() + 5 * DAY, 'New date.')).toBeGreaterThan(
      clock.now()
    );
    expect(service('justice').wanted?.()).toBeNull();
    expect(pendingTasks('justice.fetch')).toHaveLength(0);
  });

  it('arrests somebody who gives themself up at the counter', async () => {
    service('justice').want({ why: 'did not come to court' });
    place = station;
    expect(service('justice').counter?.(home)).toBeNull();
    const visit = add(service('justice').counter!(station)!);
    expect(visit.kind).toBe(COUNTER);
    await take(visit, 'arrest_player', { text: 'came by themselves' });
    await until(clock.now() + 5 * MINUTE);
    expect(service('justice').wanted?.()).toBeNull();
    expect(service('justice').held()?.why).toMatch(/under arrest/);
  });

  it('never stops looking, and never rings in the middle of the night', async () => {
    service('justice').want({ why: 'did not come to court' });
    place = { ...home, id: 'far', name: 'A beach', kind: 'other' };
    for (let i = 0; i < 28; i++) {
      const job = pendingTasks('justice.fetch')[0] ?? pendingTasks('justice.knock')[0];
      expect(job).toBeTruthy();
      const hour = Number(
        new Date(job.at).toLocaleString('en-GB', { hour: '2-digit', timeZone: home.timezone }).slice(0, 2)
      );
      expect(hour).toBeGreaterThanOrEqual(6);
      expect(hour).toBeLessThan(21);
      await until(job.at);
      if (last('justice.warrant')?.status === 'open') end(last('justice.warrant'), 'missed');
    }
    expect(service('justice').wanted?.()).toBeTruthy();
  });

  it('counts a final warning only for the calls after it', async () => {
    const call = (n: number) =>
      service('justice').misuse({ ref: `F-${n}`, count: n, what: 'nothing', dialled: '119' });
    [1, 2, 3].forEach(call);
    for (const task of pendingTasks('justice.warning')) await until(task.at);
    expect(finalWarning()).toBe(false);
    await until(clock.now() + HOUR);
    call(4);
    expect(finalWarning()).toBe(true);
  });

  it('makes community service something to go to, and brings back whoever stays away', async () => {
    await charged();
    const day = last('law.hearing');
    directions.get('law.hearing')!(day, { turns: 8, said: 5 });
    await take(day, 'decide_community_service', {
      amount: 40,
      text: 'The calls were made and nobody was in danger. The accused can give something back.'
    });
    const next = async (): Promise<Visit> => {
      const [step] = pendingTasks('law.step').filter(({ payload }) => payload.step === 'duty');
      await until(step.at);
      return last('law.duty');
    };
    const first = await next();
    expect(first.title).toBe('Community service, 10 of 40 hours');
    end(first, 'done', 'The player swept the path.');
    expect(theCase().duty).toMatchObject({ done: 10, missed: 0 });
    expect(theCase().entries.at(-1)?.text).toBe('Alex Rivera swept the path.');
    end(await next(), 'missed');
    expect(theCase().entries.at(-1)?.title).toMatch(/warning/);
    const { id } = theCase();
    end(await next(), 'missed');
    expect(
      service('law')
        .cases()
        .find((one) => one.id === id)?.duty
    ).toMatchObject({ over: 'broken' });
    const again = service('law')
      .cases()
      .find(({ cause }) => /community service/.test(cause));
    expect(again).toMatchObject({ kind: 'criminal', stage: 'hearing' });
    expect(again?.hearingAt).toBeGreaterThan(clock.now());
  });

  it('takes an appeal that was posted in time, however slowly the clerk reads', async () => {
    await charged();
    const day = last('law.hearing');
    directions.get('law.hearing')!(day, { turns: 8, said: 5 });
    await take(day, 'decide_prison', { amount: 60, text: 'He says he will do it again tonight.' });
    const { registry } = law.get().courts[theCase().courtId];
    expect(mail.get().items.find(({ subject }) => /Judgment/.test(subject))).toMatchObject({
      category: 'primary',
      text: expect.stringContaining('by mail to this address')
    });
    let answer = (_: unknown): void => undefined;
    json.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    sendEmail({ to: [{ name: 'Registry', email: registry }], subject: 'My case', text: 'I appeal.' });
    mailHandlerFor(registry)!(mail.get().items.find((one) => one.folder === 'sent')!);
    await until(pendingTasks('law.registry')[0].at);
    // The player skips two months of prison while the clerk still thinks.
    for (let i = 0; i < 40; i++) await until(clock.now() + DAY);
    expect(theCase().stage).not.toBe('closed');
    answer({ type: 'appeal', title: 'Notice of Appeal', ref: null, reply: 'It is entered.' });
    await until(clock.now() + MINUTE);
    expect(theCase().stage).toBe('appeal');
    expect(theCase().deadlines.find(({ kind }) => kind === 'appeal')?.metAt).toBeDefined();
  });
  it('opens the cell when a higher court quashes the conviction', async () => {
    await charged();
    const day = last('law.hearing');
    directions.get('law.hearing')!(day, { turns: 8, said: 5 });
    await take(day, 'decide_prison', {
      amount: 40,
      text: 'It was the ninth time in one year, and nothing milder has made any difference so far.'
    });
    expect(service('justice').held()?.why).toMatch(/until/);
    // The drive to the prison can be skipped by itself: the sentence does not stand in its way.
    travellingTo = station;
    expect(heldBy()).toBeNull();
    travellingTo = undefined;
    expect(heldBy()?.offer).toMatch(/get out/);
    const { submit } = await import('@/modules/law/engine/filing');
    const sent = submit(theCase().id, 'defendant', {
      type: 'appeal',
      title: 'Notice of Appeal',
      text: 'The log does not show who made the calls.'
    });
    expect(sent.ok).toBe(true);
    json.mockResolvedValue({
      weighing: '',
      result: 'quashed',
      sentence: 'fine',
      amount: 0,
      reasons: 'Nothing in the record shows who held the phone. A conviction cannot rest on that.'
    });
    const step = pendingTasks('law.step').find(({ payload }) => payload.step === 'appeal')!;
    expect(step.at).toBeLessThan(clock.now() + 9 * DAY);
    await until(step.at);
    await until(clock.now() + 2 * MINUTE);
    expect(theCase().judgment).toMatchObject({ winner: 'defendant', sentence: 'Conviction quashed' });
    expect(service('justice').held()).toBeNull();
  });
});
