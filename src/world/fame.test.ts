import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as brainApi from '@/brain';
import { DAY } from '@/kernel/clock';
import { slices } from '@/kernel/slice';
import { rememberActor } from './actors';
import {
  fameOf,
  famesIn,
  fameText,
  fansAmong,
  knownFor,
  pullOf,
  stanceLine,
  stanceOf,
  withoutNote,
  type Fame
} from './fame';
import { editCamp } from './fans/state';
import { orgActor, findOrg } from './orgs';
import { persona } from './personas';
import { seats } from './seats';
import { secrets } from './settings';
import type { Actor } from '@/contracts/actors';

const blank = slices.exportAll();
const answer = {
  known: 'everybody',
  names: ['Claude', 'Claude Code'],
  settled: ['it makes Claude', 'it has brought out Claude models for years', 'millions use it every day'],
  fans: [
    'Claude Code',
    'it says when it does not know',
    'I write everything with it',
    'the long answers',
    'it is kind'
  ],
  heart: 'loved',
  users: ['the usage limits', 'people who draft every letter with it', 'my recipes live in there'],
  rivals: ['ChatGPT, "has more features"'],
  critics: ['too careful'],
  jokes: ['"You\'re absolutely right!"'],
  shares: { fans: 50, users: 20, rivals: 10, critics: 10, others: 10 }
};

beforeEach(() => {
  slices.importAll(blank);
  secrets.set((s) => void (s.anthropicKey = 'sk-ant-test'));
});
afterEach(() => vi.restoreAllMocks());

const people = Array.from({ length: 400 }, (_, i) => persona(`fame:${i}`));
const anthropic = () => orgActor(findOrg('anthropic.com')!);

it('asks once what people think of a well-known name and remembers it', async () => {
  const json = vi.spyOn(brainApi.brain, 'json').mockResolvedValue(answer as never);
  const [one, two] = await Promise.all([fameOf(anthropic()), fameOf(anthropic())]);
  expect(one).toBe(two);
  expect(await fameOf(anthropic())).toBe(one);
  expect(json).toHaveBeenCalledTimes(1);
  expect(fameText(one!, 'post')).toMatch(/takes for granted: it makes Claude; /);
  expect(fameText(one!, 'post')).toMatch(/nobody asks who that is, whether it is true, for proof/);
});

it('asks once more when an earlier question got next to nothing about its fans', async () => {
  const json = vi.spyOn(brainApi.brain, 'json').mockResolvedValue(answer as never);
  await fameOf(anthropic());
  const all = slices.exportAll() as { fame: { byId: Record<string, Fame> } };
  const kept = Object.values(all.fame.byId)[0];
  const thin = (full?: true) => ({ fame: { byId: { [kept.id]: { ...kept, full, fans: ['Claude Code'] } } } });
  slices.importAll({ ...all, ...thin() });
  expect((await fameOf(anthropic()))?.fans).toHaveLength(5);
  expect(json).toHaveBeenCalledTimes(2);
  slices.importAll({ ...all, ...thin(true) });
  expect((await fameOf(anthropic()))?.fans).toHaveLength(1);
  expect(json).toHaveBeenCalledTimes(2);
  // The next day there may be more, and nobody stands to it differently because of that.
  const counted = { ...answer, shares: { ...answer.shares, fans: 5, critics: 60 } };
  json.mockResolvedValue(counted as never);
  slices.importAll({
    ...all,
    fame: { byId: { [kept.id]: { ...kept, fans: ['Claude Code'], at: kept.at - DAY } } }
  });
  const again = await fameOf(anthropic());
  expect(again?.fans).toHaveLength(5);
  expect(again?.shares).toEqual(kept.shares);
  expect(again?.users).toContain('draft every letter with it');
});

it('gives everybody one opinion, and most of them are fans', async () => {
  vi.spyOn(brainApi.brain, 'json').mockResolvedValue(answer as never);
  const fame = (await fameOf(anthropic()))!;
  const stances = people.map((one) => stanceOf(one, fame));
  expect(people.map((one) => stanceOf(one, fame))).toEqual(stances);
  const fans = stances.filter((one) => one === 'fan').length;
  expect(fans).toBeGreaterThan(160);
  expect(fans).toBeLessThan(240);
  // A bad week changes how they feel and who turns up. Nobody becomes somebody else without a reason of their own.
  editCamp(fame.id, (camp) => void camp.moods.push({ at: Date.now(), by: -1, why: 'dearer' }));
  expect(people.map((one) => stanceOf(one, fame))).toEqual(stances);
  const pulled = (wanted: string): number => pullOf(people[stances.indexOf(wanted as never)], fame);
  expect(pulled('critic')).toBeGreaterThan(pulled('fan'));
  editCamp(fame.id, (camp) => void (camp.moods = []));
  expect(fansAmong(10, people, fame)).toMatch(/^At least 5 of them are by FANS and 2 by people who use/);
});

it('finds a name in a text also when only its product is mentioned', async () => {
  expect(famesIn('Google pauses sign-ups for Claude')).toEqual([]);
  vi.spyOn(brainApi.brain, 'json').mockResolvedValue(answer as never);
  const fame = await fameOf(anthropic());
  expect(famesIn('Google pauses sign-ups for Claude, for now')).toEqual([fame]);
  expect(famesIn('Anthropic?')).toEqual([fame]);
  expect(famesIn('Claudette opens a shop in Philanthropic Street')).toEqual([]);
});

it('gives a loved name its fans however Claude counts them today', async () => {
  const counted = { fans: 20, users: 30, rivals: 10, critics: 30, others: 10 };
  vi.spyOn(brainApi.brain, 'json').mockResolvedValue({ ...answer, heart: 'loved', shares: counted } as never);
  const { shares } = (await fameOf(anthropic()))!;
  expect(shares.fan).toBeGreaterThan(40);
  expect(shares.critic).toBeLessThan(11);
});

it('tells how somebody stands to it, and how they feel only under a certain post', async () => {
  vi.spyOn(brainApi.brain, 'json').mockResolvedValue(answer as never);
  const fame = (await fameOf(anthropic()))!;
  const fan = people.find((one) => stanceOf(one, fame) === 'fan')!;
  expect(stanceLine(fan, fame, 0)).toBe('; FAN of Anthropic');
  expect(stanceLine(fan, fame, 0, 'post')).toMatch(
    /^; FAN of Anthropic, \w[\w ]+ \(if this is bad news: \w[\w ]+\)$/
  );
  expect(withoutNote('Scheming: my client notes carry over')).toBe('my client notes carry over');
  expect(withoutNote('grateful for the notes')).toBe('grateful for the notes');
  expect(fameText(fame, 'event', 'event')).toMatch(/is this event good news/);
});

it('lets what the player did to somebody count for more', async () => {
  vi.spyOn(brainApi.brain, 'json').mockResolvedValue(answer as never);
  const fame = (await fameOf(anthropic()))!;
  const [one] = people;
  const hurt = { ...one, relation: { ...one.relation, sentiment: -60 } };
  // What somebody holds against the player is no reason to turn on a name the player has nothing to do with.
  expect(stanceOf(hurt, fame)).toBe(stanceOf(one, fame));
  seats.set(
    (s) => void (s.byId[fame.id] = { companyId: fame.id, name: fame.name, status: 'active' } as never)
  );
  expect(stanceLine(hurt, fame, 0, 'post')).toBe('; can not stand Anthropic');
});

it('knows a name with a million followers also without a key, and tells it in every conversation', async () => {
  secrets.set((s) => void (s.anthropicKey = ''));
  const fame = await fameOf(anthropic());
  expect(fame?.known).toBe('everybody');
  expect(knownFor(anthropic().id, 'Anthropic')).toMatch(
    /^everybody knows Anthropic, so nobody asks it for proof/
  );
});

it('says nothing of people, of unknown names and of companies that exist only here', async () => {
  vi.spyOn(brainApi.brain, 'json').mockResolvedValue({ ...answer, known: 'few' } as never);
  expect(await fameOf(people[0])).toBeUndefined();
  expect(await fameOf(rememberActor({ ...people[1], id: 'co:1', kind: 'org' }))).toBeUndefined();
  expect(await fameOf(anthropic())).toBeUndefined();
  expect(knownFor('co:1', 'Larkfield')).toBe('');
});

it('measures everybody in politics alike, in office or not', async () => {
  const known = (name: string, x: string) =>
    rememberActor({
      ...persona(`politics:${x}`),
      ...{ id: `x_${x}`, name, kind: 'public_figure', real: true, simulatable: true, handles: { x } },
      ...{ interests: ['politics'], reach: 9_000_000 }
    } as Actor);
  const [now, before] = await Promise.all(
    [known('In Office', 'realDonaldTrump'), known('Out Of Office', 'BarackObama')].map((one) => fameOf(one))
  );
  expect(before).toMatchObject({ politics: true, shares: now!.shares });
  expect(before!.shares.fan).toBe(before!.shares.critic);
});
