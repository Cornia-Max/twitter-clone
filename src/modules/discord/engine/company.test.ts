import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { pendingTasks, runDueTasks } from '@/kernel/scheduler';
import { accountsState } from '@/world/accounts-state';
import { rememberActor } from '@/world/actors';
import { employ, saveCompany } from '@/world/company';
import { persona } from '@/world/personas';
import { bringEveryoneIn, startCompany } from './company';
import { companyServers } from './facts';
import { receive } from './messages';
import { nameIn } from './people';
import { channelsOf, moderate } from './servers';
import { addressees } from './talk';
import type { Message } from './types';
import type { Company, Employee } from '@/contracts/company';

vi.mock('@/brain', () => ({
  brain: {},
  brainAvailable: () => false,
  BrainError: class extends Error {}
}));

let now = Date.UTC(2027, 0, 11, 21);
vi.spyOn(clock, 'now').mockImplementation(() => now);
let stops: (() => void)[] = [];
beforeEach(() => {
  accountsState.set((s) => {
    s.accounts.me = { id: 'me', service: 'discord', username: 'alex', createdAt: 1 } as never;
    s.current.discord = 'me';
  });
  saveCompany({
    id: 'co',
    name: 'Harborline',
    legalName: 'Harborline, Inc.',
    holders: [],
    stage: 'active'
  } as unknown as Company);
  stops = startCompany();
});
afterEach(() => stops.forEach((stop) => stop()));

const hire = (n: number, startsAt: number): string => {
  const { id } = rememberActor(persona(`first-day-${n}`));
  employ({
    id: `e${n}`,
    actorId: id,
    title: 'Engineer',
    department: n ? 'Engineering' : 'Support',
    skills: {},
    salaryCents: 1,
    equityBps: 0,
    hiredAt: now,
    startsAt,
    status: 'active',
    morale: 0.7
  } as Employee);
  return id;
};

describe('the first day', () => {
  it('brings everybody who starts into the server of the company', async () => {
    const who = [hire(0, now + HOUR), hire(1, now + DAY)];
    now += 2 * DAY;
    for (let i = 0; i < 5; i++) {
      runDueTasks(now);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    const [server] = companyServers();
    expect(Object.keys(server.members)).toEqual(expect.arrayContaining(who));
    // A place to talk about work for each kind of work there is, and no others.
    const channels = channelsOf(server.id);
    const work = channels.find(({ name }) => name === 'Work');
    const inside = (id?: string) => channels.filter((c) => c.parentId === id).map(({ name }) => name);
    expect(inside()).toEqual(['announcements', 'general', 'random', 'Work', 'Voice']);
    expect(inside(work?.id)).toEqual(['support', 'engineering']);

    // Thrown out by the boss: nobody lets them in again by the back door.
    moderate(server.id, who[1], 'kick');
    bringEveryoneIn();
    expect(pendingTasks('discord.onboard')).toHaveLength(0);
  });
  it('hears them being called by their first name, and by the short form they use', async () => {
    const who = [hire(0, now), hire(1, now)];
    now += DAY;
    for (let i = 0; i < 5; i++) {
      runDueTasks(now);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    const [server] = companyServers();
    const general = channelsOf(server.id).find(({ name }) => name === 'general')!;
    const [first] = nameIn(server, who[0]).toLowerCase().split(' ');
    const called = (text: string) =>
      addressees({ id: 'm', channelId: general.id, authorId: 'me', kind: 'text', text } as Message);
    expect(called(`${first}, are you there?`)).toEqual([who[0]]);
    expect(called(`${first.slice(0, 3)} are you there?`)).toEqual([]);
    receive({
      channelId: general.id,
      kind: 'text',
      authorId: who[0],
      text: `${first.slice(0, 3)} here, hi all`,
      provenance: 'simulated'
    });
    expect(called(`${first.slice(0, 3)} are you there?`)).toEqual([who[0]]);
    expect(called('is anybody there?')).toEqual([]);
  });
});
