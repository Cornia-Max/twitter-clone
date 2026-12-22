import { lazy } from 'react';
import { MINUTE } from '@/kernel/clock';
import { settle, startLocal, tick } from './engine';
import { hallAt, PROVIDERS } from './engine/providers';
import { local } from './engine/state';
import type { ModuleDef, SiteManifest } from '@/contracts/module';

const Portal = lazy(() => import('./ui/portal'));
const Craigslist = lazy(() => import('./ui/craigslist'));

/** Bills, the home, the town around it, and space for rent. */
const definition: ModuleDef = {
  id: 'local',
  get sites(): SiteManifest[] {
    const { found, dwelling } = local.get();
    const companies = [
      ...Object.values(PROVIDERS),
      ...Object.values(found),
      ...(dwelling ? [hallAt(dwelling.place)] : [])
    ];
    return [
      { hosts: ['craigslist.org', '*.craigslist.org'], title: 'craigslist', component: Craigslist },
      ...companies.map(({ portal, short }) => ({
        hosts: [portal.replace(/^www\./, '')],
        title: short,
        component: Portal
      }))
    ];
  },
  start: startLocal,
  ticks: [{ everyMs: MINUTE, run: tick }],
  catchUp: settle
};

export default definition;
