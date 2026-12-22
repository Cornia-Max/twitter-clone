import { lazy } from 'react';
import { startX, xTicks } from './engine/start';
import { startMore } from './more/engine';
import { startHeld } from './engine/held';
import type { ModuleDef } from '@/contracts/module';

const XApp = lazy(() => import('./ui/x-app'));

/** X: a social network that lives by itself, part mirror of the real one, part people of this world. */
const definition: ModuleDef = {
  id: 'x',
  apps: [
    {
      id: 'x',
      name: 'X',
      brand: 'x',
      component: XApp,
      preinstalled: true,
      dock: true,
      home: '/home',
      store: {
        developer: 'X Corp.',
        category: 'News & Magazines',
        rating: 3.9,
        reviews: '23M reviews',
        downloads: '1B+',
        sizeMb: 96,
        summary: 'Breaking news and what people are talking about, as it happens',
        description:
          'X is where you find out what is happening and what people think about it.\n\n\u2022 Post text, photos, videos, polls and threads\n\u2022 Follow the people and subjects you care about, or let For you find them\n\u2022 See what is trending with the news behind it\n\u2022 Message people directly\n\u2022 Ask Grok about anything in your timeline\n\nPremium adds a checkmark, longer posts, editing and a share of the revenue your posts earn.',
        contentRating: 'Teen'
      }
    }
  ],
  sites: [
    {
      hosts: ['x.com', 'twitter.com', 'www.x.com', 'mobile.twitter.com'],
      title: 'X',
      brand: 'x',
      component: XApp,
      appId: 'x'
    }
  ],
  start: () => [...startX(), ...startMore(), startHeld()],
  ticks: xTicks
};

export default definition;
