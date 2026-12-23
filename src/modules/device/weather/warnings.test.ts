import { expect, it } from 'vitest';
import { provide } from '@/kernel/services';
import { worldWarnings } from './state';
import type { ComputeService, Hazard } from '@/contracts/compute';

const hazard = (id: string, change: Partial<Hazard>): Hazard => ({
  id,
  kind: 'storm',
  title: id,
  detail: '',
  regionId: 'kin',
  machineIds: [],
  severity: 'severe',
  startsAt: 0,
  source: 'simulated',
  ...change
});

it('warns of the weather that this world makes itself, near the place and nowhere else', () => {
  provide('compute', {
    regions: () => [{ id: 'kin', lat: 18, lon: -76.8 }],
    hazards: () => [
      hazard('storm', {}),
      hazard('cut', { kind: 'fiber_cut' }),
      hazard('mirrored', { source: 'live' }),
      hazard('elsewhere', { regionId: 'gone' })
    ]
  } as unknown as ComputeService);
  expect(worldWarnings({ lat: 18.1, lon: -76.7 }).map(({ id }) => id)).toEqual(['storm']);
  expect(worldWarnings({ lat: 40.7, lon: -74 })).toEqual([]);
});
