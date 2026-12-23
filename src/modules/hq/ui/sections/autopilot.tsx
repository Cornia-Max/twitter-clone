import cn from 'clsx';
import { ShipWheel } from 'lucide-react';
import { AutopilotPage, AutopilotSwitch, useAutopilotLine } from '@/ui/autopilot';
import { accentOf, LINE, QUIET, useConsole } from '../kit';

const THEME =
  '[--ap:var(--ac)] [--ap-on:var(--ac-on)] dark:[--ap:color-mix(in_oklab,var(--ac)_28%,white)] dark:[--ap-on:#101114]';

/** The deputy of the company, in the console it works with. */
export function Autopilot(): React.JSX.Element {
  const { firm } = useConsole();
  return <AutopilotPage companyId={firm.id} name={firm.name} style={accentOf(firm.accent)} theme={THEME} />;
}

/** The switch on top of the console: who decides here today. */
export function AutopilotBar(): React.JSX.Element {
  const { firm, go } = useConsole();
  const line = useAutopilotLine(firm.id);
  return (
    <section
      className={cn('mb-4 flex items-center rounded-[7px] border bg-white dark:bg-[#1a1c20]', LINE, THEME)}
    >
      <button
        type='button'
        onClick={() => go('/autopilot')}
        className='flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-[7px] px-3.5 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-(--ap)'
      >
        <ShipWheel size={21} strokeWidth={1.9} className='shrink-0 text-(--ap)' aria-hidden />
        <span className='min-w-0'>
          <span className='block text-[15px] font-semibold'>Autopilot</span>
          <span className={cn('block text-[13px] leading-[18px]', QUIET)}>{line}</span>
        </span>
      </button>
      <AutopilotSwitch companyId={firm.id} name={firm.name} className='mr-2' />
    </section>
  );
}
