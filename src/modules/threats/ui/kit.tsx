import cn from 'clsx';
import { ChevronDown } from 'lucide-react';
import { DAY, HOUR, MINUTE, useNow } from '@/kernel/clock';
import { usd } from '@/world/money';
import { ICON_PATHS } from '@/ui/brand-icons';
import type { ComponentProps, ReactNode } from 'react';
import type { Cents, Ms } from '@/contracts/common';
import type { ReportState, Severity } from '../engine/bounty';

export const STATE: Record<ReportState, { label: string; color: string }> = {
  new: { label: 'New', color: '#8e44ad' },
  triaged: { label: 'Triaged', color: '#e67e22' },
  'needs-more-info': { label: 'Needs more info', color: '#4a90e2' },
  resolved: { label: 'Resolved', color: '#609828' },
  informative: { label: 'Informative', color: '#a8a8a8' },
  duplicate: { label: 'Duplicate', color: '#a78260' },
  'not-applicable': { label: 'Not Applicable', color: '#ce3f4b' },
  spam: { label: 'Spam', color: '#555555' }
};

const PILL: Record<Severity | 'none', string> = {
  low: 'bg-[#ffe9ad] text-[#4d3a00]',
  medium: 'bg-[#ffcfae] text-[#5c2600]',
  high: 'bg-[#ffd6e8] text-[#66003b]',
  critical: 'bg-[#ffb3ba] text-[#5c0011]',
  none: 'bg-[#e7eaf0] text-[#3b3e55]'
};
const BAR: Record<Severity, { steps: number; color: string }> = {
  low: { steps: 1, color: '#f2b705' },
  medium: { steps: 2, color: '#f5822a' },
  high: { steps: 4, color: '#f0509b' },
  critical: { steps: 5, color: '#fb4d66' }
};
export const titled = (word: string): string => word[0].toUpperCase() + word.slice(1);

export const SeverityPill = ({ severity }: { severity: Severity | 'none' }): React.JSX.Element => (
  <span className={cn('inline-block rounded-full px-2.5 py-0.5 text-[14px]/5', PILL[severity])}>
    {titled(severity)}
  </span>
);

export const SeverityBar = ({ severity }: { severity: Severity }): React.JSX.Element => (
  <span className='inline-flex items-center gap-1.5 whitespace-nowrap'>
    <span aria-hidden className='flex gap-px'>
      {[1, 2, 3, 4, 5].map((step) => (
        <i
          key={step}
          className='block h-2.5 w-[5px] rounded-[2px]'
          style={{ background: step <= BAR[severity].steps ? BAR[severity].color : '#dfe2e9' }}
        />
      ))}
    </span>
    {titled(severity)}
  </span>
);

export const StateDot = ({ state }: { state: ReportState }): React.JSX.Element => (
  <span
    aria-hidden
    className='inline-block size-2.5 shrink-0 rounded-[3px]'
    style={{ background: STATE[state].color }}
  />
);

export const Mark = ({ size = 24, className }: { size?: number; className?: string }): React.JSX.Element => (
  <svg
    viewBox='0 0 24 24'
    width={size}
    height={size}
    fill='currentColor'
    className={className}
    role='img'
    aria-label='HackerOne'
  >
    <path d={ICON_PATHS.hackerone} />
  </svg>
);

export function Button({
  look = 'main',
  className,
  ...rest
}: ComponentProps<'button'> & { look?: 'main' | 'plain' }): React.JSX.Element {
  return (
    <button
      type='button'
      {...rest}
      className={cn(
        'inline-flex min-h-10 items-center justify-center gap-2 rounded-[4px] px-4 text-[15px] font-semibold disabled:opacity-45',
        look === 'main'
          ? 'bg-(--act) text-white hover:bg-[#2c2ae0]'
          : 'border border-[#7d8092] bg-white text-(--ink) hover:bg-[#f3f4f8]',
        className
      )}
    />
  );
}

const FIELD =
  'w-full rounded-[4px] border border-[#7d8092] bg-white px-3 text-[15px] text-(--ink) outline-none placeholder:text-[#8a8d9f] focus:border-(--act) focus:ring-1 focus:ring-(--act)';

export const Input = ({ className, ...rest }: ComponentProps<'input'>): React.JSX.Element => (
  <input {...rest} className={cn(FIELD, 'h-11', className)} />
);
export const TextArea = ({ className, ...rest }: ComponentProps<'textarea'>): React.JSX.Element => (
  <textarea {...rest} className={cn(FIELD, 'py-2.5 leading-snug', className)} />
);

export const Select = ({ className, children, ...rest }: ComponentProps<'select'>): React.JSX.Element => (
  <span className={cn('relative block', className)}>
    <select {...rest} className={cn(FIELD, 'h-11 appearance-none truncate pr-9')}>
      {children}
    </select>
    <ChevronDown size={18} className='pointer-events-none absolute top-3 right-2.5 text-[#a3a6b5]' />
  </span>
);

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
  <label className={cn('block', className)}>
    <span className='mb-1 block text-[15px] font-semibold'>{label}</span>
    {children}
    {hint && <span className='mt-1 block text-[13px] text-(--soft)'>{hint}</span>}
  </label>
);

export const Problem = ({ children }: { children: ReactNode }): React.JSX.Element | null =>
  children ? (
    <p
      role='alert'
      className='rounded-[4px] border border-[#f3b1ba] bg-[#ffeff1] px-3 py-2 text-[14px] text-[#8c1024]'
    >
      {children}
    </p>
  ) : null;

export const Card = ({
  title,
  children,
  className
}: {
  title?: string;
  children: ReactNode;
  className?: string;
}): React.JSX.Element => (
  <section className={cn('rounded-[4px] border border-[#e1e3ea] bg-white p-5', className)}>
    {title && <h2 className='mb-3 text-[21px] font-semibold'>{title}</h2>}
    {children}
  </section>
);

const ago = (ms: Ms): string => {
  const unit = (n: number, name: string): string => `${n} ${name}${n === 1 ? '' : 's'} ago`;
  if (ms < 2 * MINUTE) return 'just now';
  if (ms < HOUR) return unit(Math.round(ms / MINUTE), 'min');
  if (ms < DAY) return unit(Math.round(ms / HOUR), 'hr');
  return ms < 60 * DAY ? unit(Math.round(ms / DAY), 'day') : unit(Math.round(ms / (30 * DAY)), 'month');
};
/** 'Aug 14th (10 days ago)' */
export function Stamp({ at }: { at: Ms }): React.JSX.Element {
  const now = useNow(MINUTE);
  const date = new Date(at);
  const day = date.getDate();
  const nth =
    day % 10 === 1 && day !== 11
      ? 'st'
      : day % 10 === 2 && day !== 12
        ? 'nd'
        : day % 10 === 3 && day !== 13
          ? 'rd'
          : 'th';
  return (
    <time
      dateTime={date.toISOString()}
      title={date.toLocaleString()}
      className='text-[13px] whitespace-nowrap text-[#8a8d9f]'
    >
      {date.toLocaleDateString('en-US', { month: 'short' })} {day}
      {nth} ({ago(Math.max(0, now - at))})
    </time>
  );
}

export const longDate = (at: Ms): string => new Date(at).toLocaleDateString('en-US', { dateStyle: 'long' });

/** '1 day, 22 hours' */
export function span(ms: Ms): string {
  const part = (n: number, name: string): string => (n ? `${n} ${name}${n === 1 ? '' : 's'}` : '');
  const days = Math.floor(ms / DAY);
  const hours = Math.floor((ms % DAY) / HOUR);
  return (
    [part(days, 'day'), part(hours, 'hour')].filter(Boolean).join(', ') ||
    part(Math.max(1, Math.round(ms / MINUTE)), 'minute')
  );
}

/** '$600', and '$612.50' only where there are cents. */
export const price = (cents: Cents): string => usd(cents).replace(/\.00$/, '');

/** The payment methods in the colours of this site, whatever the theme of the phone. */
export const PAY_LOOK = {
  list: 'divide-y divide-(--line) overflow-hidden rounded-[4px] border border-[#7d8092] bg-white',
  add: 'flex w-full items-center gap-3 px-3 py-3 text-left text-[15px] font-medium text-(--blue)'
};
