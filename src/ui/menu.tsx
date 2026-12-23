import { isValidElement, useCallback, useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { Popover } from './popover';
import type { KeyboardEvent, ReactNode } from 'react';
import type { Align, Side } from './place';

export interface MenuItem {
  label: ReactNode;
  icon?: ReactNode;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
  /** Right-aligned hint such as a keyboard shortcut. */
  hint?: ReactNode;
  /** Renders a check mark column (single or multiple choice). */
  checked?: boolean;
  /** Second, quieter line. */
  description?: ReactNode;
}
/** `'divider'` draws a line; falsy entries are skipped, so `cond && item` works. */
export type MenuEntry = MenuItem | 'divider' | null | undefined | false;

interface MenuListProps {
  items?: MenuEntry[];
  children?: ReactNode | ((close: () => void) => ReactNode);
  /** The panel, replacing the neutral default look. */
  className?: string;
  /** Every item; use `data-[danger=true]:` and `focus:` variants to restyle states. */
  itemClassName?: string;
  dividerClassName?: string;
  label?: string;
}

interface MenuProps extends MenuListProps {
  /** Your button (or any element; it is made focusable when it is not). */
  trigger: ReactNode | ((state: { open: boolean }) => ReactNode);
  align?: Align;
  side?: Side;
  gap?: number;
  matchWidth?: boolean;
  /** Slides up from the bottom edge, as on a phone. */
  sheet?: boolean;
  backdropClassName?: string;
  onOpenChange?: (open: boolean) => void;
}

const PANEL =
  'min-w-44 rounded-lg border border-black/10 bg-white py-1 text-sm text-neutral-900 shadow-[0_8px_28px_rgb(0_0_0/0.22)] dark:border-white/10 dark:bg-neutral-800 dark:text-neutral-100';
const ITEM =
  'px-3 py-2 focus:bg-black/6 data-[danger=true]:text-red-600 dark:focus:bg-white/10 dark:data-[danger=true]:text-red-400';

function moveFocus(event: KeyboardEvent<HTMLElement>): void {
  const items = [
    ...event.currentTarget.querySelectorAll<HTMLElement>('[role^=menuitem]:not([aria-disabled=true])')
  ];
  if (!items.length) return;
  const at = items.indexOf(document.activeElement as HTMLElement);
  const typed = event.key.length === 1 && !event.ctrlKey && !event.metaKey && /\S/.test(event.key);
  let next: HTMLElement | undefined;
  if (event.key === 'ArrowDown') next = items[(at + 1) % items.length];
  else if (event.key === 'ArrowUp') next = items[(at <= 0 ? items.length : at) - 1];
  else if (event.key === 'Home') next = items[0];
  else if (event.key === 'End') next = items.at(-1);
  else if (typed)
    next = [...items.slice(at + 1), ...items.slice(0, at + 1)].find((item) =>
      item.textContent?.trim().toLowerCase().startsWith(event.key.toLowerCase())
    );
  if (!next) return;
  event.preventDefault();
  next.focus();
}

export function MenuItems({
  items,
  close,
  itemClassName = ITEM,
  dividerClassName = 'my-1 h-px bg-black/10 dark:bg-white/10'
}: {
  items: MenuEntry[];
  close: () => void;
  itemClassName?: string;
  dividerClassName?: string;
}): React.JSX.Element {
  const shown = items.filter((item) => !!item);
  const checkable = shown.some((item) => item !== 'divider' && item.checked !== undefined);
  return (
    <>
      {shown.map((item, i) =>
        item === 'divider' ? (
          <div key={i} role='separator' className={dividerClassName} />
        ) : (
          <button
            key={i}
            type='button'
            role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
            aria-checked={item.checked}
            aria-disabled={item.disabled}
            data-danger={item.danger}
            tabIndex={-1}
            className={cn(
              'flex w-full items-center gap-3 text-left outline-none',
              item.disabled && 'cursor-default! opacity-40',
              itemClassName
            )}
            onPointerMove={(event) => !item.disabled && event.currentTarget.focus({ preventScroll: true })}
            onClick={() => {
              if (item.disabled) return;
              close();
              item.onSelect();
            }}
          >
            {checkable && (
              <span className='w-4 shrink-0' aria-hidden>
                {item.checked && (
                  <svg
                    viewBox='0 0 16 16'
                    width={16}
                    height={16}
                    fill='none'
                    stroke='currentColor'
                    strokeWidth={2}
                  >
                    <path d='M3 8.5l3.2 3.2L13 5' strokeLinecap='round' strokeLinejoin='round' />
                  </svg>
                )}
              </span>
            )}
            {item.icon && <span className='grid shrink-0 place-items-center'>{item.icon}</span>}
            <span className='min-w-0 flex-1'>
              {item.label}
              {item.description && <span className='block text-[0.86em] opacity-65'>{item.description}</span>}
            </span>
            {item.hint && <span className='ml-4 shrink-0 text-[0.86em] opacity-55'>{item.hint}</span>}
          </button>
        )
      )}
    </>
  );
}

/** A menu at a point, for right-click and long press: `at` from `useLongPress`, null when closed. */
export function ContextMenu({
  at,
  onClose,
  items,
  children,
  className,
  itemClassName,
  dividerClassName,
  label = 'Menu',
  backdropClassName
}: MenuListProps & {
  at: { x: number; y: number } | null;
  onClose: () => void;
  backdropClassName?: string;
}): React.JSX.Element {
  return (
    <Popover
      open={!!at}
      anchor={at}
      onClose={onClose}
      role='menu'
      label={label}
      className={className ?? PANEL}
      backdropClassName={backdropClassName}
      onKeyDown={moveFocus}
    >
      {items && (
        <MenuItems
          items={items}
          close={onClose}
          itemClassName={itemClassName}
          dividerClassName={dividerClassName}
        />
      )}
      {typeof children === 'function' ? children(onClose) : children}
    </Popover>
  );
}

/** Popover menu anchored to its trigger. Arrow keys, type-ahead, Esc; stays inside the app window. */
export function Menu({
  trigger,
  items,
  children,
  align = 'end',
  side = 'bottom',
  gap = 4,
  matchWidth,
  sheet,
  backdropClassName,
  className,
  itemClassName,
  dividerClassName,
  label,
  onOpenChange
}: MenuProps): React.JSX.Element {
  const holder = useRef<HTMLSpanElement>(null);
  const [anchor, setAnchor] = useState<Element | null>(null);
  const viaKeyboard = useRef(false);
  const open = anchor !== null;

  const toggle = useCallback(
    (to: boolean) => {
      setAnchor(to ? (holder.current?.firstElementChild ?? holder.current) : null);
      onOpenChange?.(to);
    },
    [onOpenChange]
  );
  const close = useCallback(() => toggle(false), [toggle]);

  useEffect(() => {
    const element = holder.current?.firstElementChild;
    if (!element) return;
    element.setAttribute('aria-haspopup', 'menu');
    element.setAttribute('aria-expanded', String(open));
    if (!element.matches('button, a[href], input, [tabindex]') && !element.querySelector('button, a[href]')) {
      element.setAttribute('tabindex', '0');
      element.setAttribute('role', 'button');
    }
  });
  useEffect(() => {
    if (!open || !viaKeyboard.current) return;
    viaKeyboard.current = false;
    // The panel mounts through a portal in the same commit; its items exist by the next frame.
    const frame = requestAnimationFrame(() =>
      document
        .querySelector<HTMLElement>('[data-menu-open] [role^=menuitem]:not([aria-disabled=true])')
        ?.focus()
    );
    return () => cancelAnimationFrame(frame);
  }, [open]);

  const content = typeof trigger === 'function' ? trigger({ open }) : trigger;
  return (
    <>
      <span
        ref={holder}
        className='contents'
        onClick={(event) => {
          event.stopPropagation();
          event.preventDefault();
          if ((event.target as Element).closest?.(':disabled, [aria-disabled=true]')) return;
          viaKeyboard.current = event.detail === 0;
          toggle(!open);
        }}
        onKeyDown={(event) => {
          const element = event.target as HTMLElement;
          const activates =
            event.key === 'ArrowDown' ||
            ((event.key === 'Enter' || event.key === ' ') && !element.matches('button, a[href], input'));
          if (!activates || open) return;
          event.preventDefault();
          event.stopPropagation();
          viaKeyboard.current = true;
          toggle(true);
        }}
      >
        {isValidElement(content) ? content : <button type='button'>{content}</button>}
      </span>
      <Popover
        open={open}
        anchor={anchor}
        onClose={close}
        side={side}
        align={align}
        gap={gap}
        matchWidth={matchWidth}
        sheet={sheet}
        backdropClassName={backdropClassName}
        role='menu'
        label={label}
        className={className ?? PANEL}
        onKeyDown={moveFocus}
      >
        <div data-menu-open className='contents'>
          {items && (
            <MenuItems
              items={items}
              close={close}
              itemClassName={itemClassName}
              dividerClassName={dividerClassName}
            />
          )}
          {typeof children === 'function' ? children(close) : children}
        </div>
      </Popover>
    </>
  );
}
