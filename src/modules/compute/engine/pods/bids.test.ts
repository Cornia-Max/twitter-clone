import 'fake-indexeddb/auto';
import { expect, it, vi } from 'vitest';
import { clock, HOUR, MINUTE } from '@/kernel/clock';
import { cloud, compute } from '..';
import { machineById } from '../machines';
import { advance } from '../sim';
import { calm, freshWorld } from '../testing';
import type { CloudOffer, Machine } from '@/contracts/compute';

vi.mock('@/mirror', () => ({
  mirror: { raw: async () => null, gpuPrices: async () => [], hazards: async () => [] }
}));

const wait = async (ms: number): Promise<void> => {
  clock.advance(ms);
  advance();
  // `start` answers asynchronously.
  await new Promise((done) => setTimeout(done));
};

it('runs while the bid is the highest, stops when it is not, and comes back', async () => {
  const { checking } = freshWorld();
  cloud.topUp(500_00, { accountId: checking }, 'vast');
  const offer = (await compute.offers({ skuId: 'rtx-4090', gpuCount: 1, tier: 'spot' })).find(
    (o: CloudOffer) => o.provider === 'vast' && o.available > 0
  ) as CloudOffer;
  const minimum = Math.ceil(offer.hourlyCents);
  const opts = { name: 'bid', image: 'vastai/pytorch:cuda-12.8.1-auto', diskGb: 0, containerDiskGb: 16 };
  expect(await compute.rent(offer.id, { ...opts, bidCents: minimum - 3 })).toMatchObject({ ok: false });
  const rented = await compute.rent(offer.id, { ...opts, bidCents: minimum + 1 });
  if (!rented.ok) throw new Error(rented.message);
  const { id } = rented.machine;
  const now = (): Machine => machineById(id) as Machine;
  expect(now().hourlyCents).toBe(minimum + 1);
  calm();
  let hours = 0;
  while (!now().bid?.rivalCents && hours++ < 2000) await wait(HOUR);
  expect(now().status).toBe('stopped');
  const rival = now().bid?.rivalCents as number;
  expect(rival).toBeGreaterThan(minimum + 1);
  expect(await compute.start(id)).toMatchObject({ ok: false });
  expect(cloud.setBid(id, minimum - 5).ok).toBe(false);

  expect(cloud.setBid(id, rival + 1).ok).toBe(true);
  // Until it is back: later on somebody else may well bid more again.
  for (let i = 0; i < 40 && now().status !== 'running'; i++) await wait(MINUTE);
  expect(now()).toMatchObject({ status: 'running', hourlyCents: rival + 1 });
  expect(now().bid?.rivalCents).toBeUndefined();
});
