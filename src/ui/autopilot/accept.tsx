import cn from 'clsx';
import { setAccept, usePilot } from '@/world/autopilot';
import { CARD, QUIET } from './tone';
import { Toggle } from './switch';

/** Whether it still asks at all. */
export function Accept({ companyId, name }: { companyId: string; name: string }): React.JSX.Element {
  const on = !!usePilot(companyId)?.accept;
  return (
    <section className={cn('mx-3 flex items-center gap-3 py-3.5 pr-3 pl-5', CARD)}>
      <span className='min-w-0 flex-1'>
        <span className='block text-[17px] leading-[22px] font-semibold'>Accept by itself</span>
        <span className={cn('block pt-0.5 text-[14px] leading-5', QUIET)}>
          Autopilot also answers what it would normally ask you. Big things too: loans, shares, letting people
          go.
        </span>
      </span>
      <Toggle on={on} label='Accept by itself' onChange={(next) => setAccept(companyId, name, next)} />
    </section>
  );
}
