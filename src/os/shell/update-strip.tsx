import cn from 'clsx';
import { CircleArrowDown, Sparkles, X } from 'lucide-react';
import { openApp } from '../api';
import { whenUnlocked } from './lock';
import { installUpdate, lossInWords, PROBLEMS, remindLater, update, versions } from './updates';

/**
 * One line above the dock and on the lock screen: a new version is ready, or has just been installed. It stays where a
 * notification would be swiped past.
 */
export function UpdateStrip({
  locked,
  className
}: {
  locked?: boolean;
  className?: string;
}): React.JSX.Element | null {
  const { ready, quiet, problem, loss } = update.use((s) => ({
    ready: s.ready,
    quiet: s.quietUntil > 0,
    problem: s.problem,
    loss: s.loss
  }));
  const unread = versions.use((s) => s.unread);
  const waiting = ready && !quiet;
  // On the lock screen the notification says it already.
  if (!waiting && (!unread || locked)) return null;
  const detail = waiting ? (problem ? PROBLEMS[problem] : lossInWords(loss)) : '';
  const act = (): void => {
    if (waiting) void installUpdate();
    else whenUnlocked(() => openApp('settings', '/system/whats-new', 'notification'));
  };
  const close = (): void => {
    if (waiting) remindLater();
    else versions.set((s) => void (s.unread = false));
  };
  return (
    <div className={cn('mx-auto w-full max-w-[520px] shrink-0 px-5 pb-1.5 font-google', className)}>
      <div
        role='status'
        className='flex min-h-[52px] items-center gap-3 rounded-[26px] bg-[#f3f4f9] py-1.5 pr-1.5 pl-4 text-neutral-900 shadow-[0_2px_10px_rgb(0_0_0/.18)] dark:bg-[#23262d] dark:text-[#e6e7f2]'
      >
        <span className='shrink-0 text-[var(--accent)]'>
          {waiting ? <CircleArrowDown size={22} /> : <Sparkles size={22} />}
        </span>
        <span className='min-w-0 flex-1'>
          <span className='block text-[14px] leading-5 font-medium'>
            {waiting ? 'System update ready' : 'Your phone was updated'}
          </span>
          {detail && <span className='block text-[12.5px] leading-[17px] opacity-80'>{detail}</span>}
        </span>
        <button
          className='h-10 shrink-0 rounded-full bg-[var(--accent)] px-4 text-[14px] font-medium text-[var(--on-accent)] outline-offset-2 outline-[var(--accent)] focus-visible:outline-2'
          onClick={act}
        >
          {waiting ? 'Restart' : 'What is new'}
        </button>
        <button
          aria-label={waiting ? 'Later' : 'Close'}
          className='-ml-1.5 grid h-10 w-10 shrink-0 place-items-center rounded-full outline-[var(--accent)] hover:bg-current/8 focus-visible:outline-2'
          onClick={close}
        >
          <X size={18} />
        </button>
      </div>
    </div>
  );
}
