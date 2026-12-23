import { beforeEach, expect, it, vi } from 'vitest';
import { clock, DAY } from '@/kernel/clock';
import { pendingTasks } from '@/kernel/scheduler';
import { provide } from '@/kernel/services';
import { orgActor, findOrg } from '../orgs';
import { rememberActor } from '../actors';
import { changeFile, fileOf, openFile } from './files';
import { machineChanges } from './machines';
import type { Services } from '@/kernel/services';

const cloud = findOrg('coreweave.com')!;
const actor = orgActor(cloud);
const day = (at: number): string => new Date(at).toISOString().slice(0, 10);

beforeEach(() => {
  provide('compute', {
    skus: () => [
      { id: 'h100-sxm', name: 'H100 SXM' },
      { id: 'h100-pcie', name: 'H100 PCIe' }
    ],
    machines: () => []
  } as unknown as Services['compute']);
  provide('cloud', { closeCluster: vi.fn() } as unknown as Services['cloud']);
  rememberActor(actor);
  openFile(actor.id, '128 H100 from February');
});

const order = (amount: number, from: number, to: number) => {
  const ability = machineChanges(actor, false).find(({ id }) => id === 'hand_over_machines')!;
  const args = { amount, text: `h100-sxm, ${day(from)} to ${day(to)}` };
  return { args, ability };
};

it('sets machines up for their first day, once, instead of the line somebody wrote by hand', async () => {
  const now = clock.now();
  changeFile(actor.id, (f) => {
    f.bookings = [
      { id: 'b', what: '128 H100 cluster, held pending review', from: now, status: 'confirmed' },
      { id: 'c', what: 'Talk with sales', from: now, status: 'confirmed' }
    ];
  });
  for (let i = 0; i < 2; i++) {
    const { ability, args } = order(128, now + 14 * DAY, now + 104 * DAY);
    expect(ability.allow!(args)).toBe(true);
    expect(await ability.run(args)).toContain('128x H100 SXM are set up');
  }
  const file = fileOf(actor.id)!;
  expect(file.machines).toHaveLength(1);
  expect(file.bookings.map(({ what }) => what)).toEqual(['Talk with sales', '128x H100 SXM, 16 nodes']);
  expect(pendingTasks('account.machines')).toHaveLength(1);
});

it('refuses an order nobody could deliver, and has nothing to offer where an app does it', () => {
  const now = clock.now();
  const { ability } = order(1, now, now);
  expect(ability.allow!({ amount: 8, text: `gtx-9000, ${day(now)} to ${day(now + 9 * DAY)}` })).toContain(
    'h100-sxm'
  );
  expect(ability.allow!({ amount: 8, text: 'h100-sxm for three months' })).toContain('YYYY-MM-DD');
  expect(machineChanges(actor, true)).toEqual([]);
  expect(machineChanges(orgActor(findOrg('vercel.com')!), false)).toEqual([]);
});
