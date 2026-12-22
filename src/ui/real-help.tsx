import { useState } from 'react';
import cn from 'clsx';
import { ChevronDown, ExternalLink, HeartHandshake, X } from 'lucide-react';
import { clock } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { FIND_A_HELPLINE, forcesText, helpShown, onlyPlaying, realHelp } from '@/world/emergency-numbers';
import type { Id } from '@/contracts/common';
import type {} from '@/contracts/system';

/**
 * Where help really is. Nothing here dials: the page may be open on a real phone, and a slip of the thumb in a game
 * must not reach a real control room.
 */
export function RealHelpCard({
  onClose,
  onPlaying,
  compact
}: {
  onClose?: () => void;
  /** Offered when the card came up by itself: it was only meant for the game. */
  onPlaying?: () => void;
  /** Leaves room for the conversation it belongs to. */
  compact?: boolean;
}): React.JSX.Element {
  const { country, numbers, crisis } = realHelp();
  return (
    <section
      role='alert'
      aria-label='Real help'
      className={cn(
        'relative rounded-3xl bg-[#fff7e6] text-left font-google text-[#2b2100] shadow-[0_2px_12px_rgba(0,0,0,.25)]',
        compact ? 'p-3.5' : 'p-4'
      )}
    >
      <h2 className={cn('flex items-center gap-2 pr-9 font-medium', compact ? 'text-[15px]' : 'text-[16px]')}>
        <HeartHandshake size={20} aria-hidden /> Is this about you, for real?
      </h2>
      <p className={cn('leading-snug', compact ? 'mt-1 text-[13px]' : 'mt-1.5 text-[14px]')}>
        This is a game. It cannot send anybody to you. Please use your real phone now:
      </p>
      <ul
        className={cn(
          compact ? 'mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-[13px]' : 'mt-2.5 space-y-1.5 text-[14px]'
        )}
      >
        {numbers.map(({ number, forces }) => (
          <li key={number} className={cn('flex items-baseline', compact ? 'gap-1.5' : 'gap-2.5')}>
            <b className={cn('leading-6 tabular-nums', compact ? 'text-[18px]' : 'min-w-14 text-[20px]')}>
              {number}
            </b>
            <span>
              {forcesText(forces)}
              {country && !compact && `, ${country}`}
            </span>
          </li>
        ))}
        {crisis && (
          <li className='leading-snug'>
            <b className='text-[17px] whitespace-nowrap tabular-nums'>{crisis.number}</b>{' '}
            <span>
              {crisis.name}. They listen{!compact && ', day and night'}.
            </span>
          </li>
        )}
      </ul>
      <div className={cn('flex flex-wrap items-center gap-2', compact ? 'mt-2' : 'mt-3')}>
        <a
          href={`https://${FIND_A_HELPLINE}`}
          target='_blank'
          rel='noopener noreferrer'
          className='inline-flex min-h-11 items-center gap-1.5 rounded-full bg-[#5b4300] px-4 text-[14px] font-medium text-white outline-offset-2 focus-visible:outline-2 focus-visible:outline-[#5b4300]'
        >
          {FIND_A_HELPLINE} <ExternalLink size={15} aria-hidden />
        </a>
        {onPlaying && (
          <button
            type='button'
            onClick={onPlaying}
            className='min-h-11 rounded-full border border-[#5b4300]/50 px-4 text-[14px] font-medium outline-offset-2 hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-[#5b4300]'
          >
            It was for the game
          </button>
        )}
      </div>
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
  about,
  className
}: {
  dark?: boolean;
  /** 'call' while one is running, 'phone' before. */
  what?: 'call' | 'phone' | 'texts';
  /** The call or conversation this screen shows. What was said in another one does not open the card here. */
  about?: Id;
  className?: string;
}): React.JSX.Element {
  const shown = helpShown.use((s) => s.for);
  const [asked, setAsked] = useState(false);
  const raised = about !== undefined && shown === about;
  const close = (): void => {
    setAsked(false);
    if (raised) helpShown.set((s) => void (s.for = null));
  };
  return (
    <div className={className}>
      {asked || raised ? (
        <RealHelpCard
          onClose={close}
          compact={what !== 'phone'}
          onPlaying={
            raised
              ? () => {
                  setAsked(false);
                  onlyPlaying(about, clock.now());
                  tryService('calls')?.goOn?.(
                    about,
                    'The line was quiet for a moment. The caller is still there: go on where the call was.'
                  );
                }
              : undefined
          }
        />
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
