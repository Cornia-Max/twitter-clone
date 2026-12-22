import cn from 'clsx';
import { X } from 'lucide-react';
import { Dialog } from '@/ui/dialog';
import { enterSubmits } from '@/ui/enter-submits';
import { Spinner } from '@/ui/spinner';
import type { ComponentProps, ReactNode } from 'react';
import type { CardFormAppearance } from '@/ui/card-form';
import type { PayWithAppearance } from '@/ui/pay-with';

/* The marketplace is a light site whatever the phone is set to, so nothing in here uses `dark:`. */

const TONES = {
  primary: 'bg-[#2f5bff] text-white hover:bg-[#1f49e8]',
  rent: 'bg-[#3f97e8] text-white hover:bg-[#2c84d6]',
  plain: 'border border-neutral-300 bg-white text-neutral-800 hover:bg-neutral-50',
  danger: 'bg-[#d93a3a] text-white hover:bg-[#bf2c2c]'
};
const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-[#2f5bff]/60 focus-visible:ring-offset-1';

export function Button({
  tone = 'plain',
  busy,
  className,
  children,
  disabled,
  ...props
}: ComponentProps<'button'> & { tone?: keyof typeof TONES; busy?: boolean }): React.JSX.Element {
  return (
    <button
      type='button'
      disabled={disabled || busy}
      className={cn(
        'inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-[5px] px-3.5 text-sm font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        FOCUS,
        TONES[tone],
        className
      )}
      {...props}
    >
      {busy && <Spinner size={14} />}
      {children}
    </button>
  );
}

export const IconButton = ({
  label,
  className,
  ...props
}: ComponentProps<'button'> & { label: string }): React.JSX.Element => (
  <button
    type='button'
    aria-label={label}
    title={label}
    className={cn(
      'grid size-8 shrink-0 place-items-center rounded-[4px] border border-neutral-200 bg-white text-[#0b1440] shadow-[0_1px_2px_rgb(0_0_0/0.08)] hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-35',
      FOCUS,
      className
    )}
    {...props}
  />
);

const FIELD =
  'w-full rounded-[5px] border border-neutral-300 bg-white text-sm text-neutral-900 outline-none placeholder:text-neutral-400 focus:border-[#2f5bff] focus:ring-1 focus:ring-[#2f5bff]';
export const Input = ({ className, ...props }: ComponentProps<'input'>): React.JSX.Element => (
  <input className={cn(FIELD, 'h-9 px-3', className)} autoComplete='off' {...props} />
);
export const Textarea = ({ className, ...props }: ComponentProps<'textarea'>): React.JSX.Element => (
  <textarea className={cn(FIELD, 'px-3 py-2 leading-5', className)} spellCheck={false} {...props} />
);
export function Field({
  label,
  hint,
  error,
  children
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: string;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <label className='block'>
      <span className='mb-1 block text-[13px] font-medium text-neutral-800'>{label}</span>
      {children}
      {error && (
        <span role='alert' className='mt-1 block text-xs text-red-700'>
          {error}
        </span>
      )}
      {hint && <span className='mt-1 block text-xs text-neutral-500'>{hint}</span>}
    </label>
  );
}

/** The underlined selects above the offers. */
export const LineSelect = ({
  className,
  children,
  ...props
}: ComponentProps<'select'>): React.JSX.Element => (
  <select
    className={cn(
      'h-9 min-w-0 cursor-pointer border-0 border-b border-neutral-500 bg-transparent pr-2 text-[13px] text-neutral-800 outline-none focus:border-[#2f5bff]',
      className
    )}
    {...props}
  >
    {children}
  </select>
);
export const PillSelect = ({
  className,
  children,
  ...props
}: ComponentProps<'select'>): React.JSX.Element => (
  <select
    className={cn(
      'h-8 min-w-0 cursor-pointer rounded-md border border-neutral-300 bg-white px-2.5 text-[13px] text-neutral-800 outline-none focus:border-[#2f5bff]',
      className
    )}
    {...props}
  >
    {children}
  </select>
);

/** `from`: the selected part starts at the knob ('at least'). Otherwise it ends there ('at most'). */
export function Slider({
  label,
  value,
  text,
  min,
  max,
  step = 1,
  from,
  aside,
  onChange
}: {
  label: string;
  value: number;
  text?: string;
  min: number;
  max: number;
  step?: number;
  from?: boolean;
  aside?: ReactNode;
  onChange: (value: number) => void;
}): React.JSX.Element {
  const at = `${((Math.min(max, Math.max(min, value)) - min) / (max - min)) * 100}%`;
  const [left, right] = from ? ['#d4d4d4', '#315fff'] : ['#315fff', '#d4d4d4'];
  return (
    <div className='text-xs'>
      <div className='flex items-center justify-between gap-3'>
        <span className={cn(aside && 'text-neutral-600')}>{label}</span>
        {aside}
      </div>
      {text && <p className='mt-0.5 text-[11px] font-bold text-neutral-900'>{text}</p>}
      <input
        type='range'
        aria-label={label}
        aria-valuetext={text}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{
          background: `linear-gradient(to right, ${left} ${at}, ${right} ${at}) center / 100% 5px no-repeat`
        }}
        className={cn(
          'mt-1.5 h-6 w-full cursor-pointer appearance-none rounded-full',
          '[&::-moz-range-thumb]:size-3.5 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border [&::-moz-range-thumb]:border-[#315fff] [&::-moz-range-thumb]:bg-white',
          '[&::-webkit-slider-thumb]:size-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border [&::-webkit-slider-thumb]:border-[#315fff] [&::-webkit-slider-thumb]:bg-white',
          FOCUS
        )}
      />
    </div>
  );
}

export function Switch({
  on,
  onChange,
  label
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  label: string;
}): React.JSX.Element {
  return (
    <button
      type='button'
      role='switch'
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={cn(
        'relative h-5 w-10 shrink-0 rounded-full border transition-colors',
        FOCUS,
        on ? 'border-[#2f5bff] bg-[#2f5bff]' : 'border-neutral-300 bg-white'
      )}
    >
      <span
        className={cn(
          'absolute top-0.5 size-3.5 rounded-full transition-[left]',
          on ? 'left-[22px] bg-white' : 'left-0.5 bg-neutral-300'
        )}
      />
    </button>
  );
}

const NOTES = {
  info: 'border-sky-200 bg-sky-50 text-sky-900',
  warning: 'border-amber-300 bg-amber-50 text-amber-900',
  error: 'border-red-200 bg-red-50 text-red-800'
};
export const Note = ({
  tone = 'info',
  children,
  action
}: {
  tone?: keyof typeof NOTES;
  children: ReactNode;
  action?: ReactNode;
}): React.JSX.Element => (
  <div
    role={tone === 'error' ? 'alert' : undefined}
    className={cn(
      'flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md border px-3 py-2 text-[13px] leading-5',
      NOTES[tone]
    )}
  >
    <div className='min-w-0 flex-1 basis-52'>{children}</div>
    {action}
  </div>
);

export const Panel = ({ className, ...props }: ComponentProps<'section'>): React.JSX.Element => (
  <section className={cn('min-w-0 rounded-lg border border-neutral-200 bg-white', className)} {...props} />
);

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  wide
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}): React.JSX.Element {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      label={title}
      fullScreenOnNarrow={wide}
      className={cn(
        'light flex w-full flex-col overflow-hidden! rounded-lg bg-white font-roboto text-neutral-900 shadow-2xl',
        wide ? 'max-w-4xl' : 'max-w-md'
      )}
    >
      <header className='flex shrink-0 items-center justify-between border-b border-neutral-200 py-3 pr-3 pl-5'>
        <h2 className='text-lg font-medium'>{title}</h2>
        <button
          type='button'
          aria-label='Close'
          onClick={onClose}
          className={cn('grid size-8 place-items-center rounded text-neutral-500 hover:text-black', FOCUS)}
        >
          <X size={18} />
        </button>
      </header>
      <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto px-5 py-4' onKeyDown={enterSubmits}>
        {children}
      </div>
      {footer && (
        <footer className='flex shrink-0 flex-wrap justify-end gap-2 border-t border-neutral-200 px-5 py-3'>
          {footer}
        </footer>
      )}
    </Dialog>
  );
}

export const PAY: PayWithAppearance = {
  list: 'divide-y divide-neutral-200 overflow-hidden rounded-md border border-neutral-300',
  row: 'px-3 py-2.5 has-focus-visible:bg-neutral-100',
  radio: 'size-4 shrink-0 accent-[#2f5bff]',
  title: 'text-sm font-medium text-neutral-900',
  detail: 'text-xs text-neutral-500',
  add: 'flex w-full items-center gap-3 px-3 py-3 text-left text-sm font-medium text-[#2f5bff] hover:bg-neutral-50'
};
export const CARD: CardFormAppearance = {
  label: 'mb-1 block text-[13px] text-neutral-700',
  input:
    'h-9 w-full rounded-[5px] border border-neutral-300 bg-white px-3 text-sm text-neutral-900 outline-none placeholder:text-neutral-400 focus:border-[#2f5bff]',
  inputError: 'border-red-500!',
  error: 'mt-1 text-xs text-red-600',
  button: 'mt-1 h-9 w-full rounded-[5px] bg-[#2f5bff] text-sm font-medium text-white hover:bg-[#1f49e8]',
  note: 'text-xs text-neutral-500'
};
