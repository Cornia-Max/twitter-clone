import { useEffect, useRef } from 'react';
import { colab } from '../engine/store';
import styles from './colab.module.css';
import type { CSSProperties } from 'react';

const Legs = ({ at, fill }: { at: number[]; fill: string }): React.JSX.Element => (
  <>
    {at.map((x, i) => (
      <rect
        key={x}
        x={x}
        y='22'
        width='4'
        height='9'
        rx='2'
        fill={fill}
        className={styles.leg}
        style={{ animationDelay: `${(i % 2) * -0.22}s` }}
      />
    ))}
  </>
);

const Corgi = (): React.JSX.Element => (
  <svg width='52' height='34' viewBox='0 0 52 34' aria-hidden>
    <Legs at={[11, 17, 31, 36]} fill='#fff' />
    <rect x='6' y='11' width='34' height='14' rx='7' fill='#e8964a' />
    <path d='M30 11h5a7 7 0 0 1 0 14h-9z' fill='#fff' />
    <circle cx='6' cy='14' r='3.4' fill='#fff' />
    <path d='M35 6l1-6 5 4zM43 4l5-4 0 7z' fill='#e8964a' />
    <circle cx='42' cy='10' r='7' fill='#e8964a' />
    <path d='M42 3l2 8 5 2a7 7 0 0 1-9 3z' fill='#fff' />
    <circle cx='44' cy='9' r='1.1' fill='#222' />
    <circle cx='49.5' cy='12' r='1.4' fill='#222' />
  </svg>
);
const Cat = (): React.JSX.Element => (
  <svg width='46' height='34' viewBox='0 0 46 34' aria-hidden>
    <Legs at={[11, 16, 26, 31]} fill='#4b5563' />
    <path d='M9 16C1 16 3 6 6 2' stroke='#4b5563' strokeWidth='3' fill='none' strokeLinecap='round' />
    <rect x='8' y='12' width='28' height='12' rx='6' fill='#6b7280' />
    <path d='M31 6l0-6 4 3zM38 3l4-3 0 6z' fill='#6b7280' />
    <circle cx='36.5' cy='9' r='6.5' fill='#6b7280' />
    <circle cx='38' cy='8' r='1.1' fill='#fff' />
    <circle cx='43' cy='10' r='1.1' fill='#f5a3b5' />
  </svg>
);

/** Corgi mode and kitty mode. */
export function Walkers(): React.JSX.Element | null {
  const { corgi, kitty } = colab.use((s) => ({ corgi: s.settings.corgi, kitty: s.settings.kitty }));
  const box = useRef<HTMLDivElement>(null);
  const shown = corgi || kitty;
  useEffect(() => {
    if (!box.current) return;
    const element = box.current;
    const observer = new ResizeObserver(([entry]) =>
      element.style.setProperty('--way', `${entry.contentRect.width + 10}px`)
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [shown]);
  if (!shown) return null;
  const walk = (delay: number): CSSProperties => ({ animationDelay: `${delay}s` });
  return (
    <div ref={box} className='pointer-events-none absolute inset-x-0 -top-8 z-10 h-9 overflow-hidden'>
      {corgi && (
        <span className={`absolute left-0 ${styles.stroll}`} style={walk(-3)}>
          <Corgi />
        </span>
      )}
      {kitty && (
        <span className={`absolute left-0 ${styles.stroll}`} style={walk(-20)}>
          <Cat />
        </span>
      )}
    </div>
  );
}
