/** Fingers on a terminal: scroll with momentum, pinch, tap, press and hold. All positions in client coordinates. */
export interface TouchActions {
  /** Pixels scrolled; positive shows later lines. Return false when there is nothing further that way. */
  scroll: (dy: number, x: number, y: number) => boolean;
  /** The momentum after the finger left only makes sense for scrollback, not for a program's own scrolling. */
  glides: () => boolean;
  tap: (x: number, y: number) => void;
  hold: (x: number, y: number) => void;
  /** One step up or down, each time the fingers have moved apart or together by a tenth. */
  pinch: (step: 1 | -1) => void;
  /** A finger that starts here and moves sideways belongs to somebody else (a drawer, the Back gesture). */
  sideways?: (x: number) => boolean;
}

const SLOP = 8;
const HOLD_MS = 400;

const spread = ({ touches: [a, b] }: TouchEvent): number =>
  Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);

export function attachTouch(element: HTMLElement, actions: TouchActions): () => void {
  let mode: 'idle' | 'pressed' | 'scroll' | 'pinch' | 'done' = 'idle';
  let start = { x: 0, y: 0 };
  let last = { y: 0, at: 0 };
  let speed = 0;
  let base = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let frame = 0;

  const stop = (): void => {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
  };
  const glide = (velocity: number, x: number, y: number): void => {
    let v = velocity;
    let at = performance.now();
    const step = (now: number): void => {
      const passed = Math.min(40, now - at);
      at = now;
      v *= Math.exp(-passed / 325);
      if (Math.abs(v) > 0.03 && actions.scroll(v * passed, x, y)) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  };

  const onStart = (event: TouchEvent): void => {
    stop();
    if (event.touches.length === 2) {
      mode = 'pinch';
      base = spread(event);
      return;
    }
    if (event.touches.length > 2) return void (mode = 'done');
    const [{ clientX: x, clientY: y }] = event.touches;
    mode = 'pressed';
    start = { x, y };
    last = { y, at: event.timeStamp };
    speed = 0;
    timer = setTimeout(() => {
      if (mode !== 'pressed') return;
      mode = 'done';
      navigator.vibrate?.(12);
      actions.hold(x, y);
    }, HOLD_MS);
  };
  const onMove = (event: TouchEvent): void => {
    if (event.cancelable) event.preventDefault();
    if (mode === 'pinch' && event.touches.length === 2) {
      const now = spread(event);
      if (now / base < 1.1 && now / base > 0.9) return;
      actions.pinch(now > base ? 1 : -1);
      base = now;
      return;
    }
    const [{ clientX: x, clientY: y }] = event.touches;
    if (mode === 'pressed') {
      const [dx, dy] = [Math.abs(x - start.x), Math.abs(y - start.y)];
      if (Math.hypot(dx, dy) < SLOP) return;
      clearTimeout(timer);
      mode = dx > dy && actions.sideways?.(start.x) ? 'done' : 'scroll';
    }
    if (mode !== 'scroll') return;
    const passed = Math.max(1, event.timeStamp - last.at);
    speed = speed * 0.6 + ((last.y - y) / passed) * 0.4;
    actions.scroll(last.y - y, x, y);
    last = { y, at: event.timeStamp };
  };
  const onEnd = (event: TouchEvent): void => {
    clearTimeout(timer);
    // No mouse events after a touch: xterm would take them for a click and start a selection.
    if (event.cancelable) event.preventDefault();
    if (event.touches.length) return void (mode = 'done');
    if (mode === 'pressed') actions.tap(start.x, start.y);
    if (mode === 'scroll' && event.timeStamp - last.at < 60 && Math.abs(speed) > 0.15 && actions.glides())
      glide(speed, start.x, start.y);
    mode = 'idle';
  };
  const onCancel = (): void => {
    stop();
    mode = 'idle';
  };

  element.addEventListener('touchstart', onStart, { passive: true });
  element.addEventListener('touchmove', onMove, { passive: false });
  element.addEventListener('touchend', onEnd, { passive: false });
  element.addEventListener('touchcancel', onCancel);
  return () => {
    stop();
    element.removeEventListener('touchstart', onStart);
    element.removeEventListener('touchmove', onMove);
    element.removeEventListener('touchend', onEnd);
    element.removeEventListener('touchcancel', onCancel);
  };
}
