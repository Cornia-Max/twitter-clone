import { createContext, useContext, useId, useState } from 'react';
import cn from 'clsx';
import { ChevronDown, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { ICON_PATHS } from '@/ui/brand-icons';
import { Avatar } from '@/ui/avatar';
import { Dialog } from '@/ui/dialog';
import { useActor } from '@/world/actors';
import { dayText, parseDay } from '../../engine/worktime';
import look from './gusto.module.css';
import type { Id } from '@/contracts/common';
import type { SurfaceProps } from '@/contracts/module';

export { look };

/* ----------------------------------------------------- navigation ------------------------------------------------- */

export const GustoNav = createContext<Pick<SurfaceProps, 'path' | 'navigate' | 'back'> | null>(null);
export function useNav(): Pick<SurfaceProps, 'path' | 'navigate' | 'back'> {
  const nav = useContext(GustoNav);
  if (!nav) throw new Error('Gusto screens need their navigation');
  return nav;
}
export function To({
  to,
  className,
  children,
  ...rest
}: { to: string } & Omit<React.ComponentProps<'a'>, 'href'>): React.JSX.Element {
  const { navigate } = useNav();
  return (
    <a
      {...rest}
      href={to}
      draggable={false}
      className={className ?? LINK}
      onClick={(event) => {
        event.preventDefault();
        navigate(to);
      }}
    >
      {children}
    </a>
  );
}
export const LINK = 'font-semibold text-(--g-teal) underline underline-offset-3 hover:text-(--g-deep)';

export const Wordmark = ({ className = 'h-[26px]' }: { className?: string }): React.JSX.Element => (
  <svg viewBox='0 7.3 24 9.4' role='img' aria-label='Gusto' className={className} fill='#f45d48'>
    <path d={ICON_PATHS.gusto} />
  </svg>
);

/* ------------------------------------------------------- pieces -------------------------------------------------- */

type Look = 'fill' | 'line' | 'link' | 'danger';
const BUTTON: Record<Look, string> = {
  fill: 'bg-(--g-teal) text-white hover:bg-(--g-deep)',
  line: 'border border-(--g-edge) bg-white text-(--g-text) hover:bg-(--g-box)',
  link: 'px-1 text-(--g-text) underline underline-offset-4 hover:text-(--g-teal)',
  danger: 'bg-(--g-red) text-white hover:brightness-90'
};
export const Btn = ({
  look: kind = 'fill',
  className,
  ...rest
}: { look?: Look } & React.ComponentProps<'button'>): React.JSX.Element => (
  <button
    type='button'
    {...rest}
    className={cn(
      'inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-md px-4 text-[15px] font-semibold transition-colors',
      'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black disabled:pointer-events-none disabled:opacity-45',
      BUTTON[kind],
      className
    )}
  />
);

export function Page({
  title,
  text,
  action,
  up,
  children,
  wide
}: {
  title: React.ReactNode;
  text?: React.ReactNode;
  action?: React.ReactNode;
  /** The page above this one. */
  up?: { to: string; label: string };
  children: React.ReactNode;
  wide?: boolean;
}): React.JSX.Element {
  return (
    <div
      className={cn(
        'mx-auto w-full px-4 pt-5 pb-10 @4xl:px-8 @4xl:pt-8',
        wide ? 'max-w-[1240px]' : 'max-w-[960px]'
      )}
    >
      {up && (
        <To
          to={up.to}
          className='mb-3 inline-flex items-center gap-1 text-[14px] font-semibold text-(--g-soft) hover:text-(--g-teal)'
        >
          <ChevronLeft size={18} /> {up.label}
        </To>
      )}
      <header className='mb-5 flex flex-wrap items-start justify-between gap-3'>
        <div className='min-w-0'>
          <h1 className='text-[26px] leading-8 font-semibold'>{title}</h1>
          {text && <p className='mt-1.5 max-w-[68ch] text-[15px] leading-6 text-(--g-soft)'>{text}</p>}
        </div>
        {action && <div className='flex flex-wrap gap-2'>{action}</div>}
      </header>
      {children}
    </div>
  );
}
export const Title = ({
  children,
  action
}: {
  children: React.ReactNode;
  action?: React.ReactNode;
}): React.JSX.Element => (
  <div className='mt-8 mb-3 flex min-h-8 items-center justify-between gap-3 first:mt-0'>
    <h2 className='text-[18px] leading-6 font-semibold'>{children}</h2>
    {action}
  </div>
);
export const Card = ({ className, ...rest }: React.ComponentProps<'div'>): React.JSX.Element => (
  <div {...rest} className={cn('rounded-md border border-(--g-line) bg-white', className)} />
);

/** One line that leads somewhere, like the to-dos on the home page. */
export function Task({
  icon,
  title,
  text,
  to,
  onClick,
  urgent
}: {
  icon: React.ReactNode;
  title: React.ReactNode;
  text?: React.ReactNode;
  to?: string;
  onClick?: () => void;
  urgent?: boolean;
}): React.JSX.Element {
  const { navigate } = useNav();
  return (
    <button
      type='button'
      onClick={onClick ?? (() => to && navigate(to))}
      className={cn(
        'flex w-full items-center gap-4 rounded-md border px-4 py-3.5 text-left transition-colors',
        urgent
          ? 'border-(--g-red) bg-(--g-warm)'
          : 'border-(--g-line) hover:border-(--g-teal) hover:bg-[#f9fdfc]'
      )}
    >
      <span
        className={cn(
          'grid size-10 shrink-0 place-items-center rounded-full',
          urgent ? 'bg-(--g-red) text-white' : 'bg-(--g-tint) text-(--g-teal)'
        )}
      >
        {icon}
      </span>
      <span className='min-w-0 flex-1'>
        <b className='block text-[15px] leading-5 font-semibold'>{title}</b>
        {text && (
          <span className='mt-0.5 line-clamp-2 block text-[14px] leading-5 text-(--g-soft)'>{text}</span>
        )}
      </span>
      <ChevronRight size={20} className='shrink-0 text-(--g-teal)' />
    </button>
  );
}

/** Label and value, with a line between the pairs. */
export function Facts({
  rows
}: {
  rows: ([label: React.ReactNode, value: React.ReactNode] | false | null | undefined)[];
}): React.JSX.Element {
  return (
    <dl>
      {rows.map(
        (row, i) =>
          row && (
            <div
              key={i}
              className='flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-b border-(--g-line) py-3 text-[15px] leading-6 last:border-0'
            >
              <dt className='font-semibold'>{row[0]}</dt>
              <dd
                className={cn(
                  'text-(--g-soft)',
                  typeof row[1] === 'string' && row[1].length > 60 ? 'basis-full' : 'text-right'
                )}
              >
                {row[1]}
              </dd>
            </div>
          )
      )}
    </dl>
  );
}

export function Fold({
  title,
  children,
  open: first = false
}: {
  title: string;
  children: React.ReactNode;
  open?: boolean;
}): React.JSX.Element {
  const [open, setOpen] = useState(first);
  return (
    <section className='rounded-md border border-(--g-edge)'>
      <button
        type='button'
        aria-expanded={open}
        className='flex min-h-[49px] w-full items-center gap-3 px-4 text-left text-[15px] font-semibold'
        onClick={() => setOpen(!open)}
      >
        <ChevronDown size={20} className={cn('transition-transform', !open && '-rotate-90')} />
        {title}
      </button>
      {open && <div className='overflow-x-auto border-t border-(--g-line) p-4'>{children}</div>}
    </section>
  );
}

const TONE = {
  plain: 'border-(--g-edge) text-(--g-soft)',
  blue: 'border-[#1b6fc2] text-[#1b5e9e]',
  good: 'border-(--g-teal) bg-(--g-tint) text-[#056060]',
  warn: 'border-[#c98a00] bg-[#fff8e5] text-[#7a5200]',
  bad: 'border-(--g-red) bg-(--g-warm) text-(--g-red)'
};
export const Pill = ({
  tone = 'plain',
  children
}: {
  tone?: keyof typeof TONE;
  children: React.ReactNode;
}): React.JSX.Element => (
  <span
    className={cn(
      'inline-flex h-6 items-center rounded-full border px-2.5 text-[12px] font-semibold whitespace-nowrap',
      TONE[tone]
    )}
  >
    {children}
  </span>
);

export const Note = ({
  tone = 'plain',
  children,
  action
}: {
  tone?: 'plain' | 'bad' | 'warn';
  children: React.ReactNode;
  action?: React.ReactNode;
}): React.JSX.Element => (
  <div
    role={tone === 'bad' ? 'alert' : undefined}
    className={cn(
      'flex flex-wrap items-center justify-between gap-3 rounded-md border px-4 py-3 text-[15px] leading-6',
      tone === 'bad'
        ? 'border-(--g-red) bg-(--g-warm)'
        : tone === 'warn'
          ? 'border-[#e2b64a] bg-[#fff8e5]'
          : 'border-[#bfdedc] bg-(--g-tint)'
    )}
  >
    <div className='min-w-0 flex-1 basis-60'>{children}</div>
    {action}
  </div>
);

export const Nothing = ({
  title,
  text,
  children
}: {
  title: string;
  text?: React.ReactNode;
  children?: React.ReactNode;
}): React.JSX.Element => (
  <Card className='flex flex-col items-center px-6 py-10 text-center'>
    <h2 className='text-[18px] font-semibold'>{title}</h2>
    {text && <p className='mt-1.5 max-w-[52ch] text-[15px] leading-6 text-(--g-soft)'>{text}</p>}
    {children && <div className='mt-4 flex flex-wrap justify-center gap-2'>{children}</div>}
  </Card>
);

export function Tabs<T extends string>({
  value,
  options,
  onChange
}: {
  value: T;
  options: [T, string][];
  onChange: (value: T) => void;
}): React.JSX.Element {
  return (
    <div
      role='tablist'
      className='mb-5 flex gap-6 overflow-x-auto border-b border-(--g-line) [scrollbar-width:none]'
    >
      {options.map(([key, label]) => (
        <button
          key={key}
          type='button'
          role='tab'
          aria-selected={value === key}
          onClick={() => onChange(key)}
          className={cn(
            '-mb-px h-11 shrink-0 border-b-[3px] text-[15px] font-semibold',
            value === key
              ? 'border-(--g-teal) text-(--g-teal)'
              : 'border-transparent text-(--g-soft) hover:text-(--g-text)'
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/* -------------------------------------------------------- forms -------------------------------------------------- */

export const FIELD =
  'h-10 w-full rounded-md border border-(--g-edge) bg-white px-3 text-[15px] outline-none placeholder:text-[#8d8d8d] focus:border-black focus:shadow-[0_0_0_1px_#000]';
interface Around {
  label: string;
  hint?: React.ReactNode;
}
function Label({
  label,
  hint,
  id,
  children
}: Around & { id: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <div>
      <label htmlFor={id} className='mb-1.5 block text-[14px] leading-5 font-semibold'>
        {label}
      </label>
      {children}
      {hint && <p className='mt-1.5 text-[13px] leading-5 text-(--g-soft)'>{hint}</p>}
    </div>
  );
}
export function Input({
  label,
  hint,
  className,
  ...rest
}: Around & React.ComponentProps<'input'>): React.JSX.Element {
  const id = useId();
  return (
    <Label {...{ label, hint, id }}>
      <input {...rest} id={id} className={cn(FIELD, className)} />
    </Label>
  );
}
export function Text({
  label,
  hint,
  className,
  ...rest
}: Around & React.ComponentProps<'textarea'>): React.JSX.Element {
  const id = useId();
  return (
    <Label {...{ label, hint, id }}>
      <textarea rows={4} {...rest} id={id} className={cn(FIELD, 'h-auto py-2 leading-6', className)} />
    </Label>
  );
}
export function Pick({
  label,
  hint,
  className,
  children,
  ...rest
}: Around & React.ComponentProps<'select'>): React.JSX.Element {
  const id = useId();
  return (
    <Label {...{ label, hint, id }}>
      <select {...rest} id={id} className={cn(FIELD, className)}>
        {children}
      </select>
    </Label>
  );
}
export const Problem = ({ children }: { children: React.ReactNode }): React.JSX.Element | null =>
  children ? (
    <p role='alert' className='text-[14px] leading-5 font-medium text-(--g-red)'>
      {children}
    </p>
  ) : null;

export function Modal({
  open,
  onClose,
  title,
  children,
  footer
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}): React.JSX.Element {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      label={title}
      fullScreenOnNarrow
      className={cn(look.root, 'flex max-h-[90cqh] w-[540px] flex-col rounded-lg bg-white shadow-2xl')}
    >
      <h2 className='flex shrink-0 items-center justify-between gap-3 px-6 pt-5 pb-2 text-[20px] leading-7 font-semibold'>
        {title}
        <button
          type='button'
          aria-label='Close'
          className='-mr-2 grid size-10 place-items-center rounded-md hover:bg-(--g-box)'
          onClick={onClose}
        >
          <X size={22} />
        </button>
      </h2>
      <div className='min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-3'>{children}</div>
      {footer && (
        <div className='flex shrink-0 justify-end gap-2 border-t border-(--g-line) px-6 py-4'>{footer}</div>
      )}
    </Dialog>
  );
}

/* -------------------------------------------------------- words -------------------------------------------------- */

export function Head({ id, size = 40 }: { id: Id; size?: number }): React.JSX.Element {
  const actor = useActor(id);
  return <Avatar name={actor?.name ?? ''} src={actor?.avatarUrl} size={size} />;
}
/** 'Angelou, Maya' */
export const lastFirst = (name: string): string => {
  const words = name.trim().split(/\s+/);
  return words.length < 2 ? name : `${words.at(-1)}, ${words.slice(0, -1).join(' ')}`;
};
export const dayOf = (key: string, options: { year?: boolean; weekday?: boolean } = {}): string => {
  const day = parseDay(key);
  return day ? dayText(day, options) : key;
};
export const spanOf = ({ from, to }: { from: string; to: string }): string =>
  from === to ? dayOf(from, { year: true }) : `${dayOf(from)} – ${dayOf(to, { year: true })}`;

/** Payroll tables always show the cents. */
export const full = (cents: number): string =>
  (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });

export function saveText(name: string, text: string): void {
  const url = URL.createObjectURL(
    new Blob([text], { type: name.endsWith('.csv') ? 'text/csv' : 'text/plain' })
  );
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export const csv = (rows: (string | number)[][]): string =>
  rows
    .map((row) =>
      row
        .map((cell) => (/[",\n]/.test(String(cell)) ? `"${String(cell).replaceAll('"', '""')}"` : cell))
        .join(',')
    )
    .join('\n');
export const amount = (text: string): number => Math.round((Number(text.replace(/[^\d.]/g, '')) || 0) * 100);
