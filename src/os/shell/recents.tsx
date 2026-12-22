import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import cn from 'clsx';
import { animate, AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { BrandLogo } from '@/ui/brand-logo';
import { getBrand } from '@/ui/brands';
import { closeTask, getApp, goHome, openApp, os, osUi } from '../api';
import { useMetrics } from './metrics';
import { trackPan } from './pan';
import { calm, stage } from './stage';
import type { AnimationPlaybackControls } from 'framer-motion';
import type { Frame } from './stage';

const GAP = 18;

/** Where the cards are. Plain numbers, animated outside React: windows and labels move together every frame. */
class Deck {
  /** Which card is in the middle; 0 is the latest app. */
  position = 0;
  /** 0 just opened … 1 lined up */
  entered = 0;
  slots = new Map<string, number>();
  lifted = new Map<string, number>();
  starts = new Map<string, Frame>();
  layout: () => void = () => undefined;
  private motions = new Map<string, AnimationPlaybackControls>();

  tween(key: string, from: number, to: number, set: (value: number) => void, done?: () => void): void {
    this.motions.get(key)?.stop();
    const apply = (value: number): void => {
      set(value);
      this.layout();
    };
    if (calm()) {
      apply(to);
      return done?.();
    }
    this.motions.set(
      key,
      animate(from, to, { duration: 0.32, ease: [0.2, 0, 0, 1], onUpdate: apply, onComplete: done })
    );
  }
  scrollTo(position: number): void {
    this.tween('position', this.position, position, (v) => (this.position = v));
  }
  halt = (key: string): void => this.motions.get(key)?.stop();
  stop(): void {
    for (const motion of this.motions.values()) motion.stop();
  }
}

function Cards(): React.JSX.Element {
  const { view } = useMetrics();
  const ids = os.use((s) => s.tasks.map((t) => t.appId));
  const list = useRef(ids);
  const elements = useRef(new Map<string, HTMLElement>());
  const deck = useRef<Deck>(null);
  deck.current ??= new Deck();
  const share = view === 'phone' ? 0.72 : 0.5;
  const last = Math.max(0, ids.length - 1);

  const layout = useCallback((): void => {
    const d = deck.current;
    if (!d) return;
    const { width: w, height: h } = stage;
    const cardW = w * share;
    const cardH = h * share;
    const top = (h - cardH) / 2 + 4;
    for (const id of list.current) {
      const slot = d.slots.get(id) ?? 0;
      const lifted = d.lifted.get(id) ?? 0;
      const goal: Frame = {
        x: (w - cardW) / 2 - (slot - d.position) * (cardW + GAP),
        y: top + lifted,
        w: cardW,
        h: cardH,
        r: 26,
        o: Math.max(0, 1 + lifted / (h * 0.75))
      };
      const start = d.starts.get(id);
      const t = d.entered;
      const mix = (a: number, b: number): number => a + (b - a) * t;
      const frame: Frame = start
        ? {
            x: mix(start.x, goal.x),
            y: mix(start.y, goal.y),
            w: mix(start.w, goal.w),
            h: mix(start.h, goal.h),
            r: mix(start.r, goal.r),
            o: goal.o
          }
        : { ...goal, x: goal.x - (1 - t) * 70, o: goal.o * t };
      if (stage.has(id)) stage.put(id, frame, slot === 0);
      const el = elements.current.get(id);
      if (!el) continue;
      el.style.width = `${cardW}px`;
      el.style.height = `${cardH}px`;
      el.style.transform = `translate(${frame.x}px, ${frame.y}px)`;
      el.style.opacity = String(Math.min(t, frame.o));
    }
  }, [share]);

  // First frame: the front window starts wherever the finger left it.
  useLayoutEffect(() => {
    const d = deck.current as Deck;
    d.layout = layout;
    for (const id of list.current) {
      const frame = stage.shown(id) ? stage.frameOf(id) : undefined;
      if (frame && !d.starts.has(id)) d.starts.set(id, frame);
    }
    stage.toHome(0, 200);
    d.tween('enter', d.entered, 1, (v) => (d.entered = v));
    return () => d.stop();
  }, [layout]);

  useLayoutEffect(() => {
    const d = deck.current as Deck;
    list.current = ids;
    ids.forEach((id, i) => {
      const slot = d.slots.get(id);
      if (slot === undefined) d.slots.set(id, i);
      else if (slot !== i) d.tween(`slot:${id}`, slot, i, (v) => d.slots.set(id, v));
    });
    if (d.position > last) d.scrollTo(last);
    layout();
  }, [ids, last, layout]);

  useEffect(() => {
    const observer = new ResizeObserver(layout);
    if (stage.screen) observer.observe(stage.screen);
    return () => observer.disconnect();
  }, [layout]);

  const remove = (id: string, then?: () => void): void => {
    const d = deck.current as Deck;
    d.tween(
      `lift:${id}`,
      d.lifted.get(id) ?? 0,
      -stage.height,
      (v) => d.lifted.set(id, v),
      () => {
        const onlyOne = os.get().tasks.length <= 1;
        closeTask(id);
        then?.();
        if (onlyOne) goHome();
      }
    );
  };
  const clearAll = (): void => ids.forEach((id, i) => setTimeout(() => remove(id), calm() ? 0 : i * 35));

  const open = (id: string): void => {
    const d = deck.current as Deck;
    const slot = d.slots.get(id) ?? 0;
    const cardW = stage.width * share;
    if (!stage.has(id))
      stage.openFrom(
        id,
        {
          x: (stage.width - cardW) / 2 - (slot - d.position) * (cardW + GAP),
          y: (stage.height * (1 - share)) / 2 + 4,
          w: cardW,
          h: stage.height * share,
          r: 26,
          o: 1
        },
        false
      );
    d.stop();
    if (os.get().front === id) osUi.set((s) => void (s.recents = false));
    else openApp(id);
  };

  const wheel = useRef<ReturnType<typeof setTimeout>>(undefined);
  const snap = (velocity = 0): void => {
    const d = deck.current as Deck;
    d.scrollTo(Math.max(0, Math.min(last, Math.round(d.position + velocity * 0.6))));
  };
  const onPointerDown = (event: React.PointerEvent): void => {
    const d = deck.current as Deck;
    const step = stage.width * share + GAP;
    const from = d.position;
    const id = (event.target as Element).closest<HTMLElement>('[data-card]')?.dataset.card;
    let axis = 'x';
    trackPan(event.nativeEvent, {
      onStart: (pan) => {
        ({ axis } = pan);
        if (axis === 'y' && !id) return false;
        d.halt(axis === 'x' ? 'position' : `lift:${id}`);
      },
      onMove: ({ dx, dy }) => {
        if (axis === 'x') {
          const raw = from + dx / step;
          d.position = raw < 0 ? raw * 0.3 : raw > last ? last + (raw - last) * 0.3 : raw;
        } else if (id) d.lifted.set(id, Math.min(dy, dy * 0.15));
        layout();
      },
      onEnd: ({ vx, vy, dy }) => {
        if (axis === 'x') return snap(vx);
        if (!id) return;
        if (dy < -stage.height * 0.2 || vy < -0.5) remove(id);
        else d.tween(`lift:${id}`, d.lifted.get(id) ?? 0, 0, (v) => d.lifted.set(id, v));
      }
    });
  };

  if (!ids.length)
    return (
      <button
        className='absolute inset-0 grid place-items-center font-google text-[15px] font-medium text-white outline-none'
        onClick={goHome}
      >
        No recent items
      </button>
    );
  return (
    <div
      role='list'
      aria-label='Recent apps'
      className='absolute inset-0 touch-none overflow-hidden font-google select-none'
      onPointerDown={onPointerDown}
      onClick={(event) => event.target === event.currentTarget && goHome()}
      onWheel={(event) => {
        const d = deck.current as Deck;
        d.halt('position');
        const delta = (event.deltaY || -event.deltaX) / 500;
        d.position = Math.max(-0.2, Math.min(last + 0.2, d.position + delta));
        layout();
        clearTimeout(wheel.current);
        wheel.current = setTimeout(() => snap(), 140);
      }}
    >
      {ids.map((id, i) => {
        const app = getApp(id);
        const name = app?.name ?? id;
        return (
          <div
            key={id}
            role='listitem'
            data-card={id}
            ref={(el) => void (el ? elements.current.set(id, el) : elements.current.delete(id))}
            className='group absolute top-0 left-0'
          >
            <div className='absolute inset-x-0 -top-12 flex items-center justify-center gap-2 text-white'>
              <BrandLogo brand={app?.brand ?? id} size={32} variant='tile' className='rounded-full!' />
              <span className='text-[14px] font-medium drop-shadow'>{name}</span>
              <button
                aria-label={`Close ${name}`}
                className='grid h-7 w-7 place-items-center rounded-full bg-white/15 opacity-0 transition-opacity outline-white group-hover:opacity-100 hover:bg-white/30 focus-visible:opacity-100 focus-visible:outline-2 [@media(hover:none)]:opacity-100'
                onClick={() => remove(id)}
              >
                <X size={15} />
              </button>
            </div>
            <button
              autoFocus={i === 0}
              aria-label={`Open ${name}`}
              aria-keyshortcuts='Delete ArrowLeft ArrowRight'
              className={cn(
                'h-full w-full rounded-[26px] outline-offset-4 outline-white focus-visible:outline-2',
                !stage.has(id) && 'grid place-items-center'
              )}
              style={stage.has(id) ? undefined : { background: getBrand(app?.brand)?.tile ?? '#fff' }}
              onClick={() => open(id)}
              onFocus={() => (deck.current as Deck).scrollTo(i)}
              onKeyDown={(event) => {
                const card = event.currentTarget.parentElement;
                const next =
                  event.key === 'ArrowLeft'
                    ? card?.nextElementSibling
                    : event.key === 'ArrowRight'
                      ? card?.previousElementSibling
                      : null;
                next?.querySelector<HTMLElement>(':scope > button')?.focus();
                if (event.key === 'Delete' || event.key === 'Backspace') remove(id);
              }}
            >
              {!stage.has(id) && (
                <BrandLogo brand={app?.brand ?? id} size={120} variant='tile' className='rounded-none!' />
              )}
            </button>
          </div>
        );
      })}
      <div className='pointer-events-none absolute inset-x-0 bottom-9 flex justify-center'>
        <button
          className='pointer-events-auto rounded-full bg-white/15 px-5 py-2.5 text-[14px] font-medium text-white outline-white backdrop-blur-md hover:bg-white/25 focus-visible:outline-2'
          onClick={clearAll}
        >
          Clear all
        </button>
      </div>
    </div>
  );
}

/** Behind the windows, so the wallpaper goes soft while the cards stay sharp. */
export function RecentsBackdrop(): React.JSX.Element {
  const open = osUi.use((s) => s.recents);
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className='absolute inset-0 bg-black/35 backdrop-blur-xl'
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
        />
      )}
    </AnimatePresence>
  );
}

export function Recents(): React.JSX.Element | null {
  return osUi.use((s) => s.recents) ? <Cards /> : null;
}
