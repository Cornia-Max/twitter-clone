import { Activity, Box, SlidersHorizontal } from 'lucide-react';
import { openApp } from '@/os/api';
import { offerDoors } from '@/world/console-sections';
import { LABS } from '../race/labs';
import { PAGES } from '../status';
import { chairOf } from './lab';

/** Puts the lab's pages into the console of the company that runs it. */
export const startDoors = (): void =>
  offerDoors('ailabs', (companyId) =>
    LABS.filter(({ id }) => chairOf(id)?.companyId === companyId).flatMap(({ id }) => [
      {
        id: 'internal-models',
        label: 'Internal models',
        icon: Box,
        group: 'Product',
        open: () => openApp('lab', `/${id}/models`)
      },
      {
        id: 'products',
        label: 'Products and prices',
        icon: SlidersHorizontal,
        group: 'Product',
        open: () => openApp('lab', `/${id}/products`)
      },
      ...(PAGES.some(({ labId }) => labId === id)
        ? [
            {
              id: 'status',
              label: 'Status page',
              icon: Activity,
              group: 'Product',
              open: () => openApp('lab', `/${id}/status`)
            }
          ]
        : [])
    ])
  );
