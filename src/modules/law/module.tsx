import { lazy } from 'react';
import { startLaw } from './engine';
import { homeOf } from './engine/cast';
import { DISTRICT_HOSTS, PORTAL_HOSTS } from './engine/courts';
import type { ModuleDef, SurfaceComponent, SurfaceProps } from '@/contracts/module';

const Clio = lazy(() => import('./ui/clio'));

/** These are plain old websites: every address is a new page that starts at the top. */
function pages(load: () => Promise<{ default: SurfaceComponent }>): SurfaceComponent {
  const Site = lazy(load);
  const Page = (props: SurfaceProps): React.JSX.Element => <Site key={props.path} {...props} />;
  return Page;
}

/** Disputes with consequences: lawyers, courts, authorities, and the public records about them. */
const definition: ModuleDef = {
  id: 'law',
  apps: [
    {
      id: 'clio',
      name: 'Clio for Clients',
      brand: 'clio',
      component: Clio,
      store: {
        developer: 'Themis Solutions',
        category: 'Productivity',
        rating: 4.8,
        reviews: '7.29K reviews',
        downloads: '100K+',
        sizeMb: 38,
        summary: 'The easiest way to work with your lawyer',
        description:
          'Clio for Clients is the secure way to work with your law firm.\n\n\u2022 Send and receive messages with your lawyer\n\u2022 Review, sign and upload documents\n\u2022 See what stage your case is in and what is due\n\u2022 View and pay bills\n\nYour law firm has to use Clio and invite you.',
        contentRating: 'Everyone'
      }
    }
  ],
  sites: [
    {
      hosts: ['pacer.uscourts.gov'],
      title: 'PACER: Federal Court Records',
      about:
        'Public Access to Court Electronic Records: look up cases and documents of the federal appellate, district and bankruptcy courts.',
      component: pages(() => import('./ui/pacer/home'))
    },
    {
      hosts: ['pacer.login.uscourts.gov'],
      title: 'PACER: Login',
      component: pages(() => import('./ui/pacer/login'))
    },
    {
      hosts: ['pcl.uscourts.gov'],
      title: 'PACER Case Locator',
      component: pages(() => import('./ui/pacer/locator'))
    },
    { hosts: DISTRICT_HOSTS, title: 'CM/ECF', component: pages(() => import('./ui/ecf')) },
    {
      hosts: PORTAL_HOSTS,
      title: 'Court Portal',
      component: pages(() => import('./ui/portals/odyssey'))
    },
    {
      hosts: ['court-tribunal-hearings.service.gov.uk', 'www.court-tribunal-hearings.service.gov.uk'],
      title: 'Court and tribunal hearings - GOV.UK',
      component: pages(() => import('./ui/portals/govuk'))
    },
    {
      hosts: ['parishcourt.gov.jm'],
      title: 'Parish Courts of Jamaica',
      about: 'Criminal and small civil matters of the Parish Courts: what is listed, and what was decided.',
      component: pages(() => import('./ui/portals/jamaica'))
    },
    {
      hosts: ['supremecourt.gov.jm', 'www.supremecourt.gov.jm'],
      title: 'The Supreme Court of Jamaica',
      about:
        'Court lists, judgments, forms and fees of the Supreme Court in Kingston, and how to file a claim.',
      component: pages(() => import('./ui/portals/jamaica'))
    },
    {
      hosts: ['clients.clio.com'],
      title: 'Clio for Clients',
      brand: 'clio',
      component: Clio,
      appId: 'clio'
    },
    {
      hosts: ['www.upcounsel.com', 'upcounsel.com'],
      title: 'UpCounsel',
      // Its pages are made for the search somebody types who needs a lawyer in this very city.
      get about() {
        const { city, country } = homeOf();
        return `Best ${city} attorneys and lawyers in ${country}. Post what you need for free, get proposals from lawyers near you, compare them and hire one: contracts, contract dispute, lawsuit, business, company, employment, copyright, trademark.`;
      },
      brand: 'upcounsel',
      component: pages(() => import('./ui/upcounsel'))
    }
  ],
  start: startLaw
};

export default definition;
