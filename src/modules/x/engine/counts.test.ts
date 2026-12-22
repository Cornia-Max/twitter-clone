import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { mirror } from '@/mirror';
import { getActor, rememberActor } from '@/world/actors';
import { orgActor, ORGS } from '@/world/orgs';
import { persona } from '@/world/personas';
import { accountById, accountOfActor, saveProfile, saveTop, wakeCompanies } from './accounts';
import { hasAccount, seekAccount, wantCounts } from './counts';
import { movedOn } from './metrics';
import { putPosts, viewPost, writtenPost } from './posts';
import { follow } from './publish';
import { accounts, life, posts, relations } from './state';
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
