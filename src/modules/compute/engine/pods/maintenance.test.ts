import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';
import { clock, MINUTE } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { machineById } from '../machines';
import { advance, plan, simNow } from '../sim';
import { calm, freshWorld, rentPod } from '../testing';
import { UNSAID, watchMaintenance } from './maintenance';
import '..';

const claude = vi.hoisted(() => ({ here: true, down: false }));
vi.mock('@/brain', async (real) => {
  const { BrainError, ...rest } = await real<
    Record<string, unknown> & { BrainError: new (kind: string, text: string) => Error }
  >();
  return {
    ...rest,
    BrainError,
    brainAvailable: () => claude.here,
    brain: {
      json: async () => {
        if (claude.down) throw new BrainError('network', 'no answer');
        return { note: 'We replace a failing fan in this server.' };
      }
    }
  };
});
vi.mock('@/mirror', () => ({
  mirror: { raw: async () => null, gpuPrices: async () => [], hazards: async () => [] }
}));

const wait = async (ms: number): Promise<void> => {
  clock.advance(ms);
  advance();
  runDueTasks(clock.now());
  await new Promise((done) => setTimeout(done));
};
async function announced(): Promise<string> {
  const { id } = await rentPod(freshWorld().checking, 100_00);
  calm();
  plan('pod.maintenance.announce', { id, round: 1 }, simNow() + MINUTE, `maint:${id}`);
  await wait(2 * MINUTE);
  await wait(MINUTE);
  return id;
}

beforeEach(() => void Object.assign(claude, { here: true, down: false }));

it('tells the customer in the words of the operators', async () => {
  const stop = watchMaintenance();
  const id = await announced();
  expect(machineById(id)?.maintenance?.note).toBe('We replace a failing fan in this server.');
  stop();
});

it('announces the window without a reason when nobody can be asked, and later when there is no answer', async () => {
  const stop = watchMaintenance();
  claude.here = false;
  expect(machineById(await announced())?.maintenance?.note).toBe(UNSAID);

  Object.assign(claude, { here: true, down: true });
  const id = await announced();
  expect(machineById(id)?.maintenance?.note).toBe(UNSAID);
  claude.down = false;
  await wait(31 * MINUTE);
  await wait(MINUTE);
  expect(machineById(id)?.maintenance?.note).toBe('We replace a failing fan in this server.');
  stop();
});
