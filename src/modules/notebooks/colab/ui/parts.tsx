import cn from 'clsx';
import { Icon } from './icons';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import type { IconName } from './icons';

/** Google's focus ring, on everything that can be pressed. */
export const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-(--c-link)';

interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  icon: IconName;
  label: string;
  size?: number;
  box?: number;
}
export function IconButton({
  icon,
  label,
  size = 20,
  box = 32,
  className,
  ...rest
}: IconButtonProps): React.JSX.Element {
  return (
    <button
      type='button'
      aria-label={label}
      title={label}
      {...rest}
      style={{ width: box, height: box, ...rest.style }}
      className={cn(
        'grid shrink-0 place-items-center rounded-full text-(--c-text) hover:bg-(--c-hover) disabled:opacity-35 disabled:hover:bg-transparent',
        FOCUS,
        className
      )}
    >
      <Icon name={icon} size={size} />
    </button>
  );
}

interface PillProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: 'primary' | 'tonal' | 'text' | 'outline';
  children: ReactNode;
}
export function Pill({ tone = 'primary', className, children, ...rest }: PillProps): React.JSX.Element {
  return (
    <button
      type='button'
      {...rest}
      className={cn(
        'inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-full px-6 text-sm font-medium transition-[filter] hover:brightness-95 disabled:opacity-40',
        tone === 'primary' && 'bg-(--c-primary) text-(--c-on-primary)',
        tone === 'tonal' && 'bg-(--c-tonal) text-(--c-on-tonal)',
        tone === 'text' && 'px-3 text-(--c-link) hover:bg-(--c-hover)',
        tone === 'outline' && 'border border-(--c-line) text-(--c-link) hover:bg-(--c-hover)',
        FOCUS,
        className
      )}
    >
      {children}
    </button>
  );
}

export const FIELD =
  'h-10 w-full min-w-0 rounded border border-(--c-line) bg-transparent px-3 text-sm text-(--c-text) outline-none placeholder:text-(--c-faint) focus:border-(--c-link) focus:shadow-[inset_0_0_0_1px_var(--c-link)]';

export function Check({
  checked,
  onChange,
  children,
  disabled
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
  disabled?: boolean;
}): React.JSX.Element {
  return (
    <label className={cn('flex min-h-10 items-center gap-3 text-sm', disabled && 'opacity-50')}>
      <input
        type='checkbox'
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className='size-4.5 shrink-0 accent-(--c-primary)'
      />
      <span className='min-w-0'>{children}</span>
    </label>
  );
}

export function Switch({
  checked,
  onChange,
  label
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
}): React.JSX.Element {
  return (
    <button
      type='button'
      role='switch'
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative h-5 w-9 shrink-0 rounded-full border-2 transition-colors',
        checked ? 'border-(--c-primary) bg-(--c-primary)' : 'border-(--c-faint) bg-(--c-soft)',
        FOCUS
      )}
    >
      <span
        className={cn(
          'absolute top-1/2 size-3 -translate-y-1/2 rounded-full transition-[left]',
          checked ? 'left-[18px] bg-(--c-on-primary)' : 'left-0.5 bg-(--c-faint)'
        )}
      />
    </button>
  );
}

/** Colab's menus: 32 px rows, keys on the right. */
export const MENU =
  'w-[340px] max-w-[92cqw] rounded border-0 bg-(--c-raised) py-2 text-sm text-(--c-text) shadow-[0_2px_6px_2px_rgb(0_0_0/0.15),0_1px_2px_rgb(0_0_0/0.3)] dark:border-0 dark:bg-(--c-raised) dark:text-(--c-text)';
export const MENU_NARROW = cn(MENU, 'w-[240px]');
export const MENU_ITEM = 'min-h-8 px-4 py-1.5 focus:bg-(--c-hover) hover:bg-(--c-hover)';
export const MENU_LINE = 'my-2 h-px bg-(--c-soft)';

export function PanelTitle({
  children,
  onClose,
  actions
}: {
  children: ReactNode;
  onClose: () => void;
  actions?: ReactNode;
}): React.JSX.Element {
  return (
    <div className='flex h-14 shrink-0 items-center gap-1 pr-2 pl-5'>
      <h2 className='min-w-0 flex-1 truncate text-base font-medium'>{children}</h2>
      {actions}
      <IconButton icon='close' label='Close' size={24} box={40} onClick={onClose} />
    </div>
  );
}

export const Note = ({
  children,
  className
}: {
  children: ReactNode;
  className?: string;
}): React.JSX.Element => <p className={cn('text-sm leading-5 text-(--c-quiet)', className)}>{children}</p>;
