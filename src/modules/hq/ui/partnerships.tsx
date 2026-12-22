import { useMemo } from 'react';
import { accentOf, Console } from './kit';
import { PartnersPage } from './sections/partners';
import type { SurfaceProps } from '@/contracts/module';
import type { Firm } from '../engine/state';

const ACCENT = '#1f6f54';
/** The parts of the kit ask which company they belong to. Here it is the player in person, or whichever they choose. */
const MYSELF = { id: '', name: '', accent: ACCENT } as Firm;

/** The Partnerships app: the page every company console has, for people without a company and across all of them. */
export default function Partnerships({ path, navigate, back }: SurfaceProps): React.JSX.Element {
  const parts = useMemo(() => path.split('?')[0].split('/').filter(Boolean).map(decodeURIComponent), [path]);
  return (
    <Console value={{ firm: MYSELF, go: navigate, back, rest: parts }}>
      <div
        style={accentOf(ACCENT)}
        className='flex h-full flex-col bg-[#f7f8f9] font-sans text-[13px] text-[#1b1d21] @container/console dark:bg-[#131417] dark:text-[#e8eaed]'
      >
        <div className='h-[3px] shrink-0 bg-[var(--ac)]' />
        <main key={parts.join('/')} className='min-h-0 flex-1 overflow-y-auto'>
          <PartnersPage place={{ home: '/' }} rest={parts} />
        </main>
      </div>
    </Console>
  );
}
