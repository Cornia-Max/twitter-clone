import { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import cn from 'clsx';
import { useLongPress } from '@/ui/gestures';
import { service } from '../engine/state';
import { switchTo, terminalOf } from '../engine/sessions';
import { GearIcon } from './icons';
import { useTerminals } from './use-terminals';
import type { Ref } from 'react';
import type { OpenSession } from '../engine/state';

export interface DrawerHandle {
  open: () => void;
  close: () => void;
  isOpen: () => boolean;
  /** Follows a finger: how far the drawer is out, 0 to 1. */
  drag: (out: number) => void;
}

const WIDTH = 240;

function SessionRow({
  session,
  index,
  current,
  dark,
  onOpen,
  onRename
}: {
  session: OpenSession;
  index: number;
  current: boolean;
  dark: boolean;
  onOpen: () => void;
  onRename: () => void;
}): React.JSX.Element {
  const press = useLongPress(onRename);
  const title = terminalOf(session.id)?.windowTitle ?? '';
  return (
    <button
      type='button'
      role='option'
      aria-selected={current}
      className={cn(
        'block min-h-16 w-full touch-pan-y p-1.5 text-left text-[14px] leading-[19px] outline-none select-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#9e9e9e]',
        current
          ? dark
            ? 'bg-[#212325]'
            : 'bg-[#e0e0e0]'
          : dark
            ? 'active:bg-[#424242]'
            : 'active:bg-[#bdbdbd]',
        session.ended?.failed ? 'text-[#ff0000]' : dark ? 'text-white' : 'text-black',
        session.ended && 'line-through'
      )}
      {...press}
      onClick={onOpen}
    >
      <b className='font-bold'>
        [{index + 1}] {session.name}
      </b>
      {title && (
        <>
          {session.name && <br />}
          <i className='break-all'>{title}</i>
        </>
      )}
    </button>
  );
}

/** The sessions, sliding in from the left edge over the terminal. */
export function Drawer({
  dark,
  onSettings,
  onKeyboard,
  onToolbar,
  onNew,
  onNewNamed,
  onRename,
  onOpenChange,
  ref
}: {
  dark: boolean;
  onSettings: () => void;
  onKeyboard: () => void;
  onToolbar: () => void;
  onNew: () => void;
  onNewNamed: () => void;
  onRename: (session: OpenSession) => void;
  onOpenChange: (open: boolean) => void;
  ref: Ref<DrawerHandle>;
}): React.JSX.Element {
  const panel = useRef<HTMLDivElement>(null);
  const scrim = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const now = useRef(false);
  const { sessions, current } = service.use();
  useTerminals();

  const place = useCallback((out: number, animate: boolean) => {
    const time = animate ? '220ms cubic-bezier(0.2, 0, 0, 1)' : '0ms';
    if (panel.current) {
      // Visible at once when it opens, so that it can take the focus.
      panel.current.style.transition = `transform ${time}${out ? '' : `, visibility ${time}`}`;
      panel.current.style.transform = `translateX(${(out - 1) * WIDTH}px)`;
      panel.current.style.visibility = out ? 'visible' : 'hidden';
    }
    if (scrim.current) {
      scrim.current.style.transition = `opacity ${time}`;
      scrim.current.style.opacity = String(out);
    }
  }, []);
  const set = useCallback(
    (next: boolean) => {
      place(next ? 1 : 0, true);
      if (now.current === next) return;
      now.current = next;
      setOpen(next);
      onOpenChange(next);
    },
    [place, onOpenChange]
  );
  useImperativeHandle(
    ref,
    () => ({
      open: () => set(true),
      close: () => set(false),
      isOpen: () => now.current,
      drag: (out) => place(out, false)
    }),
    [set, place]
  );
  useEffect(() => {
    if (open)
      panel.current?.querySelector<HTMLElement>('[aria-selected=true]')?.focus({ preventScroll: true });
  }, [open]);

  const keyboardPress = useLongPress(onToolbar);
  const newPress = useLongPress(() => {
    set(false);
    onNewNamed();
  });
  const drag = useRef<{ x: number; at: number; moved: number } | null>(null);
  const barButton = cn(
    'h-12 flex-1 touch-manipulation text-[14px] font-medium tracking-[0.02em] uppercase select-none',
    dark ? 'text-white hover:bg-white/8 active:bg-white/16' : 'text-black hover:bg-black/6 active:bg-black/12'
  );
  return (
    <div
      className={cn('absolute inset-0 z-20 touch-none overflow-hidden', !open && 'pointer-events-none')}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          set(false);
        }
      }}
      onPointerDown={(event) => (drag.current = { x: event.clientX, at: event.timeStamp, moved: 0 })}
      onPointerMove={(event) => {
        // Released somewhere else, for example over a dialog that a long press opened.
        if (!event.buttons) drag.current = null;
        if (!open || !drag.current || !panel.current) return;
        const scale = panel.current.getBoundingClientRect().width / WIDTH || 1;
        const dx = (event.clientX - drag.current.x) / scale;
        drag.current.moved = dx;
        if (dx < -10) place(Math.max(0, 1 + dx / WIDTH), false);
      }}
      onPointerUp={(event) => {
        const start = drag.current;
        drag.current = null;
        if (!start || start.moved > -10) return;
        set(start.moved > -WIDTH / 2 && !(event.timeStamp - start.at < 250 && start.moved < -30));
      }}
      onPointerCancel={() => {
        if (drag.current && drag.current.moved < -10) set(true);
        drag.current = null;
      }}
    >
      <div
        ref={scrim}
        aria-hidden
        className='absolute inset-0 bg-black/60'
        style={{ opacity: 0 }}
        onClick={() => set(false)}
      />
      <div
        ref={panel}
        role='dialog'
        aria-label='Sessions'
        data-drawer
        inert={!open}
        className={cn(
          'absolute inset-y-0 left-0 flex touch-pan-y flex-col font-roboto shadow-[0_0_16px_rgb(0_0_0/0.5)]',
          dark ? 'bg-black' : 'bg-white'
        )}
        style={{ width: WIDTH, transform: `translateX(-${WIDTH}px)`, visibility: 'hidden' }}
      >
        <button
          type='button'
          aria-label='Open settings'
          className={cn('grid h-10 w-10 place-items-center', dark ? 'text-white' : 'text-black')}
          onClick={() => {
            set(false);
            onSettings();
          }}
        >
          <GearIcon />
        </button>
        <div role='listbox' aria-label='Sessions' className='min-h-0 flex-1 touch-pan-y overflow-y-auto'>
          {sessions.map((session, index) => (
            <SessionRow
              key={session.id}
              session={session}
              index={index}
              current={session.id === current}
              dark={dark}
              onOpen={() => {
                switchTo(session.id);
                set(false);
              }}
              onRename={() => onRename(session)}
            />
          ))}
        </div>
        <div className='flex shrink-0'>
          <button
            type='button'
            className={barButton}
            {...keyboardPress}
            onClick={() => {
              set(false);
              onKeyboard();
            }}
          >
            Keyboard
          </button>
          <button
            type='button'
            className={barButton}
            {...newPress}
            onClick={() => {
              set(false);
              onNew();
            }}
          >
            New session
          </button>
        </div>
      </div>
    </div>
  );
}
