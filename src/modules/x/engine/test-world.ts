import { vi } from 'vitest';
import * as brainApi from '@/brain';
import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { slices } from '@/kernel/slice';
import { fastForward } from '@/kernel/world';
import { createAccount } from '@/world/accounts';
import { AMERICA, isAmerican } from '@/world/names';
import { crowd, persona } from '@/world/personas';
import { secrets } from '@/world/settings';
import { startX } from './start';
import { worldSeed } from './state';
import type { Unsubscribe } from '@/contracts/common';
import type { MirrorXProfile } from '@/contracts/mirror';

/** For tests: a network with one player account, where `world.answer` stands in for Claude. */
export const world = {
  answer: (_request: { task: string; prompt: string }): unknown => verdict()
};
let stops: Unsubscribe[] = [];

/** How people stand to the big names, whoever is asked about. */
const KNOWN = {
  known: 'everybody',
  settled: ['what it makes', 'that it is one of the largest'],
  fans: ['what they built with it last night'],
  users: ['the limits'],
  rivals: ['the other one'],
  critics: ['the price'],
  jokes: [],
  shares: { fans: 45, users: 25, rivals: 10, critics: 10, others: 10 }
};

const blank = slices.exportAll();

interface TestWorld {
  world: typeof world;
  openTestWorld: typeof openTestWorld;
  closeTestWorld: typeof closeTestWorld;
  pass: typeof pass;
}

/** `saved` is what an earlier page left behind; without it the world is new. */
export async function openTestWorld(saved?: Record<string, unknown>): Promise<void> {
  // Whoever looks something up on the real X waits for the disk. It must not be read in the middle of a test.
  await slices.hydrateAll();
  slices.importAll(saved ?? blank);
  secrets.set((s) => void (s.anthropicKey = 'sk-ant-test'));
  world.answer = () => verdict();
  vi.spyOn(brainApi.brain, 'json').mockImplementation((async (request: { task: string; prompt: string }) =>
    request.task === 'world.fame' ? KNOWN : world.answer(request)) as typeof brainApi.brain.json);
  if (!saved) populate();
  stops = startX();
  if (!saved) await createAccount({ service: 'x', displayName: 'Alex', username: 'alex_builds' });
}

/** Some regulars Claude has already been through. */
function populate(): void {
  const people = Array.from({ length: 60 }, (_, i) => persona(`${worldSeed()}:${i}`));
  crowd.set((s) => {
    for (const { id, name, handles, location, occupation, interests, voice } of people)
      s.lives[id] = {
        name,
        handle: handles.x ?? id,
        city: location ?? '',
        occupation: occupation ?? 'retired',
        interests,
        voice: voice ?? 'short',
        bio: '',
        picture: 'none',
        country: isAmerican(location ?? '') ? AMERICA : 'elsewhere'
      };
  });
}

export function closeTestWorld(): void {
  for (const stop of stops) stop();
  bus.clear();
  vi.restoreAllMocks();
  clock.resetOffset();
}

/** Closes the tab, whatever is going on in it, and opens the world again in a new one. */
export async function reopen(): Promise<TestWorld> {
  const saved = structuredClone(slices.exportAll());
  const now = clock.now();
  closeTestWorld();
  vi.resetModules();
  const next = await import('./test-world');
  const { clock: nextClock } = await import('@/kernel/clock');
  nextClock.advance(now - nextClock.now());
  await next.openTestWorld(saved);
  return next;
}

export const handlesIn = (prompt: string): string[] =>
  [...prompt.matchAll(/^@(\w+): .*into /gm)].map(([, handle]) => handle);

export const verdict = (patch: object = {}): object => ({
  quality: 6,
  hook: 6,
  controversy: 2,
  usefulness: 2,
  spam: 0,
  funny: 0,
  sharp: 0,
  backfires: 0,
  story: '',
  mood: 3,
  rule: 'none',
  severity: 0,
  misleading: false,
  note: null,
  replies: [],
  likers: [],
  followers: [],
  unfollowers: [],
  reporters: [],
  dm: null,
  pollShares: [],
  newcomers: [],
  comments: [],
  ...patch
});

/** Lets promises of tasks settle, then keeps going so what they scheduled also runs. */
export async function pass(ms: number, steps = 6): Promise<void> {
  for (let i = 0; i < steps; i++) {
    await fastForward(ms / steps);
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

export const profile = (patch: Partial<MirrorXProfile>): MirrorXProfile => ({
  handle: 'NASA',
  id: '1',
  name: 'NASA',
  bio: 'Exploring the universe',
  avatarUrl: '',
  followers: 90_000_000,
  following: 100,
  posts: 70_000,
  joinedAt: 0,
  verified: 'grey',
  protected: false,
  sourceUrl: 'https://x.com/NASA',
  via: 'embed',
  latest: [],
  ...patch
});
