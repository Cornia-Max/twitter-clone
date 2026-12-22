import cn from 'clsx';
import type { InputHTMLAttributes, ReactNode } from 'react';

/** Text field whose label moves into the frame, as in every form of X. */
export function Field({
  label,
  value,
  onText,
  error,
  hint,
  counter,
  rows,
  className,
  ...props
}: {
  label: string;
  value: string;
  onText: (value: string) => void;
  error?: string;
  hint?: ReactNode;
  /** Shows "12 / 50" while focused; also the maximum. */
  counter?: number;
  /** More than one line. */
  rows?: number;
  className?: string;
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'className'>): React.JSX.Element {
  const shared = {
    value,
    maxLength: counter,
    'aria-invalid': !!error,
    placeholder: ' ',
    onChange: (event: { target: { value: string } }): void => onText(event.target.value)
  };
  const box = 'peer block w-full bg-transparent px-2 pt-6 text-[17px] leading-6 outline-none';
  return (
    <div className={className}>
      <label
        className={cn(
          'group relative block rounded-[4px] border pb-2 transition-colors focus-within:shadow-[0_0_0_1px_var(--ring)]',
          error
            ? 'border-(--x-danger) [--ring:var(--x-danger)]'
            : 'border-(--x-line-strong) [--ring:var(--x-accent)] focus-within:border-(--x-accent)'
        )}
      >
        {rows ? (
          <textarea rows={rows} className={cn(box, 'resize-none')} {...shared} />
        ) : (
          <input className={box} {...shared} {...props} />
        )}
        <span
          className={cn(
            'pointer-events-none absolute top-1.5 left-2 text-[13px] leading-4 transition-all duration-150 peer-placeholder-shown:top-4 peer-placeholder-shown:text-[17px] peer-placeholder-shown:leading-6 peer-focus:top-1.5 peer-focus:text-[13px] peer-focus:leading-4 peer-autofill:top-1.5 peer-autofill:text-[13px] peer-autofill:leading-4',
            error ? 'text-(--x-danger)' : 'text-(--x-dim) group-focus-within:text-(--x-accent)'
          )}
        >
          {label}
        </span>
        {counter && (
          <span className='absolute top-1.5 right-2 hidden text-[13px] leading-4 text-(--x-dim) peer-focus:block'>
            {value.length} / {counter}
          </span>
        )}
      </label>
      {(error || hint) && (
        <p
          className={cn('mt-1 px-2 text-[13px] leading-4', error ? 'text-(--x-danger)' : 'text-(--x-dim)')}
          role={error ? 'alert' : undefined}
        >
          {error ?? hint}
        </p>
      )}
    </div>
  );
}
