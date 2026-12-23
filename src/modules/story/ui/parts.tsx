import { useLayoutEffect, useRef } from 'react';
import cn from 'clsx';
import type { ReactNode, TextareaHTMLAttributes } from 'react';

/* A page of a school notebook: pale blue lines, the red margin on the left, and ink. */

export const INK = 'text-[#1f2a44] dark:text-[#e4e9f3]';
export const QUIET = 'text-[#5d6880] dark:text-[#9aa6bd]';
export const RED = 'text-[#b3301f] dark:text-[#ff9b8b]';
export const RULE = 'border-[#cfdaea] dark:border-[#2b364a]';
const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-[#3f6fb5]';

export function Button({
  children,
  onClick,
  kind = 'plain',
  disabled,
  className
}: {
  children: ReactNode;
  onClick: () => void;
  /** `ink`: the one thing to do here. */
  kind?: 'ink' | 'plain' | 'red';
  disabled?: boolean;
  className?: string;
}): React.JSX.Element {
  return (
    <button
      type='button'
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 text-[15px] font-medium transition-colors disabled:opacity-45',
        FOCUS,
        kind === 'ink' &&
          'bg-[#1f2a44] text-white hover:bg-[#2e3c5f] dark:bg-[#dfe6f4] dark:text-[#141b2b] dark:hover:bg-white',
        kind === 'plain' && ['border hover:bg-[#3f6fb5]/10', RULE],
        kind === 'red' && ['hover:bg-[#c8402f]/10', RED],
        className
      )}
    >
      {children}
    </button>
  );
}

export const TextLink = ({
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
    className={cn(
      'min-h-9 rounded text-left text-[14px] text-[#2f5fa8] underline-offset-2 hover:underline dark:text-[#9dc0ff]',
      FOCUS,
      className
    )}
  >
    {children}
  </button>
);

export function Pick<T extends string>({
  label,
  value,
  options,
  onChange
}: {
  label: string;
  value: T | '';
  options: readonly (readonly [T, string])[];
  onChange: (value: T | '') => void;
}): React.JSX.Element {
  return (
    <div role='group' aria-label={label} className='flex flex-wrap gap-2'>
      {options.map(([id, text]) => {
        const on = value === id;
        return (
          <button
            key={id}
            type='button'
            aria-pressed={on}
            onClick={() => onChange(on ? '' : id)}
            className={cn(
              'min-h-10 rounded-full border px-3.5 text-[14px] transition-colors',
              FOCUS,
              on
                ? 'border-transparent bg-[#1f2a44] text-white dark:bg-[#dfe6f4] dark:text-[#141b2b]'
                : ['hover:bg-[#3f6fb5]/10', RULE]
            )}
          >
            {text}
          </button>
        );
      })}
    </div>
  );
}

/** Grows with what is written in it, so that nothing scrolls inside of a page that scrolls. */
export function Area({
  className,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement>): React.JSX.Element {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const area = ref.current;
    if (!area) return undefined;
    const fit = (): void => {
      area.style.height = '0';
      area.style.height = `${area.scrollHeight}px`;
    };
    fit();
    // Turned sideways, the same words need fewer lines.
    const watch = new ResizeObserver(([{ contentRect }]) => {
      if (area.dataset.width === String(contentRect.width)) return;
      area.dataset.width = String(contentRect.width);
      fit();
    });
    watch.observe(area);
    return () => watch.disconnect();
  }, [props.value, props.defaultValue]);
  return (
    <textarea
      ref={ref}
      rows={1}
      {...props}
      className={cn('block w-full resize-none overflow-hidden bg-transparent outline-none', className)}
    />
  );
}

export const Field = ({ label, children }: { label: string; children: ReactNode }): React.JSX.Element => (
  <section className='mt-6'>
    <h2 className={cn('mb-2 text-[14px] font-medium', QUIET)}>{label}</h2>
    {children}
  </section>
);

export const Busy = ({ children }: { children: string }): React.JSX.Element => (
  <p role='status' className={cn('flex min-h-11 items-center gap-2.5 text-[15px]', QUIET)}>
    <span
      className='size-4 animate-spin rounded-full border-2 border-current border-t-transparent'
      aria-hidden
    />
    {children}
  </p>
);
