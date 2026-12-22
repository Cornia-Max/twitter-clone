import { useEffect, useRef, useState } from 'react';
import { clamp } from '@/kernel/rng';
import { canvas, seesThrough, SIDE } from '../engine/logo';
import { Primary, Quiet, Sheet } from './parts';

interface View {
  scale: number;
  x: number;
  y: number;
}
const BOX = 300;
/** Half the box: a wide logo has to fit into a square with room to spare. */
const ROOM = 0.72;

/** Cut to a square by moving and pinching. The circle shows what profile pictures leave of it. */
export function CropDialog({
  picture,
  onDone,
  onClose
}: {
  picture: HTMLCanvasElement;
  onDone: (square: HTMLCanvasElement) => void;
  onClose: () => void;
}): React.JSX.Element {
  const [clear] = useState(() => seesThrough(picture));
  const cover = BOX / Math.min(picture.width, picture.height);
  const contain = BOX / Math.max(picture.width, picture.height);
  const least = contain * ROOM;
  const most = Math.max(cover * 5, least * 5);
  const whole = clear || picture.width > picture.height * 1.4 || picture.height > picture.width * 1.4;
  const [view, setView] = useState<View>({ scale: whole ? contain : cover, x: 0, y: 0 });
  const box = useRef<HTMLDivElement>(null);
  const shown = useRef<HTMLCanvasElement>(null);
  const fingers = useRef(new Map<number, { x: number; y: number }>());

  useEffect(() => {
    const context = shown.current?.getContext('2d');
    if (!context) return;
    paint(context, picture, view, clear, 2);
  }, [picture, view, clear]);

  const settle = ({ scale, x, y }: View): View => {
    const next = clamp(scale, least, most);
    // At least half of the picture stays in sight.
    const [w, h] = [(picture.width * next) / 2, (picture.height * next) / 2];
    return { scale: next, x: clamp(x, -w, w), y: clamp(y, -h, h) };
  };
  const zoom = (factor: number, at = { x: 0, y: 0 }): void =>
    setView((v) => {
      const scale = clamp(v.scale * factor, least, most);
      const real = scale / v.scale;
      return settle({ scale, x: at.x - (at.x - v.x) * real, y: at.y - (at.y - v.y) * real });
    });
  const place = (event: { clientX: number; clientY: number }): { x: number; y: number } => {
    const rect = box.current!.getBoundingClientRect();
    const unit = BOX / rect.width;
    return {
      x: (event.clientX - rect.left - rect.width / 2) * unit,
      y: (event.clientY - rect.top - rect.height / 2) * unit
    };
  };
  const move = (event: React.PointerEvent): void => {
    const before = fingers.current.get(event.pointerId);
    if (!before) return;
    const now = place(event);
    const [other] = [...fingers.current].filter(([id]) => id !== event.pointerId).map(([, at]) => at);
    fingers.current.set(event.pointerId, now);
    if (!other) return setView((v) => settle({ ...v, x: v.x + now.x - before.x, y: v.y + now.y - before.y }));
    const apart = (a: { x: number; y: number }): number => Math.hypot(a.x - other.x, a.y - other.y) || 1;
    zoom(apart(now) / apart(before), { x: (now.x + other.x) / 2, y: (now.y + other.y) / 2 });
    setView((v) => settle({ ...v, x: v.x + (now.x - before.x) / 2, y: v.y + (now.y - before.y) / 2 }));
  };
  const zoomRef = useRef(zoom);
  useEffect(() => void (zoomRef.current = zoom));
  // React listens passively, and the page would scroll.
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const wheel = (event: WheelEvent): void => {
      event.preventDefault();
      zoomRef.current(Math.exp(-event.deltaY / 400), place(event));
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, []);

  const use = (): void => {
    const [square, context] = canvas(SIDE);
    paint(context, picture, view, clear, SIDE / BOX);
    onDone(square);
  };
  const share = Math.log(view.scale / least) / Math.log(most / least);
  return (
    <Sheet title='Move and pinch to fit' label='Fit your logo' onClose={onClose} className='px-6'>
      <div
        ref={box}
        className='relative mx-auto mt-5 aspect-square w-full max-w-[300px] cursor-grab touch-none overflow-hidden rounded-[28px] bg-[conic-gradient(#e3e6eb_25%,#fff_0_50%,#e3e6eb_0_75%,#fff_0)] bg-size-[20px_20px] active:cursor-grabbing'
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          fingers.current.set(event.pointerId, place(event));
        }}
        onPointerMove={move}
        onPointerUp={(event) => fingers.current.delete(event.pointerId)}
        onPointerCancel={(event) => fingers.current.delete(event.pointerId)}
      >
        <canvas ref={shown} width={BOX * 2} height={BOX * 2} className='absolute inset-0 size-full' />
        <span className='pointer-events-none absolute inset-0 rounded-full border-2 border-white mix-blend-difference' />
      </div>
      <input
        type='range'
        aria-label='Size'
        min={0}
        max={1}
        step={0.005}
        value={share}
        onChange={(event) => {
          const scale = least * (most / least) ** Number(event.target.value);
          setView((v) => settle({ scale, x: (v.x * scale) / v.scale, y: (v.y * scale) / v.scale }));
        }}
        className='mx-auto mt-5 block h-8 w-full max-w-[300px] accent-(--go)'
      />
      <div className='mt-4 flex gap-3'>
        <Quiet className='flex-1' onClick={onClose}>
          Cancel
        </Quiet>
        <Primary className='flex-1' onClick={use}>
          Use this
        </Primary>
      </div>
    </Sheet>
  );
}

function paint(
  context: CanvasRenderingContext2D,
  picture: HTMLCanvasElement,
  view: View,
  clear: boolean,
  unit: number
): void {
  const side = BOX * unit;
  context.clearRect(0, 0, side, side);
  if (!clear) {
    // A photo or a boxed logo goes on in its own edge colour where it does not reach.
    const [r, g, b] = edgeOf(picture);
    context.fillStyle = `rgb(${r} ${g} ${b})`;
    context.fillRect(0, 0, side, side);
  }
  const [w, h] = [picture.width * view.scale * unit, picture.height * view.scale * unit];
  context.imageSmoothingQuality = 'high';
  context.drawImage(picture, side / 2 + view.x * unit - w / 2, side / 2 + view.y * unit - h / 2, w, h);
}

const edges = new WeakMap<HTMLCanvasElement, [number, number, number]>();
function edgeOf(picture: HTMLCanvasElement): [number, number, number] {
  const known = edges.get(picture);
  if (known) return known;
  const { data } = picture.getContext('2d')!.getImageData(0, 0, 1, 1);
  const edge: [number, number, number] = [data[0], data[1], data[2]];
  edges.set(picture, edge);
  return edge;
}
