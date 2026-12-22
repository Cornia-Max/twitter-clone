import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import { onBack, toast } from '@/os/api';
import { basename, dirname, vfs } from '@/kernel/vfs';
import { useSize } from '@/ui/gestures';
import { extensionOf, mimeOf } from '@/ui/mime';
import { freePath } from '@/ui/phone-files';
import { Spinner } from '@/ui/spinner';
import { Alert, Btn, Icon, IconBtn, M3, TAP } from '../../shared/kit';
import { readExif, writeExif } from '../exif';
import {
  cropTo,
  dragCrop,
  drawShaped,
  flipRect,
  isUntouched,
  outputSize,
  turnedSize,
  turnRect,
  UNTOUCHED,
  WHOLE
} from '../geometry';
import { nameTime } from '../library';
import { develop, enhance, filterOf, FILTERS, isNeutral, NEUTRAL } from '../pixels';
import type { Handle, Rect, Shape } from '../geometry';
import type { Adjust } from '../pixels';
import type { IconName } from '../../shared/kit';

const PREVIEW = 1100;
/** Larger pictures are saved at this size: a phone's canvas cannot hold more. */
const LARGEST = 24e6;

interface Edit {
  shape: Shape;
  adjust: Adjust;
  filter: string;
  strength: number;
}
const START: Edit = { shape: UNTOUCHED, adjust: NEUTRAL, filter: 'none', strength: 100 };
const isStart = (edit: Edit): boolean =>
  isUntouched(edit.shape) && isNeutral(edit.adjust) && edit.filter === 'none';

const SLIDERS: [keyof Adjust, string, IconName, two: boolean][] = [
  ['brightness', 'Brightness', 'brightness_6', true],
  ['contrast', 'Contrast', 'contrast', true],
  ['white', 'White point', 'light_mode', true],
  ['highlights', 'Highlights', 'exposure', true],
  ['shadows', 'Shadows', 'tonality', true],
  ['black', 'Black point', 'dark_mode', true],
  ['saturation', 'Saturation', 'palette', true],
  ['warmth', 'Warmth', 'thermostat', true],
  ['tint', 'Tint', 'colorize', true],
  ['pop', 'Pop', 'filter_b_and_w', false],
  ['sharpen', 'Sharpen', 'deblur', false],
  ['vignette', 'Vignette', 'vignette', true]
];
const ASPECTS: [string, number | null | 'own', IconName][] = [
  ['Free', null, 'crop_free'],
  ['Original', 'own', 'photo'],
  ['Square', 1, 'crop_square'],
  ['5:4', 5 / 4, 'crop_5_4'],
  ['4:3', 4 / 3, 'crop_landscape'],
  ['3:2', 3 / 2, 'crop_3_2'],
  ['16:9', 16 / 9, 'crop_16_9'],
  ['9:16', 9 / 16, 'crop_portrait']
];
const TABS = ['Suggestions', 'Crop', 'Adjust', 'Filters'] as const;
type Tab = (typeof TABS)[number];

function render(source: ImageBitmap, edit: Edit, scale: number, whole: boolean): HTMLCanvasElement {
  const shape = whole ? { ...edit.shape, crop: WHOLE } : edit.shape;
  const size = outputSize(source.width, source.height, shape);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(size.width * scale));
  canvas.height = Math.max(1, Math.round(size.height * scale));
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  drawShaped(context, source, source.width, source.height, shape, scale);
  if (!isNeutral(edit.adjust) || edit.filter !== 'none') {
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    develop(pixels, edit.adjust, filterOf(edit.filter), edit.strength / 100);
    context.putImageData(pixels, 0, 0);
  }
  return canvas;
}

function Slider({
  value,
  two,
  label,
  onChange,
  max = 100
}: {
  value: number;
  two: boolean;
  label: string;
  onChange: (value: number) => void;
  max?: number;
}): React.JSX.Element {
  const low = two ? -max : 0;
  const at = ((value - low) / (max - low)) * 100;
  const zero = two ? 50 : 0;
  return (
    <div className='relative mx-auto h-12 w-full max-w-md'>
      <span className='absolute top-1/2 right-0 left-0 h-1 -translate-y-1/2 rounded-full bg-white/25' />
      <span
        className='absolute top-1/2 h-1 -translate-y-1/2 rounded-full bg-[#A8C7FA]'
        style={{ left: `${Math.min(zero, at)}%`, width: `${Math.abs(at - zero)}%` }}
      />
      {two && <span className='absolute top-1/2 left-1/2 size-1.5 -translate-1/2 rounded-full bg-white/70' />}
      <span
        className='pointer-events-none absolute top-1/2 size-5 -translate-1/2 rounded-full bg-[#A8C7FA] shadow'
        style={{ left: `${at}%` }}
      />
      <input
        type='range'
        aria-label={label}
        min={low}
        max={max}
        value={value}
        onChange={(event) => {
          const next = Number(event.target.value);
          onChange(two && Math.abs(next) < max * 0.03 ? 0 : next);
        }}
        className='absolute inset-0 w-full cursor-pointer opacity-0'
      />
    </div>
  );
}

function CropFrame({
  rect,
  ratio,
  onChange,
  onDone
}: {
  rect: Rect;
  ratio: number | null;
  onChange: (rect: Rect) => void;
  onDone: () => void;
}): React.JSX.Element {
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    handle: Handle;
    x: number;
    y: number;
    from: Rect;
    width: number;
    height: number;
  } | null>(null);
  const grab = (handle: Handle) => (event: React.PointerEvent) => {
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const frame = box.current!.getBoundingClientRect();
    drag.current = {
      handle,
      x: event.clientX,
      y: event.clientY,
      from: rect,
      width: frame.width,
      height: frame.height
    };
  };
  const move = (event: React.PointerEvent): void => {
    const d = drag.current;
    if (d)
      onChange(
        dragCrop(d.from, d.handle, (event.clientX - d.x) / d.width, (event.clientY - d.y) / d.height, ratio)
      );
  };
  const drop = (): void => {
    if (drag.current) onDone();
    drag.current = null;
  };
  const on = { onPointerMove: move, onPointerUp: drop, onPointerCancel: drop };
  const edges: [Handle, string][] = [
    ['n', 'inset-x-6 -top-3 h-6 cursor-ns-resize'],
    ['s', 'inset-x-6 -bottom-3 h-6 cursor-ns-resize'],
    ['w', 'inset-y-6 -left-3 w-6 cursor-ew-resize'],
    ['e', 'inset-y-6 -right-3 w-6 cursor-ew-resize']
  ];
  const corners: [Handle, string, string][] = [
    ['nw', '-top-4 -left-4 cursor-nwse-resize', 'top-3 left-3 border-t-4 border-l-4'],
    ['ne', '-top-4 -right-4 cursor-nesw-resize', 'top-3 right-3 border-t-4 border-r-4'],
    ['sw', '-bottom-4 -left-4 cursor-nesw-resize', 'bottom-3 left-3 border-b-4 border-l-4'],
    ['se', '-right-4 -bottom-4 cursor-nwse-resize', 'right-3 bottom-3 border-r-4 border-b-4']
  ];
  const share = (n: number): string => `${n * 100}%`;
  return (
    <div ref={box} className='absolute inset-0 touch-none'>
      <div
        role='group'
        aria-label='Crop frame'
        {...on}
        onPointerDown={grab('move')}
        className='absolute cursor-move shadow-[0_0_0_9999px_rgb(0_0_0/0.62)] ring-1 ring-white'
        style={{ left: share(rect.x), top: share(rect.y), width: share(rect.w), height: share(rect.h) }}
      >
        {[1, 2].map((n) => (
          <span key={n}>
            <span className='absolute inset-y-0 w-px bg-white/45' style={{ left: `${(n * 100) / 3}%` }} />
            <span className='absolute inset-x-0 h-px bg-white/45' style={{ top: `${(n * 100) / 3}%` }} />
          </span>
        ))}
        {edges.map(([handle, className]) => (
          <span key={handle} {...on} onPointerDown={grab(handle)} className={cn('absolute', className)} />
        ))}
        {corners.map(([handle, className, look]) => (
          <span
            key={handle}
            data-handle={handle}
            {...on}
            onPointerDown={grab(handle)}
            className={cn('absolute size-11', className)}
          >
            <span className={cn('absolute size-5 border-white', look)} />
          </span>
        ))}
      </div>
    </div>
  );
}

function FilterChip({
  source,
  id,
  name,
  on,
  onClick
}: {
  source: ImageBitmap;
  id: string;
  name: string;
  on: boolean;
  onClick: () => void;
}): React.JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const target = canvas.current;
    const context = target?.getContext('2d', { willReadFrequently: true });
    if (!target || !context) return;
    const side = Math.min(source.width, source.height);
    context.drawImage(
      source,
      (source.width - side) / 2,
      (source.height - side) / 2,
      side,
      side,
      0,
      0,
      72,
      72
    );
    if (id === 'none') return;
    const pixels = context.getImageData(0, 0, 72, 72);
    develop(pixels, NEUTRAL, filterOf(id));
    context.putImageData(pixels, 0, 0);
  }, [source, id]);
  return (
    <button
      type='button'
      aria-pressed={on}
      onClick={onClick}
      className='flex w-18 shrink-0 flex-col items-center gap-1.5 text-xs'
    >
      <canvas
        ref={canvas}
        width={72}
        height={72}
        className={cn('size-18 rounded-2xl', on && 'outline-3 outline-offset-2 outline-[#A8C7FA]')}
      />
      <span className={cn(on ? 'text-[#A8C7FA]' : 'text-white/80')}>{name}</span>
    </button>
  );
}

export function Editor({
  volume,
  path,
  onDone,
  onClose
}: {
  volume: string;
  path: string;
  onDone: (path: string) => void;
  onClose: () => void;
}): React.JSX.Element {
  const [source, setSource] = useState<{ full: ImageBitmap; small: ImageBitmap } | null>();
  const [past, setPast] = useState<Edit[]>([START]);
  const [step, setStep] = useState(0);
  const [live, setLive] = useState<Edit>(START);
  const [tab, setTab] = useState<Tab>('Suggestions');
  const [slider, setSlider] = useState<keyof Adjust>('brightness');
  const [aspect, setAspect] = useState('Free');
  const [compare, setCompare] = useState(false);
  const [asking, setAsking] = useState(false);
  const [saving, setSaving] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const room = useSize(stage);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const blob = new Blob([(await vfs.read(volume, path)) as Uint8Array<ArrayBuffer>], {
          type: mimeOf(path)
        });
        let full: ImageBitmap;
        if (mimeOf(path) === 'image/svg+xml') {
          const image = new Image();
          image.src = URL.createObjectURL(blob);
          await image.decode();
          const k = 1600 / Math.max(image.naturalWidth || 1600, image.naturalHeight || 1);
          full = await createImageBitmap(image, {
            resizeWidth: Math.round((image.naturalWidth || 1600) * k),
            resizeHeight: Math.round((image.naturalHeight || 1200) * k)
          });
          URL.revokeObjectURL(image.src);
        } else full = await createImageBitmap(blob);
        const k = Math.min(1, PREVIEW / Math.max(full.width, full.height));
        const small = await createImageBitmap(full, {
          resizeWidth: Math.max(1, Math.round(full.width * k)),
          resizeHeight: Math.max(1, Math.round(full.height * k)),
          resizeQuality: 'high'
        });
        if (alive) setSource({ full, small });
      } catch {
        if (alive) setSource(null);
      }
    })();
    return () => void (alive = false);
  }, [volume, path]);

  const commit = useCallback(
    (next: Edit): void => {
      setLive(next);
      setPast((list) => [...list.slice(0, step + 1), next].slice(-60));
      setStep((n) => Math.min(59, n + 1));
    },
    [step]
  );
  /** For sliders and handles: shows at once, one step of history when the finger lifts. */
  const settle = useCallback((): void => {
    if (past[step] !== live) commit(live);
  }, [past, step, live, commit]);
  const jump = (to: number): void => {
    setStep(to);
    setLive(past[to]);
  };
  const changed = !isStart(live);
  const leave = useCallback((): void => (changed ? setAsking(true) : onClose()), [changed, onClose]);
  useEffect(() => onBack(() => (leave(), true)), [leave]);

  const cropping = tab === 'Crop';
  const shown = compare ? START : live;
  const size = useMemo(() => {
    if (!source) return { width: 0, height: 0 };
    const { small } = source;
    const out = outputSize(
      small.width,
      small.height,
      cropping && !compare ? { ...shown.shape, crop: WHOLE } : shown.shape
    );
    const k = Math.min((room.width - 32) / out.width, (room.height - 32) / out.height);
    return { width: out.width * k, height: out.height * k };
  }, [source, shown.shape, cropping, compare, room.width, room.height]);

  useEffect(() => {
    if (!source) return;
    const frame = requestAnimationFrame(() => {
      const target = canvas.current;
      if (!target) return;
      const made = render(source.small, shown, 1, cropping && !compare);
      target.width = made.width;
      target.height = made.height;
      target.getContext('2d')?.drawImage(made, 0, 0);
    });
    return () => cancelAnimationFrame(frame);
  }, [source, shown, cropping, compare]);

  const suggestions = useMemo(() => {
    if (!source) return [];
    const { small } = source;
    const probe = document.createElement('canvas');
    probe.width = probe.height = 96;
    const context = probe.getContext('2d', { willReadFrequently: true })!;
    context.drawImage(small, 0, 0, 96, 96);
    const auto = enhance(context.getImageData(0, 0, 96, 96));
    return [
      {
        name: 'Enhance',
        icon: 'auto_awesome' as const,
        edit: { adjust: auto, filter: 'none', strength: 100 }
      },
      {
        name: 'Warm',
        icon: 'wb_sunny' as const,
        edit: { adjust: { ...auto, warmth: 34 }, filter: 'none', strength: 100 }
      },
      {
        name: 'Cool',
        icon: 'water_drop' as const,
        edit: { adjust: { ...auto, warmth: -30, contrast: 8 }, filter: 'none', strength: 100 }
      },
      {
        name: 'Dynamic',
        icon: 'gradient' as const,
        edit: {
          adjust: { ...auto, highlights: -38, shadows: 36, saturation: 22, pop: 46 },
          filter: 'none',
          strength: 100
        }
      },
      {
        name: 'B&W',
        icon: 'filter_b_and_w' as const,
        edit: { adjust: NEUTRAL, filter: 'onyx', strength: 80 }
      }
    ];
  }, [source]);

  const save = async (): Promise<void> => {
    if (!source) return;
    setSaving(true);
    // Lets the spinner appear before the work begins.
    await new Promise((done) => setTimeout(done, 40));
    try {
      const out = outputSize(source.full.width, source.full.height, live.shape);
      const made = render(
        source.full,
        live,
        Math.min(1, Math.sqrt(LARGEST / (out.width * out.height))),
        false
      );
      const keepsAlpha = /^(png|webp|svg|gif)$/.test(extensionOf(path));
      const blob = await new Promise<Blob>((resolve, reject) =>
        made.toBlob(
          (value) => (value ? resolve(value) : reject(new Error('empty'))),
          keepsAlpha ? 'image/png' : 'image/jpeg',
          0.93
        )
      );
      let bytes: Uint8Array = new Uint8Array(await blob.arrayBuffer());
      if (!keepsAlpha) {
        const old = readExif(await vfs.read(volume, path));
        const stat = await vfs.stat(volume, path);
        bytes = writeExif(bytes, { ...old, takenAt: old.takenAt ?? nameTime(basename(path)) ?? stat?.mtime });
      }
      const dir = volume === 'phone' ? dirname(path) : '/Pictures';
      const stem = basename(path)
        .replace(/\.\w+$/, '')
        .replace(/~\d+$/, '');
      let n = 2;
      while (await vfs.exists('phone', `${dir}/${stem}~${n}.${keepsAlpha ? 'png' : 'jpg'}`)) n++;
      const target = await freePath('phone', `${dir}/${stem}~${n}.${keepsAlpha ? 'png' : 'jpg'}`);
      await vfs.write('phone', target, bytes);
      toast('Copy saved');
      onDone(target);
    } catch {
      setSaving(false);
      toast('Could not save. There may not be enough storage left.');
    }
  };

  const setShape = (shape: Shape): void => commit({ ...live, shape });
  const ratioFor = (name: string, shape: Shape): number | null => {
    if (!source) return null;
    const turned = turnedSize(source.small.width, source.small.height, shape.turns);
    const wanted = ASPECTS.find(([label]) => label === name)?.[1] ?? null;
    if (wanted === null) return null;
    return (wanted === 'own' ? turned.width / turned.height : wanted) / (turned.width / turned.height);
  };

  if (source === null)
    return (
      <div className='grid h-full place-items-center bg-black p-8 text-center text-white'>
        <div>
          <p>This picture cannot be edited.</p>
          <Btn onClick={onClose} className='mt-3 text-[#A8C7FA]!'>
            Back
          </Btn>
        </div>
      </div>
    );

  return (
    <div className={cn(M3, 'dark @container absolute inset-0 z-20 flex flex-col bg-black text-white')}>
      <header className='flex h-14 shrink-0 items-center px-1'>
        <IconBtn icon='close' label='Close editor' onClick={leave} />
        <span className='flex-1' />
        <IconBtn icon='undo' label='Undo' disabled={step === 0} onClick={() => jump(step - 1)} />
        <IconBtn icon='redo' label='Redo' disabled={step >= past.length - 1} onClick={() => jump(step + 1)} />
        <Btn
          look='filled'
          disabled={!changed || saving || !source}
          onClick={() => void save()}
          className='mx-2 bg-[#A8C7FA]! text-[#062E6F]!'
        >
          {saving ? 'Saving' : 'Save copy'}
        </Btn>
      </header>
      <div ref={stage} className='relative min-h-0 flex-1 overflow-hidden'>
        {!source || saving ? (
          <div className='absolute inset-0 z-10 grid place-items-center'>
            <Spinner variant='android' size={40} />
          </div>
        ) : null}
        <div className='absolute top-1/2 left-1/2 -translate-1/2' style={size}>
          <canvas
            ref={canvas}
            aria-label={`Preview of ${basename(path)}`}
            className={cn('h-full w-full touch-none', !cropping && 'cursor-pointer')}
            onPointerDown={() => !cropping && setCompare(true)}
            onPointerUp={() => setCompare(false)}
            onPointerLeave={() => setCompare(false)}
          />
          {cropping && !compare && source && (
            <CropFrame
              rect={live.shape.crop}
              ratio={ratioFor(aspect, live.shape)}
              onChange={(crop) => setLive({ ...live, shape: { ...live.shape, crop } })}
              onDone={settle}
            />
          )}
        </div>
        {compare && (
          <span className='absolute top-2 left-1/2 -translate-x-1/2 rounded-full bg-black/60 px-3 py-1 text-xs'>
            Original
          </span>
        )}
      </div>

      <div className='shrink-0 pb-2'>
        <div className='flex min-h-36 flex-col justify-center'>
          {tab === 'Suggestions' && (
            <div className='flex justify-start gap-3 overflow-x-auto px-4 [scrollbar-width:none] @2xl:justify-center'>
              {suggestions.map(({ name, icon, edit }) => {
                const on =
                  JSON.stringify({ adjust: live.adjust, filter: live.filter, strength: live.strength }) ===
                  JSON.stringify(edit);
                return (
                  <button
                    key={name}
                    type='button'
                    aria-pressed={on}
                    onClick={() =>
                      commit({ ...live, ...(on ? { adjust: NEUTRAL, filter: 'none', strength: 100 } : edit) })
                    }
                    className={cn(
                      'flex h-24 w-24 shrink-0 flex-col items-center justify-center gap-2 rounded-2xl text-sm',
                      TAP,
                      on ? 'bg-[#A8C7FA] text-[#062E6F]' : 'bg-white/12'
                    )}
                  >
                    <Icon name={icon} /> {name}
                  </button>
                );
              })}
            </div>
          )}
          {tab === 'Crop' && (
            <>
              <div className='flex items-center gap-1 px-4'>
                <IconBtn
                  icon='rotate_90_degrees_ccw'
                  label='Rotate left'
                  onClick={() =>
                    setShape({
                      ...live.shape,
                      turns: ((live.shape.turns + (live.shape.flip ? 3 : 1)) % 4) as Shape['turns'],
                      crop: turnRect(live.shape.crop)
                    })
                  }
                />
                <div className='min-w-0 flex-1' onPointerUp={settle} onKeyUp={settle}>
                  <Slider
                    label='Straighten'
                    two
                    max={45}
                    value={live.shape.angle}
                    onChange={(angle) => setLive({ ...live, shape: { ...live.shape, angle } })}
                  />
                </div>
                <span className='w-9 text-right text-xs tabular-nums'>{live.shape.angle}°</span>
                <IconBtn
                  icon='flip'
                  label='Flip'
                  onClick={() =>
                    setShape({
                      ...live.shape,
                      flip: !live.shape.flip,
                      angle: -live.shape.angle,
                      crop: flipRect(live.shape.crop)
                    })
                  }
                />
              </div>
              <div className='flex justify-start gap-1 overflow-x-auto px-3 pt-1 [scrollbar-width:none] @2xl:justify-center'>
                {ASPECTS.map(([name, , icon]) => (
                  <button
                    key={name}
                    type='button'
                    aria-pressed={aspect === name}
                    onClick={() => {
                      setAspect(name);
                      if (!source || name === 'Free') return;
                      const turned = turnedSize(source.small.width, source.small.height, live.shape.turns);
                      const ratio = ratioFor(name, live.shape)!;
                      setShape({
                        ...live.shape,
                        crop: cropTo((ratio * turned.width) / turned.height, turned.width, turned.height)
                      });
                    }}
                    className={cn(
                      'flex h-15 w-17 shrink-0 flex-col items-center justify-center gap-1 rounded-xl text-xs',
                      TAP,
                      aspect === name && 'text-[#A8C7FA]'
                    )}
                  >
                    <Icon name={icon} size={22} /> {name}
                  </button>
                ))}
              </div>
            </>
          )}
          {tab === 'Adjust' && (
            <>
              <div className='px-10' onPointerUp={settle} onKeyUp={settle}>
                <p className='text-center text-xs text-white/80 tabular-nums'>
                  {SLIDERS.find(([key]) => key === slider)?.[1]}{' '}
                  {live.adjust[slider] !== 0 && live.adjust[slider]}
                </p>
                <Slider
                  label={SLIDERS.find(([key]) => key === slider)![1]}
                  two={SLIDERS.find(([key]) => key === slider)![3]}
                  value={live.adjust[slider]}
                  onChange={(value) => setLive({ ...live, adjust: { ...live.adjust, [slider]: value } })}
                />
              </div>
              <div className='flex gap-2 overflow-x-auto px-3 [scrollbar-width:none] @3xl:justify-center'>
                {SLIDERS.map(([key, name, icon]) => (
                  <button
                    key={key}
                    type='button'
                    aria-pressed={slider === key}
                    onClick={() => setSlider(key)}
                    className='flex w-18 shrink-0 flex-col items-center gap-1 text-xs'
                  >
                    <span
                      className={cn(
                        'grid size-12 place-items-center rounded-full border-2',
                        TAP,
                        slider === key ? 'bg-[#A8C7FA] text-[#062E6F]' : 'bg-white/12',
                        live.adjust[key] ? 'border-[#A8C7FA]' : 'border-transparent'
                      )}
                    >
                      <Icon name={icon} size={22} />
                    </span>
                    <span className='truncate'>{name}</span>
                  </button>
                ))}
              </div>
            </>
          )}
          {tab === 'Filters' && source && (
            <>
              {live.filter !== 'none' && (
                <div className='px-10' onPointerUp={settle} onKeyUp={settle}>
                  <Slider
                    label='Strength'
                    two={false}
                    value={live.strength}
                    onChange={(strength) => setLive({ ...live, strength })}
                  />
                </div>
              )}
              <div className='flex gap-3 overflow-x-auto px-4 py-1 [scrollbar-width:none]'>
                {FILTERS.map(({ id, name }) => (
                  <FilterChip
                    key={id}
                    source={source.small}
                    id={id}
                    name={name}
                    on={live.filter === id}
                    onClick={() => commit({ ...live, filter: id, strength: 100 })}
                  />
                ))}
              </div>
            </>
          )}
        </div>
        <div role='tablist' className='mt-2 flex justify-center gap-1 text-sm font-medium'>
          {TABS.map((name) => (
            <button
              key={name}
              type='button'
              role='tab'
              aria-selected={tab === name}
              onClick={() => setTab(name)}
              className={cn(
                'h-10 rounded-full px-4',
                TAP,
                tab === name ? 'bg-white/15 text-white' : 'text-white/70'
              )}
            >
              {name}
            </button>
          ))}
        </div>
      </div>
      <Alert
        open={asking}
        onClose={() => setAsking(false)}
        title='Discard edits?'
        actions={
          <>
            <Btn onClick={() => setAsking(false)}>Keep editing</Btn>
            <Btn look='danger' onClick={onClose}>
              Discard
            </Btn>
          </>
        }
      >
        Your changes to {basename(path)} have not been saved.
      </Alert>
    </div>
  );
}
