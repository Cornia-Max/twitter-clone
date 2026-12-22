import cn from 'clsx';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import type { Engagement, MatterTask } from '../../engine/state';

export const INK = 'text-[#1e2635]';
export const SOFT = 'text-[#576c82]';
export const FIELD =
  'h-12 w-full rounded-[6px] border border-[#90a6bc] bg-white px-3 text-[16px] text-[#1e2635] outline-none focus:border-[#006cd8] focus:ring-1 focus:ring-[#006cd8]';

export const Button = ({
  second,
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { second?: boolean }): React.JSX.Element => (
  <button
    className={cn(
      'rounded-[6px] px-4 text-[16px] font-medium disabled:opacity-50',
      second
        ? 'border border-[#90a6bc] bg-white text-[#1e2635] hover:bg-[#f0f3f5]'
        : 'bg-[#006cd8] text-white hover:bg-[#005bb8]',
      className ?? 'h-11'
    )}
    {...rest}
  />
);

export const Card = ({
  className,
  children
}: {
  className?: string;
  children: ReactNode;
}): React.JSX.Element => (
  <section className={cn('rounded-[12px] border border-[#dde3e9] bg-white', className ?? 'p-4')}>
    {children}
  </section>
);

export const Initials = ({ name }: { name: string }): React.JSX.Element => (
  <span className='grid size-9 shrink-0 place-items-center rounded-full bg-[#a9dbff] text-[12px] font-medium text-[#0b3a63]'>
    {name
      .split(' ')
      .map((word) => word[0])
      .slice(0, 2)
      .join('')}
  </span>
);

export const Problem = ({ children }: { children: string }): React.JSX.Element | null =>
  children ? (
    <p role='alert' className='text-[14px] text-[#c20e2b]'>
      {children}
    </p>
  ) : null;

export const openTasks = (e: Engagement): MatterTask[] =>
  e.tasks.filter(({ doneAt }) => !doneAt).sort((a, b) => (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity));

/** Matter number as the firm writes it: '00392-Rivera'. */
export const matterNumber = (e: Engagement, client: string): string =>
  `${e.number}-${client.split(' ').pop()}`;

const DAY_NAME = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const DATE = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
export const weekday = (at: number): string => DAY_NAME.format(at);
export const date = (at: number): string => DATE.format(at);

/** 'Due today', 'Oct 5', and whether it is late. */
export function due(at: number, now: number): { text: string; late: boolean } {
  const days = Math.round(
    (new Date(at).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86_400_000
  );
  if (days < 0) return { text: `Overdue since ${date(at)}`, late: true };
  if (days === 0) return { text: 'Due today', late: true };
  return { text: days === 1 ? 'Due tomorrow' : date(at), late: false };
}
