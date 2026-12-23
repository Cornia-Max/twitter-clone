import { useId, useState } from 'react';
import cn from 'clsx';
import { Avatar } from '@/ui/avatar';
import { copyText } from '@/ui/code-block';
import { Dialog } from '@/ui/dialog';
import { Menu } from '@/ui/menu';
import { SimMark } from '@/ui/sim-mark';
import { Spinner } from '@/ui/spinner';
import { timeAgo, fullDate } from '@/ui/format';
import { useNow, MINUTE } from '@/kernel/clock';
import { A, usePage } from './context';
import { Icon } from './icon';
import type { ComponentProps, ReactNode } from 'react';
import type { MenuEntry } from '@/ui/menu';
import type { Person } from '../engine/types';
import type { IconName } from './icon';

type Look = 'default' | 'primary' | 'danger' | 'invisible' | 'outline';
const LOOKS: Record<Look, string> = {
  default:
    'border-(--c-line) bg-(--c-btn) text-(--c-fg) shadow-[0_1px_0_rgba(31,35,40,0.04)] enabled:hover:bg-(--c-btn-hover)',
  primary: 'border-black/15 bg-(--c-green) text-white enabled:hover:bg-(--c-green-hover)',
  danger:
    'border-(--c-line) bg-(--c-btn) text-(--c-danger) enabled:hover:bg-[#cf222e] enabled:hover:text-white dark:enabled:hover:bg-[#b62324]',
  invisible: 'border-transparent text-(--c-fg2) enabled:hover:bg-(--c-hover)',
  outline: 'border-(--c-line) bg-(--c-bg) text-(--c-link) enabled:hover:bg-(--c-hover)'
};

export const buttonClass = (look: Look = 'default', size: 'sm' | 'md' = 'md', className?: string): string =>
  cn(
    'inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-md border font-medium whitespace-nowrap select-none disabled:cursor-default disabled:opacity-55 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-(--c-link)',
    size === 'sm' ? 'h-7 px-2.5 text-xs' : 'h-8 px-3 text-sm',
    LOOKS[look],
    className
  );

export interface ButtonProps extends Omit<ComponentProps<'button'>, 'size'> {
  look?: Look;
  size?: 'sm' | 'md';
  icon?: IconName;
  caret?: boolean;
  busy?: boolean;
  counter?: ReactNode;
}
export function Button(props: ButtonProps): React.JSX.Element {
  const { look, size, icon, caret, busy, counter, children, className, disabled, ...rest } = props;
  return (
    <button
      type='button'
      className={buttonClass(look, size, className)}
      disabled={disabled || busy}
      {...rest}
    >
      {busy ? <Spinner size={14} /> : icon && <Icon name={icon} className='opacity-80' />}
      {children}
      {counter !== undefined && <Counter>{counter}</Counter>}
      {caret && <Icon name='triangle-down' className='-mr-1 opacity-70' />}
    </button>
  );
}

export function IconButton({
  icon,
  label,
  boxed,
  size = 16,
  className,
  dot,
  ...rest
}: Omit<ComponentProps<'button'>, 'size'> & {
  icon: IconName;
  label: string;
  boxed?: boolean;
  size?: number;
  dot?: boolean;
}): React.JSX.Element {
  return (
    <button
      type='button'
      aria-label={label}
      title={label}
      className={cn(
        'relative grid size-8 shrink-0 cursor-pointer place-items-center rounded-md text-(--c-fg2) hover:bg-(--c-hover) focus-visible:outline-2 focus-visible:outline-(--c-link) disabled:cursor-default disabled:opacity-40',
        boxed && 'border border-(--c-line)',
        className
      )}
      {...rest}
    >
      <Icon name={icon} size={size} />
      {dot && (
        <span className='absolute -top-0.5 -right-0.5 size-2.5 rounded-full border-2 border-(--c-header) bg-(--c-link) box-content' />
      )}
    </button>
  );
}

export const Counter = ({
  children,
  className
}: {
  children: ReactNode;
  className?: string;
}): React.JSX.Element => (
  <span
    className={cn(
      'inline-block min-w-5 rounded-full bg-(--c-pill) px-1.5 text-center text-xs leading-[18px] font-medium text-(--c-fg)',
      className
    )}
  >
    {children}
  </span>
);

export const Pill = ({
  children,
  className
}: {
  children: ReactNode;
  className?: string;
}): React.JSX.Element => (
  <span
    className={cn(
      'inline-block shrink-0 rounded-full border border-(--c-line) px-[7px] text-xs leading-[18px] font-medium text-(--c-fg2)',
      className
    )}
  >
    {children}
  </span>
);

/** A coloured label. On dark pages GitHub tints the colour instead of filling with it. */
export function LabelChip({ name, color }: { name: string; color: string }): React.JSX.Element {
  const { theme } = usePage();
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(color.slice(i, i + 2), 16) || 0);
  const light = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  const lift = Math.max(0, 0.6 - light);
  const bright = [r, g, b].map((c) => Math.round(c + (255 - c) * lift)).join(' ');
  return (
    <span
      className='inline-block max-w-full truncate rounded-full border px-[7px] align-middle text-xs leading-[18px] font-medium'
      style={
        theme === 'dark'
          ? {
              background: `rgb(${r} ${g} ${b} / 0.18)`,
              borderColor: `rgb(${bright} / 0.3)`,
              color: `rgb(${bright})`
            }
          : {
              background: `#${color}`,
              borderColor: light > 0.9 ? 'var(--c-line)' : 'transparent',
              color: light > 0.453 ? '#1f2328' : '#ffffff'
            }
      }
    >
      {name}
    </span>
  );
}

export const inputClass =
  'h-8 w-full min-w-0 rounded-md border border-(--c-line) bg-(--c-bg) px-3 text-sm text-(--c-fg) outline-none placeholder:text-(--c-fg2) focus:border-(--c-link) focus:ring-1 focus:ring-(--c-link) disabled:bg-(--c-muted) disabled:text-(--c-fg2)';
export const areaClass = cn(inputClass, 'h-auto resize-y py-2 leading-normal');

export function Field({
  label,
  hint,
  error,
  required,
  children,
  ...input
}: Omit<ComponentProps<'input'>, 'children'> & {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  /** Something else than a plain text field. Gets the id for its label. */
  children?: (id: string) => ReactNode;
}): React.JSX.Element {
  const id = useId();
  return (
    <div className='min-w-0'>
      <label htmlFor={id} className='mb-1.5 block text-sm font-semibold'>
        {label}
        {required && <span className='text-(--c-danger)'> *</span>}
      </label>
      {children ? (
        children(id)
      ) : (
        <input
          id={id}
          aria-invalid={!!error}
          {...input}
          className={cn(inputClass, error && 'border-(--c-danger)!', input.className)}
        />
      )}
      {error && (
        <p role='alert' className='mt-1.5 flex items-start gap-1 text-xs font-medium text-(--c-danger)'>
          <Icon name='alert' size={12} className='mt-0.5' /> {error}
        </p>
      )}
      {hint && <p className='mt-1.5 text-xs text-(--c-fg2)'>{hint}</p>}
    </div>
  );
}

export function Check({
  checked,
  onChange,
  label,
  hint,
  type = 'checkbox',
  name,
  disabled,
  icon
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: ReactNode;
  hint?: ReactNode;
  type?: 'checkbox' | 'radio';
  name?: string;
  disabled?: boolean;
  icon?: IconName;
}): React.JSX.Element {
  return (
    <label className={cn('flex items-start gap-2.5 text-sm', disabled ? 'opacity-55' : 'cursor-pointer')}>
      <input
        type={type}
        name={name}
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className='mt-[3px] size-3.5 shrink-0 accent-[#0969da]'
      />
      {icon && <Icon name={icon} size={24} className='mt-0.5 text-(--c-fg2)' />}
      <span className='min-w-0'>
        <span className='font-semibold'>{label}</span>
        {hint && <span className='mt-0.5 block text-xs text-(--c-fg2)'>{hint}</span>}
      </span>
    </label>
  );
}

const TONES = {
  info: 'border-[#54aeff66] bg-(--c-chip) [--tone:var(--c-link)]',
  danger: 'border-[#ff818266] bg-(--c-danger-bg) [--tone:var(--c-danger)]',
  warning: 'border-[#d4a72c66] bg-(--c-attention-bg) [--tone:var(--c-attention)]',
  success: 'border-[#4ac26b66] bg-(--c-diff-add) [--tone:var(--c-open)]'
};
export function Flash({
  tone = 'info',
  icon,
  children,
  action,
  className
}: {
  tone?: keyof typeof TONES;
  icon?: IconName;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}): React.JSX.Element {
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border px-4 py-3 text-sm',
        TONES[tone],
        className
      )}
    >
      {icon && <Icon name={icon} className='mt-0.5 self-start text-(--tone)' />}
      <div className='min-w-0 flex-1 basis-48'>{children}</div>
      {action}
    </div>
  );
}

export function Blank({
  icon,
  title,
  children,
  action,
  boxed = true
}: {
  icon?: IconName;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  boxed?: boolean;
}): React.JSX.Element {
  return (
    <div className={cn('px-6 py-12 text-center', boxed && 'rounded-md border border-(--c-line)')}>
      {icon && <Icon name={icon} size={24} className='mx-auto mb-3 text-(--c-fg2)' />}
      <h3 className='text-xl font-semibold text-balance'>{title}</h3>
      {children && <div className='mx-auto mt-2 max-w-lg text-sm text-(--c-fg2)'>{children}</div>}
      {action && <div className='mt-5 flex flex-wrap justify-center gap-2'>{action}</div>}
    </div>
  );
}

export const Loading = ({ className }: { className?: string }): React.JSX.Element => (
  <div className={cn('grid place-items-center py-16 text-(--c-fg2)', className)}>
    <Spinner size={28} />
  </div>
);

export const Offline = ({ retry, what }: { retry: () => void; what: string }): React.JSX.Element => (
  <Blank
    icon='globe'
    title='GitHub cannot be reached right now'
    action={
      <Button icon='sync' onClick={retry}>
        Try again
      </Button>
    }
  >
    <span data-unreachable>{what}</span> is read live from the real GitHub, which answers only sixty requests
    an hour without a key. Everything that lives in this world keeps working.
  </Blank>
);

/** Under a list that holds only what happened in this world. */
export const OlderUnread = (): React.JSX.Element => (
  <p className='py-4 text-center text-sm text-(--c-fg2)'>
    What came before cannot be read right now: GitHub answers only sixty requests an hour without a key.
  </p>
);

export function Face({
  person,
  size = 20,
  square
}: {
  person: Pick<Person, 'login' | 'avatarUrl'>;
  size?: number;
  square?: boolean;
}): React.JSX.Element {
  return (
    <span
      className='inline-flex shrink-0 rounded-full shadow-[0_0_0_1px_rgba(31,35,40,0.15)]'
      style={square ? { borderRadius: size * 0.2 } : undefined}
    >
      <Avatar src={person.avatarUrl} name={person.login} size={size} square={square} />
    </span>
  );
}

export function PersonLink({ person, className }: { person: Person; className?: string }): React.JSX.Element {
  return (
    <span className='inline-flex min-w-0 items-center gap-1'>
      <A
        to={/^[\w-]+$/.test(person.login) ? `/${person.login}` : '#'}
        className={cn('truncate font-semibold hover:text-(--c-link) hover:underline', className)}
      >
        {person.login}
      </A>
      <SimMark provenance={person.provenance} />
    </span>
  );
}

const DATE = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
const DATE_YEAR = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
/** "3 hours ago", and after a month "on Jan 4". */
export function When({ at, bare }: { at: number; bare?: boolean }): React.JSX.Element {
  const now = useNow(MINUTE);
  const old = now - at > 30 * 24 * 60 * MINUTE;
  const sameYear = new Date(at).getFullYear() === new Date(now).getFullYear();
  const text = old
    ? `${bare ? '' : 'on '}${(sameYear ? DATE : DATE_YEAR).format(at)}`
    : timeAgo(at, { style: 'long', now });
  return (
    <time dateTime={new Date(at).toISOString()} title={fullDate(at)} className='whitespace-nowrap'>
      {text}
    </time>
  );
}

/** Tailwind classes that make the shared menu look like GitHub's. */
export const MENU =
  'min-w-48 rounded-xl border border-(--c-line) bg-(--c-bg) p-2 text-sm text-(--c-fg) shadow-[0_8px_24px_rgba(1,4,9,0.18)]';
export const MENU_ITEM =
  'flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left outline-none hover:bg-(--c-hover) focus:bg-(--c-hover) data-[danger=true]:text-(--c-danger) disabled:opacity-50';

export function Dropdown({
  trigger,
  items,
  children,
  className,
  align = 'end',
  label
}: {
  trigger: React.JSX.Element;
  items?: MenuEntry[];
  children?: (close: () => void) => ReactNode;
  className?: string;
  align?: 'start' | 'end';
  label?: string;
}): React.JSX.Element {
  return (
    <Menu
      trigger={trigger}
      align={align}
      label={label}
      items={children ? undefined : items}
      className={cn(MENU, className)}
      itemClassName={MENU_ITEM}
      dividerClassName='-mx-2 my-2 h-px bg-(--c-line-soft)'
    >
      {children}
    </Menu>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  width = 480
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
}): React.JSX.Element {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      label={title}
      className='flex max-h-[85%] flex-col overflow-hidden rounded-xl border border-(--c-line) bg-(--c-bg) text-sm text-(--c-fg) shadow-[0_24px_64px_rgba(1,4,9,0.4)]'
      style={{ width: `min(${width}px, calc(100% - 24px))` }}
    >
      <header className='flex shrink-0 items-center gap-2 border-b border-(--c-line-soft) py-2 pr-2 pl-4'>
        <h2 className='min-w-0 flex-1 text-sm font-semibold'>{title}</h2>
        <IconButton icon='x' label='Close' onClick={onClose} />
      </header>
      <div className='min-h-0 flex-1 overflow-y-auto p-4'>{children}</div>
      {footer && (
        <footer className='flex shrink-0 flex-wrap justify-end gap-2 border-t border-(--c-line-soft) p-3'>
          {footer}
        </footer>
      )}
    </Dialog>
  );
}

export function Copy({ text, label = 'Copy' }: { text: string; label?: string }): React.JSX.Element {
  const [done, setDone] = useState(false);
  return (
    <button
      type='button'
      aria-label={label}
      title={label}
      onClick={() => {
        void copyText(text).then((ok) => setDone(ok));
        setTimeout(() => setDone(false), 1500);
      }}
      className='grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-(--c-fg2) hover:bg-(--c-hover)'
    >
      <Icon name={done ? 'check' : 'copy'} className={done ? 'text-(--c-open)' : undefined} />
    </button>
  );
}

/** Two or more views of the same thing, as the Code | Preview | Blame switch. */
export function Segments<T extends string>({
  options,
  value,
  onChange,
  label
}: {
  options: { id: T; label: ReactNode }[];
  value: T;
  onChange: (id: T) => void;
  label: string;
}): React.JSX.Element {
  return (
    <div role='tablist' aria-label={label} className='flex h-7 shrink-0 rounded-md bg-(--c-pill) text-xs'>
      {options.map((option) => (
        <button
          key={option.id}
          type='button'
          role='tab'
          aria-selected={option.id === value}
          onClick={() => onChange(option.id)}
          className={cn(
            'cursor-pointer rounded-md px-3',
            option.id === value
              ? 'border border-(--c-line) bg-(--c-bg) font-semibold'
              : 'border border-transparent'
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
