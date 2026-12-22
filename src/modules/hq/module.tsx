import { lazy } from 'react';
import { HOSTS, hqCatchUp, hqTicks, startHq } from './engine';
import type { ModuleDef } from '@/contracts/module';

const Admin = lazy(() => import('./ui'));

/** The inside of the companies the player decides over: people, money, product, users, and what becomes of them. */
const definition: ModuleDef = {
  id: 'hq',
  apps: [
    {
      id: 'admin',
      name: 'Admin',
      brand: 'admin',
      component: Admin,
      home: '/',
      chrome: 'auto',
      store: {
        developer: 'Admin',
        category: 'Business',
        rating: 0,
        reviews: 'No reviews yet',
        downloads: '0+',
        sizeMb: 24,
        summary: 'The internal console of a company you run',
        description:
          'Opens the console of every company you control in this world.\n\n\u2022 Staff, requests and approvals\n\u2022 Books, budgets and monthly reports\n\u2022 Roadmap, website, brand and the X account\n\u2022 Review queue, accounts and policy\n\nCompanies, staff and users shown in it are simulated.'
      }
    }
  ],
  // One host for each company, added while the world runs.
  sites: [{ hosts: HOSTS, title: 'Admin', brand: 'admin', component: Admin, appId: 'admin' }],
  start: startHq,
  ticks: hqTicks,
  catchUp: hqCatchUp
};
export default definition;
