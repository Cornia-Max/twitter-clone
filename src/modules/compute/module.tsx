import { lazy } from 'react';
import { computeCatchUp, computeTicks, startCompute } from './engine';
import { recordOwners } from './ui/shared/owners';
// Loaded with the module, not with the consoles, so that API keys and templates are there from the start.
import './ui/runpod/state';
import './ui/vast/state';
import type { ModuleDef } from '@/contracts/module';

const Runpod = lazy(() => import('./ui/runpod'));
const Vast = lazy(() => import('./ui/vast'));
const VastMarketing = lazy(() => import('./ui/vast/marketing'));
const Datacenter = lazy(() => import('./ui/dcim'));
const Status = lazy(() => import('./ui/status'));

/** GPU market, machines, hazards, own data centres, and the consoles of Runpod, Vast.ai and the data centre. */
const definition: ModuleDef = {
  id: 'compute',
  apps: [
    {
      id: 'runpod',
      name: 'RunPod',
      brand: 'runpod',
      component: Runpod,
      home: '/',
      chrome: { background: '#0f0f0f', foreground: 'light' },
      store: {
        developer: 'Runpod, Inc.',
        category: 'Developer Tools',
        rating: 0,
        reviews: 'No reviews yet',
        downloads: '0+',
        sizeMb: 14,
        summary: 'Rent GPUs by the second',
        description:
          'The Runpod console on your phone.\n\n\u2022 Deploy Pods with NVIDIA and AMD GPUs in Secure or Community Cloud\n\u2022 Connect over SSH, a web terminal, Jupyter or your own HTTP ports\n\u2022 Watch utilization, temperature, power and logs\n\u2022 Network volumes, templates, API keys and an audit log\n\u2022 Prepaid credits with automatic payments and a spend limit'
      }
    },
    {
      id: 'datacenter',
      name: 'DCIM',
      brand: 'datacenter',
      component: Datacenter,
      home: '/',
      chrome: { background: '#111217', foreground: 'light' },
      store: {
        developer: 'DCIM',
        category: 'Business',
        rating: 0,
        reviews: 'No reviews yet',
        downloads: '0+',
        sizeMb: 22,
        summary: 'Run your own data centres',
        description:
          'Data centre infrastructure management for owners of GPU hardware.\n\n\u2022 Compare colocation, leases and building sites with power, cooling and prices\n\u2022 Quotes, orders and stock of servers, cards and spare parts\n\u2022 Rack elevations, sensors, Xid errors and nvidia-smi for every node\n\u2022 Power and cooling, incidents, weather and earthquakes near your sites\n\u2022 Work orders, maintenance windows and technicians\n\u2022 Costs, insurance and renting out spare capacity'
      }
    }
  ],
  sites: [
    {
      hosts: ['console.runpod.io', 'www.console.runpod.io'],
      title: 'Runpod Console',
      brand: 'runpod',
      component: Runpod,
      appId: 'runpod'
    },
    {
      hosts: ['runpod.io', 'www.runpod.io'],
      title: 'Runpod | The AI Developer Cloud',
      brand: 'runpod',
      component: Runpod
    },
    {
      hosts: ['status.runpod.io', 'uptime.runpod.io'],
      title: 'Runpod status',
      brand: 'runpod',
      component: Status
    },
    {
      hosts: ['cloud.vast.ai', 'console.vast.ai'],
      title: 'Vast.ai Console',
      brand: 'vast',
      component: Vast
    },
    {
      hosts: ['vast.ai', 'www.vast.ai'],
      title: 'Rent GPUs | Vast.ai',
      brand: 'vast',
      component: VastMarketing
    }
  ],
  start: () => [...startCompute(), recordOwners()],
  ticks: computeTicks,
  catchUp: computeCatchUp
};

export default definition;
