import { useState } from 'react';
import cn from 'clsx';
import { ChevronDown, ExternalLink, HeartHandshake, X } from 'lucide-react';
import { FIND_A_HELPLINE, forcesText, helpShown, realHelp } from '@/world/emergency-numbers';

/**
 * Where help really is. Nothing here dials: the page may be open on a real phone, and a slip of the thumb in a game
 * must not reach a real control room.
 */
export function RealHelpCard({ onClose }: { onClose?: () => void }): React.JSX.Element {
  const { country, numbers, crisis } = realHelp();
  return (
    <section
      role='alert'
      aria-label='Real help'
      className='relative rounded-3xl bg-[#fff7e6] p-4 text-left font-google text-[#2b2100] shadow-[0_2px_12px_rgba(0,0,0,.25)]'
    >
      <h2 className='flex items-center gap-2 pr-8 text-[16px] font-medium'>
        <HeartHandshake size={20} aria-hidden /> Is this about you, for real?
      </h2>
      <p className='mt-1.5 text-[14px] leading-snug'>
        This is a game. It cannot send anybody to you. Please use your real phone now:
      </p>
      <ul className='mt-2.5 space-y-1.5 text-[14px]'>
        {numbers.map(({ number, forces }) => (
          <li key={number} className='flex items-baseline gap-2.5'>
            <b className='min-w-14 text-[20px] leading-6 tabular-nums'>{number}</b>
            <span>
              {forcesText(forces)}
              {country && `, ${country}`}
            </span>
          </li>
        ))}
        {crisis && (
          <li className='leading-snug'>
            <b className='text-[17px] whitespace-nowrap tabular-nums'>{crisis.number}</b>{' '}
            <span>{crisis.name}. They listen, day and night.</span>
          </li>
        )}
      </ul>
      <a
        href={`https://${FIND_A_HELPLINE}`}
        target='_blank'
        rel='noopener noreferrer'
        className='mt-3 inline-flex min-h-11 items-center gap-1.5 rounded-full bg-[#5b4300] px-4 text-[14px] font-medium text-white outline-offset-2 focus-visible:outline-2 focus-visible:outline-[#5b4300]'
      >
        {FIND_A_HELPLINE} <ExternalLink size={15} aria-hidden />
      </a>
      {onClose && (
        <button
          type='button'
          aria-label='Close'
          onClick={onClose}
          className='absolute top-2 right-2 grid size-11 place-items-center rounded-full hover:bg-black/5 focus-visible:bg-black/10'
        >
          <X size={20} />
        </button>
      )}
    </section>
  );
}

/** The one line that belongs on every screen that looks like a way to an emergency number. */
export function SimulatedEmergency({
  dark,
  what = 'call',
  className
}: {
  dark?: boolean;
  /** 'call' while one is running, 'phone' before. */
  what?: 'call' | 'phone' | 'texts';
  className?: string;
}): React.JSX.Element {
  const shown = helpShown.use((s) => s.for);
  const [asked, setAsked] = useState(false);
  const open = asked || !!shown;
  const close = (): void => {
    setAsked(false);
    helpShown.set((s) => void (s.for = null));
  };
  return (
    <div className={className}>
      {open ? (
        <RealHelpCard onClose={close} />
      ) : (
        <button
          type='button'
          onClick={() => setAsked(true)}
          className={cn(
            'mx-auto block w-full max-w-[34rem] rounded-2xl px-4 py-2 text-center font-google text-[12.5px] leading-snug outline-none focus-visible:ring-2',
            dark
              ? 'bg-white/10 text-white/90 hover:bg-white/15 focus-visible:ring-white'
              : 'bg-black/5 text-black/75 hover:bg-black/8 focus-visible:ring-black/50 dark:bg-white/10 dark:text-white/85'
          )}
        >
          {what === 'call'
            ? 'Simulated call: nobody real is alerted. In a real emergency, use your real phone. '
            : what === 'texts'
              ? 'Simulated: these texts reach nobody real. In a real emergency, use your real phone. '
              : 'Simulated phone: these calls alert nobody real. In a real emergency, use your real phone. '}
          <span className='font-medium whitespace-nowrap underline underline-offset-2'>
            Real help <ChevronDown size={13} className='-mt-0.5 inline' aria-hidden />
          </span>
        </button>
      )}
    </div>
  );
}
