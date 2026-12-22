import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { pendingTasks } from '@/kernel/scheduler';
import { accountsState } from '@/world/accounts-state';
import { rememberActor } from '@/world/actors';
import { airedKeys, hands, keysOf, openDoor, startJob } from '@/world/hands';
import { persona } from '@/world/personas';
import { startHandsRoom, workingIn } from './hands';
import { guilds } from './state';
import type { Channel, Message } from './types';

vi.mock('@/brain', () => ({
  brain: {},
  brainAvailable: () => false,
  BrainError: class extends Error {}
}));

const KEY = `key_${'a'.repeat(20)}`;
let stops: (() => void)[] = [];
const ann = rememberActor(persona('hands-room-ann'));
const bob = rememberActor(persona('hands-room-bob'));

const say = (channelId: string, text: string): void =>
  bus.emit('discord.message', {
    id: `m${Math.random()}`,
    channelId,
    authorId: 'me',
    at: clock.now(),
    kind: 'text',
    text,
    provenance: 'player'
  } as Message);

beforeEach(() => {
  hands.reset();
  accountsState.set((s) => {
    s.accounts.me = { id: 'me', service: 'discord', username: 'alex', createdAt: 1 } as never;
    s.current.discord = 'me';
  });
  guilds.set((s) => {
    s.channels.g = {
      id: 'g',
      kind: 'group',
      name: '',
      memberIds: ['me', ann.id, bob.id]
    } as unknown as Channel;
  });
  stops = [
    ...startHandsRoom(),
    openDoor({
      service: 'test',
      keysIn: (text) =>
        text.includes(KEY) ? [{ secret: KEY, shown: 'key_…aaaa', works: true, what: 'a key' }] : [],
      rights: () => []
    })
  ];
});
afterEach(() => stops.forEach((stop) => stop()));

describe('a group chat', () => {
  it('gives everybody in it a key that was posted there, and keeps it from the public', () => {
    say('g', `use ${KEY}`);
    for (const { id } of [ann, bob]) expect(keysOf(id, 'test').map(({ secret }) => secret)).toEqual([KEY]);
    expect(airedKeys()).toEqual([]);
  });
  it('knows who is at work for it, and lets them look up when the player writes', () => {
    startJob({ actorId: ann.id, goal: 'look at the page', place: { app: 'discord', ref: 'g' } });
    expect(workingIn('g')).toEqual([ann.id]);
    say('g', 'stop, leave it');
    expect(pendingTasks('hands.step').some(({ at }) => at > clock.now() + 1000)).toBe(true);
  });
});
