import { lazy } from 'react';
import { startStories } from '@/world/story';
import type { ModuleDef } from '@/contracts/module';

const Notebook = lazy(() => import('./ui/notebook'));

/** The player writes down what is true in this world, and everybody lives in it. The engine is src/world/story. */
const definition: ModuleDef = {
  id: 'story',
  apps: [
    {
      id: 'story',
      name: 'Story',
      brand: 'story',
      component: Notebook,
      home: '/',
      chrome: 'auto',
      preinstalled: true,
      store: {
        developer: 'Admin',
        category: 'Entertainment',
        sizeMb: 4,
        summary: 'Say what is true in this world',
        description:
          'A notebook for this world. What you write in it is so.\n\n\u2022 Say who did what, since when, and who knows it\n\u2022 Everybody lives with it: people, companies, newsrooms, governments\n\u2022 Secrets stay with those who know them, until somebody talks\n\u2022 Attach proof, or have a log, a chat or a memo written\n\nEverything written here is marked as simulated.'
      }
    }
  ],
  start: startStories
};
export default definition;
