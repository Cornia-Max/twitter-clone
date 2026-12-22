import { useId } from 'react';
import cn from 'clsx';
import { ChevronDown } from 'lucide-react';
import { Menu } from '@/ui/menu';
import { Spinner } from '@/ui/spinner';
import { useTheme } from './theme';
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, Ref } from 'react';
import type { MenuEntry } from '@/ui/menu';

export const ring =
  'outline-none focus-visible:shadow-[0_0_0_2px_var(--page),0_0_0_4px_var(--blue)] transition-shadow';

const LOOK = {
  primary: 'bg-(--primary) text-(--primary-ink) hover:bg-(--primary-hover)',
  secondary: 'bg-(--card) text-(--ink) shadow-[0_0_0_1px_var(--edge)] hover:bg-(--hover)',
  ghost: 'text-(--ink) hover:bg-(--fill)',
  danger: 'bg-(--red) text-white hover:brightness-110',
  warning: 'bg-(--amber) text-black hover:brightness-105'
};
const SIZE = {
  small: 'h-8 px-3 text-sm rounded-md',
  medium: 'h-9 px-3.5 text-sm rounded-md',
  large: 'h-10 px-4 text-base rounded-lg'
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  look?: keyof typeof LOOK;
  size?: keyof typeof SIZE;
  busy?: boolean;
  icon?: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}

export function Button({
  look = 'primary',
  size = 'medium',
  busy,
  icon,
  disabled,
  className,
  children,
  ...rest
}: ButtonProps): React.JSX.Element {
  const off = disabled || busy;
  return (
    <button
      type='button'
      disabled={off}
      className={cn(
        ring,
        'inline-flex shrink-0 items-center justify-center gap-2 font-medium whitespace-nowrap',
        SIZE[size],
        off ? 'bg-(--hover) text-(--faint) shadow-[0_0_0_1px_var(--edge)]' : LOOK[look],
        className
      )}
      {...rest}
    >
      {busy ? <Spinner size={16} /> : icon}
      {children}
    </button>
  );
}

export function IconButton({
  label,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }): React.JSX.Element {
  return (
    <button
      type='button'
      aria-label={label}
      title={label}
      className={cn(
        ring,
        'grid size-8 shrink-0 place-items-center rounded-md text-(--muted) hover:bg-(--fill) hover:text-(--ink) disabled:opacity-40',
        className
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

export const TextLink = ({
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement>): React.JSX.Element => (
  <button
    type='button'
    className={cn(ring, 'rounded-sm text-left text-(--blue-ink) hover:underline', className)}
    {...rest}
  />
);

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size' | 'prefix'> {
  before?: ReactNode;
  after?: ReactNode;
  invalid?: boolean;
  size?: 'medium' | 'large';
  mono?: boolean;
  ref?: Ref<HTMLInputElement>;
}

export function Input({
  before,
  after,
  invalid,
  size = 'medium',
  mono,
  className,
  ...rest
}: InputProps): React.JSX.Element {
  return (
    <span
      className={cn(
        'flex min-w-0 items-center overflow-hidden rounded-md bg-(--card) shadow-[0_0_0_1px_var(--edge)] transition-shadow',
        'focus-within:shadow-[0_0_0_1px_var(--faint),0_0_0_4px_color-mix(in_srgb,var(--ink)_14%,transparent)]',
        size === 'large' ? 'h-10 text-base' : 'h-9 text-base @md:text-sm',
        invalid && 'shadow-[0_0_0_1px_var(--red),0_0_0_4px_color-mix(in_srgb,var(--red)_18%,transparent)]!',
        className
      )}
    >
      {before && <span className='grid shrink-0 place-items-center pl-3 text-(--faint)'>{before}</span>}
      <input
        aria-invalid={invalid || undefined}
        className={cn(
          'h-full w-full min-w-0 bg-transparent px-3 text-(--ink) outline-none placeholder:text-(--faint) disabled:cursor-not-allowed disabled:text-(--faint)',
          mono && 'font-[family-name:var(--mono)] text-[13px]!'
        )}
        {...rest}
      />
      {after && <span className='grid shrink-0 place-items-center pr-2'>{after}</span>}
    </span>
  );
}

export function Field({
  label,
  hint,
  error,
  children,
  className
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  children: (props: { id: string; invalid: boolean; 'aria-describedby'?: string }) => ReactNode;
  className?: string;
}): React.JSX.Element {
  const id = useId();
  return (
    <div className={cn('grid min-w-0 gap-2', className)}>
      <label htmlFor={id} className='text-[13px] text-(--soft)'>
        {label}
      </label>
      {children({ id, invalid: !!error, ...((error || hint) && { 'aria-describedby': `${id}-note` }) })}
      {(error || hint) && (
        <p
          id={`${id}-note`}
          role={error ? 'alert' : undefined}
          className={cn('text-[13px] leading-5', error ? 'text-(--red-ink)' : 'text-(--muted)')}
        >
          {error ?? hint}
        </p>
      )}
    </div>
  );
}

export function Switch({
  on,
  onChange,
  label,
  disabled
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  label: string;
  disabled?: boolean;
}): React.JSX.Element {
  return (
    <button
      type='button'
      role='switch'
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={cn(
        ring,
        'relative h-5.5 w-10 shrink-0 rounded-full transition-colors disabled:opacity-50',
        on ? 'bg-(--blue)' : 'bg-(--edge)'
      )}
    >
      <span
        className={cn(
          'absolute top-0.5 left-0.5 size-4.5 rounded-full bg-white shadow-sm transition-transform',
          on && 'translate-x-4.5'
        )}
      />
    </button>
  );
}

export const menuPanel =
  'min-w-52 max-w-[320px] rounded-xl bg-(--card) p-1.5 text-sm text-(--ink) shadow-[0_0_0_1px_var(--edge),0_8px_30px_rgb(0_0_0/0.16)]';
export const menuItem =
  'min-h-9 rounded-md px-2.5 py-1.5 focus:bg-(--hover) data-[danger=true]:text-(--red-ink) aria-disabled:opacity-45';

/** The product's menu around the shared one. */
export function Dropdown({
  items,
  trigger,
  label,
  align = 'end',
  children
}: {
  items?: MenuEntry[];
  trigger: ReactNode;
  label: string;
  align?: 'start' | 'end';
  children?: ReactNode | ((close: () => void) => ReactNode);
}): React.JSX.Element {
  const theme = useTheme();
  return (
    <Menu
      trigger={trigger}
      label={label}
      align={align}
      gap={6}
      items={items}
      className={cn(theme, menuPanel)}
      itemClassName={menuItem}
      dividerClassName='-mx-1.5 my-1.5 border-t border-(--line)'
    >
      {children}
    </Menu>
  );
}

export function Select<T extends string>({
  value,
  options,
  onChange,
  label,
  size = 'medium',
  icon,
  className
}: {
  value: T;
  options: { value: T; label: ReactNode; description?: ReactNode; icon?: ReactNode }[];
  onChange: (value: T) => void;
  label: string;
  size?: 'small' | 'medium' | 'large';
  icon?: ReactNode;
  className?: string;
}): React.JSX.Element {
  const chosen = options.find((o) => o.value === value);
  return (
    <Dropdown
      label={label}
      align='start'
      items={options.map((o) => ({
        label: o.label,
        description: o.description,
        icon: o.icon,
        checked: o.value === value,
        onSelect: () => onChange(o.value)
      }))}
      trigger={
        <button
          type='button'
          aria-label={label}
          className={cn(
            ring,
            'inline-flex min-w-0 items-center gap-2 rounded-md bg-(--card) px-3 text-sm text-(--ink) shadow-[0_0_0_1px_var(--edge)] hover:bg-(--hover)',
            { small: 'h-8', medium: 'h-9', large: 'h-10' }[size],
            className
          )}
        >
          {(chosen?.icon ?? icon) && <span className='shrink-0 text-(--muted)'>{chosen?.icon ?? icon}</span>}
          <span className='min-w-0 flex-1 truncate text-left'>{chosen?.label ?? label}</span>
          <ChevronDown size={16} className='shrink-0 text-(--faint)' />
        </button>
      }
    />
  );
}

export function Checkbox({
  checked,
  onChange,
  children
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <label className='flex cursor-pointer items-start gap-2.5 text-sm leading-5'>
      <input
        type='checkbox'
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className='mt-0.5 size-4 shrink-0 accent-(--ink)'
      />
      <span className='min-w-0'>{children}</span>
    </label>
  );
}
