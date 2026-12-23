import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clock, HOUR } from '@/kernel/clock';
import { accountsState } from '@/world/accounts-state';
import { getActor, rememberActor } from '@/world/actors';
import { saveCompany } from '@/world/company';
import { perform } from '@/world/deeds';
import { orgActor, ORGS } from '@/world/orgs';
import { closeTestWorld, openTestWorld } from '@/modules/x/engine/test-world';
import { gatheringsOf } from './gatherings';
import { serverOfHouse, startHouse } from './house';
import { channelsOf, createServer } from './servers';
import { messagesIn } from './state';
import type { Company } from '@/contracts/company';
import type { Unsubscribe } from '@/contracts/common';
import type { Message, Server } from './types';

let stops: Unsubscribe[] = [];
let server: Server;
const act = (id: string, text: string): ReturnType<typeof perform> =>
  perform('co:c1', id, { text }, clock.now(), true);
const said = (): Message[] => channelsOf(server.id).flatMap(({ id }) => messagesIn(id));

beforeEach(async () => {
  await openTestWorld();
  accountsState.set((s) => {
    s.accounts.me = { id: 'me', service: 'discord', username: 'alex', createdAt: 1 } as never;
    s.current.discord = 'me';
  });
  saveCompany({ id: 'c1', name: 'Harbourline', status: 'active' } as Company);
  rememberActor({
    ...orgActor(ORGS[0]),
    id: 'co:c1',
    name: 'Harbourline',
    real: false,
    simulatable: true
  });
  // A server of the test before may still be known.
  server = serverOfHouse(getActor('co:c1')!) ?? createServer({ name: 'Harbourline', kind: 'own' });
  stops = startHouse();
});
afterEach(() => {
  for (const stop of stops) stop();
  vi.restoreAllMocks();
  closeTestWorld();
});

it('posts, pins and deletes in the server of the company the player founded', async () => {
  const words = 'Office hours are on Friday.\n\nCome by and ask anything.';
  expect(await act('dc_post', `channel: general\npin: yes\n\n${words}`)).toHaveProperty('done');
  const mine = said().find(({ authorId, kind }) => authorId === 'co:c1' && kind === 'text')!;
  expect(mine.text).toBe(words);
  expect(mine.pinnedAt).toBeTruthy();
  // "Harbourline pinned a message", not a deleted user.
  expect(said().find(({ kind }) => kind === 'pin')?.authorId).toBe('co:c1');
  expect(await act('dc_message', 'our last one')).toHaveProperty('refused');
  expect(await act('dc_message', 'unpin: our last one')).toHaveProperty('done');
  expect(said().some(({ id }) => id === mine.id)).toBe(true);
  expect(await act('dc_message', 'Office hours\ndo: delete')).toHaveProperty('done');
  expect(said().some(({ id }) => id === mine.id)).toBe(false);
});

it('puts an event on the server, moves it, and it is over in the end', async () => {
  const when = '2027-01-20T18:00';
  expect(await act('dc_event', 'Office hours\nabout: Ask us anything.')).toHaveProperty('refused');
  const made = await act('dc_event', `Office hours\nwhen: ${when}\nwhere: Kingston\nabout: Ask us anything.`);
  expect(made).toHaveProperty('done');
  const [one] = gatheringsOf(server.id);
  expect(one).toMatchObject({
    name: 'Office hours',
    place: 'Kingston',
    byId: 'co:c1',
    about: 'Ask us anything.'
  });
  expect(one.endAt - one.startAt).toBe(HOUR);
  await act('dc_event', 'Office hours\nwhen: 2027-01-21T18:00');
  expect(gatheringsOf(server.id)).toHaveLength(1);
  expect(gatheringsOf(server.id)[0].startAt - one.startAt).toBe(24 * HOUR);
  expect(await act('dc_event', 'Office hours\ndo: cancel')).toHaveProperty('done');
  expect(gatheringsOf(server.id)).toEqual([]);
});
