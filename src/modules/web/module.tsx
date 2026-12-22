import { lazy } from 'react';
import { MINUTE, SECOND } from '@/kernel/clock';
import { refreshDomains, startWeb } from './engine/start';
import { settleTraffic } from './engine/visitors';
import { startCloudflare } from './ui/cloudflare/engine';
import { settleZones } from './ui/cloudflare/engine/zones';
import { startSupportDesk as startNamecheap } from './ui/namecheap/engine/support';
import { startOpenRouter } from './ui/openrouter/engine/credits';
import { startSupport } from './ui/shared/support';
import { startTransfers } from './ui/shared/transfer';
import { startVercel, tickVercel } from './ui/vercel/engine';
import type { ModuleDef } from '@/contracts/module';

const Cloudflare = lazy(() => import('./ui/cloudflare'));
const Namecheap = lazy(() => import('./ui/namecheap'));
const OpenRouter = lazy(() => import('./ui/openrouter'));
const Vercel = lazy(() => import('./ui/vercel'));

/** Domains, DNS, hosting, the simulated network, and Vercel/Namecheap/Cloudflare/OpenRouter. */
const definition: ModuleDef = {
  id: 'web',
  apps: [
    {
      id: 'vercel',
      name: 'Vercel',
      brand: 'vercel',
      component: Vercel,
      home: '/',
      store: {
        developer: 'Vercel',
        category: 'Developer tools',
        rating: 0,
        reviews: 'No reviews yet',
        downloads: '0+',
        sizeMb: 9,
        summary: 'Deploy websites and connect domains',
        description:
          'The Vercel dashboard on your phone: import a repository, upload a folder or start from a template, follow the build, connect a domain, and see logs and analytics of your live site.'
      }
    }
  ],
  sites: [
    { hosts: ['vercel.com'], title: 'Vercel', brand: 'vercel', component: Vercel, appId: 'vercel' },
    {
      hosts: ['namecheap.com', 'ap.www.namecheap.com'],
      title: 'Namecheap',
      brand: 'namecheap',
      component: Namecheap
    },
    {
      hosts: ['dash.cloudflare.com', 'cloudflare.com'],
      title: 'Cloudflare',
      brand: 'cloudflare',
      component: Cloudflare
    },
    { hosts: ['openrouter.ai'], title: 'OpenRouter', brand: 'openrouter', component: OpenRouter }
  ],
  start: () => [
    ...startWeb(),
    ...startSupport(),
    ...startVercel(),
    startTransfers(),
    startNamecheap(),
    ...startCloudflare(),
    ...startOpenRouter()
  ],
  ticks: [
    {
      everyMs: 10 * SECOND,
      run(now) {
        refreshDomains();
        settleZones(now);
      }
    },
    {
      everyMs: MINUTE,
      run(now) {
        settleTraffic(now);
        tickVercel(now);
      }
    }
  ],
  catchUp(_from, to) {
    refreshDomains();
    settleZones(to);
    settleTraffic(to);
    tickVercel(to);
  }
};

export default definition;
