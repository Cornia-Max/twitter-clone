import { lazy } from 'react';
import { MINUTE } from '@/kernel/clock';
import { lookRegularly, refresh, startThreats } from './engine';
import type { ModuleDef } from '@/contracts/module';

const definition: ModuleDef = {
  id: 'threats',
  sites: [
    {
      hosts: ['hackerone.com', 'www.hackerone.com'],
      title: 'HackerOne',
      brand: 'hackerone',
      component: lazy(() => import('./ui/hackerone'))
    }
  ],
  start: startThreats,
  ticks: [
    { everyMs: 2 * MINUTE, run: (now) => void refresh(now) },
    { everyMs: 30 * MINUTE, run: lookRegularly }
  ],
  catchUp: (_, to) => refresh(to)
};

export default definition;
