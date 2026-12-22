import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { pendingTasks, runDueTasks } from '@/kernel/scheduler';
import { actors, converse, getActor, noteAbout, rememberActor } from './actors';
import { enact, startDeeds } from './deeds';
import { headlines } from './headlines';
import { journal, recall, record } from './journal';
import { findOrg, orgActor, ORGS } from './orgs';
import { persona } from './personas';
import { grantPowers, powersOf } from './powers';
import { changesOn, pageAt, placeOf, publishPage, saveSiteChange, sites, undoSiteChange } from './sites';
import type { Actor } from '@/contracts/actors';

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
    expect(report).toHaveBeenCalledWith({ text: 'spam' });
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

describe('own ideas', () => {
  const ruling = (patch: object = {}) => ({
    possible: true,
    outcome: 'Ann opened a noodle bar next to the player’s office.',
    effects: [{ id: 'sing', amount: null, text: 'loudly' }],
    public: true,
    importance: 0.3,
    touches: [],
    later: [{ hours: 48, what: 'Ann raises the prices of the noodle bar' }],
    towardsPlayer: -5,
    ...patch
  });

  it('turns any deed into facts, effects, news and things that follow', async () => {
    const sing = vi.fn(() => 'Ann sang.');
    stops.push(grantPowers('test', () => [{ id: 'sing', what: 'sing', run: sing }]));
    json.mockResolvedValue(ruling());

    await enact(ann.id, 'open a noodle bar next door');
    expect(sing).toHaveBeenCalledWith({ text: 'loudly' });
    expect(recall().join()).toContain('noodle bar');
    expect(headlines.get().items[0]).toMatchObject({ importance: 0.3, actorId: ann.id });
    expect(getActor(ann.id)?.relation.sentiment).toBe(-5);

    const [later] = pendingTasks('deeds.later');
    expect(later.at - clock.now()).toBeGreaterThan(47 * HOUR);
    clock.advance(2 * DAY + HOUR);
    runDueTasks(clock.now());
    await vi.waitFor(() => expect(json).toHaveBeenCalledTimes(2));
    expect(json.mock.calls[1][0].prompt).toContain('raises the prices');
  });

  it('lets impossible things fail without effects', async () => {
    const sing = vi.fn(() => '');
    stops.push(grantPowers('test', () => [{ id: 'sing', what: 'sing', run: sing }]));
    json.mockResolvedValue(
      ruling({ possible: false, outcome: 'Ann was turned away at the airport.', public: false })
    );
    const waiting = pendingTasks('deeds.later').length;
    expect(await enact(ann.id, 'fly to the moon')).toEqual({
      happened: false,
      text: 'Ann was turned away at the airport.'
    });
    expect(sing).not.toHaveBeenCalled();
    expect(pendingTasks('deeds.later')).toHaveLength(waiting);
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
