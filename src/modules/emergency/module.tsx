import { lazy, Suspense } from 'react';
import { RealHelpCard } from '@/ui/real-help';
import { startEmergency } from './engine';
import type { ModuleDef } from '@/contracts/module';

const Safety = lazy(() => import('./ui/safety'));
const Dialler = lazy(() => import('./ui/dialler'));

/** Emergency numbers: who picks up, who comes, what is there, and what comes of it. */
const definition: ModuleDef = {
  id: 'emergency',
  apps: [
    {
      id: 'safety',
      name: 'Safety',
      brand: 'safety',
      component: Safety,
      preinstalled: true,
      store: {
        developer: 'Google LLC',
        category: 'Tools',
        rating: 4.0,
        reviews: '26K reviews',
        downloads: '100M+',
        sizeMb: 18,
        summary: 'Be prepared for an emergency',
        description:
          'Safety helps you to be prepared and to get help fast.\n\n\u2022 Write down your blood type, allergies and medication for whoever helps you\n\u2022 Choose the people who hear from your phone in an emergency\n\u2022 Start Emergency SOS: it calls for help and texts your contacts where you are\n\u2022 Read what came of your calls, with report numbers',
        contentRating: 'Everyone'
      }
    }
  ],
  start: () =>
    startEmergency({
      dialler: (close) => (
        <Suspense fallback={null}>
          <Dialler close={close} />
        </Suspense>
      ),
      help: (close) => (
        <div className='px-4 pb-6'>
          <RealHelpCard onClose={close} />
        </div>
      )
    })
};

export default definition;
