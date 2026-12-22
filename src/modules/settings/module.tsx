import { lazy } from 'react';
import { MINUTE } from '@/kernel/clock';
import { followUpdates } from '@/os/shell/update-watch';
import { startLogs } from './engine/logs';
import { followSchedule } from './engine/quiet-hours';
import { sayWhySilent } from './engine/silence';
import { startAutopilot } from '@/world/autopilot';
import { startHelper } from '@/world/helper';
import type { ModuleDef } from '@/contracts/module';

const Settings = lazy(() => import('./ui/settings'));

/** Settings. */
const definition: ModuleDef = {
  id: 'settings',
  apps: [{ id: 'settings', name: 'Settings', brand: 'settings', component: Settings, preinstalled: true }],
  start: () => [...startLogs(), followUpdates(), ...startHelper(), ...startAutopilot()],
  ticks: [
    { everyMs: MINUTE / 4, run: followSchedule },
    { everyMs: MINUTE / 4, run: sayWhySilent }
  ]
};

export default definition;
