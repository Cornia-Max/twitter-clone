import { createContext, useContext, useEffect, useRef } from 'react';
import cn from 'clsx';
import { brainAvailable } from '@/brain';
import { os } from '@/os/api';
import { Dialog } from '@/ui/dialog';
import { Spinner } from '@/ui/spinner';
import { whyNot, working } from '../../engine/inside/cast';
import { Outline } from '../chat/kit';
import look from '../console/look.module.css';
import type { ReactNode } from 'react';
import type { BrainProblem } from '@/brain';
import type { Holding } from '@/contracts/holdings';
import type { LabEntry } from '../../engine/race/labs';
import type { Colleague } from '../../engine/inside/state';

/** Which lab this is, and how to get around: paths are '/models', '/products', '/status'. */
export interface LabContext {
  lab: LabEntry;
  chair: Holding;
  go: (path: string, options?: { replace?: boolean }) => void;
}
export const Context = createContext<LabContext | null>(null);
export function useLab(): LabContext {
  const value = useContext(Context);
  if (!value) throw new Error('Outside of a lab');
  return value;
}

/** The lab's own colours where its console has some, a plain look for the others. */
export function useTheme(labId: string): string {
  const dark = os.use((s) => s.theme === 'dark');
  const key = labId === 'anthropic' || labId === 'openai' ? labId : 'google';
  return cn(
    look[key],
    dark && look[`${key}Dark`],
    // The browser draws its own parts (the calendar in a date field) in the same light.
    dark ? 'dark scheme-dark' : 'light scheme-light',
    'font-(family-name:--sans) text-(--ink)'
  );
}

export const Body = ({
  title,
  aside,
  text,
  children
}: {
  title: ReactNode;
  aside?: ReactNode;
  text?: ReactNode;
  children: ReactNode;
}): React.JSX.Element => (
  <div className='mx-auto w-full max-w-[860px] px-4 pt-5 pb-16 @3xl/app:px-8 @3xl/app:pt-9'>
    <header className='flex flex-wrap items-center gap-x-3 gap-y-2'>
      <h1 className='text-[length:var(--head)] leading-8 font-medium text-balance'>{title}</h1>
      <span className='flex-1' />
      {aside}
    </header>
    {text && <p className='mt-1 max-w-2xl text-[15px] leading-6 text-(--soft)'>{text}</p>}
    {children}
  </div>
);

/** A part of a page. Lines instead of boxes: most of it is read, not operated. */
export const Part = ({
  title,
  aside,
  children,
  className
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}): React.JSX.Element => (
  <section className={cn('mt-8', className)}>
    <div className='flex min-h-8 items-center justify-between gap-3 border-b border-(--line) pb-2'>
      <h2 className='text-[15px] leading-6 font-semibold'>{title}</h2>
      {aside}
    </div>
    {children}
  </section>
);

export const Invented = ({ name }: { name: string }): React.JSX.Element => (
  <p className='mt-4 rounded-lg bg-(--hover) px-3.5 py-2.5 text-[13px] leading-5 text-(--soft)'>
    Invented by this game. It says nothing about what really goes on at {name}, and the people in here do not
    exist.
  </p>
);

const STANCE = {
  for: { word: 'For it', look: 'text-(--good)' },
  against: { word: 'Against it', look: 'text-(--danger)' },
  torn: { word: 'Torn', look: 'text-(--soft)' }
} as const;

/** What somebody at the lab said, with who it was. */
export const Said = ({
  who,
  team,
  stance,
  text
}: {
  who: Colleague;
  team?: string;
  stance?: keyof typeof STANCE;
  text: string;
}): React.JSX.Element => (
  <li className='border-b border-(--line) py-3.5 last:border-0'>
    <p className='text-[15px] leading-[23px] text-pretty'>{text}</p>
    <p className='mt-1.5 flex flex-wrap gap-x-2 text-[13px] leading-5 text-(--soft)'>
      <span>
        <span className='font-medium text-(--ink)'>{who.name}</span>, {who.title}
      </span>
      {team && !who.title.toLowerCase().includes(team.toLowerCase()) && <span>{team}</span>}
      {stance && <span className={cn('font-medium', STANCE[stance].look)}>{STANCE[stance].word}</span>}
    </p>
  </li>
);

/** What Claude is being asked for right now, or why it could not be. */
export function Waiting({
  work,
  text,
  onAgain
}: {
  work: string;
  text: string;
  onAgain: () => void;
}): React.JSX.Element | null {
  const { state } = working.use((s) => ({ state: s.by[work] }));
  const again = useRef(onAgain);
  useEffect(() => void (again.current = onAgain));
  // Claude has been connected since then: nobody has to ask twice.
  const back = state === 'no_key' && brainAvailable('live');
  useEffect(() => {
    if (back) again.current();
  }, [back]);
  if (!state) return null;
  return state === 'busy' ? (
    <p role='status' className='flex items-center gap-2.5 py-5 text-[14px] text-(--soft)'>
      <Spinner size={16} /> {text}
    </p>
  ) : (
    <Trouble problem={state} onAgain={onAgain} />
  );
}
export const Trouble = ({
  problem,
  onAgain
}: {
  problem: BrainProblem;
  onAgain?: () => void;
}): React.JSX.Element => (
  <div role='alert' className='flex flex-wrap items-center gap-3 py-4 text-[14px]'>
    <span className='min-w-0 flex-1 basis-56 text-(--soft)'>{whyNot(problem)}</span>
    {onAgain && <Outline onClick={onAgain}>Try again</Outline>}
  </div>
);

export function Modal({
  title,
  children,
  onClose
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}): React.JSX.Element {
  const { lab } = useLab();
  const theme = useTheme(lab.id);
  return (
    <Dialog
      open
      onClose={onClose}
      label={title}
      className={cn(
        theme,
        'thin-scrollbar max-h-full w-full max-w-[460px]! overflow-y-auto rounded-2xl bg-(--menu)! p-6 text-[14px] leading-5 shadow-2xl'
      )}
    >
      <h2 className='mb-3 text-[17px] leading-6 font-semibold'>{title}</h2>
      {children}
    </Dialog>
  );
}

export const Labelled = ({
  label,
  hint,
  children,
  className
}: {
  label: string;
  hint?: ReactNode;
  children: ReactNode;
  className?: string;
}): React.JSX.Element => (
  <label className={cn('grid content-start gap-1.5', className)}>
    <span className='text-[14px] font-medium'>{label}</span>
    {children}
    {hint && <span className='text-[13px] leading-5 text-(--soft)'>{hint}</span>}
  </label>
);

export const longDay = (at: number): string =>
  new Date(at).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
