import { useEffect, useRef, useState } from 'react';
import { highlight } from '@/ui/highlight';
import { languageOf } from '@/ui/code-language';
import { TOKENS } from '@/ui/code-tags';
import type { EditorView } from '@codemirror/view';
import type { Token } from '@/ui/highlight';

const LINE = 2;
const WIDTH = 90;

/** The whole file as small coloured bars, with the visible part marked. Drag to scroll. */
export function Minimap({
  view,
  path,
  text,
  look
}: {
  view: EditorView;
  path: string;
  text: string;
  look: string;
}): React.JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null);
  const slider = useRef<HTMLDivElement>(null);
  const [lines, setLines] = useState<Token[][]>([]);
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => {
      const plain = (): Token[][] => text.split('\n').map((line) => [[line, -1]]);
      void (text.length < 200_000 ? highlight(text, languageOf(path)) : Promise.resolve(null)).then(
        (found) => alive && setLines(found ?? plain())
      );
    }, 120);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [text, path]);

  useEffect(() => {
    const target = canvas.current;
    const box = target?.parentElement;
    if (!target || !box) return;
    const scroller = view.scrollDOM;
    // `var()` means nothing to a canvas, so every colour is read off an element once.
    const probe = document.createElement('i');
    box.append(probe);
    const colours = TOKENS.map(({ style }) => {
      probe.style.color = style.color ?? '';
      return getComputedStyle(probe).color;
    });
    const plain = getComputedStyle(box).color;
    probe.remove();
    const draw = (): void => {
      const height = box.clientHeight;
      if (!height) return;
      const ratio = devicePixelRatio || 1;
      target.width = WIDTH * ratio;
      target.height = height * ratio;
      const room = Math.max(1, scroller.scrollHeight - scroller.clientHeight);
      const done = Math.min(1, scroller.scrollTop / room);
      const over = Math.max(0, lines.length * LINE - height);
      const shift = done * over;
      const pen = target.getContext('2d');
      if (!pen) return;
      pen.scale(ratio, ratio);
      pen.globalAlpha = 0.65;
      const first = Math.floor(shift / LINE);
      for (let i = first; i < Math.min(lines.length, first + height / LINE + 1); i++) {
        let x = 4;
        for (const [word, style] of lines[i]) {
          if (x > WIDTH) break;
          pen.fillStyle = colours[style] ?? plain;
          for (const part of word.matchAll(/\S+/g))
            pen.fillRect(x + part.index, i * LINE - shift, part[0].length, 1.2);
          x += word.length;
        }
      }
      if (slider.current) {
        const visible = (scroller.clientHeight / Math.max(1, view.defaultLineHeight)) * LINE;
        slider.current.style.height = `${Math.min(height, visible)}px`;
        slider.current.style.transform = `translateY(${Math.min(height, lines.length * LINE) > visible ? done * (Math.min(height, lines.length * LINE) - visible) : 0}px)`;
      }
    };
    draw();
    scroller.addEventListener('scroll', draw, { passive: true });
    const sizes = new ResizeObserver(draw);
    sizes.observe(box);
    return () => {
      scroller.removeEventListener('scroll', draw);
      sizes.disconnect();
    };
  }, [view, lines, look]);

  const jump = (event: React.PointerEvent<HTMLDivElement>): void => {
    const box = event.currentTarget.getBoundingClientRect();
    const height = Math.min(box.height, lines.length * LINE);
    const { scrollDOM } = view;
    scrollDOM.scrollTo({
      top:
        Math.min(1, Math.max(0, (event.clientY - box.top) / height)) *
        (scrollDOM.scrollHeight - scrollDOM.clientHeight)
    });
  };
  return (
    <div
      aria-hidden
      className='group relative hidden h-full @xl:block shrink-0 touch-none overflow-hidden border-l border-black/10'
      style={{ width: WIDTH }}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        jump(event);
      }}
      onPointerMove={(event) => event.buttons && jump(event)}
    >
      <canvas ref={canvas} className='size-full' />
      <div
        ref={slider}
        className='pointer-events-none absolute inset-x-0 top-0 bg-(--v-fg) opacity-0 transition-opacity group-hover:opacity-10'
      />
    </div>
  );
}
