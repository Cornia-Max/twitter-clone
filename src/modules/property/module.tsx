import { lazy } from 'react';
import { MINUTE, clock } from '@/kernel/clock';
import { MARKS } from '@/ui/brand-marks';
import { HOSTS, settle, startProperty } from './engine';
import type { ModuleDef } from '@/contracts/module';

const bare = (host: string): string => host.replace(/^www\./, '');

MARKS.loopnet = {
  viewBox: '-12 -12 24 24',
  art: Array.from({ length: 6 }, (_, i) => (
    <path key={i} transform={`rotate(${i * 60})`} d='M-3.6-11.2 4.6-10.2 2-5.2-4.8-6.4Z' fill='#c8102e' />
  ))
};
MARKS.propertyads = {
  viewBox: '0 0 24 24',
  art: <path d='M12 2 1.5 11H5v10.5h5v-6h4v6h5V11h3.5Z' fill='#2ba24c' />
};

/** Halls, land and building work: where they are advertised, and everything that follows from getting one. */
const definition: ModuleDef = {
  id: 'property',
  sites: [
    {
      hosts: [bare(HOSTS.loopnet)],
      title: 'LoopNet',
      brand: 'loopnet',
      component: lazy(() => import('./ui/market/loopnet'))
    },
    {
      hosts: [bare(HOSTS.crexi)],
      title: 'Crexi',
      brand: 'crexi',
      component: lazy(() => import('./ui/market/crexi'))
    },
    {
      hosts: [bare(HOSTS.rightmove)],
      title: 'Rightmove Commercial',
      brand: 'rightmove',
      component: lazy(() => import('./ui/market/rightmove'))
    },
    {
      hosts: [bare(HOSTS.immoscout)],
      title: 'ImmoScout24',
      brand: 'immoscout',
      component: lazy(() => import('./ui/market/immoscout'))
    },
    {
      hosts: [bare(HOSTS.propertyads)],
      title: 'PropertyAdsJa',
      brand: 'propertyads',
      component: lazy(() => import('./ui/market/propertyads'))
    }
  ],
  start: startProperty,
  ticks: [{ everyMs: MINUTE, run: () => settle(clock.now()) }],
  catchUp: (_from, to) => settle(to)
};

export default definition;
