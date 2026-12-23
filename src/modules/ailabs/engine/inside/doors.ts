import { Activity, Box, CalendarRange, Hammer, MessagesSquare, SlidersHorizontal } from 'lucide-react';
import { openApp } from '@/os/api';
import { offerDoors, offerFront } from '@/world/console-sections';
import { productOf, rulesOf } from '../chat/rules';
import { LABS } from '../race/labs';
import { PAGES } from '../status';
import { carryOutAll } from './change';
import { chairOf } from './lab';
import { productOfLab } from './launch';

/** Puts the lab's pages into the console of the company that runs it. */
export function startDoors(): void {
  offerFront('ailabs', (companyId) =>
    LABS.filter(({ id }) => chairOf(id)?.companyId === companyId).flatMap(({ id }) => {
      const app = productOfLab(id);
      if (!app) return [];
      const { name } = productOf(app.id);
      const rules = rulesOf(app.id);
      return [
        {
          id: 'welcome',
          label: `Greeting in ${name}`,
          what: `the greeting on the first screen of the ${name} app`,
          now: rules.welcome,
          rule: 'at most 8 words; empty brings the usual greeting back',
          put: (text: string) => void carryOutAll(id, [{ kind: 'welcome', text }])
        },
        {
          id: 'banner',
          label: `Line across the top of ${name}`,
          what: `a line across the top of the ${name} app`,
          now: rules.banner,
          rule: 'one sentence; empty takes it off',
          put: (text: string) => void carryOutAll(id, [{ kind: 'banner', text }])
        },
        {
          id: 'accent',
          label: `Colour of the buttons in ${name}`,
          what: `the colour of the buttons in the ${name} app, not of the website`,
          now: rules.accent,
          rule: 'as #rrggbb; empty brings the usual colour back',
          put: (text: string) => void carryOutAll(id, [{ kind: 'accent', colour: text }])
        }
      ];
    })
  );
  offerDoors('ailabs', (companyId) =>
    LABS.filter(({ id }) => chairOf(id)?.companyId === companyId).flatMap(({ id }) => [
      {
        id: 'engineers',
        label: 'Talk to the engineers',
        icon: Hammer,
        group: 'Product',
        first: productOfLab(id) ? 'Order something new and see it arrive' : 'Ask what they are building',
        open: () => openApp('lab', `/${id}/team`)
      },
      ...(productOfLab(id)
        ? [
            {
              id: 'messages',
              label: 'What people write to it',
              icon: MessagesSquare,
              group: 'Product' as const,
              first: 'Read whole chats, answer, hand on',
              open: () => openApp('lab', `/${id}/messages`)
            }
          ]
        : []),
      {
        id: 'lineup',
        label: 'Line-up',
        icon: CalendarRange,
        group: 'Product',
        first: 'Plan a new model: name, purpose, price, day',
        open: () => openApp('lab', `/${id}/lineup`)
      },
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
}
