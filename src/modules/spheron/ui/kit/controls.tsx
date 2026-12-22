import { useEffect, useId, useRef } from 'react';
import cn from 'clsx';
import { ChevronDown } from 'lucide-react';
import { Dialog } from '@/ui/dialog';
import { enterSubmits } from '@/ui/enter-submits';
import { Menu } from '@/ui/menu';
import { Spinner } from '@/ui/spinner';
import { css, useTheme } from './theme';
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react';
import type { MenuEntry } from '@/ui/menu';

const focus =
  'outline-none focus-visible:ring-2 focus-visible:ring-(--ink) focus-visible:ring-offset-2 focus-visible:ring-offset-(--page)';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { busy?: boolean; icon?: ReactNode };

/** The dotted bracket in front of the text of a primary button. */
const Ornament = (): React.JSX.Element => (
  <svg
    aria-hidden
    width='28'
    height='18'
    viewBox='0 0 28 18'
    fill='none'
    stroke='currentColor'
    className='opacity-90'
  >
    <path d='M1 1q2 0 2 2v4q0 2 2 2q-2 0-2 2v4q0 2-2 2M27 1q-2 0-2 2v4q0 2-2 2q2 0 2 2v4q0 2 2 2' />
    <path d='M8 5.5h2v2M8 12.5h2v-2M20 5.5h-2v2M20 12.5h-2v-2' strokeWidth='1.4' />
  </svg>
);

/** Blue with a cut corner at the top left. */
export function Primary({
  children,
  className,
  busy,
  icon,
  disabled,
  ...rest
}: ButtonProps): React.JSX.Element {
  return (
    <button
      type='button'
      disabled={disabled || busy}
      className={cn(
        css.blue,
        'inline-flex cursor-pointer items-center justify-center gap-2.5 [:where(&)]:h-9 [:where(&)]:px-6 text-[12.5px] font-semibold tracking-[0.03em] whitespace-nowrap text-white transition-[filter] outline-none hover:brightness-110 focus-visible:brightness-125 disabled:cursor-not-allowed disabled:opacity-50',
        className
      )}
      style={{ clipPath: 'polygon(11px 0, 100% 0, 100% 100%, 0 100%, 0 11px)' }}
      {...rest}
    >
      {busy ? <Spinner size={16} /> : icon === undefined ? <Ornament /> : icon}
      {children}
    </button>
  );
}

export function Outline({
  children,
  className,
  busy,
  icon,
  disabled,
  danger,
  ...rest
}: ButtonProps & { danger?: boolean }): React.JSX.Element {
  return (
    <button
      type='button'
      disabled={disabled || busy}
      className={cn(
        focus,
        'inline-flex cursor-pointer items-center justify-center gap-2 border bg-(--inner) [:where(&)]:h-8 [:where(&)]:px-3 text-xs font-medium whitespace-nowrap transition-colors hover:bg-(--raised) disabled:cursor-not-allowed disabled:opacity-50',
        danger ? 'border-(--bad-line) text-(--bad)' : 'border-(--hair) text-(--ink)',
        className
      )}
      {...rest}
    >
      {busy ? <Spinner size={14} /> : icon}
      {children}
    </button>
  );
}

export const IconButton = ({
  label,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }): React.JSX.Element => (
  <button
    type='button'
    aria-label={label}
    title={label}
    className={cn(
      focus,
      'grid shrink-0 cursor-pointer place-items-center border bg-(--inner) [:where(&)]:size-8 [:where(&)]:border-(--hair) [:where(&)]:text-(--ink) transition-colors hover:bg-(--raised) disabled:cursor-not-allowed disabled:opacity-40',
      className
    )}
    {...rest}
  >
    {children}
  </button>
);

export const LinkButton = ({
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement>): React.JSX.Element => (
  <button
    type='button'
    className={cn(
      'cursor-pointer text-(--accent-ink) underline-offset-2 outline-none hover:underline focus-visible:underline',
      className
    )}
    {...rest}
  />
);

export const inputClass =
  '[:where(&)]:h-10 [:where(&)]:bg-(--inner) [:where(&)]:text-(--ink) w-full min-w-0 border border-(--hair) px-3 text-[13px] outline-none placeholder:text-(--faint) focus:border-(--accent) disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-(--bad)';

/** Label in capitals, control, hint or error below. */
export function Field({
  label,
  hint,
  error,
  children,
  className
}: {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  children: (props: { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string }) => ReactNode;
  className?: string;
}): React.JSX.Element {
  const id = useId();
  const note = error ?? hint;
  return (
    <div className={cn('grid min-w-0 content-start gap-2', className)}>
      <label htmlFor={id} className='font-mono text-[11px] tracking-[0.06em] text-(--muted) uppercase'>
        {label}
      </label>
      {children({
        id,
        ...(error && { 'aria-invalid': true }),
        ...(note && { 'aria-describedby': `${id}-note` })
      })}
      {note && (
        <p
          id={`${id}-note`}
          role={error ? 'alert' : undefined}
          className={cn('text-[11px] leading-4', error ? 'text-(--bad)' : 'text-(--muted)')}
        >
          {note}
        </p>
      )}
    </div>
  );
}

export const Input = ({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>): React.JSX.Element => (
  <input autoComplete='off' className={cn(inputClass, className)} {...rest} />
);

/** Tabs in a bordered strip; the selected one is blue. `mono` for the ones on Billing, sans on grey in Settings. */
export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
  mono,
  className
}: {
  tabs: readonly { id: T; label: ReactNode }[];
  value: T;
  onChange: (id: T) => void;
  label: string;
  mono?: boolean;
  className?: string;
}): React.JSX.Element {
  const strip = useRef<HTMLDivElement>(null);
  // On a phone the strip is wider than the screen.
  useEffect(() => {
    const chosen = strip.current?.querySelector<HTMLElement>('[aria-selected=true]');
    if (strip.current && chosen)
      strip.current.scrollLeft = chosen.offsetLeft - (strip.current.clientWidth - chosen.offsetWidth) / 2;
  }, [value]);
  return (
    <div
      ref={strip}
      role='tablist'
      aria-label={label}
      className={cn(
        'no-scrollbar relative flex w-fit max-w-full overflow-x-auto',
        mono ? 'border border-(--hair) bg-(--card) p-1' : 'bg-(--raised) p-[3px]',
        className
      )}
    >
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type='button'
          role='tab'
          aria-selected={tab.id === value}
          onClick={() => onChange(tab.id)}
          className={cn(
            'flex shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-(--ink) focus-visible:ring-inset',
            mono ? 'h-8 px-4 font-mono text-xs tracking-[0.05em]' : 'h-[30px] px-[11px] text-[13px]',
            tab.id === value ? cn(css.blue, 'text-white') : 'text-(--muted) hover:text-(--ink)'
          )}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

export const Switch = ({
  on,
  onChange,
  label,
  disabled
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  label: string;
  disabled?: boolean;
}): React.JSX.Element => (
  <button
    type='button'
    role='switch'
    aria-checked={on}
    aria-label={label}
    disabled={disabled}
    onClick={() => onChange(!on)}
    className={cn(
      focus,
      'h-6 w-11 shrink-0 cursor-pointer rounded-full p-0.5 transition-colors disabled:cursor-not-allowed disabled:opacity-60',
      on ? 'bg-(--accent)' : 'bg-(--raised)'
    )}
  >
    <span
      className={cn(
        'block size-5 rounded-full transition-transform',
        on ? 'translate-x-5 bg-white' : 'bg-(--page)'
      )}
    />
  </button>
);

export interface Option<T> {
  value: T;
  label: string;
  /** To the right, muted. */
  detail?: string;
}
/** A select in the console's look. */
export function Select<T extends string | number>({
  value,
  options,
  onChange,
  label,
  id,
  placeholder = 'Select',
  className,
  disabled,
  mono
}: {
  value: T | null;
  options: readonly Option<T>[];
  onChange: (value: T) => void;
  label: string;
  id?: string;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  mono?: boolean;
}): React.JSX.Element {
  const chosen = options.find((o) => o.value === value);
  const items: MenuEntry[] = options.map((o) => ({
    label: o.label,
    hint: o.detail,
    checked: o.value === value,
    onSelect: () => onChange(o.value)
  }));
  const menu = useMenuClass();
  return (
    <Menu
      {...menu}
      className={cn(menu.className, 'max-h-72 overflow-y-auto')}
      matchWidth
      label={label}
      items={items}
      trigger={
        <button
          type='button'
          id={id}
          aria-label={`${label}: ${chosen?.label ?? placeholder}`}
          disabled={disabled}
          className={cn(
            'flex min-w-0 cursor-pointer items-center gap-2 [:where(&)]:h-10 [:where(&)]:w-full border border-(--hair) bg-(--inner) px-3 text-left text-[13px] outline-none focus-visible:border-(--accent) disabled:cursor-not-allowed disabled:opacity-60',
            mono && 'font-mono text-xs tracking-[0.08em]',
            className
          )}
        >
          <span className={cn('min-w-0 flex-1 truncate', !chosen && 'text-(--faint)')}>
            {chosen?.label ?? placeholder}
          </span>
          {chosen?.detail && <span className='shrink-0 text-xs text-(--muted)'>{chosen.detail}</span>}
          <ChevronDown aria-hidden size={14} className='shrink-0 text-(--muted)' />
        </button>
      }
    />
  );
}

/** The look of every menu of the console. */
export function useMenuClass(): { className: string; itemClassName: string; dividerClassName: string } {
  const theme = useTheme();
  return {
    className: cn(theme, 'min-w-44 border border-(--line) bg-(--card) py-1 text-[13px] shadow-2xl'),
    itemClassName: 'px-3 py-2 hover:bg-(--raised) focus:bg-(--raised) text-(--ink)',
    dividerClassName: 'my-1 h-px bg-(--hair)'
  };
}

export function Modal({
  open,
  onClose,
  title,
  hint,
  children,
  footer,
  wide
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  hint?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}): React.JSX.Element {
  const theme = useTheme();
  return (
    <Dialog
      open={open}
      onClose={onClose}
      label={title}
      backdropClassName='bg-black/70'
      className={cn(
        theme,
        'flex max-h-full w-full flex-col border border-(--line) bg-(--card) font-sans',
        wide ? 'max-w-2xl' : 'max-w-md'
      )}
    >
      <div className='border-b border-(--hair) px-5 py-4'>
        <h2 className='font-mono text-base font-semibold'>{title}</h2>
        {hint && <p className='mt-1.5 text-[13px] leading-5 text-(--muted)'>{hint}</p>}
      </div>
      {children && (
        <div className='min-h-0 flex-1 overflow-y-auto px-5 py-5' onKeyDown={enterSubmits}>
          {children}
        </div>
      )}
      {footer && (
        <div className='flex flex-wrap justify-end gap-2.5 border-t border-(--hair) px-5 py-4'>{footer}</div>
      )}
    </Dialog>
  );
}

export const Note = ({
  children,
  tone = 'blue',
  className
}: {
  children: ReactNode;
  tone?: 'blue' | 'amber' | 'red';
  className?: string;
}): React.JSX.Element => (
  <div
    role={tone === 'red' ? 'alert' : undefined}
    className={cn(
      'border px-3.5 py-3 text-xs leading-5',
      tone === 'blue' && 'border-(--accent)/40 bg-(--accent)/10 text-(--soft)',
      tone === 'amber' && 'border-[#f0883e]/40 bg-[#f0883e]/10 text-(--soft)',
      tone === 'red' && 'border-(--bad)/50 bg-(--bad)/10 text-(--ink)',
      className
    )}
  >
    {children}
  </div>
);

/** Square badge in mono capitals. */
export const Badge = ({
  children,
  tone = 'grey',
  className,
  title
}: {
  children: ReactNode;
  tone?: 'grey' | 'blue' | 'green' | 'amber' | 'red' | 'line';
  className?: string;
  title?: string;
}): React.JSX.Element => (
  <span
    title={title}
    className={cn(
      'inline-flex shrink-0 items-center gap-1.5 px-2 font-mono text-[10px] [:where(&)]:h-[22px] [:where(&)]:font-semibold [:where(&)]:tracking-[0.1em] whitespace-nowrap uppercase',
      {
        grey: 'bg-(--raised) text-(--soft)',
        blue: 'bg-(--accent) text-white',
        green: 'border border-(--good)/40 text-(--good)',
        amber: 'border border-[#f0883e]/50 bg-[#f0883e]/10 text-(--warn)',
        red: 'border border-(--bad)/50 text-(--bad)',
        line: 'border border-(--hair) bg-(--raised)/50 font-normal tracking-[0.17em] text-(--muted)'
      }[tone],
      className
    )}
  >
    {children}
  </span>
);

export const Empty = ({
  icon,
  title,
  children,
  action
}: {
  icon: ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}): React.JSX.Element => (
  <div className='grid justify-items-center gap-2 border border-dashed border-(--line) bg-(--inner) px-6 py-12 text-center'>
    <span aria-hidden className='mb-2 grid size-11 place-items-center border border-(--hair) text-(--muted)'>
      {icon}
    </span>
    <p className='font-mono text-sm'>{title}</p>
    {children && <div className='max-w-md text-[13px] leading-5 text-(--muted)'>{children}</div>}
    {action && <div className='mt-3'>{action}</div>}
  </div>
);
