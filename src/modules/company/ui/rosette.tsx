import { useMemo } from 'react';
import { hash } from '@/kernel/rng';

/**
 * The seal of a company: engine-turned lines like those on banknotes and share certificates. How they turn follows from
 * the name, so no two companies have the same one and each keeps its own.
 */
export function rosette(name: string, radius: number): string[] {
  const seed = hash(name.trim().toLowerCase() || 'company');
  const lobes = 7 + (seed % 8);
  const second = 3 + ((seed >> 4) % 4);
  const depth = 0.13 + ((seed >> 7) % 5) * 0.018;
  const lines = 9;
  return Array.from({ length: lines }, (_, line) => {
    const turn = (line / lines) * ((2 * Math.PI) / lobes);
    let path = '';
    for (let i = 0; i <= 240; i++) {
      const angle = (i / 240) * 2 * Math.PI;
      const wave = Math.cos(lobes * (angle + turn)) + 0.45 * Math.cos(lobes * second * (angle - turn / 2));
      const r = radius * (0.79 + depth * wave);
      path += `${i ? 'L' : 'M'}${(r * Math.cos(angle)).toFixed(1)} ${(r * Math.sin(angle)).toFixed(1)}`;
    }
    return `${path}Z`;
  });
}

export function Rosette({
  name,
  size,
  className,
  children
}: {
  name: string;
  size: number;
  className?: string;
  /** Drawn in the clear middle, in units of a circle of 100. */
  children?: React.ReactNode;
}): React.JSX.Element {
  const paths = useMemo(() => rosette(name, 100), [name]);
  return (
    <svg viewBox='-104 -104 208 208' width={size} height={size} className={className} aria-hidden>
      <g fill='none' stroke='currentColor' strokeWidth={1.1}>
        {paths.map((d) => (
          <path key={d.slice(0, 24)} d={d} />
        ))}
        <circle r={55} strokeWidth={2} />
      </g>
      {children}
    </svg>
  );
}

/** What a register presses onto a paper once it is filed. */
export function Seal({ name, size, date }: { name: string; size: number; date: string }): React.JSX.Element {
  return (
    <Rosette name={name} size={size}>
      <g fill='currentColor' textAnchor='middle' className='font-google'>
        <text y={2} fontSize={27} fontWeight={700} letterSpacing={1}>
          Filed
        </text>
        <text y={22} fontSize={13} fontWeight={600}>
          {date}
        </text>
      </g>
    </Rosette>
  );
}
