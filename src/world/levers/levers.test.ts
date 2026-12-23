import { beforeEach, expect, test, vi } from 'vitest';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { bus } from '@/kernel/bus';
import { runDueTasks } from '@/kernel/scheduler';
import { provide } from '@/kernel/services';
import { headlines } from '../headlines';
import { findOrg, orgActor } from '../orgs';
import { gripOf } from './grips';
import { appeal, startRules } from './rules';
import { describe as say, lift, pull, settle } from './hold';
import { heldOutages } from './index';
import { hasGrip, meantBy, neighbours, reachOver } from './reach';
import { fightBetween, heldUp, levers } from './state';
import type { GripId, Hold } from './types';

const answers = vi.hoisted(() => ({ next: undefined as unknown }));
vi.mock('@/brain', async (original) => ({
  ...(await original<object>()),
  brainAvailable: () => false,
  brain: { json: () => Promise.resolve(answers.next) }
}));

const idOf = (domain: string): string => orgActor(findOrg(domain)!).id;
const google = (): string => idOf('google.com');
const anthropic = (): string => idOf('anthropic.com');
const hold = (
  by: string,
  on: string,
  grip: GripId,
  mode: string,
  more: { days?: number; inDays?: number } = {}
): Hold =>
  pull({
    ...reachOver(by, on).find((one) => one.grip === grip)!,
    by,
    mode,
    days: 14,
    said: 'We review how this app uses our sign-in.',
    notice: '',
    truth: 'They took our customers.',
    ...more
  });

beforeEach(() => levers.set((s) => Object.assign(s, { holds: [], fights: [], begunAt: 0 })));

test('everybody holds only what they really have', () => {
  const grips = (by: string, on: string): string[] => reachOver(idOf(by), idOf(on)).map(({ grip }) => grip);
  expect(grips('google.com', 'anthropic.com')).toEqual(
    expect.arrayContaining(['sign_in', 'store_app', 'search', 'safe_browsing', 'mail', 'cloud'])
  );
  expect(grips('anthropic.com', 'google.com')).toEqual(expect.arrayContaining(['model', 'orders']));
  expect(grips('anthropic.com', 'google.com')).not.toContain('sign_in');
  expect(grips('x.com', 'openai.com')).toEqual(expect.arrayContaining(['x_account', 'x_links']));
  expect(hasGrip(idOf('walmart.com'))).toBe(false);
  expect(neighbours(anthropic())).toContain(google());
  // One house, one entry.
  expect(neighbours(anthropic())).not.toContain(idOf('cloud.google.com'));
  for (const by of ['google.com', 'anthropic.com', 'openai.com'])
    for (const on of neighbours(idOf(by)))
      expect([...reachOver(idOf(by), on), ...reachOver(on, idOf(by))]).not.toEqual([]);
});

test('no company holds anything over its own house', () =>
  expect(reachOver(google(), idOf('youtube.com'))).toEqual([]));

test('people name products, companies mean the same', () => {
  expect(meantBy('pause sign-ups for Claude for two weeks')).toBe(anthropic());
  expect(meantBy('claude.ai')).toBe(anthropic());
  expect(meantBy('hit ChatGPT', google())).toBe(idOf('openai.com'));
});

test('a hold is there at the place, tells everybody, and is gone at once when it is lifted', () => {
  const seen: boolean[] = [];
  const stop = bus.on('levers.changed', ({ on }) => void seen.push(on));
  const one = hold(google(), anthropic(), 'sign_in', 'new');
  expect(heldUp('sign_in', 'claude')?.id).toBe(one.id);
  expect(heldUp('sign_in', 'chatgpt')).toBeUndefined();
  expect(headlines.get().items[0].facts).toContain('Continue with Google');
  const down = heldOutages(clock.now() - DAY).find(({ id }) => id === `held:${one.id}`);
  expect(down).toMatchObject({
    domain: 'anthropic.com',
    name: 'Claude',
    statusUrl: 'https://status.claude.com/'
  });
  lift(one.id, 'Google let go.');
  expect(heldUp('sign_in', 'claude')).toBeUndefined();
  expect(heldOutages(clock.now() - DAY)[0].endedAt).toBeDefined();
  expect(fightBetween(google(), anthropic())).toBeUndefined();
  expect(seen).toEqual([true, false]);
  stop();
});

test('it begins on its date and ends on its date, whoever is looking', () => {
  hold(google(), anthropic(), 'sign_in', 'off', { days: 3, inDays: 2 });
  const now = clock.now();
  expect(heldUp('sign_in', 'claude', now)).toBeUndefined();
  expect(heldUp('sign_in', 'claude', now + 3 * DAY)).toBeDefined();
  expect(heldUp('sign_in', 'claude', now + 6 * DAY)).toBeUndefined();
});

test('a site is held with everything below it, and nothing that only ends alike', () => {
  hold(google(), anthropic(), 'safe_browsing', 'warn');
  expect(heldUp('safe_browsing', 'www.claude.ai')).toBeDefined();
  expect(heldUp('safe_browsing', 'docs.anthropic.com')).toBeDefined();
  expect(heldUp('safe_browsing', 'notclaude.ai')).toBeUndefined();
});

test('a new decision about the same thing replaces the old one', () => {
  hold(google(), anthropic(), 'sign_in', 'slow');
  const later = hold(google(), anthropic(), 'sign_in', 'off');
  expect(levers.get().holds.filter(({ endedAt }) => !endedAt)).toHaveLength(1);
  expect(heldUp('sign_in', 'claude')?.id).toBe(later.id);
  expect(levers.get().fights).toHaveLength(1);
});

test('an agreement lets go of what both sides hold', () => {
  hold(google(), anthropic(), 'sign_in', 'new');
  hold(anthropic(), google(), 'model', 'limit');
  settle(levers.get().fights[0].id, 'Both let go.');
  expect(levers.get().holds.every(({ endedAt }) => endedAt)).toBe(true);
  expect(levers.get().fights[0].over?.how).toBe('Both let go.');
});

test('every way of every grip can be said in a sentence', () => {
  for (const { grip, target } of reachOver(google(), anthropic()))
    for (const { id } of gripOf(grip).modes)
      expect(say({ grip, mode: id, thing: target.thing })).toMatch(/^[A-Z].+ for .+: .{8,}/);
});

test('a site that breaks a rule gets the warning, also when it could not be read at first, and loses it by an appeal', async () => {
  let page = 'Address: shop.vercel.app\nThe page shows nothing.';
  provide('web', { read: async () => page } as never);
  const stops = startRules();
  bus.emit('site.deployed', {
    project: { domains: [], defaultHost: 'shop.vercel.app' },
    deployment: { target: 'production' }
  } as never);
  const pass = async (ms = 3 * DAY): Promise<void> => {
    clock.advance(ms);
    runDueTasks(clock.now());
    await new Promise((done) => setTimeout(done, 20));
  };
  answers.next = {
    breaks: true,
    name: 'Deceptive pages',
    what: 'It poses as a bank.',
    said: 'Deceptive site.'
  };
  await pass(2 * HOUR);
  expect(heldUp('safe_browsing', 'shop.vercel.app')).toBeUndefined();
  page = 'Text of the front page:\nVerify your account now: enter your password';
  await pass(2 * HOUR);
  const one = heldUp('safe_browsing', 'shop.vercel.app')!;
  expect(one.rule?.name).toBe('Deceptive pages');
  expect(appeal(one.id, 'no').ok).toBe(false);
  answers.next = { clean: false, text: 'It is still there.' };
  expect(appeal(one.id, 'It is only a joke, please.').ok).toBe(true);
  expect(appeal(one.id, 'And once more, please.').ok).toBe(false);
  await pass();
  expect(heldUp('safe_browsing', 'shop.vercel.app')?.appeals?.[0].decided?.granted).toBe(false);
  answers.next = { clean: true, text: 'It is gone.' };
  expect(appeal(one.id, 'The page is gone now.').ok).toBe(true);
  await pass();
  expect(heldUp('safe_browsing', 'shop.vercel.app')).toBeUndefined();
  stops.forEach((stop) => stop());
});
