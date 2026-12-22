import { createContext, useContext, useId } from 'react';
import cn from 'clsx';
import { fundingAccounts } from '../../engine/accounts';
import { describeSource } from '@/ui/payment-sources';
import { useMoney } from '../kit/hooks';
import { usd } from '@/world/money';
import type { ReactNode } from 'react';
import type { SurfaceProps } from '@/contracts/module';
import type { MoneyAccount } from '@/contracts/money';

export const Nav = createContext<SurfaceProps>({
  path: '/',
  host: '',
  surface: 'web',
  navigate: () => undefined,
  back: () => undefined
});
export const useNav = (): SurfaceProps => useContext(Nav);

export const Go = ({
  to,
  children,
  className
}: {
  to: string;
  children: ReactNode;
  className?: string;
}): React.JSX.Element => {
  const { navigate } = useNav();
  return (
    <button
      type='button'
      onClick={() => navigate(to)}
      className={cn('text-left text-[#005ea2] underline hover:text-[#1a4480]', className)}
    >
      {children}
    </button>
  );
};

/** The button of the U.S. Web Design System. */
export function GovButton({
  children,
  onClick,
  disabled,
  outline,
  type = 'button',
  colour = '#005ea2'
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  outline?: boolean;
  type?: 'button' | 'submit';
  colour?: string;
}): React.JSX.Element {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'min-h-11 rounded-[4px] px-5 py-2.5 text-[16px] leading-tight font-bold hover:brightness-90 disabled:bg-[#c9c9c9]! disabled:text-[#454545]! disabled:shadow-none! disabled:hover:brightness-100',
        outline ? 'bg-white' : 'text-white'
      )}
      style={outline ? { color: colour, boxShadow: `inset 0 0 0 2px ${colour}` } : { background: colour }}
    >
      {children}
    </button>
  );
}

export const Alert = ({
  children,
  title,
  tone = 'info'
}: {
  children?: ReactNode;
  title?: string;
  tone?: 'info' | 'warning' | 'error' | 'success';
}): React.JSX.Element => {
  const [bar, back] = {
    info: ['#00bde3', '#e7f6f8'],
    warning: ['#ffbe2e', '#faf3d1'],
    error: ['#d54309', '#f4e3db'],
    success: ['#00a91c', '#ecf3ec']
  }[tone];
  return (
    <div
      role={tone === 'error' ? 'alert' : undefined}
      className='border-l-8 px-5 py-4'
      style={{ borderColor: bar, background: back }}
    >
      {title && <p className='text-[20px] leading-snug font-bold'>{title}</p>}
      {children && <div className={cn('text-[16px] leading-relaxed', title && 'pt-1')}>{children}</div>}
    </div>
  );
};

export function GovInput({
  label,
  hint,
  value,
  onChange,
  prefix,
  inputMode,
  maxLength,
  error
}: {
  label: string;
  hint?: string;
  value: string;
  onChange: (v: string) => void;
  prefix?: string;
  inputMode?: 'decimal' | 'numeric';
  maxLength?: number;
  error?: string | null;
}): React.JSX.Element {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className='block text-[16px] font-bold'>
        {label}
      </label>
      {hint && <p className='text-[15px] text-[#5c5c5c]'>{hint}</p>}
      <span
        className={cn(
          'mt-1.5 flex h-10 max-w-80 items-center border bg-white focus-within:outline-4 focus-within:outline-[#2491ff]',
          error ? 'border-2 border-[#b50909]' : 'border-[#565c65]'
        )}
      >
        {prefix && <span className='pl-2.5 text-[#5c5c5c]'>{prefix}</span>}
        <input
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          inputMode={inputMode}
          maxLength={maxLength}
          autoComplete='off'
          className='h-full min-w-0 flex-1 bg-transparent px-2.5 text-[16px] outline-none'
        />
      </span>
      {error && (
        <p role='alert' className='pt-1 text-[15px] font-bold text-[#b50909]'>
          {error}
        </p>
      )}
    </div>
  );
}

/** USWDS radio tiles. */
export function Tiles<T extends string | number>({
  name,
  value,
  options,
  onChange
}: {
  name: string;
  value: T | undefined;
  options: { value: T; label: ReactNode; detail?: ReactNode; disabled?: boolean }[];
  onChange: (value: T) => void;
}): React.JSX.Element {
  return (
    <div role='radiogroup' aria-label={name} className='space-y-2'>
      {options.map((o) => (
        <label
          key={String(o.value)}
          className={cn(
            'flex gap-3 rounded-[4px] border-2 bg-white p-4',
            o.value === value ? 'border-[#005ea2] bg-[#eff6fb]' : 'border-[#c9c9c9]',
            o.disabled ? 'opacity-60' : 'cursor-pointer'
          )}
        >
          <input
            type='radio'
            name={name}
            checked={o.value === value}
            disabled={o.disabled}
            onChange={() => onChange(o.value)}
            className='mt-0.5 size-5 shrink-0 accent-[#005ea2]'
          />
          <span className='min-w-0'>
            <span className='block text-[16px] leading-snug font-semibold'>{o.label}</span>
            {o.detail && (
              <span className='block pt-1 text-[15px] leading-snug text-[#454545]'>{o.detail}</span>
            )}
          </span>
        </label>
      ))}
    </div>
  );
}

export const accountTitle = (id: string): string =>
  describeSource({ accountId: id })?.title ?? 'Closed account';
export const useBankAccounts = (): MoneyAccount[] => useMoney(() => fundingAccounts());

export function AccountTiles({
  value,
  onChange
}: {
  value: string | undefined;
  onChange: (id: string) => void;
}): React.JSX.Element {
  const accounts = useBankAccounts();
  if (!accounts.length)
    return (
      <Alert tone='warning'>
        You have no bank account in the United States. Open a checking account first.
      </Alert>
    );
  return (
    <Tiles
      name='Bank account'
      value={value}
      onChange={onChange}
      options={accounts.map((a) => ({
        value: a.id,
        label: accountTitle(a.id),
        detail: `${usd(a.balanceCents)} in the account`,
        disabled: a.status !== 'active'
      }))}
    />
  );
}

export const FlagStrip = ({ dark }: { dark?: boolean }): React.JSX.Element => (
  <p
    className={cn(
      'flex items-center gap-2 px-4 py-1 text-[12px]',
      dark ? 'text-white' : 'bg-[#f0f0f0] text-[#1b1b1b]'
    )}
  >
    <svg viewBox='0 0 16 11' width='16' height='11' aria-hidden>
      <rect width='16' height='11' fill='#fff' />
      {[0, 2, 4, 6, 8, 10].map((y) => (
        <rect key={y} y={y} width='16' height='1' fill='#db3e1f' />
      ))}
      <rect width='7' height='6' fill='#1e33b1' />
    </svg>
    An official website of the United States government, simulated
  </p>
);
