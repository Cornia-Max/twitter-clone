import { lazy } from 'react';
import { slackTicks, startSlack } from './engine';
import type { ModuleDef } from '@/contracts/module';

const Slack = lazy(() => import('./ui'));

/** Where the people of the companies the player runs talk to each other and to the player. */
const definition: ModuleDef = {
  id: 'slack',
  apps: [
    {
      id: 'slack',
      name: 'Slack',
      brand: 'slack',
      component: Slack,
      home: '/',
      chrome: 'auto',
      store: {
        developer: 'Slack Technologies LLC',
        category: 'Business',
        reviews: '230K',
        downloads: '50M+',
        sizeMb: 86,
        summary: 'The people of your companies, at work',
        description:
          'The workspace of every company you run in this world.\n\n\u2022 Channels, threads, direct messages and huddles\n\u2022 People who work there answer in their own time and in their own way\n\u2022 Approve or decline plans right in a message\n\u2022 Search, reminders, scheduled messages and Later\n\nThe people and everything they say are invented by this game.',
        contentRating: 'Everyone'
      }
    }
  ],
  sites: [
    {
      hosts: ['app.slack.com'],
      title: 'Slack',
      brand: 'slack',
      component: Slack,
      appId: 'slack',
      about: 'Slack is where the people of a company work together: channels, direct messages and huddles.'
    }
  ],
  start: startSlack,
  ticks: slackTicks
};
export default definition;
