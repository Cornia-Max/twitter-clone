import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import cn from 'clsx';
import { ArrowLeft, ChevronsUpDown } from 'lucide-react';
import { clock, MINUTE } from '@/kernel/clock';
import { os } from '@/os/api';
import { mirror } from '@/mirror';
import { usd } from '@/world/money';
import { Dialog } from '@/ui/dialog';
import { Menu } from '@/ui/menu';
import { Spinner } from '@/ui/spinner';
import { inWorld } from '../../engine/book';
import { jumps } from '../../engine/jumps';
import type { ButtonHTMLAttributes, CSSProperties, InputHTMLAttributes, ReactNode } from 'react';
import type { MarketHistory, QuoteRange } from '@/contracts/mirror';
import type { SurfaceProps } from '@/contracts/module';

/* -------------------------------------------------------- colours ------------------------------------------------- */

export interface Look {
  dark: boolean;
  app: boolean;
}
export const LookContext = createContext<Look>({ dark: true, app: true });
export const NavContext = createContext<Pick<SurfaceProps, 'navigate' | 'back'>>({
  navigate: () => undefined,
  back: () => undefined
});
export const useNav = (): Pick<SurfaceProps, 'navigate' | 'back'> => useContext(NavContext);
export const useDark = (): boolean => os.use((s) => s.theme) === 'dark';

/** The accent of the whole screen follows the day: green or lime when up, orange when down. */
export function accentOf({ dark, app }: Look, up: boolean): { line: string; fill: string; on: string } {
  if (!up)
    return dark
      ? { line: '#ff5000', fill: '#ff5000', on: '#000000' }
      : { line: '#ff5101', fill: '#ff5101', on: '#ffffff' };
  if (!dark) return { line: '#00c805', fill: '#00c805', on: '#ffffff' };
  return app
    ? { line: '#ccff00', fill: '#ccff00', on: '#000000' }
    : { line: '#c3f53c', fill: '#00c805', on: '#1e2124' };
}
export const useAccent = (up: boolean): ReturnType<typeof accentOf> => accentOf(useContext(LookContext), up);

export function lookStyle(look: Look, up = true): CSSProperties {
  const accent = accentOf(look, up);
  const colours = look.dark
    ? {
        bg: '#000000',
        panel: '#1e2124',
        card: '#141516',
        line: '#30363a',
        edge: '#40494e',
        text: '#ffffff',
        muted: '#919fa6',
        soft: '#1e2124'
      }
    : {
        bg: '#ffffff',
        panel: '#ffffff',
        card: '#ffffff',
        line: '#e3e6e8',
        edge: '#e3e6e8',
        text: '#000000',
        muted: '#6a7278',
        soft: '#f1f3f4'
      };
  return Object.fromEntries([
    ...Object.entries(colours).map(([key, value]) => [`--rh-${key}`, value]),
    ['--rh-accent', accent.line],
    ['--rh-fill', accent.fill],
    ['--rh-on', accent.on]
  ]) as CSSProperties;
}

/** Everything inside takes the accent of this value. */
export function Tone({
  up,
  className,
  children
}: {
  up: boolean;
  className?: string;
  children: ReactNode;
}): React.JSX.Element {
  const look = useContext(LookContext);
  return (
    <div className={className} style={lookStyle(look, up)}>
      {children}
    </div>
  );
}

/* -------------------------------------------------------- numbers ------------------------------------------------- */

export const price = (dollars: number): string =>
  dollars.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: Math.abs(dollars) < 1 ? 4 : 2
  });
export const signed = (dollars: number): string => `${dollars < 0 ? '-' : '+'}${price(Math.abs(dollars))}`;
export const signedCents = (cents: number): string => `${cents < 0 ? '-' : '+'}${usd(Math.abs(cents))}`;
export const rate = (value: number): string => `${value < 0 ? '-' : '+'}${Math.abs(value * 100).toFixed(2)}%`;
export const shares = (n: number): string => n.toLocaleString('en-US', { maximumFractionDigits: 6 });
export const change = (dollars: number, base: number): string =>
  `${signed(dollars)} (${rate(base ? dollars / base : 0)})`;
export const day = (at: number): string =>
  new Date(at).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: new Date(at).getFullYear() === new Date(clock.now()).getFullYear() ? undefined : 'numeric'
  });
export const moment = (at: number): string =>
  `${new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}, ${new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
export const shortName = (name: string): string =>
  name
    .replace(
      /,? (common stock|class [a-c]( common stock)?|ordinary shares?|american depositary shares?|capital stock).*$/i,
      ''
    )
    .replace(/,? (Inc|Corp|Corporation|Incorporated|Ltd|Limited|plc|Co|N\.V|S\.A)\.?$/i, '')
    .replace(/,$/, '');

/* ------------------------------------------------------- parts ---------------------------------------------------- */

export function Pill({
  tone = 'fill',
  className,
  busy,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: 'fill' | 'line' | 'plain' | 'white';
  busy?: boolean;
}): React.JSX.Element {
  return (
    <button
      type='button'
      {...rest}
      disabled={rest.disabled || busy}
      className={cn(
        'flex h-11 shrink-0 items-center justify-center gap-2 rounded-full px-6 text-[13px] font-bold transition-opacity active:opacity-70 disabled:cursor-default disabled:opacity-40',
        tone === 'fill' && 'bg-(--rh-fill) text-(--rh-on)',
        tone === 'line' && 'border border-(--rh-fill) text-(--rh-fill)',
        tone === 'white' && 'bg-(--rh-text) text-(--rh-bg)',
        tone === 'plain' && 'border border-(--rh-edge)',
        className
      )}
    >
      {busy ? <Spinner size={18} /> : children}
    </button>
  );
}

export function Input({
  className,
  invalid,
  ...rest
}: InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }): React.JSX.Element {
  return (
    <input
      autoComplete='off'
      {...rest}
      className={cn(
        'h-9 w-full min-w-0 rounded-[4px] border bg-transparent px-3 text-[13px] outline-none placeholder:text-(--rh-muted) focus:border-(--rh-text)',
        invalid ? 'border-[#ff5000]' : 'border-(--rh-edge)',
        className
      )}
    />
  );
}

export function Labelled({
  label,
  error,
  hint,
  children
}: {
  label: string;
  error?: string | false;
  hint?: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <label className='block'>
      <span className='mb-2 block text-[13px]'>{label}</span>
      {children}
      {error ? (
        <span className='mt-1.5 block text-[12px] text-[#ff5000]'>{error}</span>
      ) : hint ? (
        <span className='mt-1.5 block text-[12px] text-(--rh-muted)'>{hint}</span>
      ) : null}
    </label>
  );
}

/** Menus open in a layer of their own and do not inherit the colours of the page. */
export const MENU =
  'min-w-40 rounded-[8px] border border-[#e3e6e8] bg-white py-1 text-[13px] text-black shadow-xl dark:border-[#40494e] dark:bg-[#1e2124] dark:text-white';

export function Choice<T extends string>({
  value,
  options,
  onChange,
  label,
  className,
  bare
}: {
  value: T;
  options: { id: T; label: string }[];
  onChange: (value: T) => void;
  label: string;
  className?: string;
  bare?: boolean;
}): React.JSX.Element {
  return (
    <Menu
      label={label}
      className={MENU}
      matchWidth
      items={options.map((o) => ({
        label: o.label,
        checked: o.id === value,
        onSelect: () => onChange(o.id)
      }))}
      trigger={
        <button
          type='button'
          aria-label={label}
          className={cn(
            'flex items-center justify-between gap-2 text-[13px]',
            !bare && 'h-9 rounded-[4px] border border-(--rh-edge) px-3',
            className
          )}
        >
          <span className='truncate'>{options.find((o) => o.id === value)?.label}</span>
          <ChevronsUpDown size={14} strokeWidth={2.4} />
        </button>
      }
    />
  );
}

export function Line({
  label,
  value,
  strong,
  className
}: {
  label: ReactNode;
  value: ReactNode;
  strong?: boolean;
  className?: string;
}): React.JSX.Element {
  return (
    <div
      className={cn(
        'flex items-baseline justify-between gap-4 text-[13px] leading-5',
        strong && 'font-bold',
        className
      )}
    >
      <span>{label}</span>
      <span className='text-right tabular-nums'>{value}</span>
    </div>
  );
}

export const Title = ({ children, aside }: { children: ReactNode; aside?: ReactNode }): React.JSX.Element => (
  <div className='flex items-end justify-between border-b border-(--rh-line) pb-4'>
    <h2 className='text-[22px] leading-8 font-medium tracking-[-0.1px] @3xl:text-[24px]'>{children}</h2>
    {aside}
  </div>
);

/** A screen of the app with a back arrow; on the web the header is above it already. */
export function Screen({
  title,
  right,
  children,
  footer,
  onBack
}: {
  title?: ReactNode;
  right?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  onBack?: () => void;
}): React.JSX.Element {
  const { back } = useNav();
  return (
    <div className='flex min-h-full flex-col'>
      <header className='sticky top-0 z-10 flex h-13 shrink-0 items-center gap-2 bg-(--rh-bg) px-3 @3xl:static @3xl:mx-auto @3xl:mt-6 @3xl:w-full @3xl:max-w-[640px]'>
        <button
          type='button'
          aria-label='Back'
          onClick={onBack ?? back}
          className='grid size-10 place-items-center rounded-full active:bg-(--rh-soft)'
        >
          <ArrowLeft size={22} />
        </button>
        <h1 className='min-w-0 flex-1 truncate text-center text-[15px] font-medium @3xl:text-left @3xl:text-[21px]'>
          {title}
        </h1>
        <div className='flex min-w-10 justify-end'>{right}</div>
      </header>
      <div className='flex-1 px-6 pb-10 @3xl:mx-auto @3xl:w-full @3xl:max-w-[640px]'>{children}</div>
      {footer && (
        <div className='sticky bottom-0 bg-(--rh-bg) px-6 pt-3 pb-5 @3xl:mx-auto @3xl:w-full @3xl:max-w-[640px]'>
          {footer}
        </div>
      )}
    </div>
  );
}

export const Notice = ({
  children,
  tone = 'plain'
}: {
  children: ReactNode;
  tone?: 'plain' | 'bad';
}): React.JSX.Element => (
  <p
    className={cn(
      'rounded-[4px] border px-4 py-3 text-[13px] leading-5',
      tone === 'bad' ? 'border-[#ff5000] text-(--rh-text)' : 'border-(--rh-line)'
    )}
  >
    {children}
  </p>
);

/** Slides up on the phone, stands in the middle on the web. Opened above the page, so it brings its colours along. */
export function Sheet({
  open,
  onClose,
  label,
  up = true,
  children
}: {
  open: boolean;
  onClose: () => void;
  label: string;
  up?: boolean;
  children: ReactNode;
}): React.JSX.Element {
  const look = useContext(LookContext);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      label={label}
      placement={look.app ? 'sheet' : 'center'}
      className={look.app ? 'w-full rounded-t-[20px]' : 'w-full max-w-[440px] rounded-[8px]'}
    >
      <div
        style={lookStyle(look, up)}
        className={cn(
          '@container max-h-[inherit] overflow-y-auto bg-(--rh-panel) px-6 pt-6 pb-8 font-sans text-[13px] text-(--rh-text)',
          look.dark && 'dark'
        )}
      >
        {children}
      </div>
    </Dialog>
  );
}

/* ------------------------------------------------------- data ----------------------------------------------------- */

export const RANGES: { id: QuoteRange; words: string }[] = [
  { id: '1D', words: 'Today' },
  { id: '1W', words: 'Past week' },
  { id: '1M', words: 'Past month' },
  { id: '3M', words: 'Past 3 months' },
  { id: 'YTD', words: 'Year to date' },
  { id: '1Y', words: 'Past year' },
  { id: '5Y', words: 'Past 5 years' },
  { id: 'ALL', words: 'All time' }
];

const cache = new Map<string, { at: number; history: MarketHistory }>();
const fresh = (range: QuoteRange): number => (range === '1D' ? MINUTE : 20 * MINUTE);

export function loadHistory(symbol: string, range: QuoteRange): Promise<MarketHistory | null> {
  const key = `${symbol}:${range}`;
  const known = cache.get(key);
  if (known && Date.now() - known.at < fresh(range)) return Promise.resolve(known.history);
  return mirror.priceHistory(symbol, range).then((history) => {
    if (history) cache.set(key, { at: Date.now(), history });
    return history ?? known?.history ?? null;
  });
}

/** Charts of several shares, as they went in this world. `undefined` while loading, null when there is none. */
export function useHistories(
  symbols: string[],
  range: QuoteRange
): Record<string, MarketHistory | null | undefined> {
  const key = symbols.join(',');
  const [loaded, setLoaded] = useState<Record<string, MarketHistory | null>>({});
  const items = jumps.use((s) => s.items);
  useEffect(() => {
    let alive = true;
    const run = (): void => {
      for (const symbol of key ? key.split(',') : [])
        void loadHistory(symbol, range).then((history) => {
          if (alive)
            setLoaded((all) =>
              all[`${symbol}:${range}`] === history && history !== null
                ? all
                : { ...all, [`${symbol}:${range}`]: history }
            );
        });
    };
    run();
    const timer = range === '1D' ? setInterval(run, MINUTE) : undefined;
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [key, range]);
  return useMemo(
    () =>
      Object.fromEntries(
        (key ? key.split(',') : []).map((symbol) => {
          const history =
            loaded[`${symbol}:${range}`] ??
            cache.get(`${symbol}:${range}`)?.history ??
            loaded[`${symbol}:${range}`];
          return [symbol, history && inWorld(history, items)];
        })
      ),
    [key, range, loaded, items]
  );
}
