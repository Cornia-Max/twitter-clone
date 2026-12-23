import { lazy, Suspense } from 'react';
import { startJustice } from './engine';
import { policeHere } from '@/world/police';
import type { ModuleDef, SiteManifest } from '@/contracts/module';
import type { Visit } from '@/contracts/outside';

const Records = lazy(() => import('./ui/records'));
const Lawyers = lazy(() => import('./ui/lawyers'));

const Panel = (props: { visit: Visit }): React.JSX.Element => (
  <Suspense fallback={null}>
    <Lawyers {...props} />
  </Suspense>
);

const siteOf = ({ name, domain }: { name: string; domain: string }): SiteManifest => ({
  hosts: [domain],
  title: name,
  about: 'Ask for a copy of your police record and have mistakes in it corrected.',
  component: Records
});

/** Links in letters that were written under an older address still lead somewhere. */
const ELSEWHERE = [
  { name: 'Jamaica Constabulary Force', domain: 'jcf.gov.jm' },
  { name: 'An Garda Síochána', domain: 'garda.ie' },
  { name: 'New Zealand Police', domain: 'police.govt.nz' },
  { name: 'Police records', domain: 'police.example' }
];

/** What the police remembers, whom it arrests, and what comes of it. The courts themselves are in `law`. */
const definition: ModuleDef = {
  id: 'justice',
  /** Every town has its own force with its own address, so which one it is follows from where the player lives. */
  get sites() {
    return [siteOf(policeHere()), ...ELSEWHERE.map(siteOf)];
  },
  start: () => startJustice(Panel)
};

export default definition;
