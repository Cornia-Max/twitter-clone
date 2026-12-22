import { useEffect, useRef } from 'react';
import cn from 'clsx';
import { Icon } from './icon';
import type { ComponentProps, ReactNode } from 'react';
import type { CodiconName } from './icon';

/** Small square buttons of toolbars. Fingers get a bigger target than what is drawn. */
export function Tool({
  icon,
  label,
  on,
  size = 16,
  className,
  children,
  ...rest
}: { icon: CodiconName; label: string; on?: boolean; size?: number } & Omit<
  ComponentProps<'button'>,
  'aria-label'
>): React.JSX.Element {
  return (
    <button
      type='button'
      aria-label={label}
      title={label}
      aria-pressed={on}
      className={cn(
        'relative grid size-6 shrink-0 place-items-center rounded-[5px] text-(--v-fg) hover:bg-(--v-hover) disabled:opacity-40 pointer-coarse:size-8',
        on && 'bg-(--v-button) outline outline-(--v-accent)',
        className
      )}
      {...rest}
    >
      <Icon name={icon} size={size} />
      {children}
    </button>
  );
}

export function Button({
  quiet,
  className,
  ...rest
}: { quiet?: boolean } & ComponentProps<'button'>): React.JSX.Element {
  return (
    <button
      type='button'
      className={cn(
        'min-h-[26px] rounded px-3 text-xs disabled:opacity-50 pointer-coarse:min-h-9 pointer-coarse:text-[13px]',
        quiet
          ? 'border border-(--v-input-line) bg-(--v-input) text-(--v-fg) hover:bg-(--v-select)'
          : 'bg-(--v-accent) text-(--v-on-accent) hover:bg-(--v-accent-hover)',
        className
      )}
      {...rest}
    />
  );
}

export function Field({
  value,
  onChange,
  onEnter,
  focusKey,
  className,
  boxClassName,
  children,
  bad,
  ...rest
}: {
  value: string;
  onChange: (value: string) => void;
  onEnter?: () => void;
  /** Takes the focus and selects its text whenever this changes (not for 0). */
  focusKey?: number;
  boxClassName?: string;
  /** Toggles at the right end, inside the border. */
  children?: ReactNode;
  bad?: boolean;
} & Omit<ComponentProps<'input'>, 'onChange' | 'value' | 'children'>): React.JSX.Element {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focusKey) input.current?.select();
  }, [focusKey]);
  return (
    <div
      className={cn(
        'flex min-h-[26px] min-w-0 items-center rounded border bg-(--v-input) focus-within:border-(--v-accent) pointer-coarse:min-h-9',
        bad ? 'border-(--v-error)!' : 'border-(--v-input-line)',
        boxClassName
      )}
    >
      <input
        ref={input}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => event.key === 'Enter' && onEnter?.()}
        spellCheck={false}
        autoCapitalize='off'
        autoComplete='off'
        autoCorrect='off'
        className={cn(
          'w-full min-w-0 flex-1 bg-transparent px-2 text-[13px] text-(--v-fg) outline-none placeholder:text-(--v-dim) pointer-coarse:text-[15px]',
          className
        )}
        {...rest}
      />
      {children}
    </div>
  );
}

/** Aa, ab and .* inside a search field. */
export function Toggle({
  icon,
  label,
  on,
  onClick
}: {
  icon: CodiconName;
  label: string;
  on: boolean;
  onClick: () => void;
}): React.JSX.Element {
  return (
    <button
      type='button'
      title={label}
      aria-label={label}
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        'mr-0.5 grid size-5 shrink-0 place-items-center rounded-[3px] border pointer-coarse:size-7',
        on
          ? 'border-(--v-accent) bg-(--v-accent)/40 text-(--v-strong)'
          : 'border-transparent hover:bg-(--v-hover)'
      )}
    >
      <Icon name={icon} />
    </button>
  );
}

export function Badge({
  children,
  className
}: {
  children: ReactNode;
  className?: string;
}): React.JSX.Element {
  return (
    <span
      className={cn(
        'grid h-4 min-w-4 shrink-0 place-items-center rounded-full bg-(--v-accent) px-1 text-[10px] leading-none text-(--v-on-accent)',
        className
      )}
    >
      {children}
    </span>
  );
}

export function KeyCaps({
  caps,
  className
}: {
  caps: string[][];
  className?: string;
}): React.JSX.Element | null {
  if (!caps.length || !caps[0][0]) return null;
  return (
    <span className={cn('flex shrink-0 items-center gap-1.5', className)}>
      {caps.map((press, i) => (
        <span key={i} className='flex items-center gap-0.5'>
          {press.map((cap) => (
            <kbd
              key={cap}
              className='rounded-[3px] border border-(--v-widget-line) bg-(--v-button) px-1 font-sans text-[11px] leading-4'
            >
              {cap}
            </kbd>
          ))}
        </span>
      ))}
    </span>
  );
}

/** The look of menus in this editor, for `Menu` and `Popover`. */
export const MENU =
  'min-w-52! rounded-lg! border! border-(--v-widget-line)! bg-(--v-widget)! py-1! text-[13px]! text-(--v-fg)! shadow-[0_2px_12px_rgb(0_0_0/.45)]!';
export const MENU_ITEM =
  'mx-1! min-h-6.5! w-[calc(100%-8px)]! rounded-[4px]! px-2.5! py-0.5! text-[13px]! text-(--v-fg)! hover:bg-(--v-focus)! hover:text-(--v-on-focus)! focus:bg-(--v-focus)! focus:text-(--v-on-focus)! pointer-coarse:min-h-10!';

export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }): React.JSX.Element {
  return (
    <div className='space-y-3 px-5 py-2.5 text-[13px] leading-[1.45]'>
      <div>{children}</div>
      {action}
    </div>
  );
}
