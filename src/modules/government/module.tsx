import { lazy } from 'react';
import { HOUR } from '@/kernel/clock';
import { keepUpToDate, startGovernment } from './engine';
import { HOST } from './engine/state';
import type { ModuleDef } from '@/contracts/module';

/** What governments do in this world. Who they are is in src/world/governments; one talks to them on X. */
const definition: ModuleDef = {
  id: 'government',
  sites: [
    {
      hosts: [HOST],
      title: 'Government acts (simulated)',
      about:
        'Orders, bills, tariffs, tenders and hearings that governments have announced in this world, and how to answer them. Written by AI for this game.',
      component: lazy(() => import('./ui/acts-site'))
    }
  ],
  start: startGovernment,
  ticks: [{ everyMs: 6 * HOUR, run: keepUpToDate }]
};

export default definition;
