import { lazy } from 'react';
import { startCompany } from './engine';
import type { ModuleDef } from '@/contracts/module';

const Company = lazy(() => import('./ui'));

/** A company from the sofa: a logo, a name, a signature. The register behind it is the one Atlas and the state use. */
const definition: ModuleDef = {
  id: 'company',
  apps: [
    {
      id: 'company',
      name: 'Company',
      brand: 'company',
      component: Company,
      home: '/',
      chrome: 'auto',
      preinstalled: true,
      store: {
        developer: 'Company',
        category: 'Business',
        rating: 0,
        reviews: 'No reviews yet',
        downloads: '0+',
        sizeMb: 11,
        summary: 'Start a company from your phone',
        description:
          'Add a logo, type a name, sign. It is registered in Delaware on the spot, or in any other country with its own forms, fees and offices, with a tax number and all its papers.\n\n• Checks the name while you type\n• LLC, Limited, GmbH and what else there is\n• Papers in Files and in your mail\n• Change the logo or the name later, keep several companies, close one\n\nThis app exists only in this world. The companies it registers have no legal effect.'
      }
    }
  ],
  start: startCompany
};
export default definition;
