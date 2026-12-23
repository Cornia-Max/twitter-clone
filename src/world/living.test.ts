import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { pendingTasks, runDueTasks } from '@/kernel/scheduler';
import { actors, converse, getActor, noteAbout, rememberActor } from './actors';
import { deedsState, enact, isAboutPlayer, perform, startDeeds, whoIsCalled } from './deeds';
import { headlines, publishHeadline } from './headlines';
import { closeChapter, disclose, journal, readJournal, recall, record, secretsOf } from './journal';
import { findOrg, orgActor, orgOf, ORGS } from './orgs';
import { persona } from './personas';
import { player } from './player';
import { grantPowers, powersOf } from './powers';
import {
  changesOn,
  ownerOf,
  pageAt,
  placeOf,
  publishPage,
  saveSiteChange,
  siteOf,
  sites,
  undoSiteChange
} from './sites';
import type { Actor } from '@/contracts/actors';
import type { Player } from '@/contracts/identity';

const json = vi.hoisted(() => vi.fn());
vi.mock('@/brain', () => ({
  brain: { json },
  brainAvailable: () => true,
  BrainError: class extends Error {}
}));

const answer = (actions: { id: string; amount: number | null; text: string | null }[]) => ({
  decision: 'ignore',
  delayMinutes: 30,
  messages: [],
  reaction: null,
  memory: null,
  sentimentDelta: -4,
  conduct: 'fine',
  actions
});
const settle = async () => {
  runDueTasks(clock.now());
  await vi.waitFor(() =>
    expect(pendingTasks('actor.act').filter(({ at }) => at <= clock.now())).toHaveLength(0)
  );
  await new Promise((resolve) => setTimeout(resolve, 0));
};

let ann: Actor;
let stops: (() => void)[] = [];
beforeEach(() => {
  json.mockReset();
  actors.reset();
  journal.reset();
  headlines.reset();
  sites.reset();
  deedsState.reset();
  ann = rememberActor(persona('ann'));
  stops = startDeeds();
});
afterEach(() => stops.forEach((stop) => stop()));

const ask = () =>
  converse({
    actorId: ann.id,
    channel: 'email',
    transcript: [{ from: 'player', text: 'you owe me', at: clock.now() }]
  });

describe('powers', () => {
  it('lets someone act instead of answering, after their delay, and remembers it', async () => {
    const report = vi.fn(() => `${ann.name} reported the player's post.`);
    stops.push(
      grantPowers('test', (actor) =>
        actor.id === ann.id ? [{ id: 'report', what: 'report', run: report }] : []
      )
    );
    json.mockResolvedValue(answer([{ id: 'report', amount: null, text: 'spam' }]));

    const result = await ask();
    expect(result.decision).toBe('ignore');
    expect(result.actions).toEqual([]); // nothing left for the caller to do
    expect(report).not.toHaveBeenCalled();

    clock.advance(31 * 60_000);
    await settle();
    expect(report).toHaveBeenCalledWith({ text: 'spam' }, { at: expect.any(Number) as number });
    expect(recall({ actorId: ann.id }).join()).toContain("reported the player's post");
    expect(recall().join()).not.toContain('reported'); // not public
  });

  it('keeps the caller’s abilities apart from what people can do anyway', async () => {
    json.mockResolvedValue(answer([{ id: 'refund', amount: 5, text: null }]));
    const { actions } = await converse({
      actorId: ann.id,
      channel: 'email',
      transcript: [],
      abilities: [{ id: 'refund', what: 'refund', run: () => 'done' }]
    });
    expect(actions).toEqual([{ abilityId: 'refund', args: { amount: 5 } }]);
    expect(pendingTasks('actor.act')).toHaveLength(0);
  });

  it('offers a power only where it makes sense', () => {
    stops.push(
      grantPowers('test', () => [
        { id: 'whisper', what: '', when: 'talk', run: () => '' },
        { id: 'plot', what: '', when: 'alone', run: () => '' }
      ])
    );
    const ids = (when: 'talk' | 'alone') => powersOf(ann, when).map(({ id }) => id);
    expect(ids('talk')).toContain('whisper');
    expect(ids('talk')).not.toContain('plot');
    expect(ids('alone')).toContain('plot');
    expect(ids('alone')).toContain('own_idea');
  });

  it('does not let anybody claim on paper what they can really do at a computer', () => {
    const idea = () => powersOf(ann, 'alone').find(({ id }) => id === 'own_idea')?.what;
    expect(idea()).not.toContain('own_project');
    stops.push(
      grantPowers('test', () => [{ id: 'own_project', what: '', when: 'alone', run: () => '' }]),
      grantPowers('paper', () => [{ id: 'hf_like', what: '', byHand: true, run: () => '' }])
    );
    expect(idea()).toContain('own_project');
    expect(powersOf(ann, 'alone').map(({ id }) => id)).not.toContain('hf_like');
  });

  it('never lets one module crowd out the others, nor anybody their own ideas', () => {
    const many = (prefix: string) => () =>
      Array.from({ length: 30 }, (_, rank) => ({ id: `${prefix}${rank}`, what: '', run: () => '' }));
    stops.push(grantPowers('loud', many('loud')), grantPowers('quiet', many('quiet')));
    const ids = powersOf(ann, 'alone').map(({ id }) => id);
    expect(ids).toHaveLength(16);
    expect(ids).toEqual(expect.arrayContaining(['loud0', 'quiet0', 'own_idea']));
    expect(powersOf(ann).length).toBeGreaterThan(60);
  });
});

describe('the list of powers', () => {
  it('never loses a part of reality or the own idea when it gets long', () => {
    const many = (prefix: string, count: number) => () =>
      Array.from({ length: count }, (_, i) => ({ id: `${prefix}${i}`, what: '', run: () => '' }));
    stops.push(grantPowers('loud', many('loud', 40)), grantPowers('quiet', many('quiet', 2)));
    const ids = powersOf(ann, 'alone').map(({ id }) => id);
    expect(ids).toHaveLength(16);
    expect(ids).toEqual(expect.arrayContaining(['loud0', 'quiet0', 'quiet1', 'own_idea']));
  });

  it('leaves out what another power stands in for, also when it is always offered', () => {
    const one = (id: string, rulesOut?: string[]) => () => [{ id, what: '', run: () => '', rulesOut }];
    stops.push(
      grantPowers('money', one('invoice'), { always: true }),
      grantPowers('talks', one('sign', ['invoice']))
    );
    const ids = powersOf(ann, 'talk').map(({ id }) => id);
    expect(ids).toContain('sign');
    expect(ids).not.toContain('invoice');
  });

  it('refuses what is not allowed any more, and makes visible deeds public', async () => {
    stops.push(
      grantPowers('test', () => [
        { id: 'wave', what: '', public: true, run: () => 'Ann waved.' },
        { id: 'fly', what: '', allow: () => 'no wings', run: () => 'Ann flew.' }
      ])
    );
    expect(await perform(ann.id, 'fly')).toEqual({ refused: 'no wings' });
    expect(await perform(ann.id, 'wave')).toMatchObject({ done: 'Ann waved.', public: true });
    expect(recall().join()).toContain('Ann waved.');
  });
});

describe('knowing', () => {
  it('does not know in the middle of an absence what happened at its end', () => {
    const now = clock.now();
    record({ text: 'The mill burned down.', public: true, weight: 0.9, at: now - 20 * DAY });
    record({ text: 'The mill was built up again.', public: true, weight: 0.9, at: now - DAY });
    const then = recall({ at: now - 10 * DAY }).join();
    expect(then).toContain('burned down');
    expect(then).not.toContain('built up again');
    expect(recall().join()).toContain('built up again');
  });

  it('finds a house by the name of one of its parts, and no bank behind a first name', () => {
    expect(whoIsCalled('OpenAI press office')?.name).toBe('OpenAI');
    expect(whoIsCalled('Chase Miller')).toBeUndefined();
    expect(whoIsCalled('the bus company')).toBeUndefined();
  });
});

describe('own ideas', () => {
  const ruling = (patch: object = {}) => ({
    possible: true,
    outcome: 'Ann opened a noodle bar next to the player’s office.',
    effects: [{ id: 'sing', amount: null, text: 'loudly' }],
    public: true,
    importance: 0.3,
    touches: [],
    headline: 'Noodle bar opens',
    kind: 'other',
    later: [{ hours: 48, what: 'Ann raises the prices of the noodle bar', unless: 'she runs out of money' }],
    towardsPlayer: -5,
    ...patch
  });

  it('turns any deed into facts, effects, news and things that follow', async () => {
    const sing = vi.fn(() => 'Ann sang.');
    stops.push(grantPowers('test', () => [{ id: 'sing', what: 'sing', run: sing }]));
    json.mockResolvedValue(ruling());

    await enact(ann.id, 'open a noodle bar next door');
    expect(sing).toHaveBeenCalledWith({ text: 'loudly' }, { at: expect.any(Number) });
    expect(recall().join()).toContain('noodle bar');
    expect(headlines.get().items[0]).toMatchObject({ importance: 0.3, actorId: ann.id });
    expect(getActor(ann.id)?.relation.sentiment).toBe(-5);

    const [later] = pendingTasks('deeds.later');
    expect(later.at - clock.now()).toBeGreaterThan(47 * HOUR);
    clock.advance(2 * DAY + HOUR);
    runDueTasks(clock.now());
    await vi.waitFor(() => expect(json).toHaveBeenCalledTimes(2));
    expect(json.mock.calls[1][0].prompt).toContain('raises the prices');
    expect(json.mock.calls[1][0].prompt).toContain('runs out of money');
  });

  it('makes no second headline of what the papers have already', async () => {
    publishHeadline({
      title: 'Acme names Bo Lind as its new Chief Executive Officer',
      facts: '',
      kind: 'hire',
      about: 'player',
      actorId: ann.id,
      importance: 0.9,
      tags: []
    });
    const headline = (title: string) =>
      json.mockResolvedValue(ruling({ headline: title, effects: [], later: [] }));

    headline('Acme names Bo Lind its new chief executive');
    await enact(ann.id, 'publish the notice that Bo Lind is the new chief executive');
    expect(headlines.get().items).toHaveLength(1);
    expect(recall().join()).toContain('noodle bar');

    headline('Acme opens an office in Lisbon');
    await enact(ann.id, 'open an office in Lisbon');
    clock.advance(2 * DAY);
    headline('Acme names Bo Lind its new chief executive');
    await enact(ann.id, 'name the chief executive once more');
    expect(headlines.get().items).toHaveLength(3);
  });

  it('uses some powers only on an order of the player, and then also twice', async () => {
    const sing = vi.fn(() => 'Ann sang.');
    stops.push(grantPowers('test', () => [{ id: 'sing', what: 'sing', when: 'ordered', run: sing }]));
    json.mockResolvedValue(ruling());
    await enact(ann.id, 'sing at the opening');
    expect(json.mock.calls[0][0].prompt).not.toContain('sing: sing');
    expect(sing).not.toHaveBeenCalled();
    await enact(ann.id, 'sing at the opening', { ordered: true });
    expect(json.mock.calls[1][0].prompt).toContain('sing: sing');
    await enact(ann.id, 'sing at the opening', { ordered: true });
    expect(sing).toHaveBeenCalledTimes(2);
  });

  it('does not rule on the same deed twice, and keeps the pipeline finite', async () => {
    json.mockResolvedValue(ruling());
    await enact(ann.id, 'open a noodle bar next door to the office');
    expect(await enact(ann.id, 'open the noodle bar next door to the office')).toBeNull();
    expect(json).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 12; i++)
      await enact(ann.id, `unique${i} plan${i} number${i} with${i} other${i} words${i}`, { lane: 'ambient' });
    expect(json).toHaveBeenCalledTimes(6); // five a day per person when nobody is waiting
  });

  it('lets whoever is concerned know, and nobody else', async () => {
    const bob = rememberActor({ ...persona('bob'), name: 'Bob Stone' });
    json.mockResolvedValue(
      ruling({
        outcome: 'Ann told Bob Stone she is moving out.',
        public: false,
        touches: ['Bob Stone'],
        effects: []
      })
    );
    await enact(ann.id, 'tell the flatmate she is moving out');
    expect(recall({ actorId: bob.id }).join()).toContain('moving out');
    expect(recall({ actorId: 'somebody else' }).join()).not.toContain('moving out');
  });

  it('backdates what happened during an absence', async () => {
    json.mockResolvedValue(ruling({ later: [] }));
    const at = clock.now() - 5 * HOUR;
    await enact(ann.id, 'open a noodle bar', { at });
    expect(journal.get().entries[0].at).toBe(at);
    expect(headlines.get().items[0].at).toBe(at);
  });

  it('lets impossible things fail without effects', async () => {
    const sing = vi.fn(() => '');
    stops.push(grantPowers('test', () => [{ id: 'sing', what: 'sing', run: sing }]));
    json.mockResolvedValue(
      ruling({ possible: false, outcome: 'Ann was turned away at the airport.', public: false })
    );
    const waiting = pendingTasks('deeds.later').length;
    expect(await enact(ann.id, 'fly to the moon')).toMatchObject({
      happened: false,
      text: 'Ann was turned away at the airport.'
    });
    expect(sing).not.toHaveBeenCalled();
    expect(pendingTasks('deeds.later')).toHaveLength(waiting);
  });

  it('remembers a failed attempt, but not that something is on no record', async () => {
    const about = (): string => recall({ actorId: ann.id }).join();
    json.mockResolvedValue(ruling({ possible: false, outcome: 'Ann was turned away at the airport.' }));
    await enact(ann.id, 'fly to the moon');
    expect(about()).toContain('turned away');
    json.mockResolvedValue(ruling({ possible: false, outcome: 'No. No appointment of Ann is on record.' }));
    expect(await enact(ann.id, 'sign as the new chair')).toMatchObject({ happened: false });
    expect(about()).not.toContain('on record');
  });

  it('never acts for real private people', async () => {
    const private_ = rememberActor({ ...persona('real'), id: 'real', real: true, simulatable: false });
    expect(await enact(private_.id, 'anything at all')).toBeNull();
    expect(json).not.toHaveBeenCalled();
  });
});

describe('memory', () => {
  it('knows who can know what, and finds old things when they matter', () => {
    record({ text: 'Alex promised DeepSeek 40 H100s.', who: ['a'], weight: 0.6 });
    record({ text: 'Alex won a hackathon.', public: true });
    clock.advance(200 * DAY);
    for (let i = 0; i < 30; i++) record({ text: `Alex posted number ${i}.`, public: true, weight: 0.05 });
    expect(recall({ actorId: 'a', about: 'where are the H100s you promised?', limit: 3 }).join()).toContain(
      '40 H100s'
    );
    expect(recall({ actorId: 'b', about: 'H100s promised' }).join()).not.toContain('40 H100s');
    expect(recall({ about: 'hackathon', limit: 3 }).join()).toContain('hackathon');
  });

  it('writes an event down once, however many tell of it', () => {
    record({ text: 'Alex signed.', who: ['a'], key: 'k', weight: 0.2 });
    record({ text: 'Alex signed the contract.', who: ['b'], key: 'k', weight: 0.5 });
    record({ text: 'Alex signed.', public: true });
    const { entries } = journal.get();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ text: 'Alex signed.', who: ['a', 'b'], public: true, weight: 0.5 });
  });

  it('keeps secrets until they are given away', () => {
    const id = record({ text: 'The bridge is broken.', who: ['a'], weight: 0.5 });
    expect(secretsOf('a').map(({ text }) => text)).toEqual(['The bridge is broken.']);
    expect(secretsOf('b')).toEqual([]);
    disclose(id!);
    expect(secretsOf('a')).toEqual([]);
    expect(recall().join()).toContain('bridge');
  });

  it('shows the player what they lived through or could read, not what others do in secret', () => {
    record({ text: 'You bought a car.', mine: true });
    record({ text: 'Ann plans to sue.', who: ['a'], weight: 0.6 });
    record({ text: 'A lab opened an office.', public: true });
    const texts = readJournal().entries.map(({ text }) => text);
    expect(texts).toEqual(['A lab opened an office.', 'You bought a car.']);
    expect(readJournal({ about: 'car bought' }).entries).toHaveLength(1);
    expect(readJournal({ everything: true }).entries).toHaveLength(3);
  });

  it('remembers condensed months: everyone only their own part and what was open', () => {
    const at = clock.now() - 90 * DAY;
    record({ text: 'You had lunch.', mine: true, at, weight: 0.1 });
    record({ text: 'You founded Zeta.', mine: true, at, weight: 0.8 });
    record({ text: 'Ann plots against Zeta.', who: ['a'], at, weight: 0.3 });
    closeChapter({
      from: at - DAY,
      to: at + DAY,
      text: 'Founded Zeta, promised Ann a truck.',
      open: 'Zeta was founded.',
      parts: [{ actorId: 'a', text: 'Was promised a truck by the founder of Zeta.' }]
    });
    expect(journal.get().entries.map(({ text }) => text)).toEqual([
      'You founded Zeta.',
      'Ann plots against Zeta.'
    ]);
    expect(recall({ actorId: 'a', about: 'truck promised' }).join()).toContain('Was promised a truck');
    const outsider = recall({ actorId: 'b', about: 'truck promised Zeta founded' }).join();
    expect(outsider).toContain('Zeta was founded');
    expect(outsider).not.toContain('truck');
    expect(recall({ everything: true, about: 'truck' }).join()).toContain('promised Ann a truck');
  });

  it.each([
    ['Pacific/Pago_Pago', 'December 2026', 'Dec 31'],
    ['Pacific/Kiritimati', 'January 2027', 'Jan 2']
  ])('dates everything by the calendar at home: %s', (timezone, month, day) => {
    stops.push(() => {
      player.reset();
      vi.useRealTimers();
      clock.resetOffset();
    });
    vi.useFakeTimers({ now: Date.UTC(2027, 1, 1), toFake: ['Date'] });
    clock.resetOffset();
    player.set((s) => void (s.me = { firstName: 'Alex', lastName: 'Rivera', home: { timezone } } as Player));
    const at = Date.UTC(2027, 0, 1, 10, 30);
    closeChapter({ from: at - 20 * DAY, to: at + 20 * DAY, text: 'Alex moved into the lighthouse.' });
    record({ text: 'Alex painted the lighthouse.', at });
    expect(recall({ everything: true, about: 'lighthouse' })).toEqual([
      `- ${month}: Alex moved into the lighthouse.`,
      `- ${day}: Alex painted the lighthouse.`
    ]);
  });

  it.each([
    ['Alex Rivera bought the lighthouse.', true],
    ['Ann painted the lighthouse. Alex Rivera paid for it.', true],
    ['The report does not mention Ann. Alex Rivera wrote it.', true],
    ['Nothing about Alex Rivera is included.', false],
    ['The report does not mention Alex Rivera.', false],
    ['Ann painted the lighthouse.', false]
  ])('tells what is about the player from what only says it is not: %s', (text, about) => {
    stops.push(() => player.reset());
    player.set((s) => void (s.me = { firstName: 'Alex', lastName: 'Rivera' } as Player));
    expect(isAboutPlayer(text)).toBe(about);
  });

  it('moves what no longer fits in the head to the journal', () => {
    for (let i = 0; i < 20; i++) noteAbout(ann.id, `note ${i}`);
    expect(getActor(ann.id)?.relation.notes).toHaveLength(15);
    expect(journal.get().entries.map(({ text }) => text)).toContain(`${ann.name}: note 0`);
  });

  it('puts things found out later where they belong', () => {
    record({ text: 'second' });
    record({ text: 'first', at: clock.now() - HOUR });
    expect(journal.get().entries.map(({ text }) => text)).toEqual(['first', 'second']);
  });
});

describe('organisations', () => {
  it('has one mind per organisation, whoever met it first', () => {
    const deepseek = findOrg('@deepseek_ai');
    expect(deepseek).toBe(findOrg('https://chat.deepseek.com/'));
    const fromX = rememberActor({
      ...persona('ds'),
      id: 'x_deepseek_ai',
      kind: 'org',
      handles: { x: 'deepseek_ai' }
    });
    const actor = orgActor(deepseek!);
    expect(actor.id).toBe(fromX.id);
    expect(actor.handles.email).toBe('deepseek.com');
  });

  it('tells a page on a platform from the platform', () => {
    const lab: Actor = { ...persona('lab'), kind: 'org', handles: {} };
    const found = (website: string): string | undefined => orgOf({ ...lab, website })?.name;
    expect(found('https://huggingface.co/tiny-lab')).toBeUndefined();
    expect(found('github.com/tiny-lab')).toBeUndefined();
    expect(found('https://www.huggingface.co/')).toBe('Hugging Face');
    expect(found('https://chat.deepseek.com')).toBe('DeepSeek');
  });

  it('lists every domain and handle once', () => {
    const domains = ORGS.map(({ domain }) => domain);
    expect(new Set(domains).size).toBe(domains.length);
    const handles = ORGS.flatMap(({ x }) => x?.toLowerCase() ?? []);
    expect(new Set(handles).size).toBe(handles.length);
  });
});

describe('websites', () => {
  const change = { byId: 'org:deepseek.com', summary: 'Added a partner', edits: [] };

  it('applies changes to the page or the whole site, until they end', () => {
    const home = saveSiteChange({ ...change, host: 'deepseek.com', path: '/' });
    saveSiteChange({ ...change, host: 'deepseek.com', path: '*', until: clock.now() + DAY });
    expect(changesOn('https://www.deepseek.com/?a=1')).toHaveLength(2);
    expect(changesOn('https://www.deepseek.com/pricing/')).toHaveLength(1);
    expect(changesOn('https://chat.deepseek.com/')).toHaveLength(0);
    clock.advance(2 * DAY);
    undoSiteChange(home.id);
    expect(changesOn('https://www.deepseek.com/')).toHaveLength(0);
  });

  it('belong to whoever has the whole site, not to whoever has a page there', () => {
    rememberActor({ ...ann, handles: {}, website: 'https://writers.example/@ann' });
    expect(ownerOf('writers.example')).toBeUndefined();
    expect(siteOf(ann.id)).toBeUndefined();
    rememberActor({ ...ann, website: 'https://www.annbakes.example/?ref=x' });
    expect(ownerOf('shop.annbakes.example')?.id).toBe(ann.id);
    expect(siteOf(ann.id)).toBe('annbakes.example');
  });

  it('finds pages that exist only here', () => {
    publishPage({
      url: 'https://www.deepseek.com/news/partnership',
      title: 'Partnership',
      kind: 'announcement',
      byId: 'org:deepseek.com',
      body: 'text'
    });
    expect(pageAt('deepseek.com/news/partnership/')?.title).toBe('Partnership');
    expect(placeOf('nonsense url here').host).toBe('');
  });
});
