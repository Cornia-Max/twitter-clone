import { useEffect } from 'react';
import cn from 'clsx';
import { DAY, HOUR, MINUTE } from '@/kernel/clock';
import { Media } from '@/ui/media';
import { Spinner } from '@/ui/spinner';
import { svgDataUrl } from '@/ui/safe-svg';
import { usd } from '@/world/money';
import { coverOf, drawCovers } from '../engine/causes';
import { givenBy, raisedBy } from '../engine/cause-model';
import { campaignPath } from '../engine/messages';
import css from './gofundme.module.css';
import { Drawing, Icon } from './icons';
import { useMinute, useSite } from './site';
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react';
import type { Cents, MediaItem, Ms } from '@/contracts/common';
import type { CategoryId } from '../engine/categories';
import type { Cause } from '../engine/types';

const TONES = {
  dark: 'bg-[#274a34] text-[#ccf88e] hover:bg-[#1d3a28]',
  lime: 'bg-[#ccf88e] text-[#274a34] hover:bg-[#bdf075]',
  white: 'bg-white text-[#232323] shadow-[inset_0_0_0_1px_#b7b7b6] hover:bg-[#f5f5f5]',
  red: 'bg-white text-[#b01509] shadow-[inset_0_0_0_1px_#b01509] hover:bg-[#fff4f3]'
};

export function Button({
  tone = 'dark',
  size = 'm',
  busy,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: keyof typeof TONES;
  size?: 's' | 'm' | 'l';
  busy?: boolean;
}): React.JSX.Element {
  return (
    <button
      type='button'
      {...rest}
      disabled={rest.disabled || busy}
      className={cn(
        'inline-flex shrink-0 items-center justify-center gap-2 rounded-full font-bold transition-colors disabled:cursor-default disabled:bg-[#e8e8e8] disabled:text-[#8a8a8a] disabled:shadow-none',
        TONES[tone],
        size === 's'
          ? 'min-h-8 px-4 text-[14px] leading-5'
          : size === 'l'
            ? 'min-h-14 px-6 text-[16px] leading-5'
            : 'min-h-12 px-6 text-[16px] leading-5',
        className
      )}
    >
      {busy && <Spinner size={16} />}
      {children}
    </button>
  );
}

/** A link inside the site. */
export function Go({
  to,
  className,
  plain,
  children,
  ...rest
}: Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & {
  to: string;
  plain?: boolean;
}): React.JSX.Element {
  const { go } = useSite();
  return (
    <a
      {...rest}
      href={`https://www.gofundme.com${to}`}
      onClick={(event) => {
        event.preventDefault();
        go(to);
      }}
      className={cn(!plain && 'underline underline-offset-2 hover:no-underline', className)}
    >
      {children}
    </a>
  );
}

export function TextButton({
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement>): React.JSX.Element {
  return (
    <button
      type='button'
      {...rest}
      className={cn('underline underline-offset-2 hover:no-underline', className)}
    />
  );
}

export function Field({
  label,
  hint,
  error,
  className,
  children,
  ...input
}: InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  children?: ReactNode;
}): React.JSX.Element {
  return (
    <label className={cn('block', className)}>
      <span
        className={cn(
          'relative block rounded-xl border bg-white px-4 pt-2 pb-1.5 focus-within:border-[#274a34] focus-within:shadow-[0_0_0_1px_#274a34]',
          error ? 'border-[#b01509]' : 'border-[#b7b7b6]'
        )}
      >
        <span className='block text-[12px] leading-4 text-[#6f6f6f]'>{label}</span>
        {children ?? (
          <input
            {...input}
            aria-invalid={!!error}
            className='h-7 w-full bg-transparent text-[16px] outline-none placeholder:text-[#a0a0a0]'
          />
        )}
      </span>
      {error ? (
        <span role='alert' className='mt-1 flex items-center gap-1.5 text-[14px] leading-5 text-[#b01509]'>
          <Icon name='info' size={14} /> {error}
        </span>
      ) : (
        hint && <span className='mt-1 block text-[13px] leading-[18px] text-[#6f6f6f]'>{hint}</span>
      )}
    </label>
  );
}

export function Problem({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <p
      role='alert'
      className='flex gap-2 rounded-xl bg-[#fdeceb] px-4 py-3 text-[15px] leading-5 text-[#8c1007]'
    >
      <Icon name='info' size={18} className='mt-px shrink-0' />
      <span>{children}</span>
    </p>
  );
}

export function Notice({
  title,
  children,
  tone = 'teal',
  className
}: {
  title?: string;
  children: ReactNode;
  tone?: 'teal' | 'lime' | 'amber';
  className?: string;
}): React.JSX.Element {
  return (
    <div
      className={cn(
        'rounded-2xl px-4 py-3.5 text-[15px] leading-[22px]',
        { teal: 'bg-[#e4f6f6]', lime: 'bg-[#eefbdd]', amber: 'bg-[#fff3d9]' }[tone],
        className
      )}
    >
      {title && <b className='block text-[16px]'>{title}</b>}
      {children}
    </div>
  );
}

export function Tag({
  tone = 'grey',
  children
}: {
  tone?: 'grey' | 'teal' | 'lime' | 'violet' | 'amber';
  children: ReactNode;
}): React.JSX.Element {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded px-2 py-[5px] text-[14px] leading-[14px] font-bold',
        {
          grey: 'bg-[#e8e8e8] text-[#424242]',
          teal: 'bg-[#a7e3e3] text-[#1c456b]',
          lime: 'bg-[#ccf88e] text-[#274a34]',
          violet: 'bg-[#eccff6] text-[#642878]',
          amber: 'bg-[#ffe2a3] text-[#5b3c00]'
        }[tone]
      )}
    >
      {children}
    </span>
  );
}

/** The round progress meter with the percentage in it. */
export function Ring({
  raised,
  goal,
  size = 64
}: {
  raised: Cents;
  goal: Cents;
  size?: number;
}): React.JSX.Element {
  const part = goal ? raised / goal : 0;
  const width = size / 8;
  const r = (size - width) / 2;
  const length = 2 * Math.PI * r;
  return (
    <span className='relative grid shrink-0 place-items-center' style={{ width: size, height: size }}>
      <svg width={size} height={size} className='absolute inset-0 -rotate-90' aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill='none' stroke='#f1f1f1' strokeWidth={width} />
        {part > 0 && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill='none'
            stroke='#8ddb5a'
            strokeWidth={width}
            strokeDasharray={`${Math.min(1, part) * length} ${length}`}
          />
        )}
      </svg>
      <span className='font-bold' style={{ fontSize: size * 0.215, lineHeight: 1 }}>
        {Math.floor(part * 100).toLocaleString('en-US')}
        <sup style={{ fontSize: '0.65em', verticalAlign: '0.35em' }}>%</sup>
      </span>
    </span>
  );
}

/** '$35K', '$1.2M': goals are shown short. */
export function short(cents: Cents): string {
  const dollars = cents / 100;
  const cut = (value: number): string => String(Math.round(value * 10) / 10);
  if (dollars >= 1e6) return `$${cut(dollars / 1e6)}M`;
  if (dollars >= 1000) return `$${cut(dollars / 1000)}K`;
  return `$${Math.round(dollars)}`;
}

/** Whole dollars, with cents only when there are some. */
export const dollars = (cents: Cents): string => usd(cents).replace(/\.00$/, '');

/** '12 mins', '3 hrs', '6 d', '2 mos' */
export function ago(at: Ms, now: Ms): string {
  const past = Math.max(0, now - at);
  const days = Math.floor(past / DAY);
  if (days >= 365) return `${Math.floor(days / 365)} ${days >= 730 ? 'yrs' : 'yr'}`;
  if (days >= 30) return `${Math.floor(days / 30)} ${days >= 60 ? 'mos' : 'mo'}`;
  if (days >= 1) return `${days} d`;
  if (past >= HOUR) return `${Math.floor(past / HOUR)} ${past >= 2 * HOUR ? 'hrs' : 'hr'}`;
  if (past >= MINUTE) return `${Math.floor(past / MINUTE)} ${past >= 2 * MINUTE ? 'mins' : 'min'}`;
  return 'Just now';
}

export function Initial({
  name,
  size = 40,
  className
}: {
  /** Null: anonymous. */
  name: string | null;
  size?: number;
  className?: string;
}): React.JSX.Element {
  return (
    <span
      className={cn('grid shrink-0 place-items-center rounded-full bg-[#f5f5f5] font-bold', className)}
      style={{ width: size, height: size, fontSize: size * 0.4 }}
      aria-hidden
    >
      {name ? name.trim()[0]?.toUpperCase() : <Drawing name='handshake' size={size * 0.62} />}
    </span>
  );
}

/** The picture of a fundraiser, or the drawing of its category while there is none. */
export function Cover({
  item,
  category,
  waiting,
  className
}: {
  item: MediaItem | null;
  category: CategoryId;
  waiting?: boolean;
  className?: string;
}): React.JSX.Element {
  if (item)
    return (
      <span className={cn('block overflow-hidden bg-[#f5f5f5]', className)}>
        <Media item={item} className='size-full object-cover' />
      </span>
    );
  return (
    <span
      className={cn(
        'grid place-items-center overflow-hidden text-[#274a34]',
        waiting ? css.shimmer : 'bg-[#eefbdd]',
        className
      )}
    >
      {!waiting && <Drawing name={category} size={64} className='opacity-70' />}
    </span>
  );
}

export function CauseCard({ cause, large }: { cause: Cause; large?: boolean }): React.JSX.Element {
  const now = useMinute();
  const raised = raisedBy(cause, now);
  return (
    <Go to={campaignPath(cause.slug)} plain className='group block min-w-0 rounded-2xl'>
      <span
        className={cn(
          'relative block overflow-hidden rounded-2xl',
          large ? 'aspect-[4/3]' : 'aspect-[16/10]'
        )}
      >
        <Cover
          item={coverOf(cause, svgDataUrl)}
          category={cause.category}
          className='size-full transition-transform duration-300 group-hover:scale-[1.03]'
        />
        <span className='absolute bottom-2 left-2 rounded bg-[#232323]/75 px-2 py-1 text-[12px] leading-4 font-bold text-white'>
          {givenBy(cause, now).toLocaleString('en-US')} donations
        </span>
      </span>
      <span
        className={cn(
          'mt-3 line-clamp-2 font-bold group-hover:underline',
          large ? 'text-[24px] leading-7 tracking-[-.02em]' : 'text-[16px] leading-[22px]'
        )}
      >
        {cause.title}
      </span>
      <span className='mt-2.5 block h-1.5 overflow-hidden rounded-full bg-[#ececec]'>
        <span
          className='block h-full rounded-full bg-[#4a9d44]'
          style={{ width: `${Math.min(100, (raised / cause.goalCents) * 100)}%` }}
        />
      </span>
      <b className='mt-2 block text-[15px] leading-5'>{dollars(raised)} raised</b>
    </Go>
  );
}

export const CardGhost = (): React.JSX.Element => (
  <span className='block' aria-hidden>
    <span className={cn(css.shimmer, 'block aspect-[16/10] rounded-2xl')} />
    <span className={cn(css.shimmer, 'mt-3 block h-5 w-4/5 rounded')} />
    <span className={cn(css.shimmer, 'mt-3 block h-1.5 rounded-full')} />
    <span className={cn(css.shimmer, 'mt-2 block h-4 w-24 rounded')} />
  </span>
);

/** Has the covers drawn that are about to be seen. */
export function useCovers(list: Cause[]): void {
  const key = list
    .filter(({ svg }) => !svg)
    .map(({ id }) => id)
    .join();
  useEffect(() => {
    if (key) void drawCovers(list);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when others appear
  }, [key]);
}

export const Heart = ({ size = 18 }: { size?: number }): React.JSX.Element => (
  <Icon name='heart-fill' size={size} className='text-[#4a9d44]' />
);
