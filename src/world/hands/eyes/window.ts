import { get } from 'idb-keyval';
import { clock } from '@/kernel/clock';
import { DISKS_KEY, stateStore } from '@/kernel/db';
import { slices } from '@/kernel/slice';
import { vfs } from '@/kernel/vfs';
import { mirrorCache } from '@/mirror/store';
import { tryService } from '@/kernel/services';
import { inventedOwner, placeOf } from '@/world/sites';
import { paint, SHARP } from './paint';
import type { SimAccount } from '@/contracts/identity';
import type { Box, Reading } from './agent';
import type { Errand, Given, Guest, Shown } from './guest';

/* A window of somebody else, out of the player's sight. In it runs the whole app once more (guest.tsx), so a page in it
   is drawn by the very same code, only for other eyes: nothing the player is signed in to exists there. It stays open for
   a moment, because whoever looks at one page often looks at another. */

declare global {
  interface Window {
    /** Set by the page around it, read by the hidden window. */
    __eyesGiven?: () => Promise<Given>;
    /** Set in the hidden window once it is there. */
    __eyesGuest?: Guest;
  }
}

export interface View {
  url: string;
  /** Size of the window in points. */
  width: number;
  height: number;
  phone: boolean;
  dark: boolean;
  battery: number;
  accounts: SimAccount[];
  place: string;
}

const KEEP_MS = 45_000;
const OPEN_MS = 30_000;

const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/* ------------------------------------------------- not in the way ------------------------------------------------- */

let movedAt = 0;
let touching = false;
let watching = false;
function watchPlayer(): void {
  if (watching) return;
  watching = true;
  const move = (): void => void (movedAt = performance.now());
  const on = (names: string[], act: () => void): void => {
    for (const name of names) addEventListener(name, act, { passive: true, capture: true });
  };
  on(['scroll', 'wheel', 'keydown', 'pointermove', 'touchmove'], move);
  on(['pointerdown', 'touchstart'], () => {
    touching = true;
    move();
  });
  on(['pointerup', 'pointercancel', 'touchend', 'touchcancel'], () => {
    touching = false;
    move();
  });
}
/** Until the player holds still for a moment. Whoever never does still gets out of the way of the others in the end. */
async function calmMoment(signal?: AbortSignal): Promise<void> {
  watchPlayer();
  const until = performance.now() + 8000;
  while ((touching || performance.now() - movedAt < 350) && performance.now() < until) {
    signal?.throwIfAborted();
    await sleep(80);
  }
}

/* ----------------------------------------------------- the window ------------------------------------------------- */

let frame: HTMLIFrameElement | undefined;
let opening: Promise<Guest> | undefined;
let closing: ReturnType<typeof setTimeout> | undefined;

async function given(): Promise<Given> {
  await vfs.flush();
  return {
    state: slices.exportAll(),
    mirror: mirrorCache.get(),
    time: clock.history(),
    disks: (await get<string>(DISKS_KEY, stateStore)) ?? ''
  };
}

export function shut(): void {
  clearTimeout(closing);
  frame?.parentElement?.remove();
  frame = undefined;
  opening = undefined;
}

function open(): Promise<Guest> {
  clearTimeout(closing);
  if (opening && frame?.isConnected) return opening;
  shut();
  window.__eyesGiven = given;
  const box = document.createElement('div');
  box.setAttribute('aria-hidden', 'true');
  box.inert = true;
  // Within the window of the browser, because pages find out what is in view; but nothing of it is drawn or touched.
  box.style.cssText =
    'position:fixed;left:0;top:0;width:0;height:0;overflow:visible;opacity:0;z-index:-1;pointer-events:none;contain:layout style';
  const made = (frame = document.createElement('iframe'));
  made.tabIndex = -1;
  made.title = '';
  made.allow = "autoplay 'none'; camera 'none'; microphone 'none'; geolocation 'none'";
  made.style.cssText = 'position:absolute;left:0;top:0;border:0;transform-origin:0 0;background:#fff';
  made.src = '/eyes';
  box.append(made);
  document.body.append(box);
  opening = (async () => {
    const until = performance.now() + OPEN_MS;
    while (performance.now() < until) {
      const guest = made.contentWindow?.__eyesGuest;
      if (guest) return guest;
      await sleep(40);
    }
    throw new Error('The browser did not open.');
  })();
  opening.catch(shut);
  return opening;
}

let queue: Promise<unknown> = Promise.resolve();
/** One page at a time: a phone has no room for more. */
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const mine = queue.then(work, work);
  queue = mine.catch(() => undefined);
  return mine;
}

/** Somebody opens a page. `then` looks at it while it is open. */
async function visit<T>(view: View, then: (guest: Guest) => Promise<T>, signal?: AbortSignal): Promise<T> {
  // A page that nobody has opened yet is written when somebody does. That happens in the world, not in the hidden window.
  if (inventedOwner(placeOf(view.url).host))
    await tryService('sites')
      ?.visit(view.url)
      .catch(() => undefined);
  return inTurn(async () => {
    signal?.throwIfAborted();
    await calmMoment(signal);
    const guest = await open();
    try {
      const { width, height, ...errand } = view;
      if (!frame) throw new Error('The browser was closed.');
      const fit = Math.min(1, innerWidth / width, innerHeight / height);
      Object.assign(frame.style, { width: `${width}px`, height: `${height}px`, transform: `scale(${fit})` });
      await guest.show(errand satisfies Errand);
      signal?.throwIfAborted();
      return await then(guest);
    } finally {
      clearTimeout(closing);
      closing = setTimeout(shut, KEEP_MS);
    }
  });
}

export interface Shot {
  canvas: HTMLCanvasElement;
  /** False: the words they looked for are not on the page. */
  found: boolean;
}

/** `part`: the whole window, the page without the browser around it, or only the block with the words in `at`. */
export const photograph = (
  view: View,
  { part = 'window', at }: { part?: 'window' | 'page' | 'part'; at?: string } = {},
  signal?: AbortSignal
): Promise<Shot> =>
  visit(
    view,
    async (guest) => {
      const shown = await guest.copy(at);
      return { canvas: await develop(shown, part), found: !at || !!shown.part };
    },
    signal
  );

async function develop({ copy, frames, page, part: block }: Shown, part: string): Promise<HTMLCanvasElement> {
  const inside = await Promise.all(
    frames.map(async (one) => (one ? (await paint(one)).toDataURL('image/webp', 0.95) : null))
  );
  const air = 14;
  const crop: Box | undefined =
    part === 'part' && block
      ? { x: block.x - air, y: block.y - air, width: block.width + 2 * air, height: block.height + 2 * air }
      : part === 'window'
        ? undefined
        : page;
  return paint(copy, { crop: crop && clipTo(crop, page), frames: inside, scale: SHARP });
}

const clipTo = (box: Box, around: Box): Box => {
  const x = Math.max(box.x, around.x);
  const y = Math.max(box.y, around.y);
  return {
    x,
    y,
    width: Math.min(box.x + box.width, around.x + around.width) - x,
    height: Math.min(box.y + box.height, around.y + around.height) - y
  };
};

/** What stands on a page for them. */
export const readPage = (view: View, signal?: AbortSignal): Promise<Reading> =>
  visit(view, (guest) => guest.read(), signal);

/** Both at once: the page is only opened a single time. */
export const readAndSee = (
  view: View,
  at?: string,
  signal?: AbortSignal
): Promise<{ reading: Reading } & Shot> =>
  visit(
    view,
    async (guest) => {
      const reading = await guest.read();
      const shown = await guest.copy(at);
      return { reading, canvas: await develop(shown, 'page'), found: !at || !!shown.part };
    },
    signal
  );
