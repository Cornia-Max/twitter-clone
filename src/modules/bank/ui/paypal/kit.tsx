import { createContext, useContext, useId } from 'react';
import cn from 'clsx';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import { money } from '@/world/money';
import { BRANDS } from '@/ui/brands';
import { describeSource } from '@/ui/payment-sources';
import styles from '../bank.module.css';
import type { ReactNode } from 'react';
import type { SurfaceProps } from '@/contracts/module';
import type { PaySource, Txn } from '@/contracts/money';

export const display = styles.outfit;
export const Nav = createContext<SurfaceProps>({
  path: '/',
  host: '',
  surface: 'app',
  navigate: () => undefined,
  back: () => undefined
});
export const useNav = (): SurfaceProps => useContext(Nav);

export function Pill({
  children,
  onClick,
  disabled,
  kind = 'black',
  type = 'button',
  className
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  kind?: 'black' | 'grey' | 'danger';
  type?: 'button' | 'submit';
  className?: string;
}): React.JSX.Element {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'flex h-12 w-full items-center justify-center gap-2 rounded-full px-5 text-[15px] font-medium transition-colors disabled:bg-[#d6d6d6] disabled:text-white',
        kind === 'black' && 'bg-black text-white hover:bg-[#2b2b2b]',
        kind === 'grey' && 'bg-[#eceff6] text-black hover:bg-[#dfe4ef]',
        kind === 'danger' && 'bg-[#fdecee] text-[#c4122f] hover:bg-[#fbdde1]',
        className
      )}
    >
      {children}
    </button>
  );
}

/** A page below the tabs: round back button, big title. */
export function Page({
  title,
  children,
  footer
}: {
  title?: string;
  children: ReactNode;
  footer?: ReactNode;
}): React.JSX.Element {
  const { back } = useNav();
  return (
    <div className='flex h-full flex-col bg-white'>
      <div className='min-h-0 flex-1 overflow-y-auto'>
        <div className='mx-auto w-full max-w-xl px-4 pb-10'>
          <button
            type='button'
            aria-label='Back'
            onClick={back}
            className='mt-3 flex size-10 items-center justify-center rounded-full bg-[#eceff6] hover:bg-[#dfe4ef]'
          >
            <ArrowLeft className='size-5' />
          </button>
          {title && (
            <h1 className={cn(display, 'pt-4 pb-3 text-[28px] leading-tight font-bold tracking-[-0.02em]')}>
              {title}
            </h1>
          )}
          {children}
        </div>
      </div>
      {footer && (
        <div className='shrink-0 bg-white px-4 pt-2 pb-5'>
          <div className='mx-auto max-w-[544px]'>{footer}</div>
        </div>
      )}
    </div>
  );
}

export function Input({
  label,
  value,
  onChange,
  type = 'text',
  inputMode,
  error,
  autoFocus,
  maxLength,
  autoComplete = 'off'
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  inputMode?: 'text' | 'numeric' | 'decimal' | 'email' | 'tel';
  error?: string | null;
  autoFocus?: boolean;
  maxLength?: number;
  autoComplete?: string;
}): React.JSX.Element {
  const id = useId();
  return (
    <div>
      <div
        className={cn(
          'relative rounded-xl border bg-white focus-within:border-black focus-within:ring-1 focus-within:ring-black',
          error ? 'border-[#c4122f]' : 'border-[#929496]'
        )}
      >
        <input
          id={id}
          type={type}
          inputMode={inputMode}
          value={value}
          autoFocus={autoFocus}
          maxLength={maxLength}
          autoComplete={autoComplete}
          placeholder=' '
          aria-invalid={!!error}
          onChange={(event) => onChange(event.target.value)}
          className='peer h-15 w-full rounded-xl bg-transparent px-4 pt-5 text-base outline-none'
        />
        <label
          htmlFor={id}
          className='pointer-events-none absolute top-2.5 left-4 text-[12px] text-[#5f6166] transition-all peer-placeholder-shown:top-[18px] peer-placeholder-shown:text-base peer-focus:top-2.5 peer-focus:text-[12px]'
        >
          {label}
        </label>
      </div>
      {error && (
        <p role='alert' className='mt-1.5 text-[13px] text-[#c4122f]'>
          {error}
        </p>
      )}
    </div>
  );
}

export function Line({
  icon,
  title,
  detail,
  value,
  onClick
}: {
  icon?: ReactNode;
  title: ReactNode;
  detail?: ReactNode;
  value?: ReactNode;
  onClick?: () => void;
}): React.JSX.Element {
  const body = (
    <>
      {icon}
      <span className='min-w-0 flex-1'>
        <span className='block truncate text-[15px] font-medium'>{title}</span>
        {detail && <span className='block text-[14px] text-[#5f6166]'>{detail}</span>}
      </span>
      {value && <span className='shrink-0 text-right text-[15px]'>{value}</span>}
      {onClick && !value && <ChevronRight className='size-5 shrink-0 text-[#5f6166]' strokeWidth={1.6} />}
    </>
  );
  const look =
    'flex min-h-[68px] items-center gap-3 border-b border-[#e9ebf1] py-2.5 text-left last:border-0';
  return onClick ? (
    <button type='button' className={cn(look, 'w-full hover:bg-[#f6f7fb]')} onClick={onClick}>
      {body}
    </button>
  ) : (
    <div className={look}>{body}</div>
  );
}

export const RoundIcon = ({
  children,
  colour = '#eceff6',
  dark
}: {
  children: ReactNode;
  colour?: string;
  dark?: boolean;
}): React.JSX.Element => (
  <span
    className={cn(
      'flex size-11 shrink-0 items-center justify-center rounded-full',
      dark ? 'text-white' : 'text-black'
    )}
    style={{ background: colour }}
  >
    {children}
  </span>
);

export const Note = ({
  children,
  tone = 'info'
}: {
  children: ReactNode;
  tone?: 'info' | 'bad';
}): React.JSX.Element => (
  <div
    role={tone === 'bad' ? 'alert' : undefined}
    className={cn(
      'rounded-2xl p-4 text-[14px] leading-snug',
      tone === 'bad' ? 'bg-[#fdecee] text-[#8c0f22]' : 'bg-[#f6f7fb]'
    )}
  >
    {children}
  </div>
);

export const Facts = ({
  rows
}: {
  rows: ([string, ReactNode] | null | false | undefined | '')[];
}): React.JSX.Element => (
  <dl className='rounded-2xl bg-[#f6f7fb] px-4'>
    {rows.map(
      (row) =>
        row && (
          <div
            key={row[0]}
            className='flex justify-between gap-6 border-b border-[#e9ebf1] py-3 text-[15px] last:border-0'
          >
            <dt className='shrink-0 text-[#5f6166]'>{row[0]}</dt>
            <dd className='min-w-0 text-right break-words'>{row[1]}</dd>
          </div>
        )
    )}
  </dl>
);

/** The two overlapping Ps. */
export const Monogram = ({ size = 28, light }: { size?: number; light?: boolean }): React.JSX.Element => (
  <svg viewBox='0 0 24 24' width={size} height={size} role='img' aria-label={BRANDS.paypal.name}>
    <path
      d='M7.600 3h7.200c3.400 0 5.300 1.900 4.800 5.100-.6 4-3.300 6.100-7.200 6.100h-2.100c-.6 0-1 .4-1.100 1L8.300 21H3.900c-.4 0-.6-.3-.6-.7L6.200 4.200C6.300 3.500 6.900 3 7.600 3Z'
      fill={light ? '#ffffff' : '#002992'}
    />
    <path
      d='M20.400 8.400c.9.900 1.200 2.200.9 3.900-.6 3.500-2.900 5.200-6.400 5.200h-1.500c-.6 0-1 .4-1.100.9l-.6 3.400c-.1.500-.500.800-1 .800H7.900l1.200-6.900c.1-.7.700-1.200 1.400-1.200h2.100c4.300 0 7.100-2.200 7.800-6.100Z'
      fill='#5fcdfe'
    />
  </svg>
);

/** What PayPal knows of: everything on the balance, and payments it took out of cards and banks. */
export const payPalTxns = (walletId: string, txns: Txn[]): Txn[] =>
  txns
    .filter(
      (t) =>
        t.accountId === walletId || t.ref?.startsWith('paypal:friends') || t.ref?.startsWith('paypal:goods')
    )
    .sort((a, b) => b.at - a.at);
export const usePayPalTxns = (walletId: string): Txn[] =>
  payPalTxns(
    walletId,
    money.use((s) => s.txns)
  );

export const partner = (txn: Txn): string =>
  txn.merchant.replace(/^PayPal \*/, '').replace(/^Payment from /, '');
export const sourceName = (source: PaySource | undefined): string => {
  const known = describeSource(source);
  if (!known) return 'Closed payment method';
  return known.account.kind === 'wallet' ? 'PayPal balance' : known.title;
};
