import { useId } from 'react';
import cn from 'clsx';
import { Check } from 'lucide-react';
import { Dialog } from '@/ui/dialog';
import { Spinner } from '@/ui/spinner';
import { useMaterial } from './theme';
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react';

export const FOCUS =
  'outline-(--m-accent) focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-default';

const LOOK = {
  filled: 'bg-(--m-accent) text-(--m-on-accent) hover:brightness-108',
  tonal: 'bg-(--m-tonal) text-(--m-on-tonal) hover:brightness-108',
  text: 'text-(--m-accent) hover:bg-(--m-accent)/8',
  outlined: 'border border-(--m-line) text-(--m-accent) hover:bg-(--m-accent)/8',
  danger: 'bg-(--m-error-box) text-(--m-on-error-box) hover:brightness-108'
};

/** Material 3 Expressive button: a pill that squares off while pressed. */
export function Button({
  look = 'filled',
  size = 'm',
  busy,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  look?: keyof typeof LOOK;
  size?: 's' | 'm' | 'l';
  busy?: boolean;
}): React.JSX.Element {
  return (
    <button
      type='button'
      aria-busy={busy || undefined}
      {...rest}
      disabled={rest.disabled || busy}
      className={cn(
        'inline-flex shrink-0 items-center justify-center gap-2 rounded-full font-medium transition-[border-radius,background-color,filter] duration-150 active:rounded-[12px] disabled:opacity-40',
        size === 's' && 'h-10 px-4 text-[14px]',
        size === 'm' && 'h-12 px-6 text-[15px]',
        size === 'l' && 'h-14 px-8 text-[16px]',
        FOCUS,
        LOOK[look],
        className
      )}
    >
      {busy && <Spinner size={18} variant='android' label='Working' />}
      {children}
    </button>
  );
}

/** The drawing only: rows around it carry the role and the label. */
export function Toggle({ on, disabled }: { on: boolean; disabled?: boolean }): React.JSX.Element {
  return (
    <span
      aria-hidden
      className={cn(
        'flex h-8 w-[52px] shrink-0 items-center rounded-full border-2 transition-colors duration-150',
        on ? 'border-(--m-accent) bg-(--m-accent)' : 'border-(--m-line) bg-(--m-hair)/40',
        disabled && 'opacity-40'
      )}
    >
      <span
        className={cn(
          'grid place-items-center rounded-full transition-[translate,width,height,background-color] duration-200',
          on
            ? 'h-6 w-6 translate-x-[22px] bg-(--m-on-accent) text-(--m-accent)'
            : 'h-4 w-4 translate-x-[6px] bg-(--m-line)'
        )}
      >
        {on && <Check size={15} strokeWidth={3} />}
      </span>
    </span>
  );
}

export function RadioMark({ on }: { on: boolean }): React.JSX.Element {
  return (
    <span
      aria-hidden
      className={cn(
        'grid h-5 w-5 shrink-0 place-items-center rounded-full border-2',
        on ? 'border-(--m-accent)' : 'border-(--m-line)'
      )}
    >
      {on && <span className='h-2.5 w-2.5 rounded-full bg-(--m-accent)' />}
    </span>
  );
}

/** Material 3 Expressive slider: a thick track in two parts with an upright handle. */
export function RangeSlider({
  label,
  value,
  min,
  max,
  step = 1,
  valueText,
  stops,
  onChange,
  onRelease
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  valueText?: string;
  /** Dots on the track. */
  stops?: number;
  onChange: (value: number) => void;
  onRelease?: () => void;
}): React.JSX.Element {
  const share = (value - min) / (max - min);
  // The handle travels between its own half widths, like the native thumb under it.
  const at = `calc(10px + ${share} * (100% - 20px))`;
  return (
    <div className='relative h-11 has-[:focus-visible]:rounded-full has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-4 has-[:focus-visible]:outline-(--m-accent)'>
      <span
        aria-hidden
        className='absolute top-3.5 left-0 h-4 rounded-l-full rounded-r-[2px] bg-(--m-accent)'
        style={{ width: `max(0px, calc(${at} - 8px))` }}
      />
      <span
        aria-hidden
        className='absolute top-3.5 right-0 h-4 rounded-l-[2px] rounded-r-full bg-(--m-tonal)'
        style={{ left: `calc(${at} + 8px)` }}
      />
      {stops &&
        Array.from({ length: stops }, (_, i) => i / (stops - 1)).map(
          (stop) =>
            Math.abs(stop - share) > 0.03 && (
              <span
                key={stop}
                aria-hidden
                className={cn(
                  'absolute top-5 h-1 w-1 -translate-x-1/2 rounded-full',
                  stop < share ? 'bg-(--m-on-accent)' : 'bg-(--m-on-tonal)'
                )}
                style={{ left: `calc(10px + ${stop} * (100% - 20px))` }}
              />
            )
        )}
      <span
        aria-hidden
        className='absolute top-0 h-11 w-1 -translate-x-1/2 rounded-full bg-(--m-accent)'
        style={{ left: at }}
      />
      <input
        type='range'
        aria-label={label}
        aria-valuetext={valueText}
        min={min}
        max={max}
        step={step}
        value={value}
        className='absolute inset-0 m-0 h-full w-full cursor-pointer opacity-0'
        onChange={(event) => onChange(Number(event.target.value))}
        onPointerUp={onRelease}
        onKeyUp={onRelease}
      />
    </div>
  );
}

/** Material outlined text field with its label in the border. */
export function TextField({
  label,
  error,
  hint,
  trailing,
  className,
  ...input
}: InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  error?: string | null;
  hint?: ReactNode;
  trailing?: ReactNode;
}): React.JSX.Element {
  const id = useId();
  return (
    <div className={className}>
      <div
        className={cn(
          'relative flex h-14 items-center rounded-[14px] border transition-colors focus-within:border-2 focus-within:px-0',
          error ? 'border-(--m-error) px-px' : 'border-(--m-line) px-px focus-within:border-(--m-accent)'
        )}
      >
        <input
          id={id}
          placeholder=' '
          aria-invalid={Boolean(error)}
          aria-describedby={error || hint ? `${id}-note` : undefined}
          {...input}
          className='peer h-full min-w-0 flex-1 rounded-[14px] bg-transparent px-4 text-[16px] text-(--m-text) outline-none [color-scheme:light] dark:[color-scheme:dark]'
        />
        <label
          htmlFor={id}
          className={cn(
            'pointer-events-none absolute left-3 origin-left bg-(--field-bg,var(--m-bg)) px-1 text-[16px] transition-[top,scale] duration-150',
            'top-1/2 -translate-y-1/2 peer-focus:top-0 peer-focus:scale-75 peer-[:not(:placeholder-shown)]:top-0 peer-[:not(:placeholder-shown)]:scale-75',
            error ? 'text-(--m-error)' : 'text-(--m-sub) peer-focus:text-(--m-accent)'
          )}
        >
          {label}
        </label>
        {trailing && <span className='mr-2 flex shrink-0 items-center'>{trailing}</span>}
      </div>
      {(error || hint) && (
        <p
          id={`${id}-note`}
          role={error ? 'alert' : undefined}
          className={cn(
            'px-4 pt-1.5 text-[13px] leading-[18px]',
            error ? 'text-(--m-error)' : 'text-(--m-sub)'
          )}
        >
          {error || hint}
        </p>
      )}
    </div>
  );
}

/** Material dialog: large round corners, title, text and up to two answers. */
export function MaterialDialog({
  open,
  onClose,
  title,
  icon,
  children,
  actions
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  icon?: ReactNode;
  children?: ReactNode;
  actions: ReactNode;
}): React.JSX.Element {
  // Dialogs hang outside the page's own element, so they bring their colours along.
  const vars = useMaterial();
  return (
    <Dialog
      open={open}
      onClose={onClose}
      label={title}
      style={vars}
      className='flex max-h-full w-[340px] flex-col rounded-[28px] bg-(--m-raised) p-6 font-google text-(--m-text) shadow-2xl [--field-bg:var(--m-raised)]'
    >
      {icon && <span className='mb-4 self-center text-(--m-accent)'>{icon}</span>}
      <h2 className={cn('text-[24px] leading-8', icon && 'text-center')}>{title}</h2>
      <div className='thin-scrollbar min-h-0 overflow-y-auto pt-4 text-[14px] leading-5 text-(--m-sub)'>
        {children}
      </div>
      <div className='flex flex-wrap justify-end gap-2 pt-6'>{actions}</div>
    </Dialog>
  );
}
