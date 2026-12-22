import { useState } from 'react';
import cn from 'clsx';
import { CircleArrowDown, HardDriveDownload, History, Sparkles, X } from 'lucide-react';
import { keeping } from '@/kernel/keep';
import { openApp, toast } from '../api';
import { whenUnlocked } from './lock';
import { askForFileLater, saveFile, useFileWanted } from './save-file';
import { installUpdate, lossInWords, PROBLEMS, remindLater, update, versions } from './updates';
import type { LucideIcon } from 'lucide-react';

interface Note {
  icon: LucideIcon;
  title: string;
  detail?: string;
  label: string;
  act: () => void;
  /** What the cross says and does. */
  closing: string;
  close: () => void;
}

const clockTime = (at: number): string =>
  new Date(at).toLocaleString([], {
    ...(new Date(at).toDateString() !== new Date().toDateString() && { month: 'short', day: 'numeric' }),
    hour: 'numeric',
    minute: '2-digit'
  });

/** The most important thing the phone itself has to say. */
function useNote(locked: boolean): { note: Note | null; busy: boolean } {
  const { ready, quiet, problem, loss } = update.use((s) => ({
    ready: s.ready,
    quiet: s.quietUntil > 0,
    problem: s.problem,
    loss: s.loss
  }));
  const unread = versions.use((s) => s.unread);
  const rescuedFrom = keeping.use((s) => s.rescuedFrom);
  const wanted = useFileWanted();
  const [busy, setBusy] = useState(false);

  const file = (): void => {
    if (busy) return;
    setBusy(true);
    void saveFile()
      .then(
        ({ name }) => toast(`Saved ${name} in your downloads`),
        (error: Error) => toast(`The file could not be made: ${error.message}`)
      )
      .finally(() => setBusy(false));
  };
  const rescueRead = (): void => keeping.set((s) => void (s.rescuedFrom = 0));

  if (ready && !quiet)
    return {
      busy,
      note: {
        icon: CircleArrowDown,
        title: 'System update ready',
        detail: problem ? PROBLEMS[problem] : lossInWords(loss),
        label: 'Restart',
        act: () => void installUpdate(),
        closing: 'Later',
        close: remindLater
      }
    };
  // On the lock screen the notifications say the rest already.
  if (locked) return { busy, note: null };
  if (rescuedFrom)
    return {
      busy,
      note: {
        icon: History,
        title: 'Your world is back',
        detail: `Your browser had deleted it. This is the copy from ${clockTime(rescuedFrom)}.`,
        label: busy ? 'Saving' : 'Save file',
        act: () => {
          file();
          rescueRead();
        },
        closing: 'Close',
        close: rescueRead
      }
    };
  if (unread)
    return {
      busy,
      note: {
        icon: Sparkles,
        title: 'Your phone was updated',
        label: 'What is new',
        act: () => whenUnlocked(() => openApp('settings', '/system/whats-new', 'notification')),
        closing: 'Close',
        close: () => versions.set((s) => void (s.unread = false))
      }
    };
  if (wanted)
    return {
      busy,
      note: {
        icon: HardDriveDownload,
        title: 'Keep your world safe',
        detail: 'Save it to a file on this phone.',
        label: busy ? 'Saving' : 'Save file',
        act: file,
        closing: 'Later',
        close: askForFileLater
      }
    };
  return { busy, note: null };
}

/**
 * One line above the dock and on the lock screen: a new version is ready, or has just been installed, or the world
 * should be put into a file. It stays where a notification would be swiped past.
 */
export function UpdateStrip({
  locked = false,
  className
}: {
  locked?: boolean;
  className?: string;
}): React.JSX.Element | null {
  const { note, busy } = useNote(locked);
  if (!note) return null;
  const { icon: Icon, title, detail, label, act, closing, close } = note;
  return (
    <div className={cn('mx-auto w-full max-w-[520px] shrink-0 px-5 pb-1.5 font-google', className)}>
      <div
        role='status'
        className='flex min-h-[52px] items-center gap-3 rounded-[26px] bg-[#f3f4f9] py-1.5 pr-1.5 pl-4 text-neutral-900 shadow-[0_2px_10px_rgb(0_0_0/.18)] dark:bg-[#23262d] dark:text-[#e6e7f2]'
      >
        <span className='shrink-0 text-[var(--accent)]'>
          <Icon size={22} />
        </span>
        <span className='min-w-0 flex-1'>
          <span className='block text-[14px] leading-5 font-medium'>{title}</span>
          {detail && <span className='block text-[12.5px] leading-[17px] opacity-80'>{detail}</span>}
        </span>
        <button
          disabled={busy}
          className='h-10 shrink-0 rounded-full bg-[var(--accent)] px-4 text-[14px] font-medium text-[var(--on-accent)] outline-offset-2 outline-[var(--accent)] focus-visible:outline-2 disabled:opacity-60'
          onClick={act}
        >
          {label}
        </button>
        <button
          aria-label={closing}
          className='-ml-1.5 grid h-10 w-10 shrink-0 place-items-center rounded-full outline-[var(--accent)] hover:bg-current/8 focus-visible:outline-2'
          onClick={close}
        >
          <X size={18} />
        </button>
      </div>
    </div>
  );
}
