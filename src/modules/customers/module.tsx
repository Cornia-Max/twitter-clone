import { lazy } from 'react';
import { provide } from '@/kernel/services';
import { findSite } from '@/os/api';
import { areaAt } from '@/world/account-desk/address';
import { startAccountDesk } from '@/world/account-desk/start';
import type { CustomerAreaProps } from './ui/area';
import type { ComponentType } from 'react';
import type { ModuleDef } from '@/contracts/module';

declare module '@/kernel/services' {
  interface Services {
    /** The customer area of organisations that have no app here, at an address of their own website. */
    customerArea: { at: (url: string) => boolean; view: ComponentType<CustomerAreaProps> };
  }
}

/** Every organisation keeps a record of the player as its customer; this one shows it on the website of the organisation. */
const definition: ModuleDef = {
  id: 'customers',
  start: () => {
    provide('customerArea', {
      // The sites that are built here have a login of their own; there the record has only its plain address.
      at: (url) =>
        !!areaAt(url) &&
        (/^\/(customer|file)(\/|$)/.test(new URL(url).pathname) || !findSite(new URL(url).hostname)),
      view: lazy(() => import('./ui/area'))
    });
    return startAccountDesk();
  }
};
export default definition;
