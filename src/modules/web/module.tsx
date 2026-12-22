import { lazy } from 'react';
import { MINUTE, SECOND } from '@/kernel/clock';
import { startAutopilotSites } from './engine/autopilot';
import { connectWaiting } from './engine/point';
import { refreshDomains, startWeb } from './engine/start';
import { tickHosting } from './engine/hosted/watch';
import { settleTraffic } from './engine/visitors';
import { startV0 } from './engine/v0';
import { startCloudflare } from './ui/cloudflare/engine';
import { syncShields } from './ui/cloudflare/engine/edge';
import { settleZones } from './ui/cloudflare/engine/zones';
import { startSupportDesk as startNamecheap } from './ui/namecheap/engine/support';
import { startOpenRouter } from './ui/openrouter/engine/credits';
import { startSupport } from './ui/shared/support';
import { startTransfers } from './ui/shared/transfer';
import { startVercel, tickVercel } from './ui/vercel/engine';
import { syncFirewall } from './ui/vercel/engine/firewall';
import type { ModuleDef } from '@/contracts/module';

const Cloudflare = lazy(() => import('./ui/cloudflare'));
const Cpanel = lazy(() => import('./ui/namecheap/products/cpanel'));
const Webmail = lazy(() => import('./ui/namecheap/products/webmail'));
const Namecheap = lazy(() => import('./ui/namecheap'));
const OpenRouter = lazy(() => import('./ui/openrouter'));
const Vercel = lazy(() => import('./ui/vercel'));
const V0 = lazy(() => import('./ui/v0'));
const Turso = lazy(() => import('./ui/v0/services').then((m) => ({ default: m.Turso })));
const Resend = lazy(() => import('./ui/v0/services').then((m) => ({ default: m.Resend })));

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
    },
    {
      id: 'v0',
      name: 'v0',
      brand: 'v0',
      component: V0,
      home: '/',
      store: {
        developer: 'Vercel',
        category: 'Developer tools',
        rating: 0,
        reviews: 'No reviews yet',
        downloads: '0+',
        sizeMb: 11,
        summary: 'Say what you need and get a working site',
        description:
          'v0 writes real websites and apps from a sentence or a picture: pages, sign-up, a database, payments. It connects the accounts your project needs by itself if you want, shows the result while it works, and publishes it to an address of your own.'
      }
    }
  ],
  sites: [
    { hosts: ['v0.app', 'v0.dev'], title: 'v0 by Vercel', brand: 'v0', component: V0, appId: 'v0' },
    { hosts: ['app.turso.tech', 'turso.tech'], title: 'Turso', brand: 'turso', component: Turso },
    { hosts: ['resend.com'], title: 'Resend', brand: 'resend', component: Resend },
    { hosts: ['vercel.com'], title: 'Vercel', brand: 'vercel', component: Vercel, appId: 'vercel' },
    {
      hosts: ['namecheap.com', 'ap.www.namecheap.com'],
      title: 'Namecheap',
      brand: 'namecheap',
      component: Namecheap
    },
    { hosts: ['privateemail.com', 'www.privateemail.com'], title: 'Private Email', component: Webmail },
    { hosts: ['*.web-hosting.com'], title: 'cPanel', brand: 'cpanel', component: Cpanel },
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
    startAutopilotSites(),
    ...startSupport(),
    ...startVercel(),
    ...startV0(),
    startTransfers(),
    startNamecheap(),
    ...startCloudflare(),
    ...startOpenRouter()
  ],
  ticks: [
    {
      // Domains work within seconds, so whoever waits for that has to notice it within seconds.
      everyMs: 3 * SECOND,
      run(now) {
        connectWaiting();
        refreshDomains();
        settleZones(now);
        syncShields();
        syncFirewall();
      }
    },
    {
      everyMs: 10 * SECOND,
      run: () => tickHosting()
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
    syncShields();
    syncFirewall();
    settleTraffic(to);
    tickVercel(to);
  }
};

export default definition;
