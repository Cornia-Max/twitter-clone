import { lazy, Suspense } from 'react';
import { startJustice } from './engine';
import type { ModuleDef } from '@/contracts/module';
import type { Visit } from '@/contracts/outside';

const Records = lazy(() => import('./ui/records'));
const Lawyers = lazy(() => import('./ui/lawyers'));

const Panel = (props: { visit: Visit }): React.JSX.Element => (
  <Suspense fallback={null}>
    <Lawyers {...props} />
  </Suspense>
);

/** What the police remembers, whom it arrests, and what comes of it. The courts themselves are in `law`. */
const definition: ModuleDef = {
  id: 'justice',
  sites: [
    {
      hosts: ['jcf.gov.jm', 'www.jcf.gov.jm'],
      title: 'Jamaica Constabulary Force',
      about: 'Ask for a copy of your police record and have mistakes in it corrected.',
      component: Records
    },
    {
      hosts: ['garda.ie', 'www.garda.ie'],
      title: 'An Garda Síochána',
      about: 'Ask for a copy of your police record and have mistakes in it corrected.',
      component: Records
    },
    {
      hosts: ['police.govt.nz', 'www.police.govt.nz'],
      title: 'New Zealand Police',
      about: 'Ask for a copy of your police record and have mistakes in it corrected.',
      component: Records
    },
    {
      hosts: ['police.example'],
      title: 'Police records',
      about: 'Ask for a copy of your police record and have mistakes in it corrected.',
      component: Records
    }
  ],
  start: () => startJustice(Panel)
};

export default definition;
