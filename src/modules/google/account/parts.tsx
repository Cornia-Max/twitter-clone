import { createContext, useContext, useEffect, useId, useRef, useState } from 'react';
import cn from 'clsx';
import { ChevronDown } from 'lucide-react';
import { openUrl } from '@/os/api';
import { Avatar } from '@/ui/avatar';
import { BrandLogo } from '@/ui/brand-logo';
import type { InputHTMLAttributes, ReactNode } from 'react';
import type { SimAccount } from '@/contracts/identity';

/** Inside the "Continue with Google" sheet the page has no frame, footer or full height. */
export const InSheet = createContext(false);

export const INK = 'text-[#1f1f1f] dark:text-[#e3e3e3]';
export const QUIET = 'text-[#444746] dark:text-[#c4c7c5]';
export const LINK = 'text-[#0b57d0] dark:text-[#a8c7fa]';

export function GoogleWordmark({ height = 24 }: { height?: number }): React.JSX.Element {
  return (
    <svg viewBox='0 0 272 92' height={height} width={(height * 272) / 92} role='img' aria-label='Google'>
      <path
        fill='#EA4335'
        d='M115.75 47.18c0 12.77-9.99 22.18-22.25 22.18s-22.25-9.41-22.25-22.18C71.25 34.32 81.24 25 93.5 25s22.25 9.32 22.25 22.18zm-9.74 0c0-7.98-5.79-13.44-12.51-13.44S80.99 39.2 80.99 47.18c0 7.9 5.79 13.44 12.51 13.44s12.51-5.55 12.51-13.44z'
      />
      <path
        fill='#FBBC05'
        d='M163.75 47.18c0 12.77-9.99 22.18-22.25 22.18s-22.25-9.41-22.25-22.18c0-12.85 9.99-22.18 22.25-22.18s22.25 9.32 22.25 22.18zm-9.74 0c0-7.98-5.79-13.44-12.51-13.44s-12.51 5.46-12.51 13.44c0 7.9 5.79 13.44 12.51 13.44s12.51-5.55 12.51-13.44z'
      />
      <path
        fill='#4285F4'
        d='M209.75 26.34v39.82c0 16.38-9.66 23.07-21.08 23.07-10.75 0-17.22-7.19-19.66-13.07l8.48-3.53c1.51 3.61 5.21 7.87 11.17 7.87 7.31 0 11.84-4.51 11.84-13v-3.19h-.34c-2.18 2.69-6.38 5.04-11.68 5.04-11.09 0-21.25-9.66-21.25-22.09 0-12.52 10.16-22.26 21.25-22.26 5.29 0 9.49 2.35 11.68 4.96h.34v-3.61h9.25zm-8.56 20.92c0-7.81-5.21-13.52-11.84-13.52-6.72 0-12.35 5.71-12.35 13.52 0 7.73 5.63 13.36 12.35 13.36 6.63 0 11.84-5.63 11.84-13.36z'
      />
      <path fill='#34A853' d='M225 3v65h-9.5V3h9.5z' />
      <path
        fill='#EA4335'
        d='M262.02 54.48l7.56 5.04c-2.44 3.61-8.32 9.83-18.48 9.83-12.6 0-22.01-9.74-22.01-22.18 0-13.19 9.49-22.18 20.92-22.18 11.51 0 17.14 9.16 18.98 14.11l1.01 2.52-29.65 12.28c2.27 4.45 5.8 6.72 10.75 6.72 4.96 0 8.4-2.44 10.92-6.14zm-23.27-7.98l19.82-8.23c-1.09-2.77-4.37-4.7-8.23-4.7-4.95 0-11.84 4.37-11.59 12.93z'
      />
      <path
        fill='#4285F4'
        d='M35.29 41.41V32H67c.31 1.64.47 3.58.47 5.68 0 7.06-1.93 15.79-8.15 22.01-6.05 6.3-13.78 9.66-24.02 9.66C16.32 69.35.36 53.89.36 34.91.36 15.93 16.32.47 35.3.47c10.5 0 17.98 4.12 23.6 9.49l-6.64 6.64c-4.03-3.78-9.49-6.72-16.97-6.72-13.86 0-24.7 11.17-24.7 25.03 0 13.86 10.84 25.03 24.7 25.03 8.99 0 14.11-3.61 17.39-6.89 2.66-2.66 4.41-6.46 5.1-11.65l-22.49.01z'
      />
    </svg>
  );
}

function ErrorText({ id, children }: { id: string; children: ReactNode }): React.JSX.Element {
  return (
    <p
      id={id}
      role='alert'
      className='mt-1 flex items-start gap-2 pl-0.5 text-[12px] leading-4 text-[#b3261e] dark:text-[#f2b8b5]'
    >
      <svg viewBox='0 0 24 24' width={16} height={16} fill='currentColor' className='shrink-0' aria-hidden>
        <path d='M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm1 15h-2v-2h2zm0-4h-2V7h2z' />
      </svg>
      <span>{children}</span>
    </p>
  );
}

interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** `true` marks the field red without a line of its own, for a message that covers several fields. */
  error?: string | boolean | null;
  hint?: ReactNode;
  prefix?: string;
  suffix?: ReactNode;
}

const BOX =
  'peer h-14 w-full rounded-[4px] border bg-transparent px-[15px] text-[16px] outline-none focus:border-2 focus:px-[14px]';
const boxColour = (error: unknown): string =>
  error
    ? 'border-[#b3261e] dark:border-[#f2b8b5]'
    : 'border-[#747775] focus:border-[#0b57d0] dark:border-[#8e918f] dark:focus:border-[#a8c7fa]';
/** Sits on the border once there is something to read; the page behind it shows through its own colour. */
const labelClass = (floating: boolean, error: unknown): string =>
  cn(
    'pointer-events-none absolute left-3 max-w-[calc(100%-24px)] truncate bg-white px-1 transition-all duration-150 dark:bg-[var(--sheet,#0e0e0e)]',
    'peer-focus:-top-2 peer-focus:text-[12px] peer-focus:leading-4',
    floating ? '-top-2 text-[12px] leading-4' : 'top-4 text-[16px] leading-6',
    error
      ? 'text-[#b3261e] dark:text-[#f2b8b5]'
      : 'text-[#444746] peer-focus:text-[#0b57d0] dark:text-[#c4c7c5] dark:peer-focus:text-[#a8c7fa]'
  );

export function Field({
  label,
  value,
  onChange,
  error,
  hint,
  prefix,
  suffix,
  className,
  ...props
}: FieldProps): React.JSX.Element {
  const id = useId();
  const [focused, setFocused] = useState(false);
  return (
    <div className={className}>
      <div className='relative'>
        <input
          {...props}
          id={id}
          value={value}
          aria-invalid={!!error}
          aria-describedby={(error && error !== true) || hint ? `${id}-note` : undefined}
          className={cn(BOX, boxColour(error), INK)}
          style={{
            paddingLeft: prefix && (value || focused) ? 38 : undefined,
            paddingRight: suffix ? 110 : undefined
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(event) => onChange(event.target.value)}
        />
        <label htmlFor={id} className={labelClass(value !== '' || focused, error)}>
          {label}
        </label>
        {prefix && (value || focused) && (
          <span className={cn('absolute top-4 left-4 text-[16px] leading-6', QUIET)}>{prefix}</span>
        )}
        {suffix && (
          <span className={cn('absolute top-4 right-4 text-[16px] leading-6', QUIET)}>{suffix}</span>
        )}
      </div>
      {error && error !== true ? (
        <ErrorText id={`${id}-note`}>{error}</ErrorText>
      ) : (
        hint && (
          <p id={`${id}-note`} className={cn('mt-1 px-4 text-[12px] leading-4', QUIET)}>
            {hint}
          </p>
        )
      )}
    </div>
  );
}

export function SelectField({
  label,
  value,
  onChange,
  options,
  error,
  className
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: [value: string, label: string][];
  error?: boolean | string | null;
  className?: string;
}): React.JSX.Element {
  const id = useId();
  return (
    <div className={className}>
      <div className='relative'>
        <select
          id={id}
          value={value}
          aria-invalid={!!error}
          onChange={(event) => onChange(event.target.value)}
          className={cn(
            BOX,
            boxColour(error),
            INK,
            'appearance-none pr-9 [&>option]:bg-white dark:[&>option]:bg-[#1e1f20]'
          )}
        >
          <option value='' disabled hidden />
          {options.map(([key, text]) => (
            <option key={key} value={key}>
              {text}
            </option>
          ))}
        </select>
        <label htmlFor={id} className={labelClass(value !== '', error)}>
          {label}
        </label>
        <ChevronDown
          size={18}
          className={cn('pointer-events-none absolute top-[19px] right-3', QUIET)}
          aria-hidden
        />
      </div>
      {typeof error === 'string' && error && <ErrorText id={`${id}-note`}>{error}</ErrorText>}
    </div>
  );
}

/** One or two password boxes with "Show password" and the reminder that this is not the real Google. */
export function PasswordFields({
  value,
  onChange,
  confirm,
  onConfirm,
  error,
  confirmError,
  label = 'Password',
  isNew,
  autoFocus
}: {
  value: string;
  onChange: (value: string) => void;
  confirm?: string;
  onConfirm?: (value: string) => void;
  error?: string | null;
  confirmError?: string | null;
  label?: string;
  isNew?: boolean;
  autoFocus?: boolean;
}): React.JSX.Element {
  const [shown, setShown] = useState(false);
  const type = shown ? 'text' : 'password';
  // Told apart from real logins so that password managers neither fill in nor save anything.
  const quiet = {
    autoComplete: 'off',
    'data-1p-ignore': true,
    'data-lpignore': 'true',
    spellCheck: false
  } as const;
  return (
    <div>
      <Field
        {...quiet}
        name='sim-password'
        type={type}
        label={label}
        value={value}
        onChange={onChange}
        error={error}
        autoFocus={autoFocus}
      />
      {onConfirm && (
        <Field
          {...quiet}
          name='sim-confirm'
          type={type}
          label='Confirm'
          value={confirm ?? ''}
          onChange={onConfirm}
          error={confirmError}
          className='mt-6'
        />
      )}
      <p className={cn('mt-1.5 px-1 text-[12px] leading-4', QUIET)}>
        Simulated sign-in. Don&rsquo;t use a real password.
      </p>
      <CheckRow checked={shown} onChange={setShown} className='mt-2'>
        Show password
      </CheckRow>
      {isNew && (
        <span className='sr-only'>Use 8 or more characters with a mix of letters, numbers and symbols</span>
      )}
    </div>
  );
}

export function CheckRow({
  checked,
  onChange,
  children,
  className
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
  className?: string;
}): React.JSX.Element {
  return (
    <label className={cn('flex w-fit cursor-pointer items-center gap-3 py-1 text-[14px]', INK, className)}>
      <span className='relative grid h-[18px] w-[18px] shrink-0 place-items-center'>
        <input
          type='checkbox'
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
          className='peer h-[18px] w-[18px] cursor-pointer appearance-none rounded-[2px] border-2 border-[#444746] outline-offset-4 checked:border-[#0b57d0] checked:bg-[#0b57d0] focus-visible:outline-2 dark:border-[#c4c7c5] dark:checked:border-[#a8c7fa] dark:checked:bg-[#a8c7fa]'
        />
        <svg
          viewBox='0 0 18 18'
          className='pointer-events-none absolute hidden h-[18px] w-[18px] stroke-white peer-checked:block dark:stroke-[#062e6f]'
          fill='none'
          strokeWidth={2}
          aria-hidden
        >
          <path d='M4 9.3l3.3 3.2L14 5.8' />
        </svg>
      </span>
      {children}
    </label>
  );
}

export function RadioRow({
  checked,
  onChange,
  children
}: {
  checked: boolean;
  onChange: () => void;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <label
      className={cn(
        'flex cursor-pointer items-center gap-4 border-b border-[#c4c7c5] py-4 text-[16px] last:border-0 dark:border-[#444746]',
        INK
      )}
    >
      <input
        type='radio'
        checked={checked}
        onChange={onChange}
        className='grid h-5 w-5 shrink-0 cursor-pointer appearance-none place-items-center rounded-full border-2 border-[#444746] before:h-2.5 before:w-2.5 before:rounded-full checked:border-[#0b57d0] checked:before:bg-[#0b57d0] dark:border-[#c4c7c5] dark:checked:border-[#a8c7fa] dark:checked:before:bg-[#a8c7fa]'
      />
      <span className='min-w-0'>{children}</span>
    </label>
  );
}

export function PrimaryButton({
  children,
  busy,
  ...props
}: {
  children: ReactNode;
  busy?: boolean;
  onClick?: () => void;
  type?: 'submit' | 'button';
  disabled?: boolean;
}): React.JSX.Element {
  return (
    <button
      type='button'
      {...props}
      disabled={busy || props.disabled}
      className='h-10 shrink-0 rounded-full bg-[#0b57d0] px-6 text-[14px] font-medium text-white outline-offset-2 hover:bg-[#1f64d4] hover:shadow focus-visible:outline-2 focus-visible:outline-[#0b57d0] disabled:cursor-default disabled:bg-[#1f1f1f]/12 disabled:text-[#1f1f1f]/38 dark:bg-[#a8c7fa] dark:text-[#062e6f] dark:hover:bg-[#b5cffb] dark:focus-visible:outline-[#a8c7fa] dark:disabled:bg-[#e3e3e3]/12 dark:disabled:text-[#e3e3e3]/38'
    >
      {children}
    </button>
  );
}
export function TextButton({
  children,
  className,
  ...props
}: {
  children: ReactNode;
  className?: string;
  onClick?: () => void;
  disabled?: boolean;
}): React.JSX.Element {
  return (
    <button
      type='button'
      {...props}
      className={cn(
        'h-10 rounded-full px-3 text-[14px] font-medium outline-offset-0 hover:bg-[#0b57d0]/8 focus-visible:outline-2 disabled:opacity-40 dark:hover:bg-[#a8c7fa]/8',
        LINK,
        className
      )}
    >
      {children}
    </button>
  );
}
/** Small link inside the text: "Forgot email?", "Learn more". */
export function InlineLink({
  children,
  onClick
}: {
  children: ReactNode;
  onClick: () => void;
}): React.JSX.Element {
  return (
    <button
      type='button'
      onClick={onClick}
      className={cn('rounded-sm font-medium hover:underline focus-visible:outline-2', LINK)}
    >
      {children}
    </button>
  );
}

export function AccountChip({
  account,
  onClick
}: {
  account: Pick<SimAccount, 'displayName' | 'email' | 'avatarUrl'>;
  onClick?: () => void;
}): React.JSX.Element {
  return (
    <button
      type='button'
      onClick={onClick}
      disabled={!onClick}
      className={cn(
        'flex h-8 max-w-full items-center gap-2 rounded-full border border-[#747775] pr-2.5 pl-1.5 text-[14px] font-medium enabled:hover:bg-black/4 dark:border-[#8e918f] dark:enabled:hover:bg-white/8',
        INK
      )}
    >
      <Avatar name={account.displayName} src={account.avatarUrl} size={20} />
      <span className='truncate'>{account.email}</span>
      {onClick && <ChevronDown size={16} aria-hidden />}
    </button>
  );
}

function Progress(): React.JSX.Element {
  return (
    <div
      className='absolute inset-x-0 top-0 h-1 overflow-hidden bg-[#d3e3fd] dark:bg-[#0842a0]'
      role='progressbar'
      aria-label='Loading'
    >
      <div className='h-full w-1/3 animate-[g-slide_1.1s_ease-in-out_infinite] bg-[#0b57d0] dark:bg-[#a8c7fa]' />
      <style>{'@keyframes g-slide{0%{transform:translateX(-100%)}100%{transform:translateX(320%)}}'}</style>
    </div>
  );
}

interface CardProps {
  title: string;
  subtitle?: ReactNode;
  children?: ReactNode;
  /** Right-most button; Enter in any field presses it. */
  next?: { label: string; run: () => void; disabled?: boolean };
  /** Text button beside it. */
  other?: { label: string; run: () => void } | ReactNode;
  busy?: boolean;
  /** Under the heading: whose sign-in this is. */
  chip?: ReactNode;
  logo?: ReactNode;
  /** Changes with every step, so focus and scroll start over. */
  step?: string;
}

const isButton = (value: CardProps['other']): value is { label: string; run: () => void } =>
  typeof value === 'object' && value !== null && 'run' in value;

/** The sign-in card: two columns in a wide window, one on a phone, bare inside the sheet. */
export function Card({
  title,
  subtitle,
  children,
  next,
  other,
  busy,
  chip,
  logo,
  step
}: CardProps): React.JSX.Element {
  const sheet = useContext(InSheet);
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    top.current?.scrollTo({ top: 0 });
    // Keyboard and screen reader users land in the new step, touch users do not get a keyboard thrown at them.
    if (matchMedia('(pointer: fine)').matches)
      top.current?.querySelector<HTMLElement>('input:not([type=checkbox]):not([type=radio])')?.focus();
  }, [step, title]);

  const body = (
    <form
      noValidate
      autoComplete='off'
      className={cn(
        'relative flex flex-col overflow-hidden',
        sheet
          ? 'px-6 pt-1 pb-6'
          : 'min-h-full flex-1 bg-white px-6 pt-6 pb-5 @3xl:min-h-[384px] @3xl:flex-none @3xl:rounded-[28px] @3xl:p-9 dark:bg-[#0e0e0e]'
      )}
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy && !next?.disabled) next?.run();
      }}
    >
      {busy && <Progress />}
      <div className={cn('flex flex-col', !sheet && '@3xl:flex-row @3xl:gap-12')}>
        <div className={cn(!sheet && '@3xl:w-1/2')}>
          {logo ?? <BrandLogo brand='google' size={sheet ? 32 : 40} className='-ml-0.5' />}
          <h1
            className={cn(
              'mt-4 text-[32px] leading-10 font-normal tracking-normal',
              !sheet && '@3xl:mt-6 @3xl:text-[36px] @3xl:leading-[44px]',
              sheet && 'text-[26px]! leading-8!'
            )}
          >
            {title}
          </h1>
          {subtitle && <div className='mt-2 text-[16px] leading-6 @3xl:mt-4'>{subtitle}</div>}
          {chip && <div className='mt-4 flex'>{chip}</div>}
        </div>
        <div className={cn('mt-8', !sheet && '@3xl:mt-0 @3xl:w-1/2 @3xl:pt-[72px]')}>{children}</div>
      </div>
      {(next || other) && (
        <div
          className={cn(
            'mt-8 flex flex-wrap items-center justify-end gap-2',
            !sheet && '@3xl:mt-auto @3xl:pt-8'
          )}
        >
          {isButton(other) ? <TextButton onClick={other.run}>{other.label}</TextButton> : other}
          {next && (
            <PrimaryButton type='submit' busy={busy} disabled={next.disabled}>
              {next.label}
            </PrimaryButton>
          )}
        </div>
      )}
    </form>
  );
  if (sheet) return <div className={cn('font-google', INK)}>{body}</div>;
  return (
    <div
      ref={top}
      className={cn(
        'thin-scrollbar h-full overflow-y-auto bg-white font-google @3xl:bg-[#f0f4f9] dark:bg-[#0e0e0e] @3xl:dark:bg-[#1e1f20]',
        INK
      )}
    >
      <div className='mx-auto flex min-h-full max-w-[1040px] flex-col justify-center @3xl:px-6 @3xl:py-10'>
        {body}
        <footer
          className={cn(
            'flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-[12px] @3xl:px-2',
            INK
          )}
        >
          <select
            aria-label='Change language'
            className='h-10 rounded-lg bg-transparent px-2 hover:bg-black/5 dark:hover:bg-white/8 [&>option]:text-black'
          >
            <option>English (United States)</option>
          </select>
          <nav className='flex'>
            {(
              [
                ['Help', 'https://support.google.com/accounts'],
                ['Privacy', 'https://policies.google.com/privacy'],
                ['Terms', 'https://policies.google.com/terms']
              ] as const
            ).map(([label, url]) => (
              <button
                key={label}
                type='button'
                onClick={() => openUrl(url)}
                className='h-10 rounded-lg px-4 hover:bg-black/5 dark:hover:bg-white/8'
              >
                {label}
              </button>
            ))}
          </nav>
        </footer>
      </div>
    </div>
  );
}
