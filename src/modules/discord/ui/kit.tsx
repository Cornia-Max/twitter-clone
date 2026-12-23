import { createContext, useContext, useEffect, useId, useRef, useState } from 'react';
import cn from 'clsx';
import { Check, ChevronDown, Eye, EyeOff, X } from 'lucide-react';
import { Dialog } from '@/ui/dialog';
import { ContextMenu, Menu } from '@/ui/menu';
import { Popover } from '@/ui/popover';
import { Spinner } from '@/ui/spinner';
import { os } from '@/os/api';
import { Overlay } from '@/os/surface';
import { useMe } from '../engine/state';
import { THEMES } from './theme';
import type { ComponentProps, ReactNode, Ref } from 'react';
import type { DialogProps } from '@/ui/dialog';
import type { MenuEntry } from '@/ui/menu';
import type { PopoverProps } from '@/ui/popover';
import type { Id, MediaItem } from '@/contracts/common';
import type { Theme } from '../engine/types';

/* ------------------------------------------------------ shared ---------------------------------------------------- */

/** What the viewer needs of a picture; attachments have all of it. */
export type Picture = Pick<MediaItem, 'url' | 'kind' | 'name' | 'alt'>;

export type ModalState =
  | { kind: 'create-server' }
  | { kind: 'invite'; serverId: Id; channelId?: Id }
  | { kind: 'server-settings'; serverId: Id; tab?: string }
  | { kind: 'channel-settings'; channelId: Id; tab?: string }
  | { kind: 'create-channel'; serverId: Id; parentId?: Id; category?: boolean; voice?: boolean }
  | { kind: 'server-notifications'; serverId: Id }
  | { kind: 'user-settings'; tab?: string }
  | { kind: 'profile'; userId: Id; serverId?: Id }
  | { kind: 'moderate'; serverId: Id; userId: Id; action: 'kick' | 'ban' | 'timeout' }
  | { kind: 'leave'; serverId: Id }
  | { kind: 'rules'; serverId: Id }
  | { kind: 'about'; serverId: Id }
  | { kind: 'events'; serverId: Id }
  | { kind: 'status' }
  | { kind: 'switcher' }
  | { kind: 'boost'; serverId: Id }
  | { kind: 'poll'; channelId: Id }
  | { kind: 'nickname'; serverId: Id; userId: Id }
  | { kind: 'new-group'; channelId?: Id }
  | { kind: 'thread'; channelId: Id; messageId?: Id }
  | { kind: 'image'; items: Picture[]; index: number }
  | { kind: 'delete-message'; channelId: Id; messageId: Id }
  | { kind: 'confirm'; title: string; text: ReactNode; action: string; danger?: boolean; run: () => void };

export interface Shell {
  path: string;
  go: (path: string, options?: { replace?: boolean }) => void;
  back: () => void;
  /** Phone layout. */
  narrow: boolean;
  width: number;
  open: (modal: ModalState | null) => void;
  /** The small card next to a name. */
  peek: (userId: Id, anchor: Element, serverId?: Id) => void;
  /** The menu of a person, on right click or long press. */
  menu: (userId: Id, at: { x: number; y: number }, serverId?: Id) => void;
  toast: (text: string) => void;
}
export const ShellContext = createContext<Shell | null>(null);
export function useShell(): Shell {
  const shell = useContext(ShellContext);
  if (!shell) throw new Error('Discord screens need a shell');
  return shell;
}

export function useTheme(): Theme {
  const { theme } = useMe();
  const device = os.use((s) => s.theme);
  return theme === 'device' ? device : theme;
}

/** Colours and type for anything that is not inside the main window: overlays live next to it, not in it. */
export function Skin({ className, style, ...props }: ComponentProps<'div'>): React.JSX.Element {
  const theme = useTheme();
  return (
    <div
      {...props}
      className={cn('font-source text-(--d-text) antialiased', theme !== 'light' && 'dark', className)}
      style={{ ...THEMES[theme], ...style }}
    />
  );
}

/* ------------------------------------------------------ surfaces -------------------------------------------------- */

/** When a step of a dialog takes the focused button away, focus stays in the dialog, so Escape keeps working. */
function Panel({ className, children }: { className?: string; children: ReactNode }): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (document.activeElement === document.body) ref.current?.focus({ preventScroll: true });
  });
  return (
    <div ref={ref} tabIndex={-1} className={cn('flex max-h-full flex-col outline-none', className)}>
      {children}
    </div>
  );
}
export function Modal({
  children,
  className,
  panelClassName,
  ...props
}: DialogProps & { panelClassName?: string }): React.JSX.Element {
  const theme = useTheme();
  return (
    <Dialog
      {...props}
      style={{ ...THEMES[theme], ...props.style }}
      backdropClassName={props.backdropClassName ?? (theme === 'light' ? 'bg-black/52' : 'bg-black/72')}
      className={cn(
        'rounded-lg border border-(--d-line) bg-(--d-high) font-source text-(--d-text) shadow-[0_12px_36px_rgb(0_0_0/.45)]',
        props.placement === 'sheet' && 'w-full rounded-b-none border-x-0 border-b-0',
        className
      )}
    >
      <Panel className={panelClassName}>{children}</Panel>
    </Dialog>
  );
}
export function ModalHeader({
  title,
  text,
  onClose
}: {
  title: ReactNode;
  text?: ReactNode;
  onClose?: () => void;
}): React.JSX.Element {
  return (
    <header className='relative px-6 pt-6 pb-4'>
      <h2 className='pr-10 text-[20px] leading-6 font-bold text-(--d-strong)'>{title}</h2>
      {text && <p className='mt-2 text-[15px] leading-5 text-(--d-subtle)'>{text}</p>}
      {onClose && (
        <IconButton label='Close' className='absolute top-4 right-4' onClick={onClose}>
          <X size={22} />
        </IconButton>
      )}
    </header>
  );
}
export const ModalFooter = ({ children }: { children: ReactNode }): React.JSX.Element => (
  <footer className='flex shrink-0 items-center justify-end gap-2 px-6 pt-4 pb-6 *:min-w-0 @max-[30rem]:*:flex-1'>
    {children}
  </footer>
);

const PANEL =
  'rounded-lg border border-(--d-line) bg-(--d-high) shadow-[0_8px_24px_rgb(0_0_0/.32)] font-source text-(--d-text)';
export function Pop({ className, style, ...props }: PopoverProps): React.JSX.Element | null {
  const theme = useTheme();
  return (
    <Popover
      {...props}
      className={cn(PANEL, theme !== 'light' && 'dark', className)}
      style={{ ...THEMES[theme], ...style }}
    />
  );
}

const MENU = {
  className: 'min-w-[188px] p-2',
  itemClassName:
    'min-h-8 rounded-[4px] px-2 py-1.5 text-[14px] leading-[18px] font-medium text-(--d-subtle) focus:bg-(--d-active) focus:text-(--d-strong) active:bg-(--d-selected) data-[danger=true]:text-(--d-critical) data-[danger=true]:focus:bg-[#d22d39]/15 data-[danger=true]:focus:text-(--d-critical) pointer-coarse:min-h-11 pointer-coarse:text-[15px]',
  dividerClassName: 'mx-2 my-1 h-px bg-(--d-line)'
};
export function DropMenu({
  items,
  trigger,
  label,
  side,
  align,
  className
}: {
  items: MenuEntry[];
  trigger: ReactNode;
  label: string;
  side?: 'top' | 'bottom' | 'left' | 'right';
  align?: 'start' | 'center' | 'end';
  className?: string;
}): React.JSX.Element {
  // The menu mounts in the overlay layer, so its own content carries the colours.
  return (
    <Menu trigger={trigger} label={label} side={side} align={align} className='outline-none'>
      {(close) => (
        <Skin className={cn(PANEL, MENU.className, className)}>
          <MenuList items={items} close={close} />
        </Skin>
      )}
    </Menu>
  );
}
export function PointMenu({
  at,
  onClose,
  items,
  children,
  label = 'Menu'
}: {
  at: { x: number; y: number } | null;
  onClose: () => void;
  items: MenuEntry[];
  children?: ReactNode;
  label?: string;
}): React.JSX.Element {
  return (
    <ContextMenu at={at} onClose={onClose} label={label} className='outline-none'>
      {(close) => (
        <Skin className={cn(PANEL, MENU.className)}>
          {children}
          <MenuList items={items} close={close} />
        </Skin>
      )}
    </ContextMenu>
  );
}
function MenuList({ items, close }: { items: MenuEntry[]; close: () => void }): React.JSX.Element {
  return (
    <>
      {items
        .filter((item) => !!item)
        .map((item, i) =>
          item === 'divider' ? (
            <div key={i} role='separator' className={MENU.dividerClassName} />
          ) : (
            <button
              key={i}
              type='button'
              role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
              aria-checked={item.checked}
              disabled={item.disabled}
              data-danger={!!item.danger}
              className={cn(
                'group/item flex w-full items-center gap-2 text-left outline-none disabled:opacity-40',
                MENU.itemClassName
              )}
              onPointerMove={(event) =>
                event.pointerType === 'mouse' && event.currentTarget.focus({ preventScroll: true })
              }
              onClick={() => {
                close();
                item.onSelect();
              }}
            >
              <span className='min-w-0 flex-1'>
                <span className='block truncate'>{item.label}</span>
                {item.description && (
                  <span className='block text-[12px] font-normal text-(--d-muted)'>{item.description}</span>
                )}
              </span>
              {item.hint && <span className='text-[12px] text-(--d-muted)'>{item.hint}</span>}
              {item.icon && <span className='grid size-5 shrink-0 place-items-center'>{item.icon}</span>}
              {item.checked !== undefined && (
                <span
                  className={cn(
                    'grid size-[18px] shrink-0 place-items-center rounded-[4px] border',
                    item.checked ? 'border-[#5865f2] bg-[#5865f2] text-white' : 'border-(--d-line-strong)'
                  )}
                >
                  {item.checked && <Check size={13} strokeWidth={3} />}
                </span>
              )}
            </button>
          )
        )}
    </>
  );
}

/* ------------------------------------------------------ controls -------------------------------------------------- */

const LOOK = {
  brand: 'bg-[#5865f2] text-white hover:bg-[#4752c4] active:bg-[#3c45a5]',
  danger: 'bg-[#d22d39] text-white hover:bg-[#b42831] active:bg-[#9a222b]',
  green: 'bg-[#00863a] text-white hover:bg-[#047e37] active:bg-[#056f31]',
  plain:
    'border border-(--d-line) bg-(--d-active) text-(--d-text) hover:bg-(--d-selected) active:bg-(--d-line-normal)',
  link: 'text-(--d-text) hover:underline',
  white: 'bg-white text-[#28282d] hover:bg-[#ebebed] active:bg-[#dcdcdf]'
};
export function Button({
  look = 'brand',
  busy,
  size = 'md',
  className,
  children,
  ref,
  ...props
}: ComponentProps<'button'> & {
  look?: keyof typeof LOOK;
  busy?: boolean;
  size?: 'sm' | 'md' | 'lg';
  ref?: Ref<HTMLButtonElement>;
}): React.JSX.Element {
  return (
    <button
      ref={ref}
      type='button'
      {...props}
      disabled={props.disabled || busy}
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center gap-2 rounded-lg font-medium transition-colors duration-150 disabled:opacity-50',
        { sm: 'h-8 px-3 text-[14px]', md: 'h-[38px] px-4 text-[14px]', lg: 'h-11 px-4 text-[16px]' }[size],
        LOOK[look],
        className
      )}
    >
      {busy ? <Spinner size={18} /> : children}
    </button>
  );
}

/** Icon buttons say what they do in a tooltip, like in the client. */
export function IconButton({
  label,
  side = 'top',
  className,
  children,
  bare,
  ...props
}: ComponentProps<'button'> & { label: string; side?: TipSide; bare?: boolean }): React.JSX.Element {
  return (
    <Tip text={label} side={side}>
      <button
        type='button'
        aria-label={label}
        {...props}
        className={cn(
          'grid shrink-0 place-items-center text-(--d-subtle) transition-colors hover:text-(--d-strong) disabled:pointer-events-none disabled:opacity-40',
          !bare && 'size-8 rounded-lg hover:bg-(--d-hover) active:bg-(--d-active)',
          className
        )}
      >
        {children}
      </button>
    </Tip>
  );
}

type TipSide = 'top' | 'bottom' | 'left' | 'right';
/** Black bubble with an arrow. Only for the mouse: on a phone nobody hovers. */
export function Tip({
  text,
  side = 'top',
  children,
  className
}: {
  text: ReactNode;
  side?: TipSide;
  children: ReactNode;
  className?: string;
}): React.JSX.Element {
  const holder = useRef<HTMLSpanElement>(null);
  const [anchor, setAnchor] = useState<Element | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const hide = (): void => {
    clearTimeout(timer.current);
    setAnchor(null);
  };
  return (
    <>
      <span
        ref={holder}
        className={cn('contents', className)}
        onPointerOver={(event) => {
          if (event.pointerType !== 'mouse' || anchor) return;
          clearTimeout(timer.current);
          timer.current = setTimeout(() => setAnchor(holder.current?.firstElementChild ?? null), 60);
        }}
        onPointerOut={(event) =>
          !holder.current?.firstElementChild?.contains(event.relatedTarget as Node | null) && hide()
        }
        onPointerDown={hide}
      >
        {children}
      </span>
      {anchor && text && <Bubble anchor={anchor} side={side} text={text} />}
    </>
  );
}
function Bubble({
  anchor,
  side,
  text
}: {
  anchor: Element;
  side: TipSide;
  text: ReactNode;
}): React.JSX.Element {
  const { left, top, right, bottom, width, height } = anchor.getBoundingClientRect();
  const surface = anchor.closest('[data-surface]')?.getBoundingClientRect();
  const x = side === 'left' ? left - 10 : side === 'right' ? right + 10 : left + width / 2;
  const y = side === 'top' ? top - 8 : side === 'bottom' ? bottom + 8 : top + height / 2;
  const own = useRef<HTMLDivElement>(null);
  const [shift, setShift] = useState(0);
  useEffect(() => {
    const box = own.current?.getBoundingClientRect();
    if (!box || !surface || side === 'left' || side === 'right') return;
    if (box.right > surface.right - 4) setShift(surface.right - 4 - box.right);
    else if (box.left < surface.left + 4) setShift(surface.left + 4 - box.left);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- measured once when it appears
  }, []);
  return (
    <TipLayer>
      <div
        ref={own}
        role='tooltip'
        className='pointer-events-none absolute z-50 w-max max-w-[196px] rounded-lg border border-(--d-line) bg-(--d-highest) px-2.5 py-1.5 text-center text-[14px] leading-[18px] font-medium break-words text-(--d-text) shadow-[0_8px_16px_rgb(0_0_0/.24)]'
        style={{
          left: x - (surface?.left ?? 0) + shift,
          top: y - (surface?.top ?? 0),
          transform: {
            top: 'translate(-50%,-100%)',
            bottom: 'translate(-50%,0)',
            left: 'translate(-100%,-50%)',
            right: 'translate(0,-50%)'
          }[side]
        }}
      >
        {text}
      </div>
    </TipLayer>
  );
}
const TipLayer = ({ children }: { children: ReactNode }): React.JSX.Element => (
  <Overlay>
    <Skin className='pointer-events-none absolute inset-0'>{children}</Skin>
  </Overlay>
);

export function Toggle({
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
        'relative h-6 w-10 shrink-0 rounded-full border transition-colors duration-150 disabled:opacity-50',
        on ? 'border-transparent bg-[#5865f2]' : 'border-(--d-line-normal) bg-(--d-selected)'
      )}
    >
      <span
        className={cn(
          'absolute top-[2px] left-[2px] grid size-[18px] place-items-center rounded-full bg-white text-[#5865f2] shadow transition-transform duration-150',
          on ? 'translate-x-4' : 'text-[#81828a]'
        )}
      >
        {on ? <Check size={12} strokeWidth={3.5} /> : <X size={12} strokeWidth={3.5} />}
      </span>
    </button>
  );
}

export function SettingRow({
  title,
  text,
  children,
  className
}: {
  title: ReactNode;
  text?: ReactNode;
  children?: ReactNode;
  className?: string;
}): React.JSX.Element {
  return (
    <div className={cn('flex items-center justify-between gap-4 py-3', className)}>
      <div className='min-w-0'>
        <div className='text-[16px] leading-5 font-medium text-(--d-strong)'>{title}</div>
        {text && <p className='mt-1 text-[14px] leading-[18px] text-(--d-subtle)'>{text}</p>}
      </div>
      {children}
    </div>
  );
}

const INPUT =
  'w-full min-w-0 rounded-lg border border-(--d-line-normal) bg-(--d-input) px-3 text-[16px] text-(--d-text) outline-none transition-colors placeholder:text-(--d-placeholder) hover:border-(--d-line-strong) focus:border-[#5865f2] disabled:opacity-50';
export function Field({
  label,
  required,
  error,
  hint,
  className,
  inputClassName,
  prefix,
  type = 'text',
  ...props
}: Omit<ComponentProps<'input'>, 'prefix'> & {
  label?: ReactNode;
  error?: ReactNode;
  hint?: ReactNode;
  inputClassName?: string;
  prefix?: ReactNode;
}): React.JSX.Element {
  const id = useId();
  const [shown, setShown] = useState(false);
  const secret = type === 'password';
  return (
    <div className={className}>
      {label && (
        <label htmlFor={id} className='mb-2 block text-[16px] leading-5 font-medium text-(--d-strong)'>
          {label}
          {required && <span className='ml-1 text-(--d-critical)'>*</span>}
        </label>
      )}
      <div className='relative'>
        {prefix && (
          <span className='pointer-events-none absolute inset-y-0 left-3 grid place-items-center text-(--d-muted)'>
            {prefix}
          </span>
        )}
        <input
          id={id}
          type={secret && shown ? 'text' : type}
          required={required}
          aria-invalid={!!error}
          aria-describedby={error || hint ? `${id}-note` : undefined}
          autoComplete='off'
          {...props}
          className={cn(
            INPUT,
            'h-11',
            prefix && 'pl-9',
            secret && 'pr-11',
            error && 'border-(--d-critical)!',
            inputClassName
          )}
        />
        {secret && (
          <button
            type='button'
            aria-label={shown ? 'Hide password' : 'Show password'}
            className='absolute inset-y-0 right-0 grid w-11 place-items-center text-(--d-subtle) hover:text-(--d-strong)'
            onClick={() => setShown(!shown)}
          >
            {shown ? <EyeOff size={20} /> : <Eye size={20} />}
          </button>
        )}
      </div>
      {(error || hint) && (
        <div id={`${id}-note`} className='mt-1.5 space-y-1 text-[14px] leading-[18px]'>
          {error && (
            <p role='alert' className='text-(--d-critical)'>
              {error}
            </p>
          )}
          {hint && <p className='text-(--d-muted)'>{hint}</p>}
        </div>
      )}
    </div>
  );
}
export function Area({
  label,
  className,
  ...props
}: ComponentProps<'textarea'> & { label?: ReactNode }): React.JSX.Element {
  const id = useId();
  return (
    <div>
      {label && (
        <label htmlFor={id} className='mb-2 block text-[16px] leading-5 font-medium text-(--d-strong)'>
          {label}
        </label>
      )}
      <textarea
        id={id}
        rows={3}
        {...props}
        className={cn(INPUT, 'block resize-none py-2.5 leading-[1.375rem]', className)}
      />
    </div>
  );
}

export function Select<T extends string | number>({
  value,
  options,
  onChange,
  label,
  className
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  label: string;
  className?: string;
}): React.JSX.Element {
  return (
    <div className={cn('relative', className)}>
      <select
        aria-label={label}
        value={value}
        onChange={(event) => {
          const chosen = options.find((option) => String(option.value) === event.target.value);
          if (chosen) onChange(chosen.value);
        }}
        className={cn(INPUT, 'h-11 cursor-pointer appearance-none pr-10 [&>option]:bg-(--d-high)')}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <ChevronDown
        size={18}
        className='pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-(--d-subtle)'
      />
    </div>
  );
}

/** Radio cards, as in "Server notification settings". */
export function Choices<T extends string>({
  value,
  options,
  onChange,
  label
}: {
  value: T;
  options: { value: T; label: ReactNode; text?: ReactNode }[];
  onChange: (value: T) => void;
  label: string;
}): React.JSX.Element {
  return (
    <div role='radiogroup' aria-label={label} className='space-y-2'>
      {options.map((option) => {
        const on = option.value === value;
        return (
          <button
            key={option.value}
            type='button'
            role='radio'
            aria-checked={on}
            onClick={() => onChange(option.value)}
            className={cn(
              'flex w-full items-center gap-3 rounded-lg border border-(--d-line-muted) px-3 py-2.5 text-left',
              on ? 'bg-(--d-selected)' : 'bg-(--d-hover) hover:bg-(--d-active)'
            )}
          >
            <span
              className={cn(
                'grid size-5 shrink-0 place-items-center rounded-full border-2',
                on ? 'border-[#5865f2] bg-[#5865f2]' : 'border-(--d-line-strong)'
              )}
            >
              {on && <span className='size-2 rounded-full bg-white' />}
            </span>
            <span className='min-w-0'>
              <span className='block text-[16px] leading-5 font-medium text-(--d-strong)'>
                {option.label}
              </span>
              {option.text && (
                <span className='mt-0.5 block text-[14px] leading-[18px] text-(--d-subtle)'>
                  {option.text}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export const Divider = ({ className }: { className?: string }): React.JSX.Element => (
  <div role='separator' className={cn('h-px shrink-0 bg-(--d-line)', className)} />
);

/** Thin scrollbar that only shows while the pointer is over the list. */
export const SCROLL =
  'overflow-y-auto overscroll-contain [scrollbar-color:transparent_transparent] [scrollbar-width:thin] hover:[scrollbar-color:var(--d-thumb)_transparent]';

export const Empty = ({
  title,
  text,
  icon,
  children
}: {
  title: ReactNode;
  text?: ReactNode;
  icon?: ReactNode;
  children?: ReactNode;
}): React.JSX.Element => (
  <div className='flex flex-col items-center px-6 py-12 text-center'>
    {icon && <div className='mb-4 text-(--d-faint)'>{icon}</div>}
    <h3 className='text-[16px] font-semibold text-(--d-strong)'>{title}</h3>
    {text && <p className='mt-2 max-w-[340px] text-[14px] leading-5 text-(--d-muted)'>{text}</p>}
    {children && <div className='mt-5'>{children}</div>}
  </div>
);
