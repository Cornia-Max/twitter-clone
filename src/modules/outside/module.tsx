import { lazy } from 'react';
import { MINUTE } from '@/kernel/clock';
import { MARKS } from '@/ui/brand-marks';
import { settle, startOutside, tick } from './engine';
import type { ModuleDef } from '@/contracts/module';

const WALKER =
  'M13.5 5.5c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zM9.8 8.9 7 23h2.1l1.8-8 2.1 2v6h2v-7.5l-2.1-2 .6-3C14.8 12 16.8 13 19 13v-2c-1.9 0-3.5-1-4.3-2.4l-1-1.6c-.4-.6-1-1-1.7-1-.3 0-.5.1-.8.1L6 8.3V13h2V9.6l1.8-.7';

/** Somebody on their way: the walking figure of Material Icons (Apache 2.0) over a street that bends away. */
MARKS.outside = {
  viewBox: '0 0 24 24',
  mono: <path fill='currentColor' d={WALKER} />,
  art: (
    <>
      <path
        d='M1.5 24C4 17 9 15.5 14 14s8-4 8.5-9.5'
        stroke='#7ff0dc'
        strokeOpacity='.45'
        strokeWidth='4.5'
        strokeLinecap='round'
      />
      <path fill='#fff' d={WALKER} />
    </>
  )
};

/** The world outside the phone: places, travel, scenes the player acts out in person. */
const definition: ModuleDef = {
  id: 'outside',
  apps: [
    {
      id: 'outside',
      name: 'Outside',
      brand: 'outside',
      component: lazy(() => import('./ui/app')),
      preinstalled: true,
      home: '/'
    }
  ],
  start: startOutside,
  ticks: [{ everyMs: MINUTE / 2, run: tick }],
  catchUp: (_from, to) => settle(to)
};

export default definition;
