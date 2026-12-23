import { beforeAll, expect, it, vi } from 'vitest';
import { provide } from '@/kernel/services';
import { pendingTasks, runDueTasks } from '@/kernel/scheduler';
import { clock, DAY } from '@/kernel/clock';
import { startReleases } from './releases';
import { bus } from '@/kernel/bus';
import { readFile } from './repos';
import { findRepo } from './state';
import type { LabModel, RaceService } from '@/contracts/race';

vi.mock('@/brain', async (original) => ({
  ...(await original<object>()),
  brainAvailable: () => false
}));

const model = {
  id: 'anthropic/claude-haiku-5.5',
  labId: 'anthropic',
  name: 'Claude Haiku 5.5',
  releasedAt: 0,
  contextLength: 200_000,
  openWeights: true,
  license: 'own',
  params: 70e9,
  sizeInvented: true,
  blurb: 'Small and fast.',
  provenance: 'mirrored'
} as unknown as LabModel;

beforeAll(() => {
  provide('race', {
    labs: () => [{ id: 'anthropic', name: 'Anthropic' }],
    models: () => [model]
  } as unknown as RaceService);
});

it('fills the smaller versions of a model that was opened on its maker’s own terms', async () => {
  const stops = startReleases();
  bus.emit('race.opened', { model, license: 'own', gated: false, text: 'Not for weapons.' });
  let now = clock.now();
  vi.spyOn(clock, 'now').mockImplementation(() => now);
  now += 60_000;
  runDueTasks(now);
  const id = 'Anthropic/Claude-Haiku-5.5';
  await vi.waitFor(() => expect(pendingTasks('huggingface.version')).toHaveLength(2));
  const original = findRepo('model', id)!;
  expect(original.meta).toMatchObject({ license: 'other', licenseLink: 'LICENSE' });
  // The card says itself that nobody knows the real size.
  expect(await readFile(original, 'README.md')).toContain('made up for this simulation');
  expect(original.sizeInvented).toBe(true);
  now += 2 * DAY;
  runDueTasks(now);
  await vi.waitFor(() => {
    for (const name of ['bartowski/Anthropic_Claude-Haiku-5.5-GGUF', 'mlx-community/Claude-Haiku-5.5-4bit']) {
      const version = findRepo('model', name);
      expect(version?.files.some(({ path }) => /\.(gguf|safetensors)$/.test(path))).toBe(true);
      expect(version?.meta).toMatchObject({
        license: 'other',
        licenseName: original.meta.licenseName,
        licenseLink: `https://huggingface.co/${original.id}/blob/main/LICENSE`
      });
      expect(version?.sizeInvented).toBe(true);
    }
  });
  stops.forEach((stop) => stop());
});
