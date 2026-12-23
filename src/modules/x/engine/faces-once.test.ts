import { afterAll, beforeAll, expect, it } from 'vitest';
import { getActor, rememberActor } from '@/world/actors';
import { mayKeep } from '@/world/faces';
import { crowd } from '@/world/personas';
import { accountById, accountForActor } from './accounts';
import { allPeople, peopleKnown } from './population';
import { accounts } from './state';
import { closeTestWorld, openTestWorld } from './test-world';

beforeAll(async () => void (await openTestWorld()));
afterAll(closeTestWorld);

const man = (n: number): string => `https://randomuser.me/api/portraits/men/${n}.jpg`;

it('gives everybody of an older world a face of their own, and nobody one knows another without need', async () => {
  // As it was before 23 December: pictures were not kept, and several people had the same. 15 is there twice.
  const known = allPeople().slice(0, 4);
  const pictures = [man(1), man(1), man(15), man(2)];
  crowd.set((s) => {
    for (const { id } of allPeople()) s.lives[id].picture = 'man';
    s.faced = false;
  });
  for (const [i, person] of known.entries()) {
    const avatarUrl = pictures[i];
    rememberActor({ ...person, avatarUrl });
    accounts.set((s) => void (s.byId[person.id] = accountForActor({ ...person, avatarUrl })));
  }
  expect(mayKeep(man(15))).toBe(false);

  await peopleKnown();
  const now = known.map(({ id }) => accountById(id)!.avatarUrl);
  expect([now[0], now[3]]).toEqual([man(1), man(2)]);
  expect([man(1), man(15)]).not.toContain(now[1]);
  expect(now[2]).not.toBe(man(15));
  expect(known.map(({ id }) => getActor(id)?.avatarUrl)).toEqual(now);
  expect(known.map(({ id }) => allPeople().find((one) => one.id === id)?.avatarUrl)).toEqual(now);
  const portraits = allPeople().flatMap(({ avatarUrl = '' }) =>
    avatarUrl.includes('randomuser') ? [avatarUrl] : []
  );
  expect(portraits.length).toBeGreaterThan(20);
  expect(new Set(portraits).size).toBe(portraits.length);

  // Once is enough.
  const { lives } = crowd.get();
  await peopleKnown();
  expect(crowd.get().lives).toBe(lives);
});
