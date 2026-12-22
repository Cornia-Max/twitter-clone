import cn from 'clsx';
import { createContext, useContext } from 'react';
import { BrandLogo } from '@/ui/brand-logo';
import { BRANDS } from '@/ui/brands';
import { Spinner } from '@/ui/spinner';
import type {
  ButtonHTMLAttributes,
  CSSProperties,
  InputHTMLAttributes,
  ReactNode,
  TextareaHTMLAttributes
} from 'react';

/** Two houses keep deal rooms: acquire.com for small companies, the adviser Fairbairn Vale for all others. */
export type House = 'acquire' | 'vale';
export const HouseContext = createContext<House>('acquire');

const COLOURS: Record<House, Record<string, string>> = {
  acquire: {
    bg: '#ffffff',
    tint: '#eef2fe',
    soft: '#eaefff',
    line: '#d9d8e2',
    ink: '#25224a',
    body: '#464154',
    muted: '#7f798d',
    accent: '#3e50f7',
    on: '#ffffff',
    mine: '#c6cffc',
    head: '#3e50f7',
    bad: '#c5303c',
    good: '#1d8a5b',
    button: '0 9px 9px 9px',
    card: '0 16px 16px 16px',
    field: '9px'
  },
  vale: {
    bg: '#ffffff',
    tint: '#f1f4f2',
    soft: '#e6ece8',
    line: '#d5ddd8',
    ink: '#10231e',
    body: '#33443e',
    muted: '#6d7d76',
    accent: '#0f4436',
    on: '#ffffff',
    mine: '#dce8e2',
    head: '#0f2f27',
    bad: '#a62b2b',
    good: '#1b7a50',
    button: '2px',
    card: '2px',
    field: '2px'
  }
};
export const houseStyle = (house: House): CSSProperties =>
  Object.fromEntries(
    Object.entries(COLOURS[house]).map(([key, value]) => [`--d-${key}`, value])
  ) as CSSProperties;

export function Btn({
  tone = 'fill',
  busy,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: 'fill' | 'line' | 'text' | 'ink';
  busy?: boolean;
}): React.JSX.Element {
  return (
    <button
      type='button'
      {...rest}
      disabled={rest.disabled || busy}
      style={{ borderRadius: tone === 'text' ? undefined : 'var(--d-button)', ...rest.style }}
      className={cn(
        'inline-flex shrink-0 items-center justify-center gap-2 text-[14px] font-medium transition-opacity disabled:cursor-default',
        tone !== 'text' && 'h-10 px-5',
        tone === 'fill' &&
          'bg-(--d-accent) text-(--d-on) hover:opacity-90 disabled:bg-[#bfbcc6] disabled:opacity-100',
        tone === 'ink' && 'bg-(--d-ink) text-white hover:opacity-90 disabled:opacity-40',
        tone === 'line' && 'border border-(--d-ink) text-(--d-ink) hover:bg-(--d-tint) disabled:opacity-40',
        tone === 'text' && 'text-(--d-accent) hover:underline disabled:opacity-40',
        className
      )}
    >
      {busy ? <Spinner size={18} /> : children}
    </button>
  );
}

const FIELD =
  'w-full min-w-0 border border-(--d-line) bg-(--d-bg) px-3 text-[14px] text-(--d-ink) outline-none placeholder:text-(--d-muted) focus:border-(--d-accent)';
export const Field = ({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>): React.JSX.Element => (
  <input
    autoComplete='off'
    {...rest}
    style={{ borderRadius: 'var(--d-field)' }}
    className={cn(FIELD, 'h-[42px]', className)}
  />
);
export const Area = ({
  className,
  ...rest
}: TextareaHTMLAttributes<HTMLTextAreaElement>): React.JSX.Element => (
  <textarea
    rows={5}
    {...rest}
    style={{ borderRadius: 'var(--d-field)', minHeight: (rest.rows ?? 5) * 21 + 22 }}
    className={cn(FIELD, 'field-sizing-content max-h-80 resize-none py-2.5 leading-[21px]', className)}
  />
);
export const Label = ({
  text,
  hint,
  children
}: {
  text: string;
  hint?: ReactNode;
  children: ReactNode;
}): React.JSX.Element => (
  <label className='block'>
    <span className='mb-1.5 block text-[13px] font-medium text-(--d-muted)'>{text}</span>
    {children}
    {hint && <span className='mt-1.5 block text-[12px] leading-[17px] text-(--d-muted)'>{hint}</span>}
  </label>
);

export function Card({
  title,
  aside,
  children,
  className
}: {
  title?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}): React.JSX.Element {
  return (
    <section
      style={{ borderRadius: 'var(--d-card)' }}
      className={cn('border border-(--d-line) bg-(--d-bg) p-5 @3xl:p-6', className)}
    >
      {title && (
        <header className='mb-4 flex items-center justify-between gap-4'>
          <h2 className='text-[17px] leading-6 font-bold text-(--d-ink)'>{title}</h2>
          {aside}
        </header>
      )}
      {children}
    </section>
  );
}

export const Fact = ({ label, value }: { label: string; value: ReactNode }): React.JSX.Element => (
  <div>
    <dt className='text-[12px] leading-4 text-(--d-muted)'>{label}</dt>
    <dd className='mt-1 text-[16px] leading-6 font-bold text-(--d-ink)'>{value}</dd>
  </div>
);

export function Chip({
  tone = 'plain',
  children
}: {
  tone?: 'plain' | 'good' | 'bad' | 'accent';
  children: ReactNode;
}): React.JSX.Element {
  const house = useContext(HouseContext);
  return (
    <span
      className={cn(
        'inline-flex h-6 items-center px-2.5 text-[12px] font-medium whitespace-nowrap',
        house === 'acquire' ? 'rounded-full' : 'rounded-[2px]',
        tone === 'plain' && 'bg-(--d-tint) text-(--d-body)',
        tone === 'accent' && 'bg-(--d-soft) text-(--d-accent)',
        tone === 'good' && 'bg-[#e2f5ec] text-(--d-good)',
        tone === 'bad' && 'bg-[#fbe9ea] text-(--d-bad)'
      )}
    >
      {children}
    </span>
  );
}

/** "$1.2M" while typing, whole cents when read. */
export const readMoney = (text: string): number => {
  const match = /^\s*\$?\s*([\d,]+(?:\.\d+)?)\s*(k|m|b|thousand|million|billion)?\s*$/i.exec(text);
  if (!match) return 0;
  const scale = { k: 1e3, t: 1e3, m: 1e6, b: 1e9 }[(match[2]?.[0] ?? '').toLowerCase()] ?? 1;
  return Math.round(Number(match[1].replace(/,/g, '')) * scale * 100);
};

const KEYS = Object.fromEntries(Object.entries(BRANDS).map(([key, { domain }]) => [domain, key]));
/** The mark of a company we know by its website. Others get their first letter. */
export const Mark = ({
  name,
  domain,
  size = 36
}: {
  name: string;
  domain?: string;
  size?: number;
}): React.JSX.Element => (
  <span className='grid shrink-0 place-items-center' style={{ width: size, height: size }}>
    {domain && KEYS[domain] ? (
      <BrandLogo brand={KEYS[domain]} size={Math.round(size * 0.8)} />
    ) : (
      <b className='grid size-full place-items-center bg-(--d-soft) text-(--d-accent)'>{name[0]}</b>
    )}
  </span>
);
