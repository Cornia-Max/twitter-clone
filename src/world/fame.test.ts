import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as brainApi from '@/brain';
import { slices } from '@/kernel/slice';
import { rememberActor } from './actors';
import { fameOf, fameText, fansAmong, knownFor, stanceLine, stanceOf } from './fame';
import { orgActor, findOrg } from './orgs';
import { persona } from './personas';
import { secrets } from './settings';

const blank = slices.exportAll();
const answer = {
  known: 'everybody',
  settled: ['it makes Claude', 'it has brought out Claude models for years', 'millions use it every day'],
  fans: ['Claude Code'],
  users: ['the usage limits'],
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

it('gives everybody one opinion, and most of them are fans', async () => {
  vi.spyOn(brainApi.brain, 'json').mockResolvedValue(answer as never);
  const fame = (await fameOf(anthropic()))!;
  const stances = people.map((one) => stanceOf(one, fame));
  expect(people.map((one) => stanceOf(one, fame))).toEqual(stances);
  const fans = stances.filter((one) => one === 'fan').length;
  expect(fans).toBeGreaterThan(160);
  expect(fans).toBeLessThan(240);
  // Nobody jumps from loving it to hating it because of one bad week.
  const after = people.map((one) => stanceOf(one, fame, -1));
  expect(after.filter((one, i) => stances[i] === 'fan' && one === 'critic')).toEqual([]);
  expect(after.filter((one) => one === 'fan').length).toBeLessThan(fans);
  expect(fansAmong(10, people, fame)).toMatch(/^At least 5 of them are by FANS and 2 by people who use/);
});

it('lets what the player did to somebody count for more', async () => {
  vi.spyOn(brainApi.brain, 'json').mockResolvedValue(answer as never);
  const fame = (await fameOf(anthropic()))!;
  const [one] = people;
  const hurt = { ...one, relation: { ...one.relation, sentiment: -60 } };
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
