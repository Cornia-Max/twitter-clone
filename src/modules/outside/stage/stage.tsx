import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Cast, PLAYER } from './people/cast';
import { pick } from './pick';
import { RoomScene } from './render/scene';
import { planOf } from './rooms';
import type { Hit } from './pick';
import type { StageProps, StageTarget } from './types';

/** One thing that can be chosen: with a finger in the picture, or with the keyboard through its button. */
interface Marker {
  key: string;
  target: StageTarget;
  label: string;
  at: () => THREE.Vector3 | null;
}

const keyOf = (target: StageTarget): string => `${target.kind}:${target.id}`;

const STILL = '(prefers-reduced-motion: reduce)';

export default function Stage(props: StageProps): React.JSX.Element {
  const { kind, seed, people, racks, active, className } = props;
  const [life, setLife] = useState(0);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const engine = useRef<Engine | null>(null);
  const latest = useRef(props);
  useLayoutEffect(() => {
    latest.current = props;
  });
  const bays = racks?.length ?? 0;
  const plan = useMemo(() => planOf(kind, seed, bays), [kind, seed, bays]);

  useEffect(() => {
    let made: Engine;
    try {
      made = new Engine(
        host.current!,
        latest,
        () => setReady(true),
        () => setLife((n) => n + 1)
      );
    } catch {
      // No WebGL here: the room stays usable as a list.
      setFailed(true);
      return;
    }
    engine.current = made;
    return () => {
      engine.current = null;
      setReady(false);
      made.dispose();
    };
  }, [kind, seed, bays, life]);

  useEffect(() => engine.current?.changed());

  const { azimuth, altitude, clouds } = props.daylight;
  useEffect(() => engine.current?.daylight({ azimuth, altitude, clouds }), [azimuth, altitude, clouds]);

  const choose = (target: StageTarget): void => {
    if (engine.current) engine.current.choose(target);
    else {
      props.onSelect(target);
      props.onArrive(target);
    }
  };

  const wanted = new Set(active);
  const taken = new Set(people.map((p) => p.spotId));
  const choices: (StageTarget & { label: string; on: boolean })[] = [
    ...people.map((p) => ({ kind: 'person' as const, id: p.id, label: p.name, on: wanted.has(p.id) })),
    ...(racks ?? []).map((r) => ({ kind: 'rack' as const, id: r.id, label: r.label, on: wanted.has(r.id) })),
    ...plan.spots
      .filter((s) => !taken.has(s.id))
      .map((s) => ({ kind: 'spot' as const, id: s.id, label: s.label, on: wanted.has(s.id) }))
  ];

  if (failed)
    return (
      <div
        className={`flex flex-col gap-2 overflow-y-auto bg-[#d6d2ca] p-4 text-[#26241f] ${className ?? ''}`}
      >
        <p className='text-sm'>{plan.description}</p>
        <p className='text-xs text-[#6b665c]'>The room cannot be drawn on this device. Choose where to go:</p>
        <div className='flex flex-wrap gap-2'>
          {choices.map((c) => (
            <button
              key={keyOf(c)}
              type='button'
              className={`rounded-full border px-3 py-2 text-sm hover:bg-white ${c.on ? 'border-[#26241f] bg-white' : 'border-black/15 bg-white/50'}`}
              onClick={() => choose({ kind: c.kind, id: c.id })}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>
    );

  return (
    <div
      ref={host}
      role='group'
      aria-label={plan.description}
      aria-busy={!ready}
      className={`relative select-none overflow-hidden ${className ?? ''}`}
      style={{ touchAction: 'none' }}
    >
      <div
        data-stage-tags
        className={`transition-opacity duration-500 ${ready ? 'opacity-100' : 'opacity-0'}`}
      >
        {choices.map((c) => {
          const speaking = c.kind === 'person' && people.some((p) => p.id === c.id && p.speaking);
          return (
            <button
              key={keyOf(c)}
              type='button'
              data-stage-tag={keyOf(c)}
              data-on={c.on || speaking || undefined}
              className='group pointer-events-none absolute left-0 top-0 flex h-7 min-w-7 flex-col items-center justify-end rounded-full outline-none will-change-transform data-[on]:pointer-events-auto'
              style={{ zIndex: c.kind === 'person' ? 2 : 1 }}
              onClick={() => choose({ kind: c.kind, id: c.id })}
            >
              <span
                className={`flex items-center gap-1.5 whitespace-nowrap rounded-full bg-[#1c1b19]/85 px-2.5 py-1 text-[11px] font-medium leading-none text-white shadow-sm ring-white/90 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100 group-focus-visible:ring-2 group-data-[crowded]:opacity-0 group-data-[hover]:opacity-100 ${
                  c.on || speaking ? 'opacity-100' : 'opacity-0'
                }`}
              >
                {speaking && <Voice />}
                {c.label}
              </span>
              {c.on && (
                <span
                  aria-hidden
                  className='pointer-events-none mt-1 size-2.5 shrink-0 rounded-full border-2 border-white bg-[#1c1b19]/70 shadow'
                />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Three small bars that move while somebody talks. */
function Voice(): React.JSX.Element {
  return (
    <span aria-hidden className='flex h-2.5 items-center gap-[2px]'>
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className='h-full w-[2px] origin-center animate-pulse rounded-full bg-white motion-reduce:animate-none'
          style={{
            animationDuration: '0.7s',
            animationDelay: `${i * -0.23}s`,
            height: i === 1 ? '100%' : '60%'
          }}
        />
      ))}
    </span>
  );
}

/** Runs one room: draws, listens to fingers, and lets the people live. */
class Engine {
  private readonly room: RoomScene;
  private readonly cast: Cast;
  private readonly canvas = document.createElement('canvas');
  private readonly undo: (() => void)[] = [];
  private gone = false;
  private frame = 0;
  private timer = 0;
  private last = 0;
  private time = 0;
  private lit = false;
  private visible = true;
  private still = window.matchMedia(STILL).matches;
  private size = { w: 0, h: 0 };
  /** Measured frame times decide the resolution. */
  private ratio: number;
  private readonly most: number;
  /** A phone or a small machine: less fine light, fewer shadow pictures. */
  private readonly weak: boolean;
  private slow = 0;
  private frames = 0;
  private shadowTurn = 0;
  private focusKey = '';
  private nearKey = '';
  private readonly fingers = new Map<number, { x: number; y: number }>();
  private moved = 0;
  private hover: string | null = null;
  private readonly ray = new THREE.Raycaster();

  constructor(
    private readonly host: HTMLDivElement,
    private readonly props: { readonly current: StageProps },
    private readonly onReady: () => void,
    onLost: () => void
  ) {
    const { canvas } = this;
    const { kind, seed, racks, daylight, player, startSpotId, quality } = props.current;
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText =
      'position:absolute;inset:0;width:100%;height:100%;opacity:0;transition:opacity 500ms;';
    host.prepend(canvas);
    this.weak =
      quality !== 'full' &&
      (window.matchMedia('(pointer: coarse)').matches || navigator.hardwareConcurrency <= 4);
    this.most = quality === 'full' ? window.devicePixelRatio : Math.min(2, window.devicePixelRatio);
    this.ratio = this.most;
    try {
      this.room = new RoomScene(canvas, {
        kind,
        seed,
        racks: racks?.length ?? 0,
        daylight,
        small: this.weak
      });
    } catch (error) {
      canvas.remove();
      throw error;
    }
    this.cast = new Cast(this.room.scene, this.room.plan, this.room.materials, (target) =>
      props.current.onArrive(target)
    );
    this.cast.addPlayer(player, startSpotId);
    host.style.background = `#${(this.room.scene.background as THREE.Color).getHexString()}`;

    const on = <K extends keyof HTMLElementEventMap>(
      target: HTMLElement,
      name: K,
      run: (event: HTMLElementEventMap[K]) => void,
      options?: AddEventListenerOptions
    ): void => {
      target.addEventListener(name, run, options);
      this.undo.push(() => target.removeEventListener(name, run, options));
    };
    const lost = (event: Event): void => {
      event.preventDefault();
      if (!this.gone) onLost();
    };
    canvas.addEventListener('webglcontextlost', lost);
    this.undo.push(() => canvas.removeEventListener('webglcontextlost', lost));
    on(host, 'pointerdown', (e) => this.down(e));
    on(host, 'pointermove', (e) => this.move(e));
    on(host, 'pointerup', (e) => this.up(e));
    on(host, 'pointercancel', (e) => this.lift(e));
    on(host, 'pointerleave', () => {
      this.room.eye.pointer(0, 0);
      this.setHover(null);
    });
    on(
      host,
      'click',
      (e) => {
        // The end of a drag is not a tap on the button it started on.
        if (this.moved > 8) {
          e.stopPropagation();
          e.preventDefault();
        }
      },
      { capture: true }
    );
    on(host, 'contextmenu', (e) => e.preventDefault());
    on(host, 'dblclick', () => {
      this.room.eye.home();
      this.wake();
    });
    on(
      host,
      'wheel',
      (e) => {
        e.preventDefault();
        this.setHover(null);
        this.room.eye.pinch(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)));
        this.wake();
      },
      { passive: false }
    );

    const sizes = new ResizeObserver(() => this.measure());
    sizes.observe(host);
    const seen = new IntersectionObserver(([entry]) => {
      this.visible = entry.isIntersecting;
      this.wake();
    });
    seen.observe(host);
    const hidden = (): void => this.wake();
    document.addEventListener('visibilitychange', hidden);
    const calm = window.matchMedia(STILL);
    const calmer = (): void => {
      this.still = calm.matches;
      this.wake();
    };
    calm.addEventListener('change', calmer);
    this.undo.push(
      () => sizes.disconnect(),
      () => seen.disconnect(),
      () => document.removeEventListener('visibilitychange', hidden),
      () => calm.removeEventListener('change', calmer)
    );
    this.measure();
    this.changed();
  }

  dispose(): void {
    this.gone = true;
    cancelAnimationFrame(this.frame);
    clearTimeout(this.timer);
    for (const undo of this.undo) undo();
    this.cast.dispose();
    this.room.dispose();
    this.canvas.remove();
  }

  /** New props: people, racks, speech, gestures. */
  changed(): void {
    const { people, racks, near } = this.props.current;
    this.cast.sync(people);
    if (near && keyOf(near) !== this.nearKey) this.cast.bring(near);
    this.nearKey = near ? keyOf(near) : '';
    this.cast.racks = (racks ?? []).map((r) => r.id);
    this.room.leds?.show(racks);
    this.room.dirty = true;
    this.wake();
  }

  daylight(light: StageProps['daylight']): void {
    if (!this.lit) return;
    this.room.setDaylight(light);
    this.wake();
  }

  choose(target: StageTarget): void {
    this.props.current.onSelect(target);
    this.cast.send(target);
    this.wake();
  }

  private measure(): void {
    const { clientWidth: w, clientHeight: h } = this.host;
    if (!w || !h) return;
    this.size = { w, h };
    this.room.resize(w, h, this.ratio);
    this.wake();
  }

  private wake(): void {
    if (this.gone || this.frame || this.timer) return;
    this.frame = requestAnimationFrame(this.tick);
  }

  private readonly tick = (now: number): void => {
    this.frame = 0;
    if (this.gone || document.hidden || !this.visible || !this.size.w) {
      this.last = 0;
      return;
    }
    const gap = this.last ? (now - this.last) / 1000 : 1 / 60;
    this.last = now;
    const { room, cast, still } = this;
    const baking = room.work(this.lit ? 5 : 13);
    if (!this.lit && (baking || cast.pending)) {
      cast.update(0, true);
      this.wake();
      return;
    }
    const dt = Math.min(gap, 0.5);
    this.time += dt;
    const moved = cast.update(dt, still);
    this.aim();
    const turning = room.eye.update(dt, still || !this.lit);
    // Shadows follow walkers at once, and small moves now and then.
    const shadows = !this.lit || ++this.shadowTurn % (moved ? (this.weak ? 2 : 1) : 12) === 0;
    if (!still || !this.lit || room.dirty || moved || turning) room.render(this.time, shadows);
    this.placeTags();
    if (!this.lit) {
      this.lit = true;
      this.canvas.style.opacity = '1';
      this.host.style.background = `#${(room.scene.background as THREE.Color).getHexString()}`;
      this.onReady();
      this.last = 0;
    } else this.adapt(gap);
    if (still) {
      if (baking || cast.pending || room.dirty) this.wake();
      return;
    }
    // A device that needs long for one picture gets time for everything else in between.
    const cost = performance.now() - now;
    if (gap > 0.09 || cost > 60)
      this.timer = window.setTimeout(
        () => {
          this.timer = 0;
          this.wake();
        },
        Math.min(400, Math.max(gap * 500, cost))
      );
    else this.wake();
  };

  /** Fewer pixels when pictures come too slowly, more again when there is time. */
  private adapt(gap: number): void {
    if (this.props.current.quality === 'full' || gap > 1) return;
    this.slow += gap;
    if (++this.frames < (gap > 0.09 ? 3 : 40)) return;
    const mean = this.slow / this.frames;
    this.slow = this.frames = 0;
    const next =
      mean > 0.027
        ? Math.max(0.7, this.ratio * 0.8)
        : mean < 0.0175 && this.ratio < this.most * 0.8
          ? this.ratio * 1.12
          : this.ratio;
    if (Math.abs(next - this.ratio) < 0.01) return;
    this.ratio = next;
    this.room.resize(this.size.w, this.size.h, next);
  }

  private aim(): void {
    const points = this.cast.focus();
    const key =
      points.map((p) => `${p.x.toFixed(1)},${p.z.toFixed(1)}`).join() +
      (this.size.w / this.size.h).toFixed(2);
    if (key === this.focusKey) return;
    this.focusKey = key;
    this.room.eye.focus(points);
  }

  private markers(): Marker[] {
    const { plan } = this.room;
    const { people, racks } = this.props.current;
    const head = (id: string) => (): THREE.Vector3 | null => {
      const person = this.cast.people.get(id);
      return person
        ? person.headPoint(new THREE.Vector3()).add(new THREE.Vector3(0, 0.34 * person.scale, 0))
        : null;
    };
    return [
      ...people.map((p): Marker => ({
        key: `person:${p.id}`,
        target: { kind: 'person', id: p.id },
        label: p.name,
        at: head(p.id)
      })),
      ...(racks ?? []).map((r, i): Marker => ({
        key: `rack:${r.id}`,
        target: { kind: 'rack', id: r.id },
        label: r.label,
        at: () => {
          const bay = plan.bays[i];
          return bay
            ? new THREE.Vector3(bay.x + Math.sin(bay.rot) * 0.5, 2.05, bay.z + Math.cos(bay.rot) * 0.5)
            : null;
        }
      })),
      ...plan.spots.map((s): Marker => ({
        key: `spot:${s.id}`,
        target: { kind: 'spot', id: s.id },
        label: s.label,
        at: () => {
          const item = plan.items.find((i) => i.spotId === s.id && i.y < 1.6);
          return item && !s.seat
            ? new THREE.Vector3(item.x, item.y + item.h + 0.12, item.z)
            : new THREE.Vector3(s.x, (s.seat ?? 0) + (s.seat ? 0.5 : 1.0), s.z);
        }
      }))
    ];
  }

  /** Puts the labels where the things are, and hides those that would cover each other. */
  private placeTags(): void {
    const { w, h } = this.size;
    const { camera } = this.room.eye;
    camera.updateMatrixWorld();
    const boxes: { x: number; y: number; half: number }[] = [];
    const buttons = new Map(
      [...this.host.querySelectorAll<HTMLElement>('[data-stage-tag]')].map((b) => [b.dataset.stageTag!, b])
    );
    for (const marker of this.markers()) {
      const button = buttons.get(marker.key);
      if (!button) continue;
      const at = marker.at()?.project(camera);
      if (!at || at.z > 1) {
        button.style.visibility = 'hidden';
        continue;
      }
      const half = Math.max(14, button.offsetWidth / 2);
      const x = THREE.MathUtils.clamp((at.x * 0.5 + 0.5) * w, half + 4, w - half - 4);
      // The name of the place and the way out lie over the top of the picture.
      const y = THREE.MathUtils.clamp((0.5 - at.y * 0.5) * h, Math.min(94, h / 3), h - 4);
      button.style.visibility = '';
      button.style.transform = `translate3d(${(x - half).toFixed(1)}px, ${(y - 28).toFixed(1)}px, 0)`;
      const on = button.dataset.on !== undefined;
      const crowded =
        on && boxes.some((b) => Math.abs(b.x - x) < b.half + half + 3 && Math.abs(b.y - y) < 24);
      button.toggleAttribute('data-crowded', crowded);
      button.toggleAttribute('data-hover', this.hover === marker.key);
      if (on && !crowded) boxes.push({ x, y, half });
    }
  }

  private hit(e: PointerEvent): Hit | null {
    const box = this.host.getBoundingClientRect();
    const { camera } = this.room.eye;
    camera.updateMatrixWorld();
    this.ray.setFromCamera(
      new THREE.Vector2(
        ((e.clientX - box.left) / box.width) * 2 - 1,
        1 - ((e.clientY - box.top) / box.height) * 2
      ),
      camera
    );
    const { origin, direction } = this.ray.ray;
    const bodies = [...this.cast.people].flatMap(([id, person]) => {
      if (id === PLAYER || !this.props.current.people.some((p) => p.id === id)) return [];
      const { x, z } = person.group.position;
      return {
        id,
        x,
        z,
        low: person.place.seat && !person.busy ? 0.4 : 0.1,
        high: person.headPoint(new THREE.Vector3()).y + 0.15
      };
    });
    const perPixel = (2 * Math.tan((camera.fov * Math.PI) / 360) * camera.position.length()) / box.height;
    return pick(
      this.room.plan,
      { from: origin.toArray(), way: direction.toArray() },
      bodies,
      this.cast.racks,
      e.pointerType === 'touch' ? perPixel * 12 : 0
    );
  }

  private down(e: PointerEvent): void {
    if (!this.fingers.size) this.moved = 0;
    this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  }

  private move(e: PointerEvent): void {
    const { eye } = this.room;
    const old = this.fingers.get(e.pointerId);
    if (!old) {
      const box = this.host.getBoundingClientRect();
      eye.pointer(((e.clientX - box.left) / box.width) * 2 - 1, ((e.clientY - box.top) / box.height) * 2 - 1);
      const hit = this.lit && e.target === this.canvas ? this.hit(e) : null;
      this.setHover(hit && 'target' in hit ? keyOf(hit.target) : null);
      this.host.style.cursor = hit ? 'pointer' : '';
      return;
    }
    const [dx, dy] = [e.clientX - old.x, e.clientY - old.y];
    const others = [...this.fingers].filter(([id]) => id !== e.pointerId);
    this.moved += Math.abs(dx) + Math.abs(dy);
    if (this.moved > 8) this.setHover(null);
    if (this.moved > 8 && !this.host.hasPointerCapture(e.pointerId)) this.host.setPointerCapture(e.pointerId);
    if (others.length) {
      const [, other] = others[0];
      const before = Math.hypot(old.x - other.x, old.y - other.y);
      const after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      if (before > 10) eye.pinch(after / before);
      eye.drag(dx / 2, dy / 2, true);
    } else if (this.moved > 8) eye.drag(dx, dy, e.buttons > 1 || e.shiftKey);
    old.x = e.clientX;
    old.y = e.clientY;
    this.wake();
  }

  private lift(e: PointerEvent): void {
    this.fingers.delete(e.pointerId);
  }

  private up(e: PointerEvent): void {
    const tapped =
      this.fingers.has(e.pointerId) && this.fingers.size === 1 && this.moved <= 8 && e.button === 0;
    this.lift(e);
    // Buttons answer to their own click.
    if (!tapped || !this.lit || e.target !== this.canvas) return;
    const hit = this.hit(e);
    if (!hit) return;
    if ('target' in hit) this.choose(hit.target);
    else this.cast.stroll(...hit.floor);
    this.wake();
  }

  private setHover(key: string | null): void {
    this.hover = key;
  }
}
