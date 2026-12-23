import { useEffect, useState } from 'react';
import cn from 'clsx';
import { ChevronDown, ChevronRight, ImageOff, Minus, Plus, Trash2 } from 'lucide-react';
import { brainAvailable } from '@/brain';
import { svgDataUrl } from '@/ui/safe-svg';
import { Spinner } from '@/ui/spinner';
import { drawProducts, findPhotosOf } from '../engine/pictures';
import { shelves } from '../engine/state';
import { useOpinion } from '../engine/products';
import css from './amazon.module.css';
import { drawingOf } from './drawings';
import { useShop } from './shop';
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react';
import type { Cents } from '@/contracts/common';
import type { Price as PriceValue } from '../engine/pricing';
import type { Product } from '../engine/types';

/* ----------------------------------------------------- buttons ---------------------------------------------------- */

const TONE = {
  yellow: 'bg-[#ffd814] hover:bg-[#f7ca00] active:bg-[#f0b800]',
  orange: 'bg-[#ffa41c] hover:bg-[#fa8900] active:bg-[#f08804]',
  white: 'border border-[#888c8c] bg-white hover:bg-[#f7fafa] active:bg-[#eef1f1]',
  blue: 'bg-[#0064f9] text-white hover:bg-[#0055d4]'
};

export function Button({
  tone = 'yellow',
  small,
  busy,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: keyof typeof TONE;
  small?: boolean;
  busy?: boolean;
}): React.JSX.Element {
  return (
    <button
      type='button'
      {...rest}
      disabled={rest.disabled || busy}
      className={cn(
        'inline-flex items-center justify-center gap-1.5 rounded-full px-4 text-center outline-offset-2 transition-colors focus-visible:outline-2 focus-visible:outline-[#2162a1] disabled:cursor-default disabled:opacity-50',
        small ? 'min-h-[30px] py-1 text-[13px] leading-[18px]' : 'min-h-[36px] py-1.5 @lg:min-h-[32px]',
        TONE[tone],
        className
      )}
    >
      {busy && <Spinner size={15} />}
      {children}
    </button>
  );
}

export function Go({
  to,
  className,
  children,
  plain,
  label
}: {
  to: string;
  className?: string;
  children: ReactNode;
  /** Without the blue. */
  plain?: boolean;
  label?: string;
}): React.JSX.Element {
  const { go } = useShop();
  return (
    <a
      href={`https://www.amazon.com${to}`}
      aria-label={label}
      onClick={(event) => {
        event.preventDefault();
        go(to);
      }}
      className={cn(
        'cursor-pointer outline-offset-2 focus-visible:outline-2 focus-visible:outline-[#2162a1]',
        !plain && css.link,
        className
      )}
    >
      {children}
    </a>
  );
}

export const TextButton = ({
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement>): React.JSX.Element => (
  <button type='button' {...rest} className={cn(css.link, 'text-left disabled:opacity-50', className)} />
);

export const Title = ({
  children,
  className,
  as: Tag = 'h2'
}: {
  children: ReactNode;
  className?: string;
  as?: 'h1' | 'h2' | 'h3';
}): React.JSX.Element => (
  <Tag className={cn(css.display, 'text-[21px] leading-[26px]', className)}>{children}</Tag>
);

export const PageTitle = ({
  children,
  className
}: {
  children: ReactNode;
  className?: string;
}): React.JSX.Element => (
  <h1 className={cn('text-[24px] leading-[32px] @2xl:text-[28px] @2xl:leading-[36px]', className)}>
    {children}
  </h1>
);

/** Page body with the usual margins. */
export const Page = ({
  children,
  width = 'max-w-[1000px]',
  className
}: {
  children: ReactNode;
  width?: string;
  className?: string;
}): React.JSX.Element => (
  <div className={cn('mx-auto w-full px-4 py-4 @3xl:px-5', width, className)}>{children}</div>
);

export const Card = ({
  children,
  className
}: {
  children: ReactNode;
  className?: string;
}): React.JSX.Element => (
  <div className={cn('rounded-lg border border-[#d5d9d9] bg-white p-4', className)}>{children}</div>
);

/* ------------------------------------------------------ inputs ---------------------------------------------------- */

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
      <span className='mb-0.5 block text-[13px] leading-[19px] font-bold'>{label}</span>
      {children ?? (
        <input
          {...input}
          aria-invalid={!!error}
          className={cn(
            'h-[38px] w-full rounded-[3px] border bg-white px-2.5 text-[15px] shadow-[0_1px_2px_rgba(15,17,17,.15)_inset] outline-none focus:border-[#007185] focus:shadow-[0_0_0_3px_#c8f3fa] @lg:h-[33px] @lg:text-[14px]',
            error ? 'border-[#cc0c39]' : 'border-[#888c8c]'
          )}
        />
      )}
      {error ? (
        <span role='alert' className='mt-1 flex gap-1 text-[12px] leading-4 text-[#c40000]'>
          <b className='font-bold'>!</b> {error}
        </span>
      ) : (
        hint && <span className='mt-1 block text-[12px] leading-4 text-[#565959]'>{hint}</span>
      )}
    </label>
  );
}

export function Select({
  label,
  className,
  children,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement> & { label?: string }): React.JSX.Element {
  return (
    <span
      className={cn(
        'relative inline-flex h-[31px] items-center rounded-lg border border-[#888c8c] bg-white pr-6 pl-2.5 text-[13px] shadow-[0_2px_5px_rgba(213,217,217,.5)] focus-within:shadow-[0_0_0_3px_#c8f3fa] hover:bg-[#f7fafa]',
        className
      )}
    >
      {label && <span className='mr-1 shrink-0'>{label}</span>}
      <select
        {...rest}
        aria-label={rest['aria-label'] ?? label}
        className='h-full min-w-0 flex-1 cursor-pointer appearance-none truncate bg-transparent outline-none'
      >
        {children}
      </select>
      <ChevronDown size={14} className='pointer-events-none absolute right-2' />
    </span>
  );
}

export function Check({
  checked,
  onChange,
  children,
  radio,
  className,
  disabled
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children?: ReactNode;
  radio?: boolean;
  className?: string;
  disabled?: boolean;
}): React.JSX.Element {
  return (
    <label className={cn('flex cursor-pointer items-start gap-2', disabled && 'opacity-50', className)}>
      <input
        type={radio ? 'radio' : 'checkbox'}
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className='mt-[3px] size-[15px] shrink-0 cursor-pointer accent-[#2162a1]'
      />
      <span className='min-w-0 flex-1'>{children}</span>
    </label>
  );
}

/** The yellow-framed counter of the cart. */
export function Stepper({
  value,
  onChange,
  most = 99,
  least = 0
}: {
  value: number;
  onChange: (value: number) => void;
  most?: number;
  least?: number;
}): React.JSX.Element {
  return (
    <span className='inline-flex h-[34px] items-center rounded-full border-[3px] border-[#ffd814] bg-white @lg:h-[32px]'>
      <button
        type='button'
        aria-label={value <= 1 && least === 0 ? 'Delete' : 'Decrease quantity by one'}
        disabled={value <= least}
        onClick={() => onChange(value - 1)}
        className='grid h-full w-9 place-items-center rounded-full hover:bg-[#f0f2f2] disabled:opacity-40'
      >
        {value <= 1 && least === 0 ? <Trash2 size={15} /> : <Minus size={15} />}
      </button>
      <span className='min-w-6 text-center font-bold' aria-live='polite'>
        {value}
      </span>
      <button
        type='button'
        aria-label='Increase quantity by one'
        disabled={value >= most}
        onClick={() => onChange(value + 1)}
        className='grid h-full w-9 place-items-center rounded-full hover:bg-[#f0f2f2] disabled:opacity-40'
      >
        <Plus size={15} />
      </button>
    </span>
  );
}

/* ------------------------------------------------------ prices ---------------------------------------------------- */

const SIZES = {
  s: ['text-[21px] leading-[24px]', 'text-[12px]', '-top-[0.42em]'],
  m: ['text-[28px] leading-[30px]', 'text-[13px]', '-top-[0.7em]'],
  l: ['text-[32px] leading-[34px]', 'text-[15px]', '-top-[0.72em]']
} as const;

export function Money({
  cents,
  size = 's',
  className
}: {
  cents: Cents;
  size?: keyof typeof SIZES;
  className?: string;
}): React.JSX.Element {
  const [whole, small, up] = SIZES[size];
  return (
    <span
      className={cn('inline-block whitespace-nowrap', className)}
      aria-label={`$${(cents / 100).toFixed(2)}`}
    >
      <span aria-hidden className={cn('relative', small, up)}>
        $
      </span>
      <span aria-hidden className={whole}>
        {Math.floor(cents / 100).toLocaleString('en-US')}
      </span>
      <span aria-hidden className={cn('relative', small, up)}>
        {String(Math.round(cents) % 100).padStart(2, '0')}
      </span>
    </span>
  );
}

export const plain = (cents: Cents): string =>
  `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function PriceLine({
  price,
  size = 's',
  member = true
}: {
  price: PriceValue;
  size?: keyof typeof SIZES;
  member?: boolean;
}): React.JSX.Element {
  const cents = price.primeOnly && !member && price.listCents ? price.listCents : price.cents;
  const list = cents === price.listCents ? undefined : price.listCents;
  return (
    <div className='flex flex-wrap items-baseline gap-x-1.5'>
      {size === 'l' && list && price.off ? (
        <span className='text-[28px] leading-[34px] font-light text-[#cc0c39]'>-{price.off}%</span>
      ) : null}
      <Money cents={cents} size={size} />
      {list && (
        <span className='text-[13px] text-[#565959]'>
          {price.deal ? 'List: ' : 'Typical: '}
          <s>{plain(list)}</s>
        </span>
      )}
    </div>
  );
}

export const DealBadge = ({ price }: { price: PriceValue }): React.JSX.Element | null =>
  price.deal ? (
    <span className='inline-block rounded-[2px] bg-[#cc0c39] px-1.5 py-[3px] text-[12px] leading-[18px] font-bold text-white'>
      {price.deal}
    </span>
  ) : null;

/* ------------------------------------------------------ stars ----------------------------------------------------- */

const STAR = 'M8 1.2l2.1 4.5 4.9.6-3.6 3.4.95 4.9L8 12.2l-4.35 2.4.95-4.9L1 6.3l4.9-.6z';

export function Stars({
  value,
  size = 14,
  of = 5
}: {
  value: number;
  size?: number;
  /** How many stars to draw: 1 for the short form next to a number. */
  of?: number;
}): React.JSX.Element {
  // Shown in halves, like the shop does.
  const shown = Math.round(value * 2) / 2;
  return (
    <span
      role='img'
      aria-label={of === 1 ? 'stars' : `${value.toFixed(1)} out of 5 stars`}
      className='relative inline-block shrink-0 align-[-2px]'
      style={{ width: size * of, height: size }}
    >
      {[false, true].map((full) => (
        <span
          key={String(full)}
          className='absolute inset-y-0 left-0 overflow-hidden'
          style={{ width: full ? size * shown : size * of }}
        >
          <svg width={size * of} height={size} viewBox={`0 0 ${of * 16} 16`}>
            {Array.from({ length: of }, (_, i) => (
              <path
                key={i}
                transform={`translate(${i * 16} 0)`}
                d={STAR}
                fill={full ? '#ff6200' : '#fff'}
                stroke='#e25600'
                strokeWidth='.9'
              />
            ))}
          </svg>
        </span>
      ))}
    </span>
  );
}

/** '1.7K', '13.7K', '120K' */
export const compact = (value: number): string =>
  value < 1000 ? String(value) : `${(value / 1000).toFixed(value < 100_000 ? 1 : 0).replace(/\.0$/, '')}K`;

export function RatingLine({
  product,
  short
}: {
  product: Product;
  short?: boolean;
}): React.JSX.Element | null {
  const opinion = useOpinion(product.id);
  if (!opinion) return null;
  return (
    <span className='flex flex-wrap items-center gap-x-1 text-[13px] leading-[18px]'>
      {opinion.stars.toFixed(1)}
      {short ? <Stars value={1} size={13} of={1} /> : <Stars value={opinion.stars} />}
      <span className={css.link}>({compact(opinion.count)})</span>
    </span>
  );
}

/* ----------------------------------------------------- pictures --------------------------------------------------- */

/** Draws what is about to be seen. Without a key the shop says "No image available", like it does for lazy sellers. */
export function useDrawings(products: Product[]): void {
  const key = products
    .filter(({ look, svg }) => !look && !svg)
    .map(({ id }) => id)
    .join();
  useEffect(() => {
    if (key) void drawProducts(products);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when other products appear
  }, [key]);
  const named = products
    .filter(({ photo }) => photo)
    .map(({ id }) => id)
    .join();
  useEffect(() => {
    if (named) findPhotosOf(products);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when other products appear
  }, [named]);
}

export function Picture({
  product,
  className,
  bare
}: {
  product: Product;
  className?: string;
  /** Without the grey behind it. */
  bare?: boolean;
}): React.JSX.Element {
  const drawn = drawingOf(product);
  const [late, setLate] = useState(false);
  const photos = shelves.use((s) => s.photos[product.id]);
  const [lost, setLost] = useState<string>();
  const photo = photos?.find((one) => one.url !== lost);
  const url = drawn ?? (product.svg ? svgDataUrl(product.svg) : null);
  useEffect(() => {
    if (url) return;
    const timer = setTimeout(() => setLate(true), brainAvailable('live') ? 45_000 : 0);
    return () => clearTimeout(timer);
  }, [url]);
  return (
    <span
      className={cn('relative grid place-items-center overflow-hidden', !bare && 'bg-[#f7f7f7]', className)}
    >
      {photo ? (
        <img
          src={photo.url}
          alt=''
          title={photo.credit}
          referrerPolicy='no-referrer'
          loading='lazy'
          draggable={false}
          onError={() => setLost(photo.url)}
          className='absolute inset-0 size-full object-contain'
        />
      ) : url ? (
        // A data: URL of our own drawing or of SVG that went through the sanitiser.
        <img
          src={url}
          alt=''
          draggable={false}
          className='absolute inset-0 size-full object-contain p-[6%] mix-blend-multiply'
        />
      ) : late ? (
        <span className='grid place-items-center gap-1 p-2 text-center text-[11px] leading-[14px] text-[#888c8c]'>
          <ImageOff size={26} strokeWidth={1.3} />
          No image available
        </span>
      ) : (
        <span className={cn('absolute inset-0', css.shimmer)} aria-label='Loading picture' />
      )}
    </span>
  );
}

/* -------------------------------------------------------- misc ---------------------------------------------------- */

export const Rule = ({ className }: { className?: string }): React.JSX.Element => (
  <hr className={cn('border-0 border-t border-[#d5d9d9]', className)} />
);

export function Note({
  tone = 'info',
  title,
  children,
  className
}: {
  tone?: 'info' | 'error' | 'good' | 'warn';
  title?: ReactNode;
  children?: ReactNode;
  className?: string;
}): React.JSX.Element {
  const [edge, mark, glyph] = {
    info: ['#2162a1', '#2162a1', 'i'],
    error: ['#cc0c39', '#cc0c39', '!'],
    good: ['#067d62', '#067d62', '✓'],
    warn: ['#de7921', '#de7921', '!']
  }[tone];
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      style={{ borderColor: edge }}
      className={cn('flex gap-3 rounded-lg border border-l-[10px] bg-white p-3.5', className)}
    >
      <span
        aria-hidden
        style={{ background: mark }}
        className='mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-full text-[12px] leading-none font-bold text-white'
      >
        {glyph}
      </span>
      <div className='min-w-0 flex-1'>
        {title && <p className='font-bold'>{title}</p>}
        {children}
      </div>
    </div>
  );
}

export const Crumbs = ({ items }: { items: { label: string; to?: string }[] }): React.JSX.Element => (
  <nav aria-label='Breadcrumb' className='mb-2 flex flex-wrap items-center gap-x-1.5 text-[13px]'>
    {items.map(({ label, to }, i) => (
      <span key={label} className='flex items-center gap-1.5'>
        {i > 0 && <ChevronRight size={12} className='text-[#565959]' />}
        {to ? <Go to={to}>{label}</Go> : <span className='text-[#c45500]'>{label}</span>}
      </span>
    ))}
  </nav>
);

export const Loading = ({ label }: { label: string }): React.JSX.Element => (
  <div className='grid place-items-center gap-3 py-14 text-[#565959]'>
    <Spinner size={30} color='#ff9900' label={label} />
    {label}
  </div>
);
