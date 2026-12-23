import { createContext, useContext, useId, useState } from 'react';
import cn from 'clsx';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Landmark,
  TriangleAlert,
  X
} from 'lucide-react';
import { Menu } from '@/ui/menu';
import { usd } from '@/world/money';
import { bankName } from '@/world/pay/total';
import { ending, labelOf, nameOf } from '../../engine/accounts';
import type { ReactNode } from 'react';
import type { SurfaceProps } from '@/contracts/module';
import type { Cents } from '@/contracts/common';
import type { MoneyAccount } from '@/contracts/money';

export const Nav = createContext<SurfaceProps>({
  path: '/',
  host: '',
  surface: 'app',
  navigate: () => undefined,
  back: () => undefined
});
export const useNav = (): SurfaceProps => useContext(Nav);

/** 'CHECKING (...4555)': accounts are written in capitals everywhere. */
export const title = (account: MoneyAccount): string => `${nameOf(account).toUpperCase()} ${ending(account)}`;
export const label = labelOf;

/** An inner screen: light bar with a centred title in the app, "< Back" above a narrow column on the web. */
export function Screen({
  title: heading,
  children,
  footer,
  cancel,
  wide,
  tone = 'white'
}: {
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  /** Shows "Cancel" and where it leads. */
  cancel?: string;
  wide?: boolean;
  tone?: 'white' | 'band';
}): React.JSX.Element {
  const { back, navigate, surface } = useNav();
  return (
    <div className={cn('flex h-full flex-col', tone === 'band' ? 'bg-[#f5f7f8]' : 'bg-white')}>
      <header
        className={cn(
          'flex h-13 shrink-0 items-center',
          surface === 'app'
            ? 'border-b border-[#dfe3e6] bg-[#f5f7f8] px-1'
            : 'mx-auto w-full max-w-4xl px-4 pt-3'
        )}
      >
        <button
          type='button'
          onClick={back}
          aria-label='Back'
          className='flex h-11 min-w-20 items-center gap-1 pl-2 text-[15px]'
        >
          <ChevronLeft className='size-6 text-[#0060f0]' strokeWidth={1.8} />
          {surface === 'web' && 'Back'}
        </button>
        <h1 className='flex-1 truncate text-center text-[17px]'>{heading}</h1>
        <span className='min-w-20 text-right'>
          {cancel && (
            <button
              type='button'
              className='h-11 px-3 text-[15px] text-[#0060f0]'
              onClick={() => navigate(cancel, { replace: true })}
            >
              Cancel
            </button>
          )}
        </span>
      </header>
      <div className='min-h-0 flex-1 overflow-y-auto'>
        <div className={cn('mx-auto w-full pb-8', wide ? 'max-w-4xl' : 'max-w-[520px]')}>{children}</div>
      </div>
      {footer && (
        <footer className='shrink-0 border-t border-[#dfe3e6] bg-white px-4 py-3'>
          <div className='mx-auto max-w-[488px]'>{footer}</div>
        </footer>
      )}
    </div>
  );
}

export function Button({
  children,
  onClick,
  disabled,
  kind = 'primary',
  type = 'button',
  className
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  kind?: 'primary' | 'secondary' | 'danger';
  type?: 'button' | 'submit';
  className?: string;
}): React.JSX.Element {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'flex min-h-11 w-full items-center justify-center rounded px-4 text-base font-semibold transition-colors',
        kind === 'primary' && 'bg-[#0060f0] text-white hover:bg-[#0a4386] active:bg-[#005eb8]',
        kind === 'secondary' && 'border border-[#8c8e90] bg-white text-[#101820] hover:bg-[#f5f7f8]',
        kind === 'danger' && 'border border-[#bf2155] bg-white text-[#bf2155] hover:bg-[#fdf2f5]',
        'disabled:border-transparent disabled:bg-[#d8dcdf] disabled:text-[#717171]',
        className
      )}
    >
      {children}
    </button>
  );
}

export const LinkButton = ({
  children,
  onClick,
  className
}: {
  children: ReactNode;
  onClick: () => void;
  className?: string;
}): React.JSX.Element => (
  <button
    type='button'
    onClick={onClick}
    className={cn('text-left text-[15px] text-[#0060f0] hover:underline', className)}
  >
    {children}
  </button>
);

/** A line that leads somewhere: icon, words, chevron. */
export function Row({
  icon,
  children,
  detail,
  value,
  onClick
}: {
  icon?: ReactNode;
  children: ReactNode;
  detail?: ReactNode;
  value?: ReactNode;
  onClick?: () => void;
}): React.JSX.Element {
  const body = (
    <>
      {icon && <span className='flex w-7 shrink-0 justify-center text-[#0060f0]'>{icon}</span>}
      <span className='min-w-0 flex-1'>
        <span className='block text-[15px]'>{children}</span>
        {detail && <span className='block text-[13px] text-[#5c5f61]'>{detail}</span>}
      </span>
      {value && <span className='shrink-0 text-right text-[15px]'>{value}</span>}
      {onClick && <ChevronRight className='size-5 shrink-0 text-[#0060f0]' strokeWidth={1.7} />}
    </>
  );
  const look =
    'flex min-h-14 w-full items-center gap-3 border-b border-[#e3e6e8] px-4 py-2.5 text-left last:border-b-0';
  return onClick ? (
    <button type='button' className={cn(look, 'hover:bg-[#f5f7f8]')} onClick={onClick}>
      {body}
    </button>
  ) : (
    <div className={look}>{body}</div>
  );
}

export const Card = ({
  children,
  className
}: {
  children: ReactNode;
  className?: string;
}): React.JSX.Element => (
  <div className={cn('overflow-hidden rounded-lg border border-[#d6dade] bg-white', className)}>
    {children}
  </div>
);
export const Heading = ({
  children,
  action
}: {
  children: ReactNode;
  action?: ReactNode;
}): React.JSX.Element => (
  <div className='flex items-baseline justify-between px-4 pt-6 pb-2'>
    <h2 className='text-lg font-semibold'>{children}</h2>
    {action}
  </div>
);
export const Facts = ({
  rows
}: {
  rows: ([string, ReactNode] | null | false | undefined | '' | 0)[];
}): React.JSX.Element => (
  <dl>
    {rows.map(
      (row) =>
        row && (
          <div
            key={row[0]}
            className='flex items-baseline justify-between gap-6 border-b border-[#e3e6e8] px-4 py-3 text-[15px]'
          >
            <dt className='shrink-0 text-[#5c5f61]'>{row[0]}</dt>
            <dd className='min-w-0 text-right break-words'>{row[1]}</dd>
          </div>
        )
    )}
  </dl>
);

/** Label above, value, one line below: the form field of the app. */
export function Field({
  label: name,
  value,
  onChange,
  placeholder,
  type = 'text',
  inputMode,
  hint,
  error,
  maxLength,
  multiline,
  autoFocus
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: string;
  inputMode?: 'text' | 'numeric' | 'decimal' | 'email' | 'tel';
  hint?: ReactNode;
  error?: string | null;
  maxLength?: number;
  multiline?: boolean;
  autoFocus?: boolean;
}): React.JSX.Element {
  const id = useId();
  const look = cn(
    'w-full border-b bg-transparent py-1.5 text-base outline-none placeholder:text-[#8c8e90] focus:border-[#0060f0] focus:shadow-[0_1px_0_#0060f0]',
    error ? 'border-[#bf2155]' : 'border-[#8c8e90]'
  );
  const common = {
    id,
    value,
    placeholder,
    maxLength,
    autoFocus,
    className: look,
    'aria-invalid': !!error,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      onChange(event.target.value)
  };
  return (
    <div className='px-4 pt-4'>
      <label htmlFor={id} className='block text-[13px] text-[#5c5f61]'>
        {name}
      </label>
      {multiline ? (
        <textarea {...common} rows={4} />
      ) : (
        <input {...common} type={type} inputMode={inputMode} autoComplete='off' />
      )}
      {error ? (
        <p role='alert' className='mt-1 text-[13px] text-[#bf2155]'>
          {error}
        </p>
      ) : (
        hint && <p className='mt-1 text-[13px] text-[#5c5f61]'>{hint}</p>
      )}
    </div>
  );
}

/** What was typed into an amount field, in cents. */
export const parseCents = (text: string): Cents => Math.round(Number(text.replace(/[^\d.]/g, '')) * 100) || 0;

/** The big thin amount in the middle of every payment. */
export function Amount({
  value,
  onChange,
  hint,
  error,
  autoFocus
}: {
  value: string;
  onChange: (value: string) => void;
  hint?: ReactNode;
  error?: string | null;
  autoFocus?: boolean;
}): React.JSX.Element {
  const id = useId();
  return (
    <div className='px-4 pt-5 text-center'>
      <label htmlFor={id} className='text-[13px] text-[#5c5f61]'>
        Amount
      </label>
      <div
        className={cn(
          'mx-auto flex items-center justify-center border-b text-[40px] leading-tight font-light',
          error ? 'border-[#bf2155]' : 'border-[#8c8e90]'
        )}
      >
        <span className={cn(!value && 'text-[#8c8e90]')}>$</span>
        <input
          id={id}
          inputMode='decimal'
          autoFocus={autoFocus}
          value={value}
          placeholder='0.00'
          autoComplete='off'
          onChange={(event) => {
            const next = event.target.value.replace(/[^\d.]/g, '');
            if (/^\d{0,9}(\.\d{0,2})?$/.test(next)) onChange(next);
          }}
          className='bg-transparent text-left font-light outline-none placeholder:text-[#8c8e90]'
          style={{ width: `${(value ? value.length + 0.3 : 4) * 0.6}em` }}
        />
      </div>
      {error ? (
        <p role='alert' className='mt-1.5 text-[13px] text-[#bf2155]'>
          {error}
        </p>
      ) : (
        hint && <p className='mt-1.5 text-[13px] text-[#5c5f61]'>{hint}</p>
      )}
    </div>
  );
}

/** Label over a blue value with a chevron; opens the list of choices. */
export function Choice<T extends string>({
  label: name,
  value,
  options,
  onChange,
  placeholder = 'Choose'
}: {
  label: string;
  value: T | undefined;
  options: { value: T; label: string; detail?: string; disabled?: boolean }[];
  onChange: (value: T) => void;
  placeholder?: string;
}): React.JSX.Element {
  const current = options.find((o) => o.value === value);
  return (
    <div className='px-4 pt-4'>
      <p className='text-[13px] text-[#5c5f61]'>{name}</p>
      <Menu
        matchWidth
        align='start'
        label={name}
        className='max-h-80 overflow-y-auto rounded border border-[#ccc] bg-white py-1 text-[15px] shadow-lg'
        itemClassName='px-3 py-2.5 hover:bg-[#f0f5ff]'
        trigger={
          <button
            type='button'
            className='flex w-full items-center gap-2 border-b border-[#8c8e90] py-1.5 text-left text-[15px]'
            aria-label={name}
          >
            <span className={cn('min-w-0 flex-1 truncate', current ? 'text-[#0060f0]' : 'text-[#5c5f61]')}>
              {current?.label ?? placeholder}
            </span>
            {current?.detail && <span className='shrink-0 text-[#101820]'>{current.detail}</span>}
            <ChevronDown className='size-5 shrink-0 text-[#0060f0]' strokeWidth={1.7} />
          </button>
        }
        items={options.map((o) => ({
          label: o.label,
          description: o.detail,
          checked: o.value === value,
          disabled: o.disabled,
          onSelect: () => onChange(o.value)
        }))}
      />
    </div>
  );
}

/** An account somewhere else says where, once. */
const placed = (a: MoneyAccount): string => {
  const bank = bankName(a.institution).toUpperCase();
  return a.institution === 'chase' || title(a).startsWith(bank) ? title(a) : `${bank} ${title(a)}`;
};

export const accountOptions = (
  accounts: MoneyAccount[]
): { value: string; label: string; detail: string }[] =>
  accounts.map((a) => ({
    value: a.id,
    label: placed(a),
    detail: usd(a.balanceCents)
  }));

export function Switch({
  on,
  onChange,
  label: name,
  colour = '#0060f0'
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  label: string;
  colour?: string;
}): React.JSX.Element {
  return (
    <button
      type='button'
      role='switch'
      aria-checked={on}
      aria-label={name}
      onClick={() => onChange(!on)}
      className='relative h-7 w-12 shrink-0 rounded-full transition-colors'
      style={{ background: on ? colour : '#8c8e90' }}
    >
      <span
        className={cn(
          'absolute top-0.5 left-0.5 size-6 rounded-full bg-white shadow transition-transform',
          on && 'translate-x-5'
        )}
      />
    </button>
  );
}

export function Note({
  children,
  tone = 'info'
}: {
  children: ReactNode;
  tone?: 'info' | 'warning' | 'error';
}): React.JSX.Element {
  return (
    <div
      role={tone === 'error' ? 'alert' : undefined}
      className={cn(
        'mx-4 mt-4 border-l-4 px-3 py-2.5 text-[14px] leading-snug',
        tone === 'info' && 'border-[#0060f0] bg-[#eef4ff]',
        tone === 'warning' && 'border-[#d97b0d] bg-[#fff6e8]',
        tone === 'error' && 'border-[#bf2155] bg-[#fdf2f5]'
      )}
    >
      {children}
    </div>
  );
}

const MARKS = {
  done: { icon: Check, color: 'bg-[#128842]' },
  asks: { icon: TriangleAlert, color: 'bg-[#d97b0d]' },
  stopped: { icon: X, color: 'bg-[#5c5f61]' }
};
/** A mark and one sentence: where every payment and every request ends. */
export function Done({
  title: heading,
  mark = 'done',
  children,
  actions
}: {
  title: string;
  mark?: keyof typeof MARKS;
  children?: ReactNode;
  actions: ReactNode;
}): React.JSX.Element {
  const { icon: Mark, color } = MARKS[mark];
  return (
    <div className='px-4 pt-8 text-center'>
      <span className={cn('mx-auto flex size-12 items-center justify-center rounded-full text-white', color)}>
        <Mark className='size-7' strokeWidth={2.4} />
      </span>
      <h2 className='mt-4 text-[22px] leading-snug font-light' role='status'>
        {heading}
      </h2>
      <div className='mt-3 text-left'>{children}</div>
      <div className='mt-6 space-y-3'>{actions}</div>
    </div>
  );
}

export function Empty({
  title: heading,
  children
}: {
  title: string;
  children?: ReactNode;
}): React.JSX.Element {
  return (
    <div className='px-8 py-12 text-center'>
      <p className='text-base font-semibold'>{heading}</p>
      {children && <div className='mt-1 text-[14px] text-[#5c5f61]'>{children}</div>}
    </div>
  );
}

export function Tabs<T extends string>({
  value,
  options,
  onChange
}: {
  value: T;
  options: { value: T; label: ReactNode }[];
  onChange: (value: T) => void;
}): React.JSX.Element {
  return (
    <div role='tablist' className='flex border-b border-[#d6dade] bg-white'>
      {options.map((o) => (
        <button
          key={o.value}
          type='button'
          role='tab'
          aria-selected={o.value === value}
          onClick={() => onChange(o.value)}
          className={cn(
            'h-12 flex-1 border-b-[3px] px-2 text-[14px]',
            o.value === value ? 'border-[#0060f0] font-semibold text-[#0060f0]' : 'border-transparent'
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Chip({
  on,
  children,
  onClick
}: {
  on?: boolean;
  children: ReactNode;
  onClick: () => void;
}): React.JSX.Element {
  return (
    <button
      type='button'
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        'h-9 shrink-0 rounded-full border px-4 text-[14px] whitespace-nowrap',
        on ? 'border-[#0060f0] bg-[#eef4ff] font-semibold text-[#0060f0]' : 'border-[#8c8e90] bg-white'
      )}
    >
      {children}
    </button>
  );
}

export const AccountIcon = ({ account }: { account: MoneyAccount }): React.JSX.Element =>
  account.kind === 'credit' ? <CreditCard strokeWidth={1.5} /> : <Landmark strokeWidth={1.5} />;

/** State of a form that is sent once: the button locks while it works, and the message stays until something changes. */
export function useProblem(): [string | null, (problem: string | null) => void] {
  return useState<string | null>(null);
}
