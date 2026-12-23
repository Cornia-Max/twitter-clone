import { lazy, Suspense } from 'react';
import { catchUpCrime, crimeTicks, startCrime } from './engine';
import { APP } from './engine/app';
import type { ModuleDef } from '@/contracts/module';

const Home = lazy(() => import('./ui/home'));
const Copies = lazy(() => import('./ui/copies').then((ui) => ({ default: ui.Copies })));

/** Thieves, stolen cable, dark streets, and everything that helps against them. */
const definition: ModuleDef = {
  id: 'crime',
  apps: [
    {
      id: APP,
      name: 'Google Home',
      brand: 'googlehome',
      component: Home,
      home: '/',
      chrome: 'auto',
      preinstalled: true,
      store: {
        developer: 'Google LLC',
        category: 'House & Home',
        sizeMb: 62,
        summary: 'Your home at a glance',
        description:
          'See and control what is connected at home.\n\n\u2022 Watch your cameras live and see what they saw at night\n\u2022 See how long your battery lasts when the power is out, and start the generator\n\u2022 Check the door, the lights and the alarm\n\u2022 Get a notification when somebody is there',
        contentRating: 'Everyone'
      }
    }
  ],
  start: () =>
    startCrime(({ node }) => (
      <Suspense fallback={null}>
        <Copies node={node} />
      </Suspense>
    )),
  ticks: crimeTicks,
  catchUp: catchUpCrime
};
export default definition;
