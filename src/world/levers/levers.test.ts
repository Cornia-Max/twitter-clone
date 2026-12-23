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
import { sayTo, takeOffer, goToLaw } from './desk';
import { downAt, failingWith, heldOutages, placeOf } from './index';
import { rule } from './law';
import { turn } from './mind';
import { ideaOf, plan } from './plan';
import { around, startAround, theyBuild } from './around';
import { hasGrip, meantBy, neighbours, reachOver } from './reach';
import { fightBetween, fightById, heldUp, isMeant, levers } from './state';
import { isHard, moneyIn, saysNo, spanIn, withoutDoubt } from './words';
import { holdings } from '../holdings';
import { createAccount, liftRestriction, restrictionOf } from '../accounts';
import { startSuppliers } from './suppliers';
import type { GripId, Hold } from './types';

const answers = vi.hoisted(() => ({ next: undefined as unknown, asked: [] as { prompt: string }[] }));
vi.mock('@/brain', async (original) => ({
  ...(await original<object>()),
  brainAvailable: () => false,
  brain: {
    json: (request: { prompt: string }) => {
      answers.asked.push(request);
      return Promise.resolve(Array.isArray(answers.next) ? answers.next.shift() : answers.next);
    }
  }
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
  provide('web', { read: async () => page, domains: () => [] } as never);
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

/* ------------------------------------------------ what an attacker found ------------------------------------------ */

const sheet = {
  ref: 'g1',
  missing: null,
  how: 'new',
  inDays: 0,
  countries: [],
  voices: [{ who: 's1', name: 'Ada Lind', text: 'I will not sign this.', stand: 'refuses' }],
  price: 'It costs trust.',
  said: 'Google is pausing new sign-ups for Claude.',
  notice: 'We are pausing new sign-ups.',
  headline: 'Google pauses Claude sign-ups'
};

test('a no of the staff never becomes the public statement', async () => {
  for (const no of [
    'Not done: legal and engineering refused to sign off.',
    'Nothing is held: no policy breach is on file.',
    'Google declines to remove the app from Google Play.',
    'Google will not suspend the account.'
  ])
    expect(saysNo(no), no).toBe(true);
  for (const yes of [
    'Google Play has removed Claude while we review how it follows our policies.',
    'New accounts can no longer be opened with Google. Existing accounts are not affected.',
    'We are changing who may use our sign-in. People can still use an email address.'
  ])
    expect(saysNo(yes), yes).toBe(false);
  answers.next = [{ ...sheet, said: 'Not done: nobody approved it.' }, sheet];
  const good = await plan(google(), 'Pause new sign-ups for Claude', { on: anthropic() });
  expect(good).toMatchObject({ said: sheet.said, voices: [{ stand: 'refuses' }] });
  // Twice a no: then the company says what it does in the words of the thing itself.
  const refused = {
    ...sheet,
    said: 'Not done.',
    notice: 'No action was taken.',
    headline: 'Google declines to act'
  };
  answers.next = [refused, refused];
  const plain = await plan(google(), 'Pause new sign-ups for Claude', { on: anthropic() });
  expect('said' in plain && !saysNo(plain.said) && plain.said).toContain('nobody can open a new account');
});

test('a suggestion that was tapped is done exactly as it stands, never milder', async () => {
  const store = reachOver(google(), anthropic()).find(({ grip }) => grip === 'store_app')!;
  answers.next = { ...sheet, how: 'review' };
  expect(await plan(google(), ideaOf(store, 'removed'), { on: anthropic() })).toMatchObject({
    mode: 'removed',
    reach: { grip: 'store_app' }
  });
});

test('the time somebody writes counts, unless they chose another one', async () => {
  expect(spanIn('Pause it for three weeks')).toBe(21);
  expect(spanIn('for 2 months, then we look again')).toBe(60);
  expect(spanIn('a 5-day pause')).toBe(5);
  expect(spanIn('until they stop copying us')).toBe('open');
  expect(spanIn('Pause sign-ups for Claude')).toBeUndefined();
  answers.next = { ...sheet };
  const by = google();
  expect(await plan(by, 'Pause it for three weeks', { on: anthropic() })).toMatchObject({ days: 21 });
  expect(await plan(by, 'Pause it for three weeks', { on: anthropic(), days: 3 })).toMatchObject({ days: 3 });
  expect(await plan(by, 'Pause it until they stop', { on: anthropic() })).toMatchObject({ open: true });
});

test('a sum in a letter is only money when somebody is to pay it', () => {
  expect(moneyIn('We will pay you $2 million if you let go.')).toEqual({ cents: 2e8, payer: 'we' });
  expect(moneyIn('You pay us $500,000 and it is over.')).toEqual({ cents: 5e7, payer: 'they' });
  expect(moneyIn('Your copying costs us $5 million a day.')).toEqual({ cents: 5e8 });
  expect(moneyIn('We will not pay $3m.')?.payer).toBeUndefined();
  expect(moneyIn('Stop it, please.')).toBeUndefined();
});

test('money moves in the direction the offer names, and an agreement without money is told', () => {
  const booked: { companyId: string; cents: number }[] = [];
  let rich = true;
  provide('hq', {
    firms: () => [],
    staff: () => [],
    affect: () => undefined,
    book: (entry: { companyId: string; cents: number }) => (rich ? !!booked.push(entry) : false)
  } as never);
  holdings.set((s) => {
    s.items[anthropic()] = { companyId: anthropic(), control: true, domain: 'anthropic.com' } as never;
  });
  const start = (): string => {
    levers.set((s) => Object.assign(s, { holds: [], fights: [] }));
    return hold(google(), anthropic(), 'sign_in', 'new').fightId!;
  };
  const offer = (id: string, cents: number, payer: string): void =>
    levers.set((s) => {
      s.fights.find((one) => one.id === id)!.offer = { by: google(), text: 'Terms.', cents, payer, at: 1 };
    });
  let id = start();
  offer(id, 700, google());
  expect(takeOffer(id, anthropic()).ok).toBe(true);
  id = start();
  offer(id, 900, anthropic());
  rich = false;
  expect(takeOffer(id, anthropic())).toMatchObject({ ok: false });
  expect(fightById(id)!.over).toBeUndefined();
  rich = true;
  expect(takeOffer(id, anthropic()).ok).toBe(true);
  expect(booked.map(({ cents }) => cents)).toEqual([700, -900]);
  holdings.set((s) => void delete s.items[anthropic()]);
});

test('whoever is let go of is free at the place, also after a second decision', () => {
  const seen: [string, boolean][] = [];
  const stop = bus.on('levers.changed', ({ hold: one, on }) => void seen.push([one.mode, on]));
  hold(google(), anthropic(), 'sign_in', 'off');
  const milder = hold(google(), anthropic(), 'sign_in', 'new');
  lift(milder.id, 'Over.');
  expect(seen).toEqual([
    ['off', true],
    ['off', false],
    ['new', true],
    ['new', false]
  ]);
  stop();
});

const move = {
  thought: '',
  to_users: null,
  post: null,
  letter: null,
  use: { ref: 'none', how: '', days: 0, said: '', really: '' },
  let_go: false,
  offer: null,
  accept: false,
  law: 'none',
  about: '',
  around: null,
  gives_up: false,
  next_hours: 24,
  users: []
};

test('the player’s own hold stays until the player lets go, however often the others have moved', async () => {
  holdings.set((s) => {
    s.items[google()] = { companyId: google(), control: true, domain: 'google.com' } as never;
  });
  const one = hold(google(), anthropic(), 'sign_in', 'new');
  answers.next = move;
  for (let i = 0; i < 14; i++) await turn(one.fightId!, anthropic(), clock.now());
  expect(heldUp('sign_in', 'claude')?.id).toBe(one.id);
  // A new letter is read all the same.
  expect(sayTo(one.fightId!, google(), 'Let us talk.').ok).toBe(true);
  answers.asked = [];
  await turn(one.fightId!, anthropic(), clock.now());
  expect(answers.asked[0].prompt).toContain('Google has written 1');
  expect(answers.asked[0].prompt).toContain('Let us talk.');
  holdings.set((s) => void delete s.items[google()]);
});

test('an order binds for a year, and each side can go to law about each new thing', async () => {
  const one = hold(google(), anthropic(), 'sign_in', 'new');
  hold(anthropic(), google(), 'model', 'limit');
  const id = one.fightId!;
  expect(goToLaw(id, anthropic(), 'court', 'It breaks our contract.').ok).toBe(true);
  expect(goToLaw(id, anthropic(), 'court', 'Again.').ok).toBe(false);
  expect(goToLaw(id, google(), 'court', 'They cut us off.').ok).toBe(true);
  expect(goToLaw(id, anthropic(), 'authority', 'They are dominant.').ok).toBe(true);
  const [first] = fightById(id)!.cases!;
  answers.next = { stop: true, text: 'Google has to let go.' };
  await rule(id, anthropic(), first.where, first.about, clock.now(), first.id);
  expect(heldUp('sign_in', 'claude')).toBeUndefined();
  expect(fightById(id)!.over).toBeUndefined();
  const again = hold(google(), anthropic(), 'sign_in', 'off');
  const breach = fightById(id)!.cases!.at(-1)!;
  expect(breach).toMatchObject({ by: anthropic(), holds: [again.id], where: first.where });
  expect(breach.dueAt - clock.now()).toBeLessThanOrEqual(DAY);
});

test('a way round belongs to the one who built it', () => {
  const one = hold(google(), anthropic(), 'sign_in', 'new');
  theyBuild(one.fightId!, anthropic(), 'Sign-in by email link.', 3, clock.now());
  const back = hold(anthropic(), google(), 'model', 'limit');
  around(one.fightId!, undefined, clock.now());
  const of = (id: string): Hold => levers.get().holds.find((h) => h.id === id)!;
  expect(of(one.id).around?.text).toBe('Sign-in by email link.');
  expect(of(back.id).around).toBeUndefined();
  startAround(one.fightId!, google(), clock.now());
  expect(fightById(one.fightId!)!.otherPlan).toBeUndefined();
});

test('countries are read the way people write them, and only those', () => {
  for (const [said, home] of [
    ['US', 'United States'],
    ['USA', 'United States'],
    ['UK', 'United Kingdom'],
    ['EU', 'Germany'],
    ['the Netherlands', 'Netherlands']
  ])
    expect(isMeant([said], home), said).toBe(true);
  expect(isMeant(['Nigeria'], 'Niger')).toBe(false);
  expect(isMeant(['Niger'], 'Nigeria')).toBe(false);
  expect(isMeant(['EU'], 'United Kingdom')).toBe(false);
});

test('every address and every name of the one who is held up is meant', () => {
  hold(google(), anthropic(), 'safe_browsing', 'warn');
  hold(google(), anthropic(), 'search', 'gone');
  hold(google(), anthropic(), 'video', 'gone');
  for (const host of ['claude.com', 'www.claude.ai', 'anthropic.com', 'docs.claude.com'])
    expect(heldUp('safe_browsing', host) && heldUp('search', host), host).toBeDefined();
  expect(heldUp('video', 'anthropic-ai')).toBeDefined();
  expect(heldUp('video', ['somebody', 'Claude'])).toBeDefined();
  expect(heldUp('video', 'OpenAI')).toBeUndefined();
});

test('every lever has a place where it shows', () => {
  const pairs = [
    'google.com',
    'anthropic.com',
    'x.com',
    'cloudflare.com',
    'github.com',
    'discord.com',
    'stripe.com',
    'apple.com',
    'salesforce.com',
    'reddit.com',
    'nvidia.com',
    'huggingface.co'
  ].flatMap((by) =>
    neighbours(idOf(by)).flatMap((on) => reachOver(idOf(by), on).map((reach) => ({ by: idOf(by), reach })))
  );
  expect(pairs.length).toBeGreaterThan(60);
  for (const { by, reach } of pairs)
    for (const { id } of gripOf(reach.grip).modes) {
      levers.set((s) => Object.assign(s, { holds: [], fights: [] }));
      const one = pull({
        ...reach,
        by,
        mode: id,
        days: 9,
        said: 'We changed our terms.',
        notice: '',
        truth: ''
      });
      const place = placeOf(one);
      expect(place.text.length, `${reach.grip} ${id}`).toBeGreaterThan(20);
      if (place.url) expect(URL.canParse(place.url), place.url).toBe(true);
    }
});

test('a site without its net or its machines is down, and a lab without them fails', () => {
  const net = hold(idOf('cloudflare.com'), anthropic(), 'site', 'off');
  expect(downAt('claude.ai')).toBe('DNS_PROBE_FINISHED_NXDOMAIN');
  expect(downAt('chatgpt.com')).toBeUndefined();
  expect(failingWith(net)).toBeGreaterThan(0.9);
  lift(net.id, 'Over.');
  expect(downAt('claude.ai')).toBeUndefined();
  hold(idOf('aws.amazon.com'), idOf('netflix.com'), 'cloud', 'off');
  expect(downAt('www.netflix.com')).toBe('HTTP ERROR 503');
});

test('the log stays in the order in which things happened', () => {
  const one = hold(google(), anthropic(), 'sign_in', 'new');
  const now = clock.now();
  around(one.fightId!, undefined, now);
  theyBuild(one.fightId!, anthropic(), 'Later.', 2, now + 5 * DAY);
  sayTo(one.fightId!, google(), 'Now.');
  const times = fightById(one.fightId!)!.steps.map(({ at }) => at);
  expect(times).toEqual([...times].sort((a, b) => a - b));
});

test('a supplier can hit the player: the account is restricted, and an appeal there ends it here', async () => {
  const stops = startSuppliers();
  const account = await createAccount({
    service: 'github',
    username: 'tidewell',
    displayName: 'Tide'
  } as never);
  const hub = idOf('github.com');
  const mine = reachOver(hub, 'player').find(({ grip }) => grip === 'repo')!;
  expect(neighbours('player')).toContain(hub);
  const lock = (): Hold =>
    pull({
      ...mine,
      by: hub,
      mode: 'locked',
      days: 9,
      said: 'Your account breaks our terms.',
      notice: '',
      truth: ''
    });
  const one = lock();
  expect(restrictionOf('github')).toMatchObject({
    kind: 'suspended',
    reason: 'Your account breaks our terms.'
  });
  lift(one.id, 'Over.');
  expect(restrictionOf('github')).toBeNull();
  const two = lock();
  liftRestriction((account as { id?: string }).id ?? two.keys[0].slice('account:'.length));
  expect(levers.get().holds.find(({ id }) => id === two.id)?.end).toContain('gave it back');
  stops.forEach((stop) => stop());
});

test('“kick them out” is the hardest way, and nobody doubts that the head is the head', async () => {
  for (const hard of [
    'Kick Perplexity out of the search results.',
    'Cut Cursor off, they talk badly about us.'
  ])
    expect(isHard(hard), hard).toBe(true);
  for (const mild of [
    'Block new sign-ups for Claude',
    'New contract or no more Claude.',
    'Slow it down a little'
  ])
    expect(isHard(mild), mild).toBe(false);
  expect(
    withoutDoubt(
      'I will not sign this on the strength of an appointment nobody could verify. They will sue us. Put the reason in writing and I will look at it again.'
    )
  ).toBe('They will sue us.');
  const search = reachOver(google(), anthropic()).findIndex(({ grip }) => grip === 'search');
  answers.next = [{ ...sheet, ref: `g${search + 1}`, how: 'down', missing: 'Staff refuse to act.' }, sheet];
  expect(await plan(google(), 'Kick Claude out of the search results', { on: anthropic() })).toMatchObject({
    reach: { grip: 'search' },
    mode: 'gone',
    missing: ''
  });
});

test('nobody answers what happens only tomorrow, and nobody asks a second time', async () => {
  const one = hold(google(), anthropic(), 'sign_in', 'new');
  const now = clock.now();
  const letter = { name: 'Ada Lind', job: 'Partner manager', subject: 'Why', text: 'Please tell us why.' };
  answers.next = { ...move, letter };
  holdings.set((s) => {
    s.items[google()] = { companyId: google(), control: true, domain: 'google.com' } as never;
  });
  await turn(one.fightId!, anthropic(), now + HOUR);
  levers.set((s) => {
    s.fights[0].steps.push({ at: now + 9 * DAY, by: google(), text: 'The judge ordered it.' });
  });
  answers.asked = [];
  await turn(one.fightId!, anthropic(), now + 2 * DAY);
  expect(answers.asked[0].prompt).toContain('Another letter that asks or waits is no longer possible');
  expect(answers.asked[0].prompt).not.toContain('The judge ordered it.');
  expect(
    fightById(one.fightId!)!.steps.filter(({ text }) => text.includes('Please tell us why.'))
  ).toHaveLength(1);
  holdings.set((s) => void delete s.items[google()]);
});
