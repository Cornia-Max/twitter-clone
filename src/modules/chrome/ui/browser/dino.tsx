import { useEffect, useRef, useState } from 'react';
import { os } from '@/os/api';

const DINO = [
  '...........#######..',
  '..........##.######.',
  '..........#########.',
  '..........#########.',
  '..........####......',
  '..........#######...',
  '#........#####......',
  '#.......######......',
  '##.....########.....',
  '###...#######.#.....',
  '#############.......',
  '#############.......',
  '.###########........',
  '..#########.........',
  '...#######..........',
  '....#####...........',
  '....##.##...........',
  '....#...#...........',
  '....##..##..........'
];
const CACTUS = [
  '..##..',
  '..##..',
  '#.##.#',
  '#.##.#',
  '#.##.#',
  '####.#',
  '..####',
  '..##..',
  '..##..',
  '..##..',
  '..##..'
];
const PIXEL = 2;
const GROUND = 130;

const paint = (g: CanvasRenderingContext2D, shape: string[], x: number, y: number, pixel = PIXEL): void => {
  shape.forEach((row, r) => {
    for (let c = 0; c < row.length; c++)
      if (row[c] === '#') g.fillRect(x + c * pixel, y + r * pixel, pixel, pixel);
  });
};

/** The runner of the offline page. It stands still until somebody taps it or presses space. */
export function DinoGame({ playing, onPlay }: { playing: boolean; onPlay: () => void }): React.JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null);
  const jump = useRef<() => void>(() => undefined);
  const [over, setOver] = useState(false);
  const theme = os.use((s) => s.theme);
  const ink = theme === 'dark' ? '#9aa0a6' : '#535353';

  useEffect(() => {
    const node = canvas.current;
    const g = node?.getContext('2d');
    if (!node || !g) return;
    const width = node.clientWidth;
    const ratio = window.devicePixelRatio || 1;
    node.width = width * ratio;
    node.height = 150 * ratio;
    g.scale(ratio, ratio);
    const height = DINO.length * PIXEL;
    let y = 0;
    let speed = 0;
    let score = 0;
    let gap = 1;
    let cacti: { x: number; tall: number }[] = [];
    let last = 0;
    let frame = 0;
    const draw = (): void => {
      g.clearRect(0, 0, width, 150);
      g.fillStyle = ink;
      if (playing) g.fillRect(0, GROUND - 4, width, 1);
      paint(g, DINO, 8, GROUND - height - y);
      for (const { x, tall } of cacti) paint(g, CACTUS, x, GROUND - CACTUS.length * tall, tall);
      if (playing) {
        g.font = '12px "JetBrains Mono Variable", monospace';
        g.textAlign = 'right';
        g.fillText(String(Math.floor(score)).padStart(5, '0'), width - 4, 16);
      }
    };
    draw();
    if (!playing || over) return;
    jump.current = () => {
      if (y === 0) speed = 620;
    };
    const loop = (now: number): void => {
      const dt = Math.min(0.04, (now - (last || now)) / 1000);
      last = now;
      score += dt * 10;
      const pace = 250 + score * 0.6;
      y = Math.max(0, y + speed * dt);
      speed = y === 0 ? 0 : speed - 1900 * dt;
      gap -= dt;
      if (gap <= 0) {
        cacti.push({ x: width, tall: Math.random() < 0.4 ? 3 : 2 });
        gap = 0.75 + Math.random() * 1.3;
      }
      cacti = cacti.map((c) => ({ ...c, x: c.x - pace * dt })).filter(({ x }) => x > -30);
      draw();
      if (cacti.some(({ x, tall }) => x < 38 && x + 6 * tall > 16 && y < CACTUS.length * tall - 5))
        return setOver(true);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [playing, over, ink]);

  const act = (): void => {
    if (!playing) onPlay();
    else if (over) setOver(false);
    else jump.current();
  };
  const press = useRef(act);
  useEffect(() => void (press.current = act));
  useEffect(() => {
    if (!playing) return;
    const key = (event: KeyboardEvent): void => {
      if ((event.code !== 'Space' && event.code !== 'ArrowUp') || !canvas.current?.offsetParent) return;
      if ((event.target as HTMLElement).closest('input,textarea')) return;
      event.preventDefault();
      if (!event.repeat) press.current();
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [playing]);

  return (
    <button
      type='button'
      onPointerDown={act}
      aria-label={playing ? 'Jump' : 'Start the dinosaur game'}
      className='relative block h-[150px] w-full cursor-pointer touch-manipulation text-left outline-none'
    >
      <canvas ref={canvas} className='block h-[150px] w-full' />
      {over && (
        <span className='absolute inset-x-0 top-10 text-center font-mono text-sm tracking-[0.3em] text-[#535353] dark:text-[#9aa0a6]'>
          GAME OVER
        </span>
      )}
    </button>
  );
}
