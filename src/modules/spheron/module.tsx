import { lazy } from 'react';
import { catchUp, start, ticks } from './engine';
import type { ModuleDef } from '@/contracts/module';

const Console = lazy(() => import('./ui/console'));

/** Spheron: GPU cloud marketplace with live offers and SSH access. */
const definition: ModuleDef = {
  id: 'spheron',
  apps: [
    {
      id: 'spheron',
      name: 'Spheron',
      brand: 'spheron',
      component: Console,
      home: '/',
      preinstalled: true,
      chrome: { background: '#000000', foreground: 'light' },
      store: {
        developer: 'Spheron',
        category: 'Developer tools',
        rating: 0,
        reviews: 'No reviews yet',
        downloads: '0+',
        sizeMb: 21,
        summary: 'Rent GPUs of several providers and connect by SSH',
        description:
          'The Spheron console on your phone: live offers of data centres around the world, spot and dedicated machines billed by the second, SSH keys, startup scripts, volumes, billing and an API.'
      }
    }
  ],
  sites: [
    {
      hosts: ['app.spheron.ai', 'console.spheron.network'],
      title: 'Spheron AI',
      brand: 'spheron',
      component: Console,
      appId: 'spheron'
    }
  ],
  start,
  ticks,
  catchUp
};

export default definition;
