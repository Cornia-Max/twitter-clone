import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { Dialog } from '@/ui/dialog';
import { Menu } from '@/ui/menu';
import { Avatar } from '@/ui/avatar';
import { useAccount } from '@/world/accounts';
import { ICONS } from './icon-paths';
import type { CSSProperties, ReactNode } from 'react';
import type { MenuEntry } from '@/ui/menu';

/* Material 3 as Google's own apps wear it. Colours are variables on the root of an app and on every panel, because
   panels are drawn outside the root. */
export const M3 =
  'font-google text-(--text) [color-scheme:light] dark:[color-scheme:dark] ' +
  '[--page:#F0F4F9] [--surface:#FFFFFF] [--high:#E9EEF6] [--highest:#DDE3EA] [--text:#1F1F1F] [--sub:#444746] [--line:#C4C7C5] [--hair:#E1E3E1] [--primary:#0B57D0] [--on-primary:#FFFFFF] [--active:#C2E7FF] [--on-active:#001D35] [--error:#B3261E] ' +
  'dark:[--page:#131314] dark:[--surface:#1E1F20] dark:[--high:#282A2C] dark:[--highest:#333537] dark:[--text:#E3E3E3] dark:[--sub:#C4C7C5] dark:[--line:#444746] dark:[--hair:#333537] dark:[--primary:#A8C7FA] dark:[--on-primary:#062E6F] dark:[--active:#004A77] dark:[--on-active:#C2E7FF] dark:[--error:#F2B8B5]';

export type IconName = keyof typeof ICONS;

export function Icon({
  name,
  size = 24,
  className,
  style
}: {
  name: IconName;
  size?: number;
  className?: string;
  style?: CSSProperties;
}): React.JSX.Element {
  return (
    <svg
      viewBox='0 -960 960 960'
      width={size}
      height={size}
      fill='currentColor'
      aria-hidden
      className={cn('shrink-0', className)}
      style={style}
    >
      <path d={ICONS[name]} />
    </svg>
  );
}

/** Hover and press layer of everything that can be tapped. */
export const TAP =
  'relative outline-none after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:bg-current after:opacity-0 after:transition-opacity hover:after:opacity-8 focus-visible:after:opacity-15 active:after:opacity-12 disabled:pointer-events-none disabled:opacity-38';

export function IconBtn({
  icon,
  label,
  onClick,
  size = 48,
  iconSize = 24,
  className,
  disabled,
  pressed
}: {
  icon: IconName;
  label: string;
  onClick?: () => void;
  size?: number;
  iconSize?: number;
  className?: string;
  disabled?: boolean;
  pressed?: boolean;
}): React.JSX.Element {
  return (
    <button
      type='button'
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className={cn('grid shrink-0 place-items-center rounded-full', TAP, className)}
      style={{ width: size, height: size }}
    >
      <Icon name={icon} size={iconSize} />
    </button>
  );
}

const LOOK = {
  filled: 'bg-(--primary) text-(--on-primary) px-6',
  tonal: 'bg-(--active) text-(--on-active) px-6',
  outlined: 'border border-(--line) text-(--primary) px-6',
  text: 'text-(--primary) px-3',
  danger: 'text-(--error) px-3'
};
export function Btn({
  children,
  look = 'text',
  icon,
  onClick,
  disabled,
  className,
  type = 'button'
}: {
  children: ReactNode;
  look?: keyof typeof LOOK;
  icon?: IconName;
  onClick?: () => void;
  disabled?: boolean;
  className?: string;
  type?: 'button' | 'submit';
}): React.JSX.Element {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-full text-sm font-medium whitespace-nowrap',
        LOOK[look],
        icon && look !== 'text' && 'pl-4',
        TAP,
        className
      )}
    >
      {icon && <Icon name={icon} size={18} />}
      {children}
    </button>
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
        'relative h-8 w-13 shrink-0 rounded-full border-2 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-(--primary)',
        on ? 'border-(--primary) bg-(--primary)' : 'border-[#747775] bg-(--highest) dark:border-[#8E918F]'
      )}
    >
      <span
        className={cn(
          'absolute top-1/2 grid -translate-y-1/2 place-items-center rounded-full transition-all duration-150',
          on
            ? 'left-[22px] size-6 bg-(--on-primary) text-(--primary)'
            : 'left-1.5 size-4 bg-[#747775] text-transparent dark:bg-[#8E918F]'
        )}
      >
        <Icon name='check' size={16} />
      </span>
    </button>
  );
}

/* --------------------------------------------------- navigation -------------------------------------------------- */

export interface NavItem {
  id: string;
  label: string;
  icon: IconName;
  iconOn: IconName;
}

/** Bar at the bottom of a phone, rail at the side of anything wider. The parent is a flex box that turns around. */
export function Nav({
  items,
  active,
  onSelect,
  className,
  pill = 'bg-(--active) text-(--on-active)',
  ink = ''
}: {
  items: NavItem[];
  active: string;
  onSelect: (id: string) => void;
  className?: string;
  pill?: string;
  /** Label of the chosen one. */
  ink?: string;
}): React.JSX.Element {
  return (
    <nav
      className={cn(
        'z-10 flex shrink-0 justify-around px-1 @min-[44rem]:order-first @min-[44rem]:w-24 @min-[44rem]:flex-col @min-[44rem]:justify-start @min-[44rem]:gap-3 @min-[44rem]:px-0 @min-[44rem]:pt-4',
        className
      )}
    >
      {items.map(({ id, label, icon, iconOn }) => (
        <button
          key={id}
          type='button'
          aria-current={active === id ? 'page' : undefined}
          onClick={() => onSelect(id)}
          className='group flex h-20 min-w-0 flex-1 flex-col items-center gap-1 pt-3 outline-none @min-[44rem]:h-auto @min-[44rem]:flex-none @min-[44rem]:pt-1'
        >
          <span
            className={cn(
              'grid h-8 w-16 place-items-center rounded-full transition-colors @min-[44rem]:w-14',
              active === id ? pill : 'group-hover:bg-current/8 group-focus-visible:bg-current/12'
            )}
          >
            <Icon name={active === id ? iconOn : icon} />
          </span>
          <span
            className={cn(
              'max-w-full truncate text-xs',
              active === id ? cn('font-bold', ink) : 'font-medium'
            )}
          >
            {label}
          </span>
        </button>
      ))}
    </nav>
  );
}

/* ------------------------------------------------------ panels --------------------------------------------------- */

const PANEL =
  'min-w-48 rounded-xl bg-(--surface) dark:bg-(--high) py-2 text-sm shadow-[0_2px_6px_2px_rgb(0_0_0/0.15),0_1px_2px_rgb(0_0_0/0.3)]';
export const MENU_LOOK = {
  className: cn(M3, PANEL),
  itemClassName: 'min-h-12 px-4 py-2 gap-3 focus:bg-current/8 data-[danger=true]:text-(--error)',
  dividerClassName: 'my-2 h-px bg-(--line)'
};

/** The three dots of an app bar, or any other menu. */
export function More({
  items,
  label = 'More options',
  trigger,
  align = 'end',
  className,
  size
}: {
  items: MenuEntry[];
  label?: string;
  trigger?: ReactNode;
  align?: 'start' | 'center' | 'end';
  className?: string;
  size?: number;
}): React.JSX.Element {
  return (
    <Menu
      label={label}
      align={align}
      trigger={trigger ?? <IconBtn icon='more_vert' label={label} className={className} size={size} />}
      items={items}
      {...MENU_LOOK}
    />
  );
}

export function Alert({
  open,
  onClose,
  title,
  children,
  actions,
  className = M3
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children?: ReactNode;
  actions: ReactNode;
  /** Colours of the app it belongs to. */
  className?: string;
}): React.JSX.Element {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      label={title}
      className={cn(className, 'w-[312px] rounded-[28px] bg-(--surface) p-6 dark:bg-(--high)')}
    >
      <h2 className='text-2xl leading-8 wrap-anywhere'>{title}</h2>
      {children && <div className='mt-4 text-sm leading-5 text-(--sub)'>{children}</div>}
      <div className='mt-6 -mr-2 flex flex-wrap justify-end gap-2'>{actions}</div>
    </Dialog>
  );
}

/** Asks for a name. `check` returns what is wrong with it, or null. */
export function Prompt({
  title,
  label,
  initial = '',
  action,
  check,
  onDone,
  onClose
}: {
  title: string;
  label: string;
  initial?: string;
  action: string;
  check?: (value: string) => string | null;
  onDone: (value: string) => void;
  onClose: () => void;
}): React.JSX.Element {
  const [value, setValue] = useState(initial);
  const [touched, setTouched] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const field = input.current;
    if (!field) return;
    field.focus();
    const dot = initial.lastIndexOf('.');
    field.setSelectionRange(0, dot > 0 ? dot : initial.length);
  }, [initial]);
  const problem = check?.(value.trim()) ?? null;
  return (
    <Dialog
      open
      onClose={onClose}
      label={title}
      className={cn(M3, 'w-[312px] rounded-[28px] bg-(--surface) p-6 dark:bg-(--high)')}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setTouched(true);
          if (value.trim() && !problem) onDone(value.trim());
        }}
      >
        <h2 className='text-2xl leading-8 wrap-anywhere'>{title}</h2>
        <input
          ref={input}
          aria-label={label}
          aria-invalid={touched && !!problem}
          value={value}
          placeholder={label}
          onChange={(event) => {
            setValue(event.target.value);
            setTouched(true);
          }}
          className='mt-5 h-14 w-full rounded-t border-b-2 border-(--primary) bg-(--high) px-4 text-base outline-none placeholder:text-(--sub) dark:bg-(--highest)'
        />
        <p className='min-h-5 pt-1 text-xs text-(--error)' role='alert'>
          {touched && value.trim() && problem}
        </p>
        <div className='mt-2 -mr-2 flex justify-end gap-2'>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn type='submit' disabled={!value.trim() || !!problem}>
            {action}
          </Btn>
        </div>
      </form>
    </Dialog>
  );
}

/** Material bottom sheet with its handle; a card in the middle of wide windows. */
export function Sheet({
  open,
  onClose,
  label,
  children,
  className
}: {
  open: boolean;
  onClose: () => void;
  label: string;
  children: ReactNode;
  className?: string;
}): React.JSX.Element {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      label={label}
      placement='sheet'
      className={cn(
        'thin-scrollbar max-h-[86cqh] w-full max-w-[640px] rounded-t-[28px] bg-(--surface) pb-6 dark:bg-(--high)',
        className ?? M3
      )}
    >
      <div aria-hidden className='mx-auto my-3 h-1 w-8 rounded-full bg-current opacity-40' />
      {children}
    </Dialog>
  );
}

export function Empty({
  icon,
  title,
  children
}: {
  icon: IconName;
  title: string;
  children?: ReactNode;
}): React.JSX.Element {
  return (
    <div className='flex flex-col items-center gap-2 px-10 py-16 text-center'>
      <Icon name={icon} size={56} className='mb-2 text-(--sub) opacity-60' />
      <p className='text-base font-medium'>{title}</p>
      {children && (
        <div className='max-w-sm text-sm leading-5 text-(--sub) [&>button]:mx-auto [&>button]:mt-4 [&>button]:flex'>
          {children}
        </div>
      )}
    </div>
  );
}

/** The Google account of this phone, as the round picture in the corner of every Google app. */
export function AccountPicture({ size = 32 }: { size?: number }): React.JSX.Element {
  const account = useAccount('google');
  return account ? (
    <Avatar src={account.avatarUrl} name={account.displayName} size={size} />
  ) : (
    <Icon name='account_circle' size={size} />
  );
}
