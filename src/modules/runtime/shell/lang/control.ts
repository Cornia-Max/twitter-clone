/** Ways out of a running script other than reaching its end. */
export class ExitShell extends Error {
  constructor(readonly status: number) {
    super('exit');
  }
}
export class LoopControl extends Error {
  constructor(
    readonly kind: 'break' | 'continue',
    public levels: number,
    /** What the loop that is left ends with. */
    readonly status = 0
  ) {
    super(kind);
  }
}
export class ReturnFrom extends Error {
  constructor(readonly status: number) {
    super('return');
  }
}
/** The rest of the line is given up, as bash does after an error in an expansion; a script goes on with the next one. */
export class Discard extends Error {
  constructor(readonly status = 1) {
    super('discard');
  }
}

const channel = typeof MessageChannel === 'undefined' ? null : new MessageChannel();
const queue: (() => void)[] = [];
if (channel) {
  channel.port1.onmessage = () => queue.shift()?.();
  // Only Node knows this: an idle channel must not keep a test run alive.
  (channel.port1 as unknown as { unref?: () => void }).unref?.();
  (channel.port2 as unknown as { unref?: () => void }).unref?.();
}
/** Timers get their turn at least this often. */
const TIMERS_MS = 100;
let timersRan = 0;
/**
 * Lets the page draw and hear a tap, then goes on. Mostly not a timer: browsers hold those back by 4 ms each and to one a
 * second in a page nobody looks at. Messages alone can keep timers waiting for seconds, so while somebody looks a timer
 * takes its turn now and then.
 */
export const pause = (): Promise<void> =>
  new Promise((resolve) => {
    const now = performance.now();
    const seen = typeof document === 'undefined' || document.visibilityState !== 'hidden';
    if (!channel || (seen && now - timersRan > TIMERS_MS)) {
      timersRan = now;
      return void setTimeout(resolve, 0);
    }
    queue.push(resolve);
    channel.port2.postMessage(0);
  });
