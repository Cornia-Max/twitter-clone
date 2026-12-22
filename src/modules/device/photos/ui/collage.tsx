import { useEffect, useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import { toast } from '@/os/api';
import { clock } from '@/kernel/clock';
import { vfs } from '@/kernel/vfs';
import { mimeOf } from '@/ui/mime';
import { freePath } from '@/ui/phone-files';
import { Btn, IconBtn, M3, TAP } from '../../shared/kit';
import { exifDate, writeExif } from '../exif';
import type { Rect } from '../geometry';

/** Shares of the sheet each picture gets, for two to six pictures. */
export const LAYOUTS: Record<number, Rect[][]> = {
  2: [
    [
      { x: 0, y: 0, w: 0.5, h: 1 },
      { x: 0.5, y: 0, w: 0.5, h: 1 }
    ],
    [
      { x: 0, y: 0, w: 1, h: 0.5 },
      { x: 0, y: 0.5, w: 1, h: 0.5 }
    ]
  ],
  3: [
    [
      { x: 0, y: 0, w: 0.62, h: 1 },
      { x: 0.62, y: 0, w: 0.38, h: 0.5 },
      { x: 0.62, y: 0.5, w: 0.38, h: 0.5 }
    ],
    [
      { x: 0, y: 0, w: 1, h: 0.58 },
      { x: 0, y: 0.58, w: 0.5, h: 0.42 },
      { x: 0.5, y: 0.58, w: 0.5, h: 0.42 }
    ]
  ],
  4: [
    [
      { x: 0, y: 0, w: 0.5, h: 0.5 },
      { x: 0.5, y: 0, w: 0.5, h: 0.5 },
      { x: 0, y: 0.5, w: 0.5, h: 0.5 },
      { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }
    ],
    [{ x: 0, y: 0, w: 1, h: 0.6 }, ...[0, 1, 2].map((i) => ({ x: i / 3, y: 0.6, w: 1 / 3, h: 0.4 }))]
  ],
  5: [
    [
      { x: 0, y: 0, w: 0.5, h: 0.6 },
      { x: 0.5, y: 0, w: 0.5, h: 0.6 },
      ...[0, 1, 2].map((i) => ({ x: i / 3, y: 0.6, w: 1 / 3, h: 0.4 }))
    ]
  ],
  6: [[0, 1, 2, 3, 4, 5].map((i) => ({ x: (i % 2) / 2, y: Math.floor(i / 2) / 3, w: 0.5, h: 1 / 3 }))]
};
const SHAPES: [string, number][] = [
  ['4:5', 0.8],
  ['1:1', 1],
  ['9:16', 9 / 16],
  ['3:2', 1.5]
];
const PAPER = ['#ffffff', '#131314', '#f6e7d8', '#c2e7ff'];

function draw(
  canvas: HTMLCanvasElement,
  pictures: ImageBitmap[],
  cells: Rect[],
  gap: number,
  paper: string
): void {
  const context = canvas.getContext('2d');
  if (!context) return;
  const { width, height } = canvas;
  context.fillStyle = paper;
  context.fillRect(0, 0, width, height);
  context.imageSmoothingQuality = 'high';
  cells.forEach((cell, i) => {
    const picture = pictures[i];
    if (!picture) return;
    const half = gap / 2;
    const [x, y] = [half + cell.x * (width - gap) + half, half + cell.y * (height - gap) + half];
    const [w, h] = [cell.w * (width - gap) - gap, cell.h * (height - gap) - gap];
    const k = Math.max(w / picture.width, h / picture.height);
    const [sw, sh] = [w / k, h / k];
    context.drawImage(picture, (picture.width - sw) / 2, (picture.height - sh) / 2, sw, sh, x, y, w, h);
  });
}

export function Collage({
  paths,
  onDone,
  onClose
}: {
  paths: string[];
  onDone: (path: string) => void;
  onClose: () => void;
}): React.JSX.Element {
  const [pictures, setPictures] = useState<ImageBitmap[]>();
  const [layout, setLayout] = useState(0);
  const [shape, setShape] = useState(0);
  const [paper, setPaper] = useState(PAPER[0]);
  const preview = useRef<HTMLCanvasElement>(null);
  const cells = LAYOUTS[paths.length]?.[layout] ?? LAYOUTS[2][0];
  const ratio = SHAPES[shape][1];
  const key = paths.join('\n');
  useEffect(() => {
    let alive = true;
    void Promise.all(
      key
        .split('\n')
        .map(async (path) =>
          createImageBitmap(
            new Blob([(await vfs.read('phone', path)) as Uint8Array<ArrayBuffer>], { type: mimeOf(path) })
          ).catch(() => null)
        )
    ).then((list) => alive && setPictures(list.filter((item) => !!item)));
    return () => void (alive = false);
  }, [key]);
  const size = useMemo(
    () => ({
      width: ratio >= 1 ? 1080 : Math.round(1080 * ratio),
      height: ratio >= 1 ? Math.round(1080 / ratio) : 1080
    }),
    [ratio]
  );
  useEffect(() => {
    if (preview.current && pictures) draw(preview.current, pictures, cells, 14, paper);
  }, [pictures, cells, paper, size]);

  const save = async (): Promise<void> => {
    if (!pictures) return;
    const canvas = document.createElement('canvas');
    canvas.width = size.width * 2;
    canvas.height = size.height * 2;
    draw(canvas, pictures, cells, 28, paper);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.93));
    if (!blob) return toast('Could not save the collage');
    const now = clock.now();
    const bytes = writeExif(new Uint8Array(await blob.arrayBuffer()), { takenAt: now });
    const path = await freePath(
      'phone',
      `/Pictures/Collages/COLLAGE_${exifDate(now).replace(/:/g, '').replace(' ', '_')}.jpg`
    );
    await vfs.write('phone', path, bytes);
    toast('Collage saved');
    onDone(path);
  };
  const chip = (on: boolean): string =>
    cn(
      'h-9 rounded-lg border px-4 text-sm font-medium',
      TAP,
      on ? 'border-transparent bg-(--active) text-(--on-active)' : 'border-(--line)'
    );
  return (
    <div className={cn(M3, 'absolute inset-0 z-20 flex flex-col bg-(--page)')}>
      <header className='flex h-16 shrink-0 items-center px-1'>
        <IconBtn icon='close' label='Close' onClick={onClose} />
        <h1 className='flex-1 px-2 text-xl'>Collage</h1>
        <Btn look='filled' className='mr-2' disabled={!pictures} onClick={() => void save()}>
          Save
        </Btn>
      </header>
      <div className='grid min-h-0 flex-1 place-items-center p-5'>
        <canvas
          ref={preview}
          {...size}
          aria-label='Preview of the collage'
          className='max-h-full max-w-full shadow-lg'
        />
      </div>
      <div className='flex shrink-0 flex-col gap-3 p-4'>
        {(LAYOUTS[paths.length]?.length ?? 0) > 1 && (
          <div className='flex justify-center gap-2'>
            {LAYOUTS[paths.length].map((cellsOf, i) => (
              <button
                key={i}
                type='button'
                aria-label={`Layout ${i + 1}`}
                aria-pressed={layout === i}
                onClick={() => setLayout(i)}
                className={cn(
                  'relative size-12 rounded-lg p-0',
                  layout === i ? 'text-(--primary)' : 'text-(--sub)'
                )}
              >
                {cellsOf.map((cell, j) => (
                  <span
                    key={j}
                    className='absolute rounded-[2px] border-2 border-current'
                    style={{
                      left: 3 + cell.x * 42,
                      top: 3 + cell.y * 42,
                      width: cell.w * 42 - 3,
                      height: cell.h * 42 - 3
                    }}
                  />
                ))}
              </button>
            ))}
          </div>
        )}
        <div className='flex justify-center gap-2'>
          {SHAPES.map(([name], i) => (
            <button
              key={name}
              type='button'
              aria-pressed={shape === i}
              onClick={() => setShape(i)}
              className={chip(shape === i)}
            >
              {name}
            </button>
          ))}
        </div>
        <div className='flex justify-center gap-3'>
          {PAPER.map((colour, i) => (
            <button
              key={colour}
              type='button'
              aria-label={['White', 'Black', 'Sand', 'Sky'][i]}
              aria-pressed={paper === colour}
              onClick={() => setPaper(colour)}
              className={cn(
                'size-9 rounded-full border border-(--line)',
                paper === colour && 'outline-3 outline-offset-2 outline-(--primary)'
              )}
              style={{ background: colour }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
