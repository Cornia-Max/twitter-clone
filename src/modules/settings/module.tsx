import { lazy } from 'react';
import { MINUTE } from '@/kernel/clock';
import { startLogs } from './engine/logs';
import { followSchedule } from './engine/quiet-hours';
import { sayWhySilent } from './engine/silence';
import type { ModuleDef } from '@/contracts/module';

const Settings = lazy(() => import('./ui/settings'));

/** Settings. */
const definition: ModuleDef = {
  id: 'settings',
  apps: [{ id: 'settings', name: 'Settings', brand: 'settings', component: Settings, preinstalled: true }],
  start: startLogs,
  ticks: [
    { everyMs: MINUTE / 4, run: followSchedule },
    { everyMs: MINUTE / 4, run: sayWhySilent }
  ]
};

export default definition;
