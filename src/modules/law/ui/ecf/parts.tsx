import cn from 'clsx';
import { SimMark } from '@/ui/sim-mark';
import { signOut } from '@/world/accounts';
import styles from '../law.module.css';
import type { SurfaceProps } from '@/contracts/module';
import type { Skin } from '../forms';

/** Forms in CM/ECF: system fields on pale yellow. */
export const ECF: Skin = {
  form: 'max-w-3xl space-y-3 border-[5px] border-[#ccc] bg-[#ffffcc] p-3 text-[13.3px]',
  row: 'grid gap-1 @2xl:grid-cols-[170px_1fr] @2xl:gap-3',
  label: 'pt-0.5',
  field: `${styles.field} w-full max-w-md`,
  area: `${styles.field} w-full`,
  button: styles.system,
  second: styles.system,
  error: 'font-bold text-[#cc0000]',
  note: 'text-[13px] text-[#333]'
};

const ITEMS: [name: string, to: string][] = [
  ['Query', '/cgi-bin/iquery.pl'],
  ['Reports', '/reports'],
  ['Civil', '/civil'],
  ['Utilities', '/utilities'],
  ['Help', '/help']
];

export const Bar = ({ navigate }: Pick<SurfaceProps, 'navigate'>): React.JSX.Element => (
  <nav
    className={cn(
      styles.arial,
      'sticky top-0 z-10 flex min-h-[43px] shrink-0 flex-wrap items-center gap-x-2 gap-y-1 bg-[#0000a0] pr-2 text-[12.5px] font-bold text-white @2xl:gap-x-16 @2xl:text-[14.5px]'
    )}
  >
    <button
      aria-label='CM/ECF'
      className='flex h-[43px] items-center gap-0.5 pl-1'
      onClick={() => navigate('/')}
    >
      <span className='-rotate-90 text-[13px] leading-none tracking-tighter'>CM</span>
      <span className='-ml-1.5 text-[34px] leading-none tracking-[-1px] [text-shadow:2px_2px_1px_#000060]'>
        ECF
      </span>
    </button>
    {ITEMS.map(([name, to]) => (
      <button key={name} className='hover:text-[#ffff99]' onClick={() => navigate(to)}>
        <span className='underline'>{name[0]}</span>
        {name.slice(1)}
      </button>
    ))}
    <button className='hover:text-[#ffff99]' onClick={() => signOut('pacer')}>
      Logout
    </button>
    <SimMark provenance='simulated' className='ml-auto' />
  </nav>
);
