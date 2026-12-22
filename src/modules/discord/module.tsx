import { lazy } from 'react';
import { SECOND } from '@/kernel/clock';
import { catchUp, startDiscord, tick } from './engine/start';
import type { ModuleDef } from '@/contracts/module';

const component = lazy(() => import('./ui/discord'));

const discord: ModuleDef = {
  id: 'discord',
  apps: [
    {
      id: 'discord',
      name: 'Discord',
      brand: 'discord',
      component,
      chrome: 'auto',
      home: '/channels/@me',
      store: {
        developer: 'Discord, Inc.',
        category: 'Communication',
        rating: 4.2,
        reviews: '6.62M reviews',
        downloads: '500M+',
        sizeMb: 187,
        summary: 'Group chat that’s all fun & games',
        description:
          'Discord is great for playing games and chilling with friends, or even building a worldwide community.\n\n\u2022 Servers with channels, roles and permissions for your friends, your community or your company\n\u2022 Direct messages and groups\n\u2022 Voice channels to hang out in: just talk, with live captions\n\u2022 Threads, forums, polls, reactions and your own emoji\n\nNitro adds bigger uploads, your emoji everywhere, longer messages and a profile banner.',
        contentRating: 'Teen'
      }
    }
  ],
  sites: [
    { hosts: ['discord.com', 'discord.gg'], title: 'Discord', brand: 'discord', component, appId: 'discord' }
  ],
  start: startDiscord,
  ticks: [{ everyMs: 30 * SECOND, run: tick }],
  catchUp
};
export default discord;
