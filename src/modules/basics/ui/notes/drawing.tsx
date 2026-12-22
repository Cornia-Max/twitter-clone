import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { newId } from '@/kernel/ids';
import { vfs } from '@/kernel/vfs';
import { useSize } from '@/ui/gestures';
import { Overlay } from '@/os/surface';
import { freePath, PHONE } from '@/ui/phone-files';
import { vfsUrl } from '@/ui/media';
import { Btn, IconBtn, usePalette } from '../kit';
import { ask } from '../root';
import type { MediaItem } from '@/contracts/common';

type Tool = 'pen' | 'marker' | 'eraser';
interface Stroke {
  tool: Tool;
  color: string;
  points: [number, number][];
}
const WIDTH: Record<Tool, number> = { pen: 3, marker: 16, eraser: 28 };
const INKS = ['#1F1F1F', '#D93025', '#F29900', '#188038', '#1A73E8', '#9334E6'];

function paint(canvas: HTMLCanvasElement, strokes: Stroke[], scale: number): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const { tool, color, points } of strokes) {
    ctx.globalAlpha = tool === 'marker' ? 0.4 : 1;
    ctx.strokeStyle = tool === 'eraser' ? '#FFFFFF' : color;
    ctx.lineWidth = WIDTH[tool];
    ctx.beginPath();
    const [first, ...rest] = points;
    ctx.moveTo(...first);
    rest.forEach(([x, y], i) => {
      const [nx, ny] = rest[i + 1] ?? [x, y];
      ctx.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
    });
    if (!rest.length) ctx.lineTo(first[0] + 0.1, first[1]);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function Board({ close }: { close: (item?: MediaItem) => void }): React.JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const { width, height } = useSize(box);
  const [tool, setTool] = useState<Tool>('pen');
  const [ink, setInk] = useState(INKS[0]);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [undone, setUndone] = useState<Stroke[]>([]);
  const scale = globalThis.devicePixelRatio || 1;
  useEffect(() => {
    if (canvas.current && width) paint(canvas.current, strokes, scale);
  }, [strokes, width, height, scale]);

  const point = (event: React.PointerEvent): [number, number] => {
    const { x, y } = event.currentTarget.getBoundingClientRect();
    return [event.clientX - x, event.clientY - y];
  };
  const save = async (): Promise<void> => {
    if (!strokes.length || !canvas.current) return close();
    const blob = await new Promise<Blob | null>((done) => canvas.current?.toBlob(done, 'image/png'));
    if (!blob) return close();
    const path = await freePath(PHONE, '/Pictures/Keep/drawing.png');
    await vfs.write(PHONE, path, new Uint8Array(await blob.arrayBuffer()));
    close({
      id: newId('media'),
      kind: 'image',
      url: vfsUrl(PHONE, path),
      width: Math.round(width),
      height: Math.round(height),
      alt: 'Drawing',
      provenance: 'player'
    });
  };
  return (
    <Overlay>
      <div
        role='dialog'
        aria-label='Drawing'
        className={cn(usePalette(), 'absolute inset-0 flex flex-col bg-(--page)')}
      >
        <header className='flex h-16 shrink-0 items-center px-1'>
          <IconBtn icon='arrow_back' label='Discard drawing' onClick={() => close()} />
          <span className='flex-1' />
          <IconBtn
            icon='undo'
            label='Undo'
            disabled={!strokes.length}
            onClick={() => {
              setUndone([...undone, ...strokes.slice(-1)]);
              setStrokes(strokes.slice(0, -1));
            }}
          />
          <IconBtn
            icon='redo'
            label='Redo'
            disabled={!undone.length}
            onClick={() => {
              setStrokes([...strokes, ...undone.slice(-1)]);
              setUndone(undone.slice(0, -1));
            }}
          />
          <Btn look='filled' className='mx-2' onClick={() => void save()}>
            Save
          </Btn>
        </header>
        <div ref={box} className='min-h-0 flex-1 bg-white'>
          <canvas
            ref={canvas}
            aria-label='Canvas'
            width={Math.round(width * scale)}
            height={Math.round(height * scale)}
            style={{ width, height }}
            className='block cursor-crosshair touch-none'
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              setUndone([]);
              const at = point(event);
              setStrokes((s) => [...s, { tool, color: ink, points: [at] }]);
            }}
            onPointerMove={(event) => {
              if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
              const at = point(event);
              setStrokes((s) => [
                ...s.slice(0, -1),
                ...s.slice(-1).map((last) => ({ ...last, points: [...last.points, at] }))
              ]);
            }}
          />
        </div>
        <footer className='flex h-20 shrink-0 items-center justify-center gap-1 px-2'>
          {(
            [
              ['pen', 'edit', 'Pen'],
              ['marker', 'brush', 'Highlighter'],
              ['eraser', 'ink_eraser', 'Eraser']
            ] as const
          ).map(([name, icon, label]) => (
            <IconBtn
              key={name}
              icon={icon}
              label={label}
              pressed={tool === name}
              onClick={() => setTool(name)}
              className={cn(tool === name && 'bg-(--active) text-(--on-active)')}
            />
          ))}
          <span className='mx-2 h-8 border-l border-(--line)' />
          {INKS.map((color, i) => (
            <button
              key={color}
              type='button'
              aria-label={['Black', 'Red', 'Orange', 'Green', 'Blue', 'Purple'][i]}
              aria-pressed={ink === color}
              onClick={() => (setInk(color), tool === 'eraser' && setTool('pen'))}
              className={cn(
                'size-8 rounded-full border-2 border-(--page) outline-2 outline-transparent focus-visible:outline-(--primary)',
                ink === color && 'outline-(--primary)!'
              )}
              style={{ backgroundColor: color }}
            />
          ))}
        </footer>
      </div>
    </Overlay>
  );
}
/** A sheet of paper to draw on; resolves with the picture, kept on the phone. */
export const draw = (): Promise<MediaItem | undefined> => ask<MediaItem>((close) => <Board close={close} />);
