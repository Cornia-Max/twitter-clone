import cn from 'clsx';
import {
  AtSign,
  FileText,
  Globe,
  Handshake,
  HeartHandshake,
  Minus,
  Plus,
  ReceiptText,
  UserRoundSearch,
  UsersRound
} from 'lucide-react';
import { completeInstall, getApp, isInstalled, openApp, openUrl } from '@/os/api';
import { Dialog } from '@/ui/dialog';
import { usd } from '@/world/money';
import { inHomeTime } from '@/world/brief';
import { CARD, FILL, FOCUS, INK, QUIET } from './tone';
import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { Area } from '@/world/autopilot';

export const AREA_ICON: Record<Area, LucideIcon> = {
  mail: Handshake,
  customers: HeartHandshake,
  bills: ReceiptText,
  hiring: UserRoundSearch,
  posts: AtSign,
  website: Globe,
  papers: FileText,
  desk: UsersRound
};

export const money = (cents: number): string => usd(cents).replace(/\.00$/, '');
export const clockText = (at: number): string => inHomeTime(at, { hour: 'numeric', minute: '2-digit' });

/** Where a line of the log leads: into the app where it happened, or to a page. */
export function openPlace({ app, path }: { app: string; path: string }): void {
  if (/^https?:/.test(path)) return openUrl(path);
  if (!isInstalled(app) && getApp(app)) completeInstall(app);
  openApp(app, path);
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { tone?: 'strong' | 'soft' | 'stop' };
export const Button = ({ tone = 'soft', className, ...rest }: ButtonProps): React.JSX.Element => (
  <button
    type='button'
    {...rest}
    className={cn(
      'inline-flex min-h-12 min-w-0 items-center justify-center gap-2 rounded-[18px] px-5 py-2 text-[16px] leading-5 font-semibold transition-[transform,opacity] active:scale-[.985] disabled:opacity-45',
      tone === 'strong' && 'bg-(--ap) text-(--ap-on)',
      tone === 'soft' && FILL,
      tone === 'stop' && 'bg-[#c5221f] text-white dark:bg-[#ff8a80] dark:text-[#410002]',
      FOCUS,
      'focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#1a1d23]',
      className
    )}
  />
);

export function Part({
  title,
  end,
  children
}: {
  title: string;
  end?: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <section className={cn('mx-3 overflow-hidden pt-4 pb-2', CARD)}>
      <div className='flex items-baseline justify-between gap-3 px-5 pb-1'>
        <h2 className='text-[18px] font-semibold tracking-[-0.01em]'>{title}</h2>
        {end}
      </div>
      {children}
    </section>
  );
}

export const TextButton = ({
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement>): React.JSX.Element => (
  <button
    type='button'
    {...rest}
    className={cn(
      '-my-2 rounded-md py-2 text-[14px] font-semibold text-(--ap) disabled:opacity-50',
      FOCUS,
      className
    )}
  />
);

export function Sheet({
  title,
  onClose,
  style,
  className,
  children
}: {
  title: string;
  onClose: () => void;
  style?: CSSProperties;
  className?: string;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <Dialog
      open
      onClose={onClose}
      label={title}
      placement='sheet'
      style={style}
      className={cn(
        'thin-scrollbar max-h-[92cqh] w-full max-w-[560px] overflow-y-auto overscroll-contain rounded-t-[32px] bg-white px-6 pt-6 pb-7 font-google dark:bg-[#1a1d23]',
        INK,
        className
      )}
    >
      <h2 className='pb-3 text-[22px] leading-7 font-semibold tracking-[-0.02em] [overflow-wrap:anywhere]'>
        {title}
      </h2>
      {children}
    </Dialog>
  );
}

const STEPS = [
  0, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10_000, 25_000, 50_000, 100_000, 250_000, 500_000, 1_000_000,
  5_000_000, 10_000_000
].map((n) => n * 100);

/** A sum in steps one would name. */
export function Amount({
  label,
  detail,
  cents,
  onChange
}: {
  label: string;
  detail?: string;
  cents: number;
  onChange: (cents: number) => void;
}): React.JSX.Element {
  const less = STEPS.findLast((step) => step < cents);
  const more = STEPS.find((step) => step > cents);
  const step = (to: number | undefined, word: string, icon: ReactNode): React.JSX.Element => (
    <button
      type='button'
      aria-label={`${word}: ${label}`}
      disabled={to === undefined}
      onClick={() => to !== undefined && onChange(to)}
      className={cn('grid size-11 shrink-0 place-items-center rounded-full disabled:opacity-35', FILL, FOCUS)}
    >
      {icon}
    </button>
  );
  return (
    <div className='flex min-h-16 items-center gap-2 py-1.5'>
      <span className='min-w-0 flex-1'>
        <span className='block text-[16px] font-medium'>{label}</span>
        {detail && <span className={cn('block text-[13.5px] leading-[18px]', QUIET)}>{detail}</span>}
      </span>
      {step(less, 'Less', <Minus size={18} aria-hidden />)}
      <span aria-live='polite' className='min-w-[74px] text-center text-[16px] font-semibold tabular-nums'>
        {money(cents)}
      </span>
      {step(more, 'More', <Plus size={18} aria-hidden />)}
    </div>
  );
}
