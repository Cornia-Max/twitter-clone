import { lazy } from 'react';
import { startPeople } from './engine';
import type { ModuleDef } from '@/contracts/module';

const LinkedIn = lazy(() => import('./ui/linkedin/app'));
const Gusto = lazy(() => import('./ui/gusto/app'));
const Carta = lazy(() => import('./ui/carta/app'));
const Meet = lazy(() => import('./ui/meet/room'));

const people: ModuleDef = {
  id: 'people',
  apps: [
    {
      id: 'linkedin',
      name: 'LinkedIn',
      brand: 'linkedin',
      component: LinkedIn,
      chrome: 'auto',
      home: '/feed',
      store: {
        developer: 'LinkedIn',
        category: 'Business',
        rating: 3.8,
        reviews: '3.55M reviews',
        downloads: '1B+',
        sizeMb: 98,
        summary: 'Connect with professionals, find a job and hire people',
        description:
          'Welcome to your professional community.\n\n\u2022 Build a profile and a network of people from your trade\n\u2022 Post, comment and follow companies\n\u2022 Search real open positions\n\u2022 Create a page for your company, post jobs and manage applicants from the first message to the offer\n\u2022 Find investors and future colleagues and write to them',
        contentRating: 'Everyone'
      }
    },
    {
      id: 'gusto',
      name: 'Gusto',
      brand: 'gusto',
      component: Gusto,
      home: '/home',
      store: {
        developer: 'Gusto, Inc.',
        category: 'Finance',
        rating: 4.5,
        reviews: '20.3K reviews',
        downloads: '1M+',
        sizeMb: 74,
        summary: 'Payroll, benefits and HR for your team',
        description:
          'Run payroll wherever you are.\n\n\u2022 Pay employees and contractors, taxes are worked out and filed\n\u2022 Health insurance and 401(k)\n\u2022 Time off, reviews and raises\n\u2022 See what everybody is working on and hand out new work',
        contentRating: 'Everyone'
      }
    },
    {
      id: 'carta',
      name: 'Carta',
      brand: 'carta',
      component: Carta,
      home: '/cap-table',
      store: {
        developer: 'Carta, Inc.',
        category: 'Business',
        rating: 4.9,
        reviews: '1.61K reviews',
        downloads: '100K+',
        sizeMb: 61,
        summary: 'Cap table, SAFEs and fundraising',
        description:
          'Know who owns your company.\n\n\u2022 Shares, options and SAFEs in one table\n\u2022 See what a round would do before you sign\n\u2022 Follow a deal from the signature to the wire\n\u2022 Keep your investors up to date',
        contentRating: 'Everyone'
      }
    }
  ],
  sites: [
    { hosts: ['linkedin.com'], title: 'LinkedIn', brand: 'linkedin', component: LinkedIn, appId: 'linkedin' },
    {
      hosts: ['gusto.com', 'app.gusto.com'],
      title: 'Gusto',
      brand: 'gusto',
      component: Gusto,
      appId: 'gusto'
    },
    {
      hosts: ['app.carta.com', 'carta.com'],
      title: 'Carta',
      brand: 'carta',
      component: Carta,
      appId: 'carta'
    },
    { hosts: ['meet.google.com'], title: 'Google Meet', brand: 'meet', component: Meet }
  ],
  start: startPeople
};
export default people;
