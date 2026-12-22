import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { mirror } from '@/mirror';
import { getActor, rememberActor } from '@/world/actors';
import { orgActor, ORGS } from '@/world/orgs';
import { persona } from '@/world/personas';
import { accountById, accountOfActor, saveProfile, saveTop, wakeCompanies } from './accounts';
import { postAs } from './ambient';
import { askAgain, correctHandles, hasAccount, seekAccount, wantCounts } from './counts';
import { metricsAt, movedOn } from './metrics';
import { putPosts, storedPost, viewPost, writtenPost } from './posts';
import { openProfile } from './profiles';
import { follow } from './publish';
import { accounts, life, posts, relations, session } from './state';
import { lookup } from './sync';
import { closeTestWorld, openTestWorld, profile, verdict, world } from './test-world';
import type { MirrorXProfile } from '@/contracts/mirror';
import type { Actor } from '@/contracts/actors';

let real: Record<string, Partial<MirrorXProfile>>;
let asked: string[][];

beforeEach(async () => {
  await openTestWorld();
  world.answer = ({ task }) => (task === 'x.handle' ? { handles: ['acme'] } : verdict());
  real = {};
  asked = [];
  vi.spyOn(mirror, 'xCounts').mockImplementation(async (handles) => {
    asked.push(handles);
    const there = handles.filter((handle) => real[handle]);
    return {
      profiles: there.map((handle) => profile({ handle, name: handle, website: undefined, ...real[handle] })),
      missing: handles.filter((handle) => !real[handle])
    };
  });
  vi.spyOn(mirror, 'xFind').mockResolvedValue({ profile: null });
});
afterEach(closeTestWorld);

const company = (handle?: string): Actor =>
  rememberActor({
    ...persona('org:acme.dev'),
    id: 'org:acme.dev',
    kind: 'org',
    name: 'Acme',
    real: true,
    simulatable: true,
    website: 'https://acme.dev',
    handles: { ...(handle && { x: handle }) }
  });
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 450));

it('gives nobody real a number before it was read, and then the real one', async () => {
  const account = accountOfActor(company('acmecloud'));
  expect(accountById(account.id)).toMatchObject({ unread: true, followers: 0, posts: 0 });
  real.acmecloud = { followers: 18, following: 68, posts: 138 };
  wantCounts([account.id]);
  wantCounts([account.id]);
  await settle();
  expect(asked).toEqual([['acmecloud']]);
  expect(accountById(account.id)).toMatchObject({ followers: 18, following: 68, posts: 138 });
  expect(accountById(account.id)?.unread).toBeFalsy();
  // Not again before some hours have passed.
  wantCounts([account.id]);
  await settle();
  expect(asked).toHaveLength(1);
  clock.advance(5 * HOUR);
  real.acmecloud = { followers: 20 };
  wantCounts([account.id]);
  await settle();
  expect(accountById(account.id)?.followers).toBe(20);
});

it('asks for the authors of a feed together', async () => {
  const ids = Array.from({ length: 40 }, (_, i) => {
    real[`h${i}`] = { followers: i + 1 };
    return accountOfActor({ ...company(`h${i}`), id: `org:h${i}` }).id;
  });
  wantCounts(ids);
  await new Promise((resolve) => setTimeout(resolve, 2100));
  expect(asked.map((handles) => handles.length)).toEqual([20, 20]);
  expect(accountById(ids[39])?.followers).toBe(40);
});

it('puts what happens here on top of the real number and keeps it when that is read again', () => {
  const { id } = saveTop(profile({ handle: 'acme', followers: 1000 }));
  follow(id);
  expect(accountById(id)?.followers).toBe(1001);
  accounts.set((s) => void (s.byId[id].followers -= 30));
  saveTop(profile({ handle: 'acme', followers: 1100 }));
  expect(accountById(id)?.followers).toBe(1071);
  follow(id);
  expect(accountById(id)?.followers).toBe(1070);
});

it('has no account for somebody real until it is found, and never makes one up', async () => {
  const acme = company();
  expect(hasAccount(acme)).toBe(false);
  accountOfActor(acme);
  expect(Object.values(accounts.get().byId).some((account) => account.actorId === acme.id)).toBe(false);
  expect(await seekAccount(acme)).toBeUndefined();
  vi.mocked(mirror.xFind).mockResolvedValue({ profile: profile({ handle: 'AcmeCloud', followers: 18 }) });
  // Looked for a moment ago: not again for days.
  expect(await seekAccount(acme)).toBeUndefined();
  clock.advance(6 * DAY);
  expect(await seekAccount(acme)).toMatchObject({ handle: 'AcmeCloud', followers: 18 });
  expect(getActor(acme.id)?.handles.x).toBe('AcmeCloud');
});

it('moves everything from a handle that was wrong to the right one', async () => {
  const acme = company('acmefdn');
  const wrong = accountOfActor(acme);
  putPosts([writtenPost({ author: wrong, text: 'Hello', at: clock.now() })]);
  follow(wrong.id);
  vi.mocked(mirror.xFind).mockResolvedValue({ profile: profile({ handle: 'acmecloud', followers: 18 }) });
  wantCounts([wrong.id]);
  await settle();
  await vi.waitFor(() => expect(accounts.get().byId.x_acmecloud).toBeDefined());
  expect(accounts.get().byId[wrong.id]).toBeUndefined();
  expect(Object.values(posts.get().byId).map(({ authorId }) => authorId)).toContain('x_acmecloud');
  expect(Object.values(relations.get().byAccount)[0].following).toHaveProperty('x_acmecloud');
  expect(life.get().missing).toHaveProperty('acmefdn');
});

it('treats invented numbers of an older world as unknown', () => {
  const account = accountOfActor(company('acmecloud'));
  accounts.set((s) => {
    Object.assign(s.byId[account.id], { provenance: 'simulated', followers: 1_000_000, posts: 900 });
  });
  expect(accountById(account.id)).toMatchObject({ unread: true, followers: 0, posts: 0 });
});

it('knows the accounts of the companies the player deals with', () => {
  expect(orgActor(ORGS.find(({ domain }) => domain === 'spheron.network')!).handles.x).toBe('spheroncloud');
});

it('moves the numbers of a real post on a little and never below the source', () => {
  const read = { likes: 1000, reposts: 100, replies: 50, quotes: 5, bookmarks: 10, views: 90_000 };
  const at = clock.now();
  const young = movedOn(read, at - HOUR, at, at + 2 * HOUR);
  expect(young.likes).toBeGreaterThan(1000);
  expect(young.likes).toBeLessThan(2500);
  expect(movedOn(read, at - 40 * DAY, at, at + 2 * HOUR)).toEqual(read);
  expect(movedOn(read, at - HOUR, at, at + 9 * DAY)).toEqual(movedOn(read, at - HOUR, at, at + 6 * HOUR));
  let last = 0;
  for (let t = 0; t < 8 * HOUR; t += 7 * MINUTE) {
    const { likes } = movedOn(read, at - HOUR, at, at + t);
    expect(likes).toBeGreaterThanOrEqual(last);
    last = likes;
  }
});

it('counts answers written here on top of the real ones', () => {
  const author = saveTop(profile({ handle: 'acme' }));
  const post = {
    ...writtenPost({ author, text: 'News', at: clock.now() - 60 * DAY }),
    provenance: 'mirrored' as const,
    mirroredAt: clock.now(),
    metrics: { likes: 9, reposts: 1, replies: 7, quotes: 0, bookmarks: 0, views: 100 }
  };
  putPosts([post]);
  expect(viewPost(post).metrics.replies).toBe(7);
  const mine = Object.values(accounts.get().byId).find(({ isPlayer }) => isPlayer)!;
  putPosts([{ ...writtenPost({ author: mine, text: 'Nice', at: clock.now() }), replyToId: post.id }]);
  expect(viewPost(post).metrics.replies).toBe(8);
});

it('lets a company of the directory answer however small its account on X is', () => {
  const spheron = orgActor(ORGS.find(({ domain }) => domain === 'spheron.network')!);
  const small = { verified: 'none', followers: 18, website: undefined, bio: 'Compute, on demand' } as const;
  saveProfile(profile({ handle: spheron.handles.x, name: 'Spheron', ...small }));
  expect(getActor(spheron.id)).toMatchObject({
    kind: 'org',
    simulatable: true,
    website: 'https://spheron.network',
    voice: expect.stringMatching(/^official account/)
  });
  // Met on X first and by mail later: still the same company.
  const runpod = ORGS.find(({ domain }) => domain === 'runpod.io')!;
  saveProfile(profile({ handle: runpod.x, name: 'Runpod', ...small }));
  expect(orgActor(runpod)).toMatchObject({ kind: 'org', simulatable: true });
  // Somebody with as few followers who is in no directory is left alone.
  const jane = saveProfile(profile({ handle: 'jane_doe', name: 'Jane', ...small }));
  expect(getActor(jane.actorId!)?.simulatable).toBe(false);
});

it('gives companies their voice back that an older world had silenced', () => {
  const spheron = orgActor(ORGS.find(({ domain }) => domain === 'spheron.network')!);
  rememberActor({
    ...spheron,
    simulatable: false,
    website: undefined,
    voice: 'public figure, own words, like "gm"'
  });
  const jane = saveProfile(
    profile({ handle: 'jane_doe', name: 'Jane', verified: 'none', followers: 30, bio: '' })
  );
  wakeCompanies();
  expect(getActor(spheron.id)).toMatchObject({
    simulatable: true,
    website: 'https://spheron.network',
    voice: 'official account, like "gm"'
  });
  expect(getActor(jane.actorId!)?.simulatable).toBe(false);
});

/** A world saved while the directory still had another handle for xAI. */
function oldXai(): Actor {
  const org = ORGS.find(({ domain }) => domain === 'x.ai')!;
  const actor = orgActor(org);
  const old = { ...actor, handles: { ...actor.handles, x: 'xai' } };
  rememberActor(old);
  accountOfActor(old);
  return old;
}

it('puts a company of an older world under the handle the directory has now, with all that was written', () => {
  const xai = oldXai();
  putPosts([writtenPost({ author: accountOfActor(getActor(xai.id)!), text: 'News', at: clock.now() })]);
  // The right account was met before, and nobody knew whose it is.
  saveProfile(profile({ handle: 'spacexsi', name: 'xAI', followers: 2_000_000 }));
  rememberActor({ ...persona('x_spacexsi'), id: 'x_spacexsi', real: true, handles: { x: 'spacexsi' } });
  correctHandles();
  expect(getActor(xai.id)?.handles.x).toBe('spacexsi');
  expect(accounts.get().byId.x_xai).toBeUndefined();
  expect(accounts.get().byId.x_spacexsi).toMatchObject({ actorId: xai.id, followers: 2_000_000 });
  expect(Object.values(posts.get().byId).map(({ authorId }) => authorId)).toEqual(['x_spacexsi']);
  expect(getActor('x_spacexsi')?.handles.x).toBeUndefined();
});

it('looks for the right account when a company left its old one empty behind', async () => {
  const acme = company('acmeold');
  accountOfActor(acme);
  real.acmeold = { name: 'Acme', followers: 0, posts: 0, protected: true };
  vi.mocked(mirror.xFind).mockResolvedValue({ profile: profile({ handle: 'acmecloud', followers: 18 }) });
  wantCounts(['x_acmeold']);
  await vi.waitFor(() => expect(getActor(acme.id)?.handles.x).toBe('acmecloud'));
  expect(getActor(acme.id)?.simulatable).toBe(true);
  expect(accounts.get().byId.x_acmeold).toBeUndefined();
});

it('gives what a company posted its readers as soon as X says how many follow it', async () => {
  vi.mocked(mirror.xCounts).mockResolvedValueOnce({ profiles: [], missing: [] });
  company('acmecloud');
  const post = postAs({ actorId: 'org:acme.dev', text: 'Open an hour earlier', importance: 0.8 })!;
  const views = (): number => {
    const { metrics, waves } = storedPost(post.id)!;
    return metricsAt(metrics, waves, clock.now()).views;
  };
  await settle();
  clock.advance(4 * HOUR);
  expect(views()).toBe(0);
  real.acmecloud = { followers: 1_000_000 };
  askAgain();
  await settle();
  expect(views()).toBeGreaterThan(10_000);
  expect(storedPost(post.id)?.awaits).toBeUndefined();
  const { length } = storedPost(post.id)!.waves!;
  askAgain();
  await settle();
  expect(storedPost(post.id)?.waves).toHaveLength(length);
});

it('says that a profile could not be read instead of that nobody posted there', async () => {
  accountOfActor(company('acmecloud'));
  const read = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 502 }));
  await openProfile('acmecloud');
  expect(session.get().trouble['profile:acmecloud']).toBeTruthy();
  read.mockImplementation(() =>
    Promise.resolve(Response.json(profile({ handle: 'acmecloud', followers: 18 })))
  );
  // A lookup by itself waits a minute; the player who presses Retry does not.
  expect((await lookup('acmecloud'))?.mirroredAt).toBeUndefined();
  await openProfile('acmecloud', true);
  expect(session.get().trouble['profile:acmecloud']).toBeUndefined();
  expect(accountById('x_acmecloud')?.followers).toBe(18);
  read.mockRestore();
});

it('asks Claude once for a handle, however often a source does not answer', async () => {
  let calls = 0;
  world.answer = () => (calls++, { handles: ['acme'] });
  vi.mocked(mirror.xFind).mockResolvedValue({ profile: null, failed: true });
  const acme = company();
  for (let i = 0; i < 3; i++) expect(await seekAccount(acme)).toBeUndefined();
  expect(mirror.xFind).toHaveBeenCalledTimes(2);
  clock.advance(2 * HOUR);
  vi.mocked(mirror.xFind).mockImplementation(async ({ guesses }) => ({
    profile: guesses?.includes('acme') ? profile({ handle: 'acme', followers: 18 }) : null
  }));
  expect(await seekAccount(acme)).toMatchObject({ handle: 'acme' });
  expect(calls).toBe(1);
});
