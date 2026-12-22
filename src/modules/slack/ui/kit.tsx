import { createContext, useContext, useEffect, useState } from 'react';
import cn from 'clsx';
import { useNow } from '@/kernel/clock';
import { os } from '@/os/api';
import { Avatar } from '@/ui/avatar';
import { BrandLogo } from '@/ui/brand-logo';
import { getBrand } from '@/ui/brands';
import { Dialog } from '@/ui/dialog';
import { loadShortcodes } from '@/ui/emoji-data';
import { ContextMenu, Menu } from '@/ui/menu';
import { isActive } from '../engine/people';
import { useWs } from '../engine/state';
import { tryService } from '@/kernel/services';
import styles from './slack.module.css';
import type { ComponentProps, ReactNode } from 'react';
import type { Id } from '@/contracts/common';
import type { User } from '../engine/people';
import type { Channel, Message, Workspace } from '../engine/types';

export { styles };

export type Modal =
  | { kind: 'new-channel' }
  | { kind: 'new-message' }
  | { kind: 'add-people'; channelId: Id }
  | { kind: 'status' }
  | { kind: 'details'; channelId: Id; tab?: 'about' | 'members' | 'settings' }
  | { kind: 'delete'; message: Message }
  | { kind: 'remind'; message: Message }
  | { kind: 'later'; channelId: Id; text: string; done: () => void }
  | { kind: 'workspaces' }
  | { kind: 'preferences' }
  | { kind: 'picture'; message: Message; index: number }
  | { kind: 'reactions'; message: Message }
  | { kind: 'confirm'; title: string; text: string; action: string; danger?: boolean; run: () => void };

export interface Shell {
  ws: Workspace;
  path: string;
  narrow: boolean;
  go: (path: string, options?: { replace?: boolean }) => void;
  /** Below `/client/<key>`. */
  to: (rest: string) => void;
  back: () => void;
  open: (modal: Modal | null) => void;
}
export const ShellContext = createContext<Shell | null>(null);
export function useShell(): Shell {
  const shell = useContext(ShellContext);
  if (!shell) throw new Error('outside of a workspace');
  // Fresh on every change of the workspace, also in dialogs.
  return { ...shell, ws: useWs(shell.ws.id) ?? shell.ws };
}

/** The look has to be put on panels too: they are drawn above the app and not inside it. */
export function useSkin(): string {
  const dark = os.use((s) => ({ on: s.theme === 'dark' })).on;
  return cn(styles.skin, dark && styles.dark);
}

export function Button({
  tone = 'plain',
  className,
  ...props
}: ComponentProps<'button'> & { tone?: 'plain' | 'green' | 'red' }): React.JSX.Element {
  return (
    <button
      type='button'
      {...props}
      className={cn(
        'inline-flex min-h-9 shrink-0 items-center justify-center gap-2 rounded-lg px-3.5 text-[15px] font-bold disabled:opacity-40',
        tone === 'plain' &&
          'border border-[var(--s-line)] bg-[var(--s-bg)] text-[var(--s-text)] hover:bg-[var(--s-hover)]',
        tone === 'green' && 'bg-[var(--s-green)] text-white hover:brightness-110',
        tone === 'red' && 'bg-[var(--s-red)] text-white hover:brightness-110',
        className
      )}
    />
  );
}
export function IconButton({
  label,
  className,
  ...props
}: ComponentProps<'button'> & { label: string }): React.JSX.Element {
  return (
    <button
      type='button'
      aria-label={label}
      title={label}
      {...props}
      className={cn(
        'grid size-9 shrink-0 place-items-center rounded-lg text-[var(--s-dim)] hover:bg-current/8 disabled:opacity-35',
        className
      )}
    />
  );
}

export const FIELD =
  'w-full rounded-lg border border-[var(--s-line)] bg-[var(--s-bg)] px-3 py-2.5 text-[16px] text-[var(--s-text)] outline-none placeholder:text-[var(--s-dim)] focus:border-[var(--s-link)] focus:shadow-[0_0_0_3px_rgb(29_155_209/0.28)]';

export function Sheet({
  title,
  children,
  footer,
  onClose,
  wide,
  label
}: {
  title: ReactNode;
  label: string;
  children: ReactNode;
  footer?: ReactNode;
  onClose: () => void;
  wide?: boolean;
}): React.JSX.Element {
  const skin = useSkin();
  return (
    <Dialog
      open
      onClose={onClose}
      label={label}
      className={cn(
        skin,
        'flex flex-col rounded-xl bg-[var(--s-bg)] shadow-2xl',
        wide ? 'w-[36rem]' : 'w-[30rem]'
      )}
      backdropClassName='bg-black/50'
    >
      <header className='flex items-start gap-3 px-5 pt-5 pb-3'>
        <h2 className='min-w-0 flex-1 text-[20px] leading-7 font-black break-words'>{title}</h2>
        <IconButton label='Close' onClick={onClose} className='-mt-1 -mr-2 text-[22px]'>
          ×
        </IconButton>
      </header>
      <div className={cn('min-h-0 flex-1 overflow-y-auto px-5 pb-5', styles.scroll)}>{children}</div>
      {footer && <footer className='flex shrink-0 justify-end gap-3 px-5 pb-5'>{footer}</footer>}
    </Dialog>
  );
}

const PANEL =
  'min-w-52 max-w-[19rem] rounded-xl border border-[var(--s-line)] bg-[var(--s-raised)] py-2 text-[15px] shadow-[0_6px_28px_rgb(0_0_0/0.28)]';
const ITEM =
  'px-5 py-2 focus:bg-[var(--s-link)] focus:text-white data-[danger=true]:text-[var(--s-red)] data-[danger=true]:focus:bg-[var(--s-red)] data-[danger=true]:focus:text-white';
export function Drop(props: ComponentProps<typeof Menu>): React.JSX.Element {
  const skin = useSkin();
  return (
    <Menu
      {...props}
      className={cn(skin, PANEL)}
      itemClassName={ITEM}
      dividerClassName='my-2 h-px bg-[var(--s-line)]'
    />
  );
}
export function PointMenu(props: ComponentProps<typeof ContextMenu>): React.JSX.Element {
  const skin = useSkin();
  return (
    <ContextMenu
      {...props}
      className={cn(skin, PANEL)}
      itemClassName={ITEM}
      dividerClassName='my-2 h-px bg-[var(--s-line)]'
    />
  );
}

/* -------------------------------------------------------- people ------------------------------------------------- */

export function Face({
  user,
  size = 36,
  className
}: {
  user: User;
  size?: number;
  className?: string;
}): React.JSX.Element {
  const radius = Math.max(4, Math.round(size * 0.2));
  if (user.isTool) {
    const known = user.brand && getBrand(user.brand);
    return known ? (
      <span
        className={cn('shrink-0 overflow-hidden border border-black/10', className)}
        style={{ width: size, height: size, borderRadius: radius }}
      >
        <BrandLogo brand={user.brand!} size={size} variant='tile' className='rounded-none!' />
      </span>
    ) : (
      <span
        aria-hidden
        className={cn('grid shrink-0 place-items-center bg-[#3f4650] font-black text-white', className)}
        style={{ width: size, height: size, borderRadius: radius, fontSize: size * 0.44 }}
      >
        {user.name[0]?.toUpperCase()}
      </span>
    );
  }
  return (
    <span
      className={cn('shrink-0 overflow-hidden', !user.active && 'opacity-45 grayscale', className)}
      style={{ width: size, height: size, borderRadius: radius }}
    >
      <Avatar src={user.avatarUrl} name={user.name} size={size} className='rounded-none!' />
    </span>
  );
}

export function Dot({
  on,
  size = 10,
  className
}: {
  on: boolean;
  size?: number;
  className?: string;
}): React.JSX.Element {
  return (
    <span
      role='img'
      aria-label={on ? 'Active' : 'Away'}
      className={cn(
        'inline-block shrink-0 rounded-full',
        on ? 'bg-[#2bac76]' : 'border-2 border-[#8f8f92] bg-transparent',
        className
      )}
      style={{ width: size, height: size }}
    />
  );
}
/** Face with the dot of presence at its corner. */
export function FaceDot({
  ws,
  user,
  size = 36,
  ring = 'var(--s-bg)'
}: {
  ws: Workspace;
  user: User;
  size?: number;
  ring?: string;
}): React.JSX.Element {
  const now = useNow(30_000);
  return (
    <span className='relative shrink-0' style={{ width: size, height: size }}>
      <Face user={user} size={size} />
      {!user.isTool && user.active && (
        <span
          className='absolute -right-1 -bottom-1 grid place-items-center rounded-full'
          style={{ background: ring, padding: 2 }}
        >
          <Dot on={isActive(ws, user.id, now)} size={Math.max(8, size * 0.26)} />
        </span>
      )}
    </span>
  );
}

/** The company's mark, or its first letters. */
export function WsIcon({ ws, size = 36 }: { ws: Workspace; size?: number }): React.JSX.Element {
  const inside = tryService('hq')?.inside(ws.id);
  return (
    <span
      className='shrink-0 overflow-hidden bg-white'
      style={{ width: size, height: size, borderRadius: size * 0.22 }}
    >
      <Avatar src={inside?.logoUrl} name={ws.name} size={size} className='rounded-none!' />
    </span>
  );
}

let codes: Map<string, string> | undefined;
export function useShortcodes(): Map<string, string> | undefined {
  const [, seen] = useState(0);
  useEffect(() => {
    if (!codes)
      void loadShortcodes()
        .then((map) => {
          codes = map;
          seen((n) => n + 1);
        })
        .catch(() => undefined);
  }, []);
  return codes;
}

export function Typing({ names }: { names: string[] }): React.JSX.Element | null {
  if (!names.length) return null;
  const text =
    names.length > 3
      ? 'Several people are typing'
      : `${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ` : ''}${names.at(-1)} ${names.length > 1 ? 'are' : 'is'} typing`;
  return (
    <span className='flex items-center gap-1 text-[12px] text-[var(--s-dim)]' role='status'>
      <span className='truncate'>{text}</span>
      <span className={styles.dots} aria-hidden>
        <span>.</span>
        <span>.</span>
        <span>.</span>
      </span>
    </span>
  );
}

export const isDirect = (channel: Channel): boolean => channel.kind !== 'channel';
