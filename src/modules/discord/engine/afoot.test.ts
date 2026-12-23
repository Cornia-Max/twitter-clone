import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { pendingTasks, runDueTasks } from '@/kernel/scheduler';
import { accountsState } from '@/world/accounts-state';
import { rememberActor } from '@/world/actors';
import { persona } from '@/world/personas';
import { startAfoot } from './afoot';
import { addMember, channelsOf, createInvite, createServer, memberCount, updateServer } from './servers';
import { messagesIn, serverOf } from './state';
import { startTalk } from './talk';
import type { Server } from './types';

const asked = vi.hoisted(() => vi.fn());
vi.mock('@/brain', () => ({
  brain: { json: asked },
  brainAvailable: () => true,
  BrainError: class extends Error {}
}));

let now = Date.UTC(2027, 0, 11, 21);
vi.spyOn(clock, 'now').mockImplementation(() => now);
let stops: (() => void)[] = [];
let server: Server;

const raid = {
  kind: 'raid',
  what: 'A streamer made fun of the place and sent his viewers over.',
  member: null,
  newcomer: null,
  raid: {
    accounts: 30,
    names: ['bonk one', 'bonk two', 'bonk three'],
    messages: ['BONK', 'bonk bonk', 'lol']
  }
};

beforeEach(() => {
  asked.mockImplementation(async ({ task }: { task: string }) =>
    task === 'discord.afoot' ? { afoot: [raid] } : { lines: [], reactions: [], memory: [] }
  );
  accountsState.set((s) => {
    s.accounts.me = { id: 'me', service: 'discord', username: 'alex', createdAt: 1 } as never;
    s.current.discord = 'me';
  });
  server = createServer({ name: 'Island Stays' });
  createInvite(channelsOf(server.id).find(({ kind }) => kind === 'text')!.id);
  for (let i = 0; i < 4; i++) addMember(server.id, rememberActor(persona(`member-${now}-${i}`)).id);
  stops = [...startAfoot(), ...startTalk()];
});
afterEach(() => stops.forEach((stop) => stop()));

const pass = async (ms: number, step = MINUTE): Promise<void> => {
  for (const until = now + ms; now < until; now += step) {
    runDueTasks(now);
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
};
const crowd = (): string[] => {
  const front = channelsOf(server.id).find(({ kind }) => kind === 'text')!;
  return messagesIn(front.id)
    .filter(({ kind, text }) => kind === 'text' && /bonk|lol/i.test(text))
    .map(({ text }) => text);
};

describe('a raid', () => {
  it('floods an open server and is over by itself', async () => {
    const before = memberCount(serverOf(server.id)!);
    await pass(7 * DAY, HOUR);
    await pass(10 * MINUTE, 5000);
    expect(memberCount(serverOf(server.id)!)).toBeGreaterThan(before);
    expect(crowd().length).toBeGreaterThan(10);
    expect(pendingTasks('discord.afoot').length).toBeGreaterThan(0);
  });

  it('reads nowhere when newcomers have to wait before they may write', async () => {
    updateServer(server.id, { verification: 'high' });
    await pass(7 * DAY, HOUR);
    await pass(10 * MINUTE, 5000);
    expect(crowd()).toEqual([]);
  });
});
