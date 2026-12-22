import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { ANDROID_MONO } from '@/ui/terminal';
import { isSticky } from './sticky';
import type { ExtraKey } from '../engine/extra-keys';
import type { Sticky } from './sticky';

export const ROW_HEIGHT = 37.5;
const HOLD_MS = 400;
const REPEAT_MS = 80;
const REPEATS = /^(?:UP|DOWN|LEFT|RIGHT|BKSP|DEL|PGUP|PGDN)$/;

function KeyButton({
  config,
  sticky,
  popupAbove,
  onKey
}: {
  config: ExtraKey;
  sticky: Sticky;
  popupAbove: string;
  onKey: (key: ExtraKey) => void;
}): React.JSX.Element {
  const [pressed, setPressed] = useState(false);
  const [popup, setPopup] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const held = useRef(false);
  useEffect(() => () => clearTimeout(timer.current), []);

  const special = !config.macro && isSticky(config.key) ? config.key : null;
  const release = (): void => {
    clearTimeout(timer.current);
    setPressed(false);
    setPopup(false);
  };
  const press = (key: ExtraKey): void => {
    if (!key.macro && isSticky(key.key)) sticky.tap(key.key);
    else onKey(key);
  };
  return (
    <button
      type='button'
      aria-label={config.key}
      aria-pressed={special ? sticky.state[special] !== 'off' : undefined}
      tabIndex={-1}
      className={cn(
        'relative h-full min-w-0 flex-1 overflow-visible px-0 text-[14px] whitespace-nowrap select-none',
        pressed ? 'bg-[#9e9e9e]' : 'bg-transparent',
        special && sticky.state[special] !== 'off' ? 'text-[#ff0000]' : 'text-white'
      )}
      onPointerDown={(event) => {
        if (event.button) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        navigator.vibrate?.(5);
        held.current = false;
        setPressed(true);
        const again = (): void => {
          held.current = true;
          if (special) return sticky.lock(special);
          onKey(config);
          timer.current = setTimeout(again, REPEAT_MS);
        };
        if (special || (!config.macro && REPEATS.test(config.key)))
          timer.current = setTimeout(again, HOLD_MS);
      }}
      onPointerMove={(event) => {
        if (!pressed || !config.popup) return;
        const up = event.clientY < event.currentTarget.getBoundingClientRect().top;
        if (up) clearTimeout(timer.current);
        setPopup(up);
      }}
      onPointerUp={() => {
        if (!pressed) return;
        release();
        if (popup && config.popup) press(config.popup);
        else if (!held.current) press(config);
      }}
      onPointerCancel={release}
      // Screen readers and scripts click without a pointer.
      onClick={(event) => event.detail === 0 && press(config)}
    >
      {config.display}
      {popup && config.popup && (
        <span
          className='pointer-events-none absolute inset-x-0 z-30 grid place-items-center bg-[#9e9e9e] text-white'
          style={{ bottom: popupAbove, height: '100%' }}
        >
          {config.popup.display}
        </span>
      )}
    </button>
  );
}

/** The two rows above the keyboard and, one swipe further, a text field for keyboards with suggestions. */
export function ExtraKeysBar({
  rows,
  heightScale,
  sticky,
  onKey,
  onText,
  onPage
}: {
  rows: ExtraKey[][];
  heightScale: number;
  sticky: Sticky;
  onKey: (key: ExtraKey) => void;
  /** The text field's Enter, with what was typed. */
  onText: (text: string) => void;
  /** The page in view changed: the keys, or the text field, which wants the keyboard. */
  onPage: (page: 'keys' | 'text') => void;
}): React.JSX.Element {
  const track = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [page, setPage] = useState(0);
  const [text, setText] = useState('');
  const drag = useRef<{ x: number; width: number; moving: boolean; at: number } | null>(null);

  useEffect(() => {
    if (page) field.current?.focus({ preventScroll: true });
  }, [page]);

  const settle = (to: number): void => {
    if (track.current) {
      track.current.style.transition = 'transform 200ms cubic-bezier(0.2, 0, 0, 1)';
      track.current.style.transform = `translateX(${to * -100}%)`;
    }
    if (to === page) return;
    setPage(to);
    if (!to) field.current?.blur();
    onPage(to ? 'text' : 'keys');
  };
  return (
    <div
      role='toolbar'
      aria-label='Extra keys'
      className='relative shrink-0 bg-black'
      style={{
        fontFamily: `'Roboto Flex Variable', Roboto, system-ui, ${ANDROID_MONO}`,
        height: Math.round(rows.length * ROW_HEIGHT * heightScale) || ROW_HEIGHT
      }}
      // Keeps the terminal focused, so the on-screen keyboard stays while keys are pressed.
      onMouseDown={(event) => event.target !== field.current && event.preventDefault()}
      onPointerDownCapture={(event) => {
        if (event.button) return;
        drag.current = {
          x: event.clientX,
          width: event.currentTarget.getBoundingClientRect().width,
          moving: false,
          at: event.timeStamp
        };
      }}
      onPointerMoveCapture={(event) => {
        if (!event.buttons) drag.current = null;
        const start = drag.current;
        if (!start || !track.current) return;
        const dx = event.clientX - start.x;
        if (!start.moving) {
          if (Math.abs(dx) < start.width * 0.06) return;
          start.moving = true;
          // The keys below let go: this is a swipe.
          event.target.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true }));
          track.current.style.transition = 'none';
          drag.current = start;
        }
        event.stopPropagation();
        const shift = Math.max(-1, Math.min(0, -page + dx / start.width));
        track.current.style.transform = `translateX(${shift * 100}%)`;
      }}
      onPointerUpCapture={(event) => {
        const start = drag.current;
        drag.current = null;
        if (!start?.moving) return;
        event.stopPropagation();
        const dx = event.clientX - start.x;
        const flick = event.timeStamp - start.at < 300;
        const far = Math.abs(dx) > start.width * (flick ? 0.1 : 0.5);
        settle(far ? (dx < 0 ? 1 : 0) : page);
      }}
    >
      <div className='h-full overflow-x-clip overflow-y-visible'>
        <div ref={track} className='flex h-full touch-none'>
          <div className='flex h-full w-full shrink-0 flex-col' inert={page !== 0}>
            {rows.map((row, r) => (
              <div key={r} className='flex min-h-0 flex-1'>
                {row.map((key, k) => (
                  <KeyButton key={k} config={key} sticky={sticky} popupAbove='100%' onKey={onKey} />
                ))}
              </div>
            ))}
          </div>
          <div className='h-full w-full shrink-0' inert={page !== 1}>
            <input
              ref={field}
              aria-label='Text input'
              value={text}
              enterKeyHint='send'
              className='h-full w-full touch-none border-b-2 border-[#bdbdbd] bg-black px-1 text-[18px] text-white caret-white outline-none'
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
                event.preventDefault();
                onText(text);
                setText('');
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
