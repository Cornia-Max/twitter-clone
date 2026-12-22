import { lazy } from 'react';
import { startWatch, watchCatchUp, watchTicks } from './engine';
import { SITE } from './engine/outage';
import type { ModuleDef } from '@/contracts/module';

const InPublic = lazy(() => import('./ui/in-public'));
const NotJustMe = lazy(() => import('./ui/not-just-me'));

/** The public has eyes and a memory: what was promised, what was changed, what is down, and who says something about it. */
const definition: ModuleDef = {
  id: 'watch',
  apps: [
    {
      id: 'inpublic',
      name: 'In public',
      brand: 'inpublic',
      component: InPublic,
      home: '/',
      chrome: 'auto',
      preinstalled: true,
      store: {
        developer: 'Admin',
        category: 'Business',
        sizeMb: 8,
        summary: 'What people hold you to',
        description:
          'Everything you and your companies have promised in public, and what people make of it.\n\n\u2022 What is held against you, by whom, with the quotes\n\u2022 Promises that fall due soon\n\u2022 What was changed on your sites, before and after\n\u2022 Answer in public, write to people, pay them back\n\nPeople shown in it are invented.'
      }
    }
  ],
  sites: [
    {
      hosts: [SITE],
      title: 'Not Just Me',
      brand: 'notjustme',
      component: NotJustMe,
      about:
        'Is it down for everyone or just me? Reports from people who cannot use a site or an app right now.'
    }
  ],
  start: startWatch,
  ticks: watchTicks,
  catchUp: watchCatchUp
};
export default definition;
