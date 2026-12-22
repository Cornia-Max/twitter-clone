import { lazy } from 'react';
import { startDeals } from './engine/start';
import type { ModuleDef } from '@/contracts/module';

const Docusign = lazy(() => import('./ui'));

/** Contracts: drafting, signing in Docusign, keeping them, and what happens when somebody does not. */
const definition: ModuleDef = {
  id: 'deals',
  apps: [
    {
      id: 'docusign',
      name: 'Docusign',
      brand: 'docusign',
      component: Docusign,
      store: {
        developer: 'DocuSign',
        category: 'Business',
        rating: 4.7,
        reviews: '217K reviews',
        downloads: '10M+',
        sizeMb: 112,
        summary: 'Sign, send and manage documents from anywhere',
        description:
          'Docusign is how contracts get signed.\n\n\u2022 Review and sign documents that others send you\n\u2022 Draw your signature or pick a style\n\u2022 Send your own documents and see who signed\n\u2022 Get a plain summary of any agreement and ask questions about it\n\u2022 Keep track of duties, deadlines and payments after signing',
        contentRating: 'Everyone'
      }
    }
  ],
  sites: [
    {
      hosts: [
        'app.docusign.com',
        'account.docusign.com',
        'apps.docusign.com',
        'docusign.com',
        'www.docusign.com',
        'docusign.net',
        'www.docusign.net'
      ],
      title: 'Docusign',
      brand: 'docusign',
      component: Docusign,
      appId: 'docusign'
    }
  ],
  start: startDeals
};

export default definition;
