import { createContext, use, useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { ask } from './root';
import { Avatar } from '@/ui/avatar';
import { siteOfIcon } from '@/ui/brands';
import { Dialog } from '@/ui/dialog';
import { useMediaUrl } from '@/ui/media-url';
import { Menu } from '@/ui/menu';
import { hash } from '@/kernel/rng';
import { toast } from '@/os/api';
import { copyText } from '@/os/share-sheet';
import { ICONS } from './icon-paths';
import type { CSSProperties, ReactNode } from 'react';
import type { MenuEntry } from '@/ui/menu';

/* Material 3 as Google's own apps wear it: tonal surfaces, pills, one blue. Colours are variables on the root of an app
   and on every panel, because panels are drawn outside the root. */
export const M3 =
  'font-google text-(--text) [color-scheme:light] dark:[color-scheme:dark] ' +
  '[--page:#F0F4F9] [--surface:#FFFFFF] [--high:#E9EEF6] [--highest:#DDE3EA] [--text:#1F1F1F] [--sub:#444746] [--line:#C4C7C5] [--hair:#E1E3E1] [--primary:#0B57D0] [--on-primary:#FFFFFF] [--tint:#D3E3FD] [--on-tint:#0842A0] [--active:#C2E7FF] [--on-active:#001D35] [--green:#C4EED0] [--on-green:#0F5223] [--error:#B3261E] [--error-tint:#F9DEDC] ' +
  'dark:[--page:#131314] dark:[--surface:#1E1F20] dark:[--high:#282A2C] dark:[--highest:#333537] dark:[--text:#E3E3E3] dark:[--sub:#C4C7C5] dark:[--line:#444746] dark:[--hair:#333537] dark:[--primary:#A8C7FA] dark:[--on-primary:#062E6F] dark:[--tint:#0842A0] dark:[--on-tint:#D3E3FD] dark:[--active:#004A77] dark:[--on-active:#C2E7FF] dark:[--green:#0F5223] dark:[--on-green:#C4EED0] dark:[--error:#F2B8B5] dark:[--error-tint:#601410]';

/** Colours of the app at hand on top of those, for its panels too. */
export const Palette = createContext('');
export const usePalette = (): string => cn(M3, use(Palette));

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
  'relative outline-none after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:bg-current after:opacity-0 after:transition-opacity hover:after:opacity-8 focus-visible:after:opacity-12 active:after:opacity-12 disabled:pointer-events-none disabled:opacity-38';

interface IconBtnProps {
  icon: IconName;
  label: string;
  onClick?: () => void;
  size?: number;
  iconSize?: number;
  className?: string;
  disabled?: boolean;
  pressed?: boolean;
}
export function IconBtn({
  icon,
  label,
  onClick,
  size = 48,
  iconSize = 24,
  className,
  disabled,
  pressed
}: IconBtnProps): React.JSX.Element {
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

export function Fab({
  icon,
  label,
  extended,
  onClick,
  className,
  look = 'bg-(--tint) text-(--on-tint)'
}: {
  icon: IconName;
  label: string;
  /** Shows the label beside the icon. */
  extended?: boolean;
  onClick: () => void;
  /** Where it is. */
  className?: string;
  look?: string;
}): React.JSX.Element {
  return (
    <div className={className}>
      <button
        type='button'
        aria-label={label}
        title={extended ? undefined : label}
        onClick={onClick}
        className={cn(
          'flex h-14 min-w-14 items-center justify-center overflow-hidden rounded-2xl shadow-[0_1px_3px_rgb(0_0_0/0.3),0_4px_8px_3px_rgb(0_0_0/0.13)] transition-[padding] duration-200',
          extended ? 'px-4' : 'px-0',
          TAP,
          look
        )}
      >
        <Icon name={icon} />
        <span
          className={cn(
            'overflow-hidden text-sm font-medium whitespace-nowrap transition-[max-width,padding] duration-200',
            extended ? 'max-w-40 pr-1 pl-3' : 'max-w-0'
          )}
          aria-hidden
        >
          {label}
        </span>
      </button>
    </div>
  );
}

export function Switch({
  on,
  onChange,
  label,
  disabled,
  className
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  label: string;
  disabled?: boolean;
  /** Track colours, when the app has its own. */
  className?: string;
}): React.JSX.Element {
  return (
    <button
      type='button'
      role='switch'
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={(event) => {
        event.stopPropagation();
        onChange(!on);
      }}
      className={cn(
        'relative h-8 w-13 shrink-0 rounded-full border-2 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-(--primary) focus-visible:ring-offset-1 disabled:opacity-38',
        on ? 'border-(--primary) bg-(--primary)' : 'border-[#747775] bg-(--highest) dark:border-[#8E918F]',
        className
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

export function Check({
  on,
  round,
  size = 24,
  className
}: {
  on: boolean;
  round?: boolean;
  size?: number;
  className?: string;
}): React.JSX.Element {
  return (
    <Icon
      name={
        round
          ? on
            ? 'radio_button_checked_fill'
            : 'radio_button_unchecked'
          : on
            ? 'check_box_fill'
            : 'check_box_outline_blank'
      }
      size={size}
      className={cn(on ? 'text-(--primary)' : 'text-(--sub)', className)}
    />
  );
}

export function Chip({
  children,
  icon,
  on,
  onClick,
  className
}: {
  children: ReactNode;
  icon?: IconName;
  on?: boolean;
  onClick?: () => void;
  className?: string;
}): React.JSX.Element {
  return (
    <button
      type='button'
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        'inline-flex h-8 shrink-0 items-center gap-2 rounded-lg border px-3 text-sm font-medium whitespace-nowrap',
        on ? 'border-transparent bg-(--active) text-(--on-active)' : 'border-(--line) text-(--sub)',
        TAP,
        className
      )}
    >
      {on ? (
        <Icon name='check' size={18} className='-ml-1' />
      ) : (
        icon && <Icon name={icon} size={18} className='-ml-1' />
      )}
      {children}
    </button>
  );
}

/* --------------------------------------------------- navigation -------------------------------------------------- */

export interface NavItem {
  id: string;
  label: string;
  icon: IconName;
  iconOn: IconName;
  badge?: number;
}

/** Bar at the bottom of a phone, rail at the side of anything wider. The parent is a flex box that turns around. */
export function Nav({
  items,
  active,
  onSelect,
  className,
  pill = 'bg-(--active) text-(--on-active)',
  top
}: {
  items: NavItem[];
  active: string;
  onSelect: (id: string) => void;
  className?: string;
  pill?: string;
  /** Above the items in the rail. */
  top?: ReactNode;
}): React.JSX.Element {
  return (
    <nav
      className={cn(
        'z-10 flex shrink-0 justify-around px-1 @min-[44rem]:order-first @min-[44rem]:w-24 @min-[44rem]:flex-col @min-[44rem]:justify-start @min-[44rem]:gap-3 @min-[44rem]:px-0 @min-[44rem]:pt-4',
        className
      )}
    >
      {top && <div className='mx-auto mb-4 hidden @min-[44rem]:block'>{top}</div>}
      {items.map(({ id, label, icon, iconOn, badge }) => (
        <button
          key={id}
          type='button'
          aria-current={active === id ? 'page' : undefined}
          onClick={() => onSelect(id)}
          className='group flex h-20 min-w-0 flex-1 flex-col items-center gap-1 pt-3 outline-none @min-[44rem]:h-auto @min-[44rem]:flex-none @min-[44rem]:pt-1'
        >
          <span
            className={cn(
              'relative grid h-8 w-16 place-items-center overflow-hidden rounded-full transition-colors @min-[44rem]:w-14',
              active === id ? pill : 'group-hover:bg-current/8 group-focus-visible:bg-current/12'
            )}
          >
            <Icon name={active === id ? iconOn : icon} />
            {!!badge && (
              <span className='absolute top-0.5 left-8 grid h-4 min-w-4 place-items-center rounded-full bg-[#B3261E] px-1 text-[11px] leading-none font-medium text-white'>
                {badge > 99 ? '99+' : badge}
              </span>
            )}
          </span>
          <span className={cn('max-w-full truncate text-xs', active === id ? 'font-bold' : 'font-medium')}>
            {label}
          </span>
        </button>
      ))}
    </nav>
  );
}

/** The pill at the top that opens the search. */
export function SearchField({
  value,
  onChange,
  onClose,
  placeholder,
  className,
  autoFocus = true,
  children
}: {
  value: string;
  onChange: (value: string) => void;
  onClose: () => void;
  placeholder: string;
  className?: string;
  autoFocus?: boolean;
  children?: ReactNode;
}): React.JSX.Element {
  return (
    <div className={cn('flex h-14 shrink-0 items-center gap-1 px-1', className)}>
      <IconBtn icon='arrow_back' label='Back' onClick={onClose} />
      <input
        autoFocus={autoFocus}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => event.key === 'Escape' && (event.stopPropagation(), onClose())}
        placeholder={placeholder}
        aria-label={placeholder}
        className='h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-(--sub)'
      />
      {value && <IconBtn icon='close' label='Clear' onClick={() => onChange('')} />}
      {children}
    </div>
  );
}

/* ------------------------------------------------------ panels --------------------------------------------------- */

const PANEL =
  'min-w-48 rounded-xl bg-(--surface) dark:bg-(--high) py-2 text-sm shadow-[0_2px_6px_2px_rgb(0_0_0/0.15),0_1px_2px_rgb(0_0_0/0.3)]';

/** The ⋮ of an app bar, or any other menu. */
export function More({
  items,
  icon = 'more_vert',
  label = 'More options',
  trigger,
  align = 'end',
  className,
  size,
  dark
}: {
  /** On a page that is dark in every theme. */
  dark?: boolean;
  items: MenuEntry[];
  icon?: IconName;
  label?: string;
  trigger?: ReactNode;
  align?: 'start' | 'center' | 'end';
  className?: string;
  size?: number;
}): React.JSX.Element {
  const palette = usePalette();
  return (
    <Menu
      label={label}
      align={align}
      trigger={trigger ?? <IconBtn icon={icon} label={label} className={className} size={size} />}
      items={items}
      className={cn(palette, PANEL, dark && 'dark')}
      itemClassName='min-h-12 px-4 py-2 gap-3 focus:bg-current/8 data-[danger=true]:text-(--error)'
      dividerClassName='my-2 h-px bg-(--line)'
    />
  );
}
export const MENU_LOOK = {
  className: cn(M3, PANEL),
  itemClassName: 'min-h-12 px-4 py-2 gap-3 focus:bg-current/8 data-[danger=true]:text-(--error)',
  dividerClassName: 'my-2 h-px bg-(--line)'
};

export function Alert({
  open,
  title,
  children,
  onClose,
  actions,
  icon,
  className
}: {
  open: boolean;
  title: string;
  children?: ReactNode;
  onClose: () => void;
  actions: ReactNode;
  icon?: IconName;
  className?: string;
}): React.JSX.Element {
  const palette = usePalette();
  return (
    <Dialog
      open={open}
      onClose={onClose}
      label={title}
      className={cn(palette, 'w-[21rem] rounded-[28px] bg-(--surface) dark:bg-(--high) p-6', className)}
    >
      {icon && <Icon name={icon} className='mx-auto mb-4 text-(--sub)' />}
      <h2 className={cn('text-2xl leading-8', icon && 'text-center')}>{title}</h2>
      {children && <div className='mt-4 text-sm leading-5 text-(--sub)'>{children}</div>}
      <div className='mt-6 -mr-2 flex flex-wrap justify-end gap-2'>{actions}</div>
    </Dialog>
  );
}

/** Asks from anywhere, above every app. */
export const confirmThat = (question: {
  title: string;
  text?: ReactNode;
  yes: string;
  no?: string | null;
  danger?: boolean;
}): Promise<boolean> =>
  ask<boolean>((close) => (
    <Alert
      open
      title={question.title}
      onClose={() => close(false)}
      actions={
        <>
          {question.no !== null && <Btn onClick={() => close(false)}>{question.no ?? 'Cancel'}</Btn>}
          <Btn look={question.danger ? 'danger' : 'text'} onClick={() => close(true)}>
            {question.yes}
          </Btn>
        </>
      }
    >
      {question.text}
    </Alert>
  )).then(Boolean);

export const askText = (question: {
  title: string;
  value?: string;
  label: string;
  yes: string;
  optional?: boolean;
}): Promise<string | undefined> => ask<string>((close) => <TextQuestion {...question} close={close} />);

function TextQuestion({
  title,
  value: first = '',
  label,
  yes,
  optional,
  close
}: Parameters<typeof askText>[0] & { close: (value?: string) => void }): React.JSX.Element {
  const [value, setValue] = useState(first);
  const ready = optional || !!value.trim();
  return (
    <Alert
      open
      title={title}
      onClose={() => close()}
      actions={
        <>
          <Btn onClick={() => close()}>Cancel</Btn>
          <Btn disabled={!ready} onClick={() => close(value.trim())}>
            {yes}
          </Btn>
        </>
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (ready) close(value.trim());
        }}
      >
        <Field label={label} value={value} onChange={setValue} autoFocus />
      </form>
    </Alert>
  );
}

interface Choice<T> {
  title: string;
  options: { label: string; value: T; description?: string; color?: string }[];
  value?: T;
}
/** One of a list, as Android asks it: a dialog with radio buttons that closes on the choice. */
export const choose = <T,>(question: Choice<T>): Promise<T | undefined> =>
  ask<T>((close) => <Choose {...question} close={close} />);

function Choose<T>({
  title,
  options,
  value: chosen,
  close
}: Choice<T> & { close: (value?: T) => void }): React.JSX.Element {
  return (
    <Dialog
      open
      onClose={() => close()}
      label={title}
      className={cn(
        usePalette(),
        'flex max-h-[80%] w-[21rem] flex-col rounded-[28px] bg-(--surface) dark:bg-(--high) pt-6 pb-4'
      )}
    >
      <h2 className='px-6 pb-3 text-2xl leading-8'>{title}</h2>
      <div role='radiogroup' className='min-h-0 overflow-y-auto'>
        {options.map(({ label, value, description, color }) => (
          <button
            key={label}
            type='button'
            role='radio'
            aria-checked={value === chosen}
            onClick={() => close(value)}
            className={cn('flex min-h-12 w-full items-center gap-4 px-6 py-2 text-left', TAP)}
          >
            {color ? (
              <span
                className='grid size-6 place-items-center rounded-full text-white'
                style={{ backgroundColor: color }}
              >
                {value === chosen && <Icon name='check' size={18} />}
              </span>
            ) : (
              <Check round on={value === chosen} />
            )}
            <span>
              <span className='block text-base'>{label}</span>
              {description && <span className='block text-sm text-(--sub)'>{description}</span>}
            </span>
          </button>
        ))}
      </div>
    </Dialog>
  );
}

export function Field({
  label,
  value,
  onChange,
  type = 'text',
  autoFocus,
  className,
  multiline,
  inputMode,
  onEnter
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  autoFocus?: boolean;
  className?: string;
  multiline?: boolean;
  inputMode?: 'text' | 'tel' | 'email' | 'url' | 'numeric' | 'decimal';
  onEnter?: () => void;
}): React.JSX.Element {
  const look =
    'peer w-full rounded-[4px] border border-[#747775] bg-transparent px-4 text-base text-(--text) outline-none placeholder:text-transparent focus:border-2 focus:border-(--primary) focus:px-[15px] dark:border-[#8E918F]';
  return (
    <label className={cn('relative block', className)}>
      {multiline ? (
        <textarea
          autoFocus={autoFocus}
          value={value}
          rows={3}
          placeholder={label}
          onChange={(event) => onChange(event.target.value)}
          className={cn(look, 'block resize-none py-4')}
        />
      ) : (
        <input
          autoFocus={autoFocus}
          value={value}
          type={type}
          inputMode={inputMode}
          placeholder={label}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => event.key === 'Enter' && onEnter?.()}
          className={cn(look, 'h-14')}
        />
      )}
      <span className='pointer-events-none absolute -top-2 left-3 bg-(--surface) px-1 text-xs text-(--sub) transition-all peer-placeholder-shown:top-4 peer-placeholder-shown:text-base peer-focus:-top-2! peer-focus:text-xs! peer-focus:text-(--primary) dark:bg-(--field,var(--surface))'>
        {label}
      </span>
    </label>
  );
}

/* ------------------------------------------------------ people --------------------------------------------------- */

const FACES = [
  ['#F6AEA9', '#7A1511'],
  ['#FCC4A2', '#6C2A00'],
  ['#FBDD8E', '#4B3500'],
  ['#C1E8A6', '#1F4A0A'],
  ['#A3E9CC', '#00493A'],
  ['#A8E3F4', '#003E50'],
  ['#B7D1FB', '#0B3A82'],
  ['#D5C6FA', '#40277D'],
  ['#F5BFE1', '#6D1448'],
  ['#D9D3C7', '#48412F']
];

/** A photo, the first letter in the person's own colour, or a sign for numbers nobody knows. */
export function Face({
  name,
  src,
  size = 40,
  business,
  unknown,
  spam,
  own,
  className
}: {
  name: string;
  src?: string;
  size?: number;
  business?: boolean;
  unknown?: boolean;
  /** The player's Google account: the same picture here as in Gmail, Drive and every other app. */
  own?: boolean;
  spam?: boolean;
  className?: string;
}): React.JSX.Element {
  const url = useMediaUrl(src);
  const [broken, setBroken] = useState<string>();
  const [back, front] = FACES[hash(`face:${name}`) % FACES.length];
  const letter = name.match(/[\p{L}\p{N}]/u)?.[0]?.toUpperCase();
  if ((own && !unknown) || (src && !spam && siteOfIcon(src)))
    return <Avatar src={src} name={name} size={size} className={className} />;
  if (url && broken !== url && !spam)
    return (
      <img
        src={url}
        alt=''
        draggable={false}
        referrerPolicy='no-referrer'
        onError={() => setBroken(url)}
        className={cn('shrink-0 rounded-full object-cover', className)}
        style={{ width: size, height: size, backgroundColor: back }}
      />
    );
  const symbol: IconName | null = spam
    ? 'report'
    : unknown || !letter
      ? business
        ? 'business_fill'
        : 'person_fill'
      : business
        ? 'business_fill'
        : null;
  return (
    <span
      aria-hidden
      className={cn('grid shrink-0 place-items-center rounded-full font-medium select-none', className)}
      style={{
        width: size,
        height: size,
        fontSize: size * 0.45,
        ...(spam ? { background: '#F9DEDC', color: '#B3261E' } : { background: back, color: front })
      }}
    >
      {symbol ? <Icon name={symbol} size={size * 0.6} /> : letter}
    </span>
  );
}

/* ------------------------------------------------------- misc ---------------------------------------------------- */

export function Empty({
  icon,
  title,
  text,
  children
}: {
  icon: IconName;
  title: string;
  text?: ReactNode;
  children?: ReactNode;
}): React.JSX.Element {
  return (
    <div className='mx-auto flex max-w-80 flex-col items-center px-6 py-16 text-center'>
      <span className='mb-5 grid size-24 place-items-center rounded-full bg-(--tint) text-(--on-tint)'>
        <Icon name={icon} size={44} />
      </span>
      <h2 className='text-xl'>{title}</h2>
      {text && <p className='mt-2 text-sm leading-5 text-(--sub)'>{text}</p>}
      {children && <div className='mt-5'>{children}</div>}
    </div>
  );
}

/** Route of a surface: '/thread/123?q=a' → parts ['thread', '123'] and the query. */
export function routeOf(path: string): { parts: string[]; query: URLSearchParams } {
  const [route, search = ''] = path.split('?');
  return {
    parts: route
      .split('/')
      .filter(Boolean)
      .map((part) => {
        try {
          return decodeURIComponent(part);
        } catch {
          return part;
        }
      }),
    query: new URLSearchParams(search)
  };
}

/** True while something has been scrolled down, for bars that change and buttons that shrink. */
export function useScrolled(): [boolean, (event: React.UIEvent<HTMLElement>) => void] {
  const [scrolled, setScrolled] = useState(false);
  return [scrolled, ({ currentTarget }) => setScrolled(currentTarget.scrollTop > 8)];
}

/** Grows with its text, up to `max` pixels. */
export function useAutoGrow(value: string, max = Infinity): React.RefObject<HTMLTextAreaElement | null> {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const area = ref.current;
    if (!area) return;
    area.style.height = '0';
    area.style.height = `${Math.min(area.scrollHeight, max)}px`;
    area.style.overflowY = area.scrollHeight > max ? 'auto' : 'hidden';
  }, [value, max]);
  return ref;
}

export const copy = (text: string, done = 'Copied to clipboard'): Promise<void> =>
  copyText(text).then((ok) => toast(ok ? done : 'The browser does not allow copying here'));

/** Row of a settings page. */
export function Setting({
  title,
  text,
  onClick,
  children,
  icon,
  danger
}: {
  title: string;
  text?: ReactNode;
  onClick?: () => void;
  children?: ReactNode;
  icon?: IconName;
  danger?: boolean;
}): React.JSX.Element {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={cn('flex min-h-16 w-full items-center gap-4 px-6 py-3 text-left', onClick && TAP)}
    >
      {icon && <Icon name={icon} className='text-(--sub)' />}
      <span className='min-w-0 flex-1'>
        <span className={cn('block text-base', danger && 'text-(--error)')}>{title}</span>
        {text && <span className='mt-0.5 block text-sm leading-5 text-(--sub)'>{text}</span>}
      </span>
      {children}
    </Tag>
  );
}
