import { createContext, use, useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { isOnline, openUrl } from '@/os/api';
import { useNow, MINUTE } from '@/kernel/clock';
import { hash } from '@/kernel/rng';
import { Dialog } from '@/ui/dialog';
import { useMediaUrl } from '@/ui/media-url';
import { Menu } from '@/ui/menu';
import { copyText } from '@/ui/code-block';
import { SimMark } from '@/ui/sim-mark';
import { Spinner } from '@/ui/spinner';
import { ICONS } from '../data/icons';
import { ago, dateOf, listed } from './format';
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react';
import type { SurfaceProps } from '@/contracts/module';
import type { Ms, Provenance } from '@/contracts/common';
import type { IconName } from '../data/icons';
import type { TaskColour } from '../data/facets';
import type { MenuEntry } from '@/ui/menu';

/* ---------------------------------------------------- navigation --------------------------------------------------- */

export interface Nav extends Pick<SurfaceProps, 'navigate' | 'back' | 'host' | 'surface'> {
  /** Without the query. */
  pathname: string;
  query: URLSearchParams;
}
export const NavContext = createContext<Nav | null>(null);
export function useNav(): Nav {
  const nav = use(NavContext);
  if (!nav) throw new Error('Outside of the Hub');
  return nav;
}

const OWN = /^https?:\/\/(www\.)?(huggingface\.co|hf\.co)(?=\/|$)/i;
/** The path inside the Hub, or null for the rest of the web. */
export function insidePath(url: string): string | null {
  if (OWN.test(url)) return url.replace(OWN, '') || '/';
  return url.startsWith('/') && !url.startsWith('//') ? url : null;
}

export function useFollow(): (url: string) => void {
  const { navigate } = useNav();
  return (url) => {
    const inside = insidePath(url);
    if (inside) navigate(inside);
    else openUrl(url);
  };
}

export function A({
  to,
  onClick,
  children,
  ...rest
}: { to: string } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'>): React.JSX.Element {
  const follow = useFollow();
  const inside = insidePath(to);
  return (
    <a
      {...rest}
      href={inside ? `https://huggingface.co${inside}` : to}
      onClick={(event) => {
        event.preventDefault();
        onClick?.(event);
        follow(to);
      }}
    >
      {children}
    </a>
  );
}

/* ------------------------------------------------------- looks ------------------------------------------------------ */

export const btn =
  'inline-flex cursor-pointer items-center justify-center rounded-lg border border-gray-200 bg-linear-to-b from-white to-gray-100 px-3 py-1 whitespace-nowrap text-gray-800 hover:shadow-inner focus-visible:ring-3 focus-visible:ring-blue-300 focus-visible:outline-none active:shadow-inner disabled:cursor-default disabled:opacity-50 dark:border-[#141c2e] dark:from-gray-800 dark:to-[#0b0f19] dark:text-gray-200 dark:hover:brightness-110 dark:focus-visible:ring-blue-900';
export const btnDark =
  'inline-flex cursor-pointer items-center justify-center rounded-lg border border-black bg-linear-to-b from-gray-800 to-black px-3 py-1 whitespace-nowrap text-white hover:from-black disabled:cursor-default disabled:opacity-50 dark:border-gray-800 dark:from-black dark:to-black dark:hover:brightness-125';
export const btnBlack =
  'inline-flex cursor-pointer items-center justify-center rounded-lg bg-black px-4 py-2 text-lg whitespace-nowrap text-white hover:bg-gray-800 disabled:cursor-default disabled:bg-gray-200 disabled:text-gray-400 dark:bg-white dark:text-black dark:hover:bg-gray-200 dark:disabled:bg-gray-800 dark:disabled:text-gray-500';
export const input =
  'h-10 w-full rounded-lg border-2 border-gray-200 bg-white px-3 text-base text-gray-900 shadow-xs outline-none placeholder:text-gray-400 focus:border-indigo-300 focus:ring-3 focus:ring-indigo-200/50 disabled:bg-gray-50 disabled:text-gray-400 dark:border-gray-700 dark:bg-[#0b0f19] dark:text-gray-200 dark:placeholder:text-gray-600 dark:focus:border-gray-500 dark:focus:ring-gray-700/50 dark:disabled:bg-gray-900';
export const inputAlt =
  'h-10 rounded-lg border border-gray-200 bg-white px-3 shadow-inner outline-none placeholder:text-gray-400 focus:ring-3 focus:ring-indigo-200 dark:border-gray-800 dark:bg-[#0b0f19] dark:text-gray-200 dark:placeholder:text-gray-500 dark:focus:ring-gray-700';
export const pillInput =
  'h-7 w-full rounded-full border border-gray-200 bg-white pr-2 pl-7 text-sm shadow-inner outline-none placeholder:text-gray-400 focus:shadow-xl focus:ring-1 focus:ring-gray-300 focus:ring-inset dark:border-gray-800 dark:bg-[#0b0f19] dark:text-gray-200 dark:focus:ring-gray-700';
export const card =
  'overflow-hidden rounded-lg border border-gray-100 bg-linear-to-r from-gray-50 via-white to-white shadow-xs hover:from-gray-100 dark:border-gray-900 dark:from-gray-900 dark:via-[#0b0f19] dark:to-[#0b0f19] dark:hover:from-gray-800';
export const wrap = 'mx-auto w-full max-w-[1280px] px-4 @min-[1536px]:max-w-[1536px]';
export const mono = 'font-plex-mono';
export const line = 'border-gray-200 dark:border-gray-800';
export const soft = 'border-gray-100 dark:border-gray-800/70';
export const link =
  'underline decoration-gray-300 underline-offset-2 hover:decoration-gray-600 dark:decoration-gray-600 dark:hover:decoration-gray-300';
export const panel =
  'overflow-hidden rounded-xl border border-gray-200/70 bg-white shadow-[0_10px_20px_#0000000a,0_2px_6px_#0000000a,0_0_1px_#0000000a] dark:border-gray-800 dark:bg-[#0b0f19]';
const menuPanel =
  'min-w-40 rounded-lg border border-gray-100 bg-white py-1 font-source text-base text-gray-800 shadow-[0_10px_20px_#0000001f,0_2px_6px_#0000000a] dark:border-gray-800 dark:bg-[#0b0f19] dark:text-gray-300';
const menuItem =
  'px-3 py-1.5 leading-tight focus:bg-gray-50 data-[danger=true]:text-red-600 dark:focus:bg-gray-800 dark:data-[danger=true]:text-red-400';

/* ------------------------------------------------------- icons ------------------------------------------------------ */

export function Icon({ name, className }: { name: IconName; className?: string }): React.JSX.Element {
  const [viewBox, markup] = ICONS[name];
  return (
    <svg
      aria-hidden
      viewBox={viewBox}
      width='1em'
      height='1em'
      fill='currentColor'
      preserveAspectRatio='xMidYMid meet'
      className={cn('shrink-0', className)}
      // Constant markup from data/icons.ts, never anything a person or a page supplied.
      dangerouslySetInnerHTML={{ __html: markup }}
    />
  );
}

export const HF_LOGO = 'https://huggingface.co/front/assets/huggingface_logo-noborder.svg';
export { default as HubLogo } from './logo';

const TINT: Record<TaskColour, string> = {
  red: 'from-red-500/10 text-red-600 dark:text-red-500',
  orange: 'from-orange-500/10 text-orange-600 dark:text-orange-500',
  blue: 'from-blue-500/10 text-blue-600 dark:text-blue-500',
  green: 'from-emerald-500/10 text-emerald-600 dark:text-emerald-500',
  indigo: 'from-indigo-500/10 text-indigo-600 dark:text-indigo-400',
  yellow: 'from-amber-500/10 text-amber-600 dark:text-amber-500',
  purple: 'from-violet-500/10 text-violet-600 dark:text-violet-400'
};

export function Tag({
  children,
  icon,
  colour,
  prefix,
  to,
  onClick,
  active,
  faded,
  pill,
  corner,
  onRemove
}: {
  children: ReactNode;
  icon?: IconName;
  colour?: TaskColour;
  prefix?: string;
  to?: string;
  onClick?: () => void;
  active?: boolean;
  faded?: boolean;
  pill?: boolean;
  /** The little fold of tags that open a card (licence, papers). */
  corner?: boolean;
  onRemove?: () => void;
}): React.JSX.Element {
  const look = cn(
    'relative inline-flex h-7 max-w-full min-w-0 items-center gap-x-2 border border-gray-200/70 bg-linear-to-b from-white to-white px-2 text-sm whitespace-nowrap text-gray-700 shadow-[0_3.5px_3.5px_#00000005,0_2px_2px_#00000005,0_0_1px_#00000005] hover:to-gray-100 dark:border-gray-800/70 dark:from-[#101623] dark:to-[#101623] dark:text-gray-300 dark:hover:border-gray-700',
    pill || corner ? 'rounded-full' : 'rounded-lg',
    corner && 'gap-x-1 rounded-br-none pr-2.5',
    active &&
      'border-gray-900! from-gray-900! to-gray-900! text-white! dark:border-gray-300! dark:from-gray-200! dark:to-gray-200! dark:text-black!',
    faded && 'opacity-50 grayscale'
  );
  const content = (
    <>
      {icon &&
        (colour ? (
          <span
            className={cn(
              '-ml-2 inline-flex h-[26px] w-8 shrink-0 items-center justify-center rounded-l-lg bg-linear-to-t to-white dark:to-gray-800/70',
              TINT[colour]
            )}
          >
            <Icon name={icon} />
          </span>
        ) : (
          <Icon name={icon} className={corner && icon !== 'license' ? 'text-gray-400' : undefined} />
        ))}
      {prefix && <span className='-mr-0.5 text-gray-400 dark:text-gray-500'>{prefix}</span>}
      <span className='truncate'>{children}</span>
      {onRemove && <Icon name='close' className='-mr-1 text-xs text-gray-400' />}
      {corner && (
        <span className='absolute right-0.5 bottom-0.5 border-[3px] border-t-transparent border-r-gray-200 border-b-gray-200 border-l-transparent dark:border-r-gray-700 dark:border-b-gray-700' />
      )}
    </>
  );
  if (to && !onRemove)
    return (
      <A to={to} className={look}>
        {content}
      </A>
    );
  if (onClick || onRemove)
    return (
      <button
        type='button'
        className={cn(look, 'cursor-pointer')}
        onClick={onRemove ?? onClick}
        aria-pressed={active}
      >
        {content}
      </button>
    );
  return <span className={look}>{content}</span>;
}

/* ------------------------------------------------------- pieces ----------------------------------------------------- */

const GRADIENTS = [
  ['#7c3aed', '#22d3ee'],
  ['#f97316', '#facc15'],
  ['#0ea5e9', '#a3e635'],
  ['#ec4899', '#8b5cf6'],
  ['#10b981', '#3b82f6'],
  ['#ef4444', '#f59e0b']
];

/** People are round, organisations square. Without a picture the Hub paints a gradient. */
export function Face({
  src,
  name,
  org,
  size = 14,
  className
}: {
  src?: string;
  name: string;
  org?: boolean;
  size?: number;
  className?: string;
}): React.JSX.Element {
  // A logo or photo that was picked on this phone lies in its storage and has to be read first.
  const url = useMediaUrl(src);
  const [failed, setFailed] = useState<string>();
  const shape = cn(
    'inline-block shrink-0 object-cover select-none',
    org ? (size > 40 ? 'rounded-lg' : 'rounded-sm') : 'rounded-full',
    className
  );
  if (url && failed !== url)
    return (
      <img
        src={url.startsWith('/') ? `https://huggingface.co${url}` : url}
        alt=''
        loading='lazy'
        referrerPolicy='no-referrer'
        width={size}
        height={size}
        style={{ width: size, height: size }}
        className={shape}
        onError={() => setFailed(url)}
      />
    );
  if (url === undefined)
    return (
      <span
        aria-hidden
        className={cn(shape, 'bg-gray-100 dark:bg-gray-800')}
        style={{ width: size, height: size }}
      />
    );
  const [from, to] = GRADIENTS[hash(name) % GRADIENTS.length];
  return (
    <span
      aria-hidden
      className={shape}
      style={{
        width: size,
        height: size,
        background: `linear-gradient(${hash(name) % 360}deg, ${from}, ${to})`
      }}
    />
  );
}

/** Name of somebody, marked when Claude speaks for a real one. */
export function Who({
  name,
  avatarUrl,
  provenance = 'mirrored',
  org,
  size = 12,
  className,
  bare
}: {
  name: string;
  avatarUrl?: string;
  provenance?: Provenance;
  org?: boolean;
  size?: number;
  className?: string;
  bare?: boolean;
}): React.JSX.Element {
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-1', className)}>
      <A to={`/${name}`} className={cn('inline-flex min-w-0 items-center gap-1', !bare && link)}>
        <Face src={avatarUrl} name={name} org={org} size={size} />
        <span className='truncate'>{name}</span>
      </A>
      <SimMark provenance={provenance} />
    </span>
  );
}

export function Time({
  at,
  style = 'ago',
  className
}: {
  at: Ms;
  style?: 'ago' | 'list' | 'date';
  className?: string;
}): React.JSX.Element {
  const now = useNow(MINUTE);
  return (
    <time
      dateTime={new Date(at).toISOString()}
      title={new Date(at).toLocaleString('en-US', { dateStyle: 'full', timeStyle: 'medium' })}
      className={className}
    >
      {style === 'date' ? dateOf(at) : style === 'list' ? listed(at, now) : ago(at, now)}
    </time>
  );
}

export const Dot = (): React.JSX.Element => (
  <span className='px-1.5 text-gray-300 dark:text-gray-500'>•</span>
);

export function Copy({
  text,
  label,
  className
}: {
  text: string;
  label: string;
  className?: string;
}): React.JSX.Element {
  const [done, setDone] = useState(false);
  return (
    <button
      type='button'
      title={label}
      aria-label={label}
      className={cn(
        'inline-flex cursor-pointer items-center text-gray-500 hover:text-gray-800 dark:hover:text-gray-200',
        className
      )}
      onClick={async () => {
        setDone(await copyText(text));
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? <span className='text-xs text-green-600'>Copied</span> : <Icon name='copy' />}
    </button>
  );
}

export function Switch({
  on,
  onChange,
  children
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <button
      type='button'
      role='switch'
      aria-checked={on}
      onClick={() => onChange(!on)}
      className='flex cursor-pointer items-center gap-1.5 text-sm text-gray-500 select-none hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300'
    >
      <span
        className={cn(
          'inline-flex h-3 w-5 shrink-0 items-center rounded-full px-0.5 shadow-inner transition-colors',
          on ? 'bg-blue-600' : 'bg-gray-300 dark:bg-gray-600'
        )}
      >
        <span className={cn('size-2 rounded-full bg-white transition-transform', on && 'translate-x-2')} />
      </span>
      {children}
    </button>
  );
}

export function Pills<T extends string>({
  options,
  value,
  onChange,
  small
}: {
  options: readonly { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
  small?: boolean;
}): React.JSX.Element {
  return (
    <div role='tablist' className={cn('flex flex-wrap gap-1', small ? 'text-sm' : 'text-base')}>
      {options.map(({ id, label }) => (
        <button
          key={id}
          type='button'
          role='tab'
          aria-selected={id === value}
          onClick={() => onChange(id)}
          className={cn(
            'cursor-pointer rounded-lg px-2 whitespace-nowrap',
            id === value
              ? 'bg-black text-white dark:bg-gray-800'
              : 'text-gray-500 hover:bg-gray-100 hover:text-gray-700 dark:text-gray-400 dark:hover:bg-gray-900 dark:hover:text-gray-300'
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** Dropdown in the Hub's look. */
export function Drop({
  label,
  items,
  trigger,
  align,
  className,
  children
}: {
  label: string;
  items?: MenuEntry[];
  trigger: ReactNode;
  align?: 'start' | 'center' | 'end';
  className?: string;
  children?: (close: () => void) => ReactNode;
}): React.JSX.Element {
  return (
    <Menu
      label={label}
      trigger={trigger}
      items={items}
      align={align}
      className={cn(menuPanel, className)}
      itemClassName={menuItem}
      dividerClassName='my-1 border-gray-100 dark:border-gray-800'
    >
      {children}
    </Menu>
  );
}

export const SortMenu = ({
  value,
  options,
  onChange,
  small
}: {
  value: string;
  options: readonly { id: string; label: string }[];
  onChange: (id: string) => void;
  small?: boolean;
}): React.JSX.Element => (
  <Drop
    label='Sort'
    items={options.map(({ id, label }) => ({ label, onSelect: () => onChange(id) }))}
    trigger={
      <button type='button' className={cn(btn, 'text-sm', small && 'px-2 py-[3px]')}>
        <Icon name='sort' className='mr-1' />
        Sort:&nbsp; {options.find(({ id }) => id === value)?.label ?? options[0].label}
      </button>
    }
  />
);

export function Modal({
  open,
  onClose,
  title,
  children,
  wide
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  wide?: boolean;
}): React.JSX.Element {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      label={title}
      placement='top'
      backdropClassName='bg-black/50 dark:bg-black/70'
      className={cn(
        panel,
        'max-h-full w-full overflow-y-auto font-source text-gray-800 dark:text-gray-300',
        wide ? 'max-w-3xl!' : 'max-w-xl!'
      )}
    >
      <div className={cn('flex items-center justify-between border-b px-4 py-3 @lg:px-6', soft)}>
        <h2 className='text-lg font-semibold'>{title}</h2>
        <button
          type='button'
          aria-label='Close'
          onClick={onClose}
          className='cursor-pointer p-1 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
        >
          <Icon name='close' />
        </button>
      </div>
      <div className='p-4 @lg:p-6'>{children}</div>
    </Dialog>
  );
}

export function Field({
  label,
  hint,
  error,
  children
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <label className='mb-5 block'>
      <span className='mb-1 block text-sm font-medium text-gray-700 @lg:text-base dark:text-gray-300'>
        {label}
      </span>
      {children}
      {error && (
        <span role='alert' className='mt-1 block text-sm text-red-600 dark:text-red-400'>
          {error}
        </span>
      )}
      {hint && <span className='mt-1 block text-sm text-gray-500'>{hint}</span>}
    </label>
  );
}

export const TextInput = ({
  className,
  ...rest
}: InputHTMLAttributes<HTMLInputElement>): React.JSX.Element => (
  <input {...rest} className={cn(input, className)} />
);

export function SearchInput({
  icon = 'search',
  ...rest
}: { icon?: IconName } & InputHTMLAttributes<HTMLInputElement>): React.JSX.Element {
  return (
    <span className='relative block w-full'>
      <Icon name={icon} className='absolute top-[7px] left-2 text-sm text-gray-300 dark:text-gray-600' />
      <input type='search' {...rest} className={cn(pillInput, rest.className)} />
    </span>
  );
}

export const Btn = ({ className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement>): React.JSX.Element => (
  <button type='button' {...rest} className={cn(btn, className)} />
);

/* ------------------------------------------------------- states ----------------------------------------------------- */

export function Waiting({ rows = 8, className }: { rows?: number; className?: string }): React.JSX.Element {
  return (
    <div aria-busy aria-label='Loading' className={cn('space-y-4', className)}>
      {Array.from({ length: rows }, (_, i) => (
        <div
          key={i}
          className='h-14 animate-pulse rounded-lg bg-gray-50 dark:bg-gray-900'
          style={{ animationDelay: `${i * 60}ms` }}
        />
      ))}
    </div>
  );
}

/** The Hub asks for a pause when it gets too many questions, so a page that failed asks again on its own. */
const RETRY = 20_000;

export function Offline({
  reload,
  what = 'this page'
}: {
  reload: () => void;
  what?: string;
}): React.JSX.Element {
  const again = useRef(reload);
  useEffect(() => {
    again.current = reload;
  });
  useEffect(() => {
    const timer = setInterval(() => isOnline() && again.current(), RETRY);
    return () => clearInterval(timer);
  }, []);
  return (
    <div data-unreachable className='mx-auto max-w-md px-4 py-16 text-center'>
      <p className='text-lg font-semibold'>The real Hub cannot be reached</p>
      <p className='mt-1 text-gray-500'>{`huggingface.co is not answering right now, and ${what} has not been opened before. Your own repositories still work.`}</p>
      <Btn className='mt-4' onClick={reload}>
        Try again
      </Btn>
    </div>
  );
}

export const Empty = ({ children }: { children: ReactNode }): React.JSX.Element => (
  <div className='rounded-lg border border-dashed border-gray-200 px-4 py-10 text-center text-gray-400 dark:border-gray-800 dark:text-gray-500'>
    {children}
  </div>
);

export const Busy = ({ size = 16 }: { size?: number }): React.JSX.Element => <Spinner size={size} />;

export function Notice({
  tone = 'blue',
  children,
  className
}: {
  tone?: 'blue' | 'yellow' | 'red' | 'green';
  children: ReactNode;
  className?: string;
}): React.JSX.Element {
  const look = {
    blue: 'border-blue-100 bg-blue-50 text-blue-800 dark:border-blue-900/60 dark:bg-blue-950/50 dark:text-blue-200',
    yellow:
      'border-yellow-200 bg-yellow-50 text-yellow-900 dark:border-yellow-900/60 dark:bg-yellow-950/30 dark:text-yellow-200',
    red: 'border-red-200 bg-red-50 text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200',
    green:
      'border-green-200 bg-green-50 text-green-800 dark:border-green-900/60 dark:bg-green-950/40 dark:text-green-200'
  }[tone];
  return <div className={cn('rounded-lg border px-4 py-3 text-sm', look, className)}>{children}</div>;
}
