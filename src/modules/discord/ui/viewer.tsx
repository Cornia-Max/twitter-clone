import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { ChevronLeft, ChevronRight, Download, ExternalLink, X } from 'lucide-react';
import { onBack, openUrl } from '@/os/api';
import { Overlay } from '@/os/surface';
import { useMediaUrl } from '@/ui/media-url';
import { useSize } from '@/ui/gestures';
import { nameOf, saveToPhone } from './save';
import type { PointerEvent } from 'react';
import type { Picture } from './kit';

interface Place {
  scale: number;
  x: number;
  y: number;
}
const FIT: Place = { scale: 1, x: 0, y: 0 };
const DOUBLE_TAP = 300;

/**
 * One picture that follows the fingers: two of them zoom, one moves it, or turns the page and closes when it is not
 * zoomed in. Double tap goes to the size at which a screenshot can be read.
 */
function Zoomable({
  url,
  alt,
  onStep,
  onTap,
  onClose
}: {
  url: string;
  alt?: string;
  onStep: (step: number) => void;
  onTap: () => void;
  onClose: () => void;
}): React.JSX.Element {
  const source = useMediaUrl(url);
  const box = useRef<HTMLDivElement>(null);
  const { width, height } = useSize(box);
  const [natural, setNatural] = useState<{ width: number; height: number }>();
  const [place, setPlace] = useState(FIT);
  const [moving, setMoving] = useState(false);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const start = useRef<{ place: Place; x: number; y: number; apart: number; at: number; moved: boolean }>(
    undefined
  );
  const tapped = useRef<{ at: number; timer: ReturnType<typeof setTimeout> }>(undefined);
  useEffect(() => () => clearTimeout(tapped.current?.timer), []);

  const fit = natural ? Math.min(width / natural.width, height / natural.height, 1) : 1;
  const shown = natural
    ? { width: natural.width * fit, height: natural.height * fit }
    : { width: 0, height: 0 };
  // Screenshots are twice as sharp as the screen they show, so half their pixels is the size they had there.
  const reading = Math.max(2, Math.min(4, 0.5 / fit));
  const most = Math.max(4, 2 / fit);

  const within = useCallback(
    ({ scale, x, y }: Place): Place => {
      const s = Math.min(most, Math.max(1, scale));
      const [freeX, freeY] = [
        Math.max(0, (shown.width * s - width) / 2),
        Math.max(0, (shown.height * s - height) / 2)
      ];
      return { scale: s, x: Math.min(freeX, Math.max(-freeX, x)), y: Math.min(freeY, Math.max(-freeY, y)) };
    },
    [most, shown.width, shown.height, width, height]
  );
  /** Point of the screen, measured from the middle of the box. */
  const fromMiddle = (clientX: number, clientY: number): { x: number; y: number } => {
    const at = box.current!.getBoundingClientRect();
    return { x: clientX - at.left - at.width / 2, y: clientY - at.top - at.height / 2 };
  };
  /** Zooms while what is under that point stays there. */
  const zoomed = useCallback((from: Place, scale: number, at: { x: number; y: number }): Place => {
    const by = scale / from.scale;
    return { scale, x: at.x - (at.x - from.x) * by, y: at.y - (at.y - from.y) * by };
  }, []);

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    // React listens passively, and then the browser would zoom the whole phone.
    const wheel = (event: WheelEvent): void => {
      event.preventDefault();
      const at = element.getBoundingClientRect();
      const point = { x: event.clientX - at.left - at.width / 2, y: event.clientY - at.top - at.height / 2 };
      setPlace((old) =>
        event.ctrlKey || old.scale === 1
          ? within(zoomed(old, Math.min(most, Math.max(1, old.scale * Math.exp(-event.deltaY / 300))), point))
          : within({ ...old, x: old.x - event.deltaX, y: old.y - event.deltaY })
      );
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, [within, zoomed, most]);

  const begin = (): void => {
    const all = [...fingers.current.values()];
    if (!all.length) return void (start.current = undefined);
    const [a, b = a] = all;
    start.current = {
      place,
      ...fromMiddle((a.x + b.x) / 2, (a.y + b.y) / 2),
      apart: Math.hypot(a.x - b.x, a.y - b.y),
      at: start.current?.at ?? Date.now(),
      moved: start.current?.moved ?? false
    };
  };
  const down = (event: PointerEvent): void => {
    if (event.button) return;
    // Another picture may be open by the second finger only if both belong to this one.
    event.currentTarget.setPointerCapture(event.pointerId);
    fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    setMoving(true);
    begin();
  };
  const move = (event: PointerEvent): void => {
    const from = start.current;
    if (!from || !fingers.current.has(event.pointerId)) return;
    fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const [a, b = a] = [...fingers.current.values()];
    const middle = fromMiddle((a.x + b.x) / 2, (a.y + b.y) / 2);
    const [dx, dy] = [middle.x - from.x, middle.y - from.y];
    if (!from.moved && fingers.current.size === 1 && Math.hypot(dx, dy) < 8) return;
    from.moved = true;
    if (fingers.current.size > 1 && from.apart) {
      const scale = Math.max(0.6, from.place.scale * (Math.hypot(a.x - b.x, a.y - b.y) / from.apart));
      const next = zoomed(from.place, Math.min(most, scale), from);
      setPlace({ ...next, x: next.x + dx, y: next.y + dy });
    } else if (from.place.scale > 1.01)
      setPlace(within({ ...from.place, x: from.place.x + dx, y: from.place.y + dy }));
    else setPlace(Math.abs(dx) > Math.abs(dy) ? { ...FIT, x: dx } : { ...FIT, y: dy });
  };
  const up = (event: PointerEvent, cancelled = false): void => {
    if (!fingers.current.delete(event.pointerId)) return;
    if (fingers.current.size) return begin();
    const from = start.current;
    start.current = undefined;
    setMoving(false);
    if (!from || cancelled) return setPlace(within);
    if (!from.moved) {
      const at = fromMiddle(event.clientX, event.clientY);
      const outside =
        Math.abs(at.x - place.x) > (shown.width * place.scale) / 2 ||
        Math.abs(at.y - place.y) > (shown.height * place.scale) / 2;
      if (event.pointerType === 'mouse')
        return outside ? onClose() : setPlace(place.scale > 1 ? FIT : within(zoomed(place, reading, at)));
      const last = tapped.current;
      if (last && Date.now() - last.at < DOUBLE_TAP) {
        clearTimeout(last.timer);
        tapped.current = undefined;
        return setPlace(place.scale > 1 ? FIT : within(zoomed(place, reading, at)));
      }
      tapped.current = { at: Date.now(), timer: setTimeout(onTap, DOUBLE_TAP) };
      return;
    }
    if (place.scale !== 1) return setPlace(within);
    const flick = Date.now() - from.at < 250 ? 0.3 : 1;
    const [x, y] = [place.x, place.y];
    setPlace(FIT);
    if (Math.abs(x) > 80 * flick) onStep(x < 0 ? 1 : -1);
    else if (Math.abs(y) > 110 * flick) onClose();
  };

  return (
    <div
      ref={box}
      className='absolute inset-0 touch-none overflow-hidden'
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={(event) => up(event, true)}
    >
      {source === null ? (
        <p className='grid h-full place-items-center px-8 text-center text-white/70'>
          This image is no longer there.
        </p>
      ) : (
        source && (
          <img
            src={source}
            alt={alt ?? ''}
            draggable={false}
            referrerPolicy='no-referrer'
            className={cn(
              'absolute top-1/2 left-1/2 max-w-none select-none',
              !moving && 'transition-transform duration-200 motion-reduce:transition-none',
              place.scale > 1 ? 'cursor-grab' : 'cursor-zoom-in'
            )}
            style={{
              // Laid out at the size it is seen: a picture that is only scaled up is drawn blurred by phones.
              width: shown.width * place.scale || undefined,
              height: shown.height * place.scale || undefined,
              transform: `translate(calc(-50% + ${place.x}px), calc(-50% + ${place.y}px))`,
              opacity: natural ? 1 : 0
            }}
            onLoad={({ currentTarget: img }) =>
              // An SVG without a size of its own says 0.
              setNatural({ width: img.naturalWidth || 800, height: img.naturalHeight || 600 })
            }
          />
        )
      )}
    </div>
  );
}

/** Pictures of a message over the whole app, like Discord's: read, compare, save. */
export function PictureViewer({
  items,
  index,
  onClose
}: {
  items: Picture[];
  index: number;
  onClose: () => void;
}): React.JSX.Element | null {
  const [at, setAt] = useState(index);
  const [bars, setBars] = useState(true);
  const [saving, setSaving] = useState(false);
  const item = items[at];
  const root = useRef<HTMLDivElement>(null);
  const step = (by: number): void => setAt(Math.min(items.length - 1, Math.max(0, at + by)));
  useLayoutEffect(() => root.current?.focus({ preventScroll: true }), []);
  useEffect(
    () =>
      onBack(() => {
        onClose();
        return true;
      }),
    [onClose]
  );
  const button =
    'grid size-11 place-items-center rounded-full bg-black/55 text-white hover:bg-black/80 disabled:opacity-50';
  return (
    <Overlay>
      <div
        ref={root}
        role='dialog'
        aria-modal
        aria-label={item.alt || 'Image'}
        tabIndex={-1}
        className='absolute inset-0 bg-black/92 outline-none'
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === 'Escape') onClose();
          if (event.key === 'ArrowRight') step(1);
          if (event.key === 'ArrowLeft') step(-1);
        }}
      >
        <Zoomable
          key={`${at} ${item.url}`}
          url={item.url}
          alt={item.alt}
          onStep={step}
          onTap={() => setBars(!bars)}
          onClose={onClose}
        />
        <div
          className={cn(
            'absolute inset-x-0 top-0 flex items-center gap-2 p-2 pt-[max(8px,var(--safe-top,0px))] transition-opacity',
            !bars && 'pointer-events-none opacity-0'
          )}
        >
          <button type='button' aria-label='Close' className={button} onClick={onClose}>
            <X size={24} />
          </button>
          <span className='min-w-0 flex-1 truncate text-center text-[14px] text-white/80'>
            {items.length > 1 ? `${at + 1} of ${items.length}` : ''}
          </span>
          {/^https:/.test(item.url) && (
            <button
              type='button'
              aria-label='Open in browser'
              className={button}
              onClick={() => openUrl(item.url)}
            >
              <ExternalLink size={21} />
            </button>
          )}
          <button
            type='button'
            aria-label={`Save ${nameOf(item)}`}
            className={button}
            disabled={saving}
            onClick={() => {
              setSaving(true);
              void saveToPhone(item).finally(() => setSaving(false));
            }}
          >
            <Download size={21} />
          </button>
        </div>
        {bars && at > 0 && (
          <button
            type='button'
            aria-label='Previous'
            className={cn(button, 'absolute top-1/2 left-2 -translate-y-1/2 pointer-coarse:hidden')}
            onClick={() => step(-1)}
          >
            <ChevronLeft size={26} />
          </button>
        )}
        {bars && at < items.length - 1 && (
          <button
            type='button'
            aria-label='Next'
            className={cn(button, 'absolute top-1/2 right-2 -translate-y-1/2 pointer-coarse:hidden')}
            onClick={() => step(1)}
          >
            <ChevronRight size={26} />
          </button>
        )}
      </div>
    </Overlay>
  );
}
