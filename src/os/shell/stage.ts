import { animate, motionValue } from 'framer-motion';
import { os } from '../api';
import type { AnimationPlaybackControls } from 'framer-motion';

/** Where a window is drawn, in logical px of the display. `r` is the corner radius, `o` the opacity. */
export interface Frame {
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
  o: number;
}

interface Win {
  el: HTMLElement;
  frame: Frame;
  shown: boolean;
  /** Opacity of the app's icon over the window, while it grows out of or shrinks into it. */
  splash: number;
  /** Its component is unmounting. */
  leaving: boolean;
  motion?: AnimationPlaybackControls;
}

const EMPHASIZED: [number, number, number, number] = [0.2, 0, 0, 1];
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Animations are off when the player's system or Battery Saver says so. */
export const calm = (): boolean =>
  os.get().quick.battery || matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Moves app windows around the display without React: opening from an icon, following a finger, lining up as cards in
 * Recents. Windows keep their real size and are only transformed and clipped, so an app never re-lays out while moving.
 */
class Stage {
  screen: HTMLElement | null = null;
  launcher: HTMLElement | null = null;
  width = 412;
  height = 915;
  /** Corner radius of the display. */
  radius = 0;
  /** 0 an app covers the display … 1 the launcher is in front. Drives wallpaper and icons. */
  readonly home = motionValue(1);
  private windows = new Map<string, Win>();
  private origins = new Map<string, { frame: Frame; icon: boolean }>();
  private homeMotion?: AnimationPlaybackControls;

  /** Client px per logical px (the phone is drawn smaller in short windows). */
  get scale(): number {
    const el = this.screen;
    return el ? el.getBoundingClientRect().width / el.offsetWidth || 1 : 1;
  }
  get full(): Frame {
    return { x: 0, y: 0, w: this.width, h: this.height, r: this.radius, o: 1 };
  }

  register(id: string, el: HTMLElement): () => void {
    let win = this.windows.get(id);
    if (win?.el !== el) {
      win?.motion?.stop();
      win = { el, frame: this.full, shown: false, splash: 0, leaving: false };
      this.windows.set(id, win);
      el.style.visibility = 'hidden';
      el.inert = true;
    }
    const mine = win;
    mine.leaving = false;
    return () => {
      mine.leaving = true;
      // React may unmount and remount effects in one go (StrictMode, Fast Refresh): only a real goodbye counts.
      queueMicrotask(() => {
        if (!mine.leaving) return;
        mine.motion?.stop();
        if (this.windows.get(id) === mine) this.windows.delete(id);
      });
    };
  }
  has = (id: string): boolean => this.windows.get(id)?.leaving === false;
  shown = (id: string): boolean => this.windows.get(id)?.shown ?? false;
  frameOf = (id: string): Frame | undefined => this.windows.get(id)?.frame;
  /** At rest, filling the display, without animation. */
  settle(id: string): void {
    const win = this.windows.get(id);
    if (!win) return;
    this.put(id, this.full, true);
    win.el.inert = false;
    this.setHome(0);
  }
  /** The next opening of this app grows out of `frame`: an icon that was tapped, or a card in Recents. */
  openFrom(id: string, frame: Frame, icon: boolean): void {
    this.origins.set(id, { frame, icon });
  }
  /** Same, from the tapped element itself. */
  openFromElement(id: string, el: Element): void {
    const base = this.screen?.getBoundingClientRect();
    if (base) this.openFrom(id, this.frameFor(el.getBoundingClientRect(), base), true);
  }
  private frameFor(rect: DOMRect, base: DOMRect): Frame {
    const { scale } = this;
    const w = rect.width / scale;
    return {
      x: (rect.left - base.left) / scale,
      y: (rect.top - base.top) / scale,
      w,
      h: rect.height / scale,
      r: w / 2,
      o: 1
    };
  }

  /** Draws a window at `frame` right now. */
  put(id: string, frame: Frame, front = false): void {
    const win = this.windows.get(id);
    if (!win) return;
    win.motion?.stop();
    win.motion = undefined;
    this.draw(win, frame);
    this.reveal(win, front);
  }
  private draw(win: Win, frame: Frame): void {
    win.frame = frame;
    const { style } = win.el;
    const s = frame.w / this.width;
    const resting = Math.abs(s - 1) < 0.0005 && Math.abs(frame.x) < 0.1 && Math.abs(frame.y) < 0.1;
    if (resting) {
      style.transform = style.clipPath = style.willChange = '';
    } else {
      const cut = Math.max(0, this.height - frame.h / s);
      style.willChange = 'transform';
      style.transform = `translate(${frame.x}px, ${frame.y}px) scale(${s})`;
      style.clipPath = `inset(0 0 ${cut}px 0 round ${frame.r / s}px)`;
    }
    style.opacity = frame.o >= 1 ? '' : String(frame.o);
  }
  private reveal(win: Win, front: boolean): void {
    win.shown = true;
    win.el.style.visibility = 'visible';
    win.el.style.setProperty('content-visibility', 'visible');
    win.el.style.zIndex = front ? '2' : '1';
  }
  hide(id: string): void {
    const win = this.windows.get(id);
    if (!win) return;
    win.motion?.stop();
    win.shown = false;
    this.draw(win, this.full);
    win.el.style.visibility = 'hidden';
    win.el.style.setProperty('content-visibility', 'hidden');
    win.el.inert = true;
    this.splash(win, 0);
  }
  private splash(win: Win, opacity: number): void {
    win.splash = opacity;
    const splash = win.el.querySelector<HTMLElement>(':scope > [data-splash]');
    if (!splash) return;
    splash.style.opacity = String(opacity);
    splash.style.visibility = opacity > 0 ? 'visible' : 'hidden';
  }

  private travel(
    id: string,
    to: Frame,
    options: { front: boolean; ms: number; splash?: (t: number) => number; fade?: number; done?: () => void }
  ): void {
    const win = this.windows.get(id);
    if (!win) return;
    win.motion?.stop();
    this.reveal(win, options.front);
    const from = win.frame;
    const covered = win.splash;
    const splash = options.splash ?? ((t: number): number => covered * (1 - t));
    const step = (t: number): void => {
      this.draw(win, {
        x: mix(from.x, to.x, t),
        y: mix(from.y, to.y, t),
        w: mix(from.w, to.w, t),
        h: mix(from.h, to.h, t),
        r: mix(from.r, to.r, t),
        o: options.fade
          ? mix(from.o, to.o, Math.max(0, (t - options.fade) / (1 - options.fade)))
          : mix(from.o, to.o, t)
      });
      this.splash(win, splash(t));
    };
    const finish = (): void => {
      win.motion = undefined;
      step(1);
      options.done?.();
    };
    if (calm()) return finish();
    win.motion = animate(0, 1, {
      duration: options.ms / 1000,
      ease: EMPHASIZED,
      onUpdate: step,
      onComplete: finish
    });
  }

  toHome(value: 0 | 1, ms: number): void {
    this.homeMotion?.stop();
    if (calm()) return this.home.set(value);
    this.homeMotion = animate(this.home, value, { duration: ms / 1000, ease: EMPHASIZED });
  }
  setHome(value: number): void {
    this.homeMotion?.stop();
    this.home.set(value);
  }

  /** The app's icon on the visible launcher page, dock or taskbar. */
  iconFrame(id: string): Frame | null {
    if (!this.screen) return null;
    const zoomed = this.launcher?.style.transform;
    if (this.launcher) this.launcher.style.transform = 'none';
    const base = this.screen.getBoundingClientRect();
    const rect = [...this.screen.querySelectorAll<HTMLElement>(`[data-icon="${id}"]`)]
      .map((el) => el.getBoundingClientRect())
      .find(
        (r) => r.width && r.left >= base.left - 1 && r.right <= base.right + 1 && r.bottom <= base.bottom + 1
      );
    if (this.launcher) this.launcher.style.transform = zoomed ?? '';
    return rect ? this.frameFor(rect, base) : null;
  }

  /** Brings a window to the front: from its icon, from where it is being dragged, or over the app that opened it. */
  open(id: string, over: boolean): void {
    const win = this.windows.get(id);
    if (!win) return;
    win.el.inert = false;
    const others = [...this.windows.keys()].filter((other) => other !== id);
    const settle = (): void => others.forEach((other) => this.hide(other));
    const origin = this.origins.get(id);
    this.origins.delete(id);
    if (win.shown) {
      this.travel(id, this.full, { front: true, ms: 320, done: settle });
    } else {
      const icon = origin ? (origin.icon ? origin.frame : null) : over ? null : this.iconFrame(id);
      const { width: w, height: h } = this;
      const rising = { ...this.full, x: w * 0.05, y: h * 0.05, w: w * 0.9, h: h * 0.9, o: 0 };
      this.draw(win, icon ?? origin?.frame ?? rising);
      this.travel(id, this.full, {
        front: true,
        ms: icon ? 420 : 260,
        splash: icon ? (t) => Math.max(0, 1 - Math.max(0, t - 0.25) / 0.45) : undefined,
        done: settle
      });
    }
    this.toHome(0, 300);
  }

  /** Sends whatever is showing back to its icon. */
  close(id: string): void {
    const icon = this.iconFrame(id);
    const at = this.frameOf(id);
    if (!at || !this.shown(id)) return;
    const away = { ...at, x: at.x + at.w * 0.1, y: at.y + at.h * 0.1, w: at.w * 0.8, h: at.h * 0.8, o: 0 };
    this.travel(id, icon ? { ...icon, o: 0 } : away, {
      front: true,
      ms: 360,
      fade: icon ? 0.7 : 0,
      splash: icon ? (t) => Math.max(0, Math.min(1, (t - 0.15) / 0.3)) : undefined,
      done: () => this.hide(id)
    });
  }
  goHome(): void {
    for (const [id, win] of this.windows) {
      if (!win.shown) continue;
      if (win.el.style.zIndex === '2') this.close(id);
      else this.travel(id, { ...win.frame, o: 0 }, { front: false, ms: 160, done: () => this.hide(id) });
    }
    this.toHome(1, 420);
  }

  /** Windows shown as cards take no focus. */
  freeze(): void {
    for (const { el } of this.windows.values()) el.inert = true;
  }

  /** Back to full size after an unfinished gesture. */
  restore(id: string): void {
    this.travel(id, this.full, { front: true, ms: 260 });
    this.toHome(0, 200);
  }
}

export const stage = new Stage();
