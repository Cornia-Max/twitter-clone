import type { CSSProperties } from 'react';

/** Accent colours the system UI takes from the wallpaper, like Material You: [accent, text on accent]. */
interface Accent {
  dark: [string, string];
  light: [string, string];
}
export interface WallpaperDef {
  id: string;
  name: string;
  accent: Accent;
  /** Paints 400 x 900 and is cropped to whatever the display is. */
  art: React.JSX.Element;
  background: string;
}

const stops = (id: string, ...list: [number, string, number?][]): React.JSX.Element[] =>
  list.map(([offset, color, opacity]) => (
    <stop key={`${id}${offset}`} offset={offset} stopColor={color} stopOpacity={opacity ?? 1} />
  ));

export const WALLPAPERS: WallpaperDef[] = [
  {
    id: 'aurora',
    name: 'Aurora',
    accent: { dark: ['#a8c7fa', '#062e6f'], light: ['#0b57d0', '#ffffff'] },
    background: '#060a1c',
    art: (
      <>
        <defs>
          <linearGradient id='wa-sky' x1='0' y1='0' x2='0' y2='1'>
            {stops('a', [0, '#050817'], [0.45, '#0d1c42'], [0.72, '#1d3a6b'], [1, '#0a1228'])}
          </linearGradient>
          <linearGradient id='wa-a' x1='0' y1='0' x2='1' y2='1'>
            {stops(
              'b',
              [0, '#3ef0c4', 0],
              [0.4, '#4be3c1', 0.75],
              [0.75, '#6a8bff', 0.55],
              [1, '#8a5cff', 0]
            )}
          </linearGradient>
          <linearGradient id='wa-b' x1='1' y1='0' x2='0' y2='1'>
            {stops('c', [0, '#7a5cff', 0], [0.5, '#8f7bff', 0.6], [1, '#39d6ff', 0])}
          </linearGradient>
          <filter id='wa-blur' x='-40%' y='-40%' width='180%' height='180%'>
            <feGaussianBlur stdDeviation='26' />
          </filter>
        </defs>
        <rect width='400' height='900' fill='url(#wa-sky)' />
        <g filter='url(#wa-blur)'>
          <path
            d='M-60 520C60 300 120 420 210 250S380 60 470 120v150C360 210 330 380 230 440S60 520-60 690z'
            fill='url(#wa-a)'
          />
          <path
            d='M-40 330C80 260 150 300 240 180S400 20 460 40v90C380 130 330 260 230 310S40 370-40 450z'
            fill='url(#wa-b)'
          />
        </g>
        <path d='M0 742l58-46 44 30 70-72 62 58 40-30 66 60 60-34v192H0z' fill='#0b1836' />
        <path d='M0 806l74-44 60 34 82-60 70 58 52-26 62 44v88H0z' fill='#060d20' />
      </>
    )
  },
  {
    id: 'petal',
    name: 'Petal',
    accent: { dark: ['#ffb4a5', '#5f1507'], light: ['#a03f2b', '#ffffff'] },
    background: '#2a1210',
    art: (
      <>
        <defs>
          <linearGradient id='wp-bg' x1='0' y1='0' x2='1' y2='1'>
            {stops('a', [0, '#3a1a1c'], [1, '#180a0c'])}
          </linearGradient>
          <linearGradient id='wp-1' x1='0' y1='0' x2='1' y2='1'>
            {stops('b', [0, '#ff9d7e'], [0.6, '#d9503c'], [1, '#7a1f22'])}
          </linearGradient>
          <linearGradient id='wp-2' x1='1' y1='0' x2='0' y2='1'>
            {stops('c', [0, '#ffd3b8'], [0.55, '#f08a68'], [1, '#a63a32'])}
          </linearGradient>
          <linearGradient id='wp-3' x1='0' y1='1' x2='1' y2='0'>
            {stops('d', [0, '#8c2a2c'], [1, '#e8704f'])}
          </linearGradient>
        </defs>
        <rect width='400' height='900' fill='url(#wp-bg)' />
        <path d='M420 120C250 110 120 250 130 430c150 20 280-60 330-190z' fill='url(#wp-3)' />
        <path d='M-30 380C140 340 300 440 330 640c-150 60-320-10-400-140z' fill='url(#wp-1)' />
        <path d='M440 430C300 440 190 560 200 730c140 20 250-70 280-200z' fill='url(#wp-2)' />
        <path d='M-40 700C90 640 240 700 290 860L-40 940z' fill='url(#wp-3)' opacity='.9' />
      </>
    )
  },
  {
    id: 'dune',
    name: 'Dune',
    accent: { dark: ['#f1be6d', '#422c00'], light: ['#7d5700', '#ffffff'] },
    background: '#3c2a20',
    art: (
      <>
        <defs>
          <linearGradient id='wd-sky' x1='0' y1='0' x2='0' y2='1'>
            {stops('a', [0, '#1f2a44'], [0.35, '#6a5a72'], [0.58, '#d08f6e'], [0.7, '#f0bd85'])}
          </linearGradient>
          <linearGradient id='wd-1' x1='0' y1='0' x2='1' y2='1'>
            {stops('b', [0, '#c98452'], [1, '#6b3a2a'])}
          </linearGradient>
          <linearGradient id='wd-2' x1='0' y1='0' x2='1' y2='0'>
            {stops('c', [0, '#8d4f35'], [0.55, '#d39a63'], [1, '#7a4230'])}
          </linearGradient>
          <linearGradient id='wd-3' x1='0' y1='0' x2='1' y2='1'>
            {stops('d', [0, '#5b2e24'], [1, '#2a1512'])}
          </linearGradient>
        </defs>
        <rect width='400' height='900' fill='url(#wd-sky)' />
        <circle cx='285' cy='470' r='34' fill='#ffe9c4' />
        <path d='M0 600c90-50 170-40 240-10s110 20 160 0v310H0z' fill='url(#wd-1)' />
        <path d='M0 690c60 10 120-60 220-50 80 8 110 60 180 50v210H0z' fill='url(#wd-2)' />
        <path d='M0 780c120-70 190 30 270 10 60-14 90-40 130-40v150H0z' fill='url(#wd-3)' />
      </>
    )
  },
  {
    id: 'fern',
    name: 'Fern',
    accent: { dark: ['#a5d395', '#113808'], light: ['#3f6836', '#ffffff'] },
    background: '#0f1f18',
    art: (
      <>
        <defs>
          <linearGradient id='wf-bg' x1='0' y1='0' x2='0' y2='1'>
            {stops('a', [0, '#24483c'], [0.5, '#173329'], [1, '#0a1712'])}
          </linearGradient>
        </defs>
        <rect width='400' height='900' fill='url(#wf-bg)' />
        {[
          { x: 60, y: 900, r: -14, s: 1.5, c: '#1f4a38' },
          { x: 330, y: 930, r: 16, s: 1.7, c: '#27583f' },
          { x: 190, y: 960, r: 2, s: 2, c: '#3a7650' }
        ].map(({ x, y, r, s, c }) => (
          <g key={x} transform={`translate(${x} ${y}) rotate(${r}) scale(${s})`} stroke={c} fill={c}>
            <path d='M0 0C6-90-6-190 0-300' fill='none' strokeWidth='2.4' />
            {Array.from({ length: 15 }, (_, i) => {
              const at = -26 - i * 18;
              const reach = 66 * Math.sin(((i + 3) / 18) * Math.PI) + 6;
              return [1, -1].map((side) => (
                <path
                  key={`${i}${side}`}
                  strokeWidth='0'
                  d={`M0 ${at}q${side * reach * 0.5} ${-20} ${side * reach} ${-10}q${-side * reach * 0.45} ${16} ${-side * reach} ${10}z`}
                />
              ));
            })}
          </g>
        ))}
      </>
    )
  },
  {
    id: 'contour',
    name: 'Contour',
    accent: { dark: ['#d0bcff', '#381e72'], light: ['#6750a4', '#ffffff'] },
    background: '#17131f',
    art: (
      <>
        <rect width='400' height='900' fill='#17131f' />
        <g fill='none' stroke='#b69df8' strokeWidth='1.1'>
          {Array.from({ length: 22 }, (_, i) => (
            <path
              key={i}
              opacity={0.75 - i * 0.028}
              transform={`translate(250 380) rotate(${i * 2.4}) scale(${0.35 + i * 0.2})`}
              vectorEffect='non-scaling-stroke'
              d='M0-78C46-84 92-44 84 6S50 92-4 82-86 40-80-8-44-72 0-78z'
            />
          ))}
        </g>
      </>
    )
  },
  {
    id: 'tide',
    name: 'Tide',
    accent: { dark: ['#7fd4e0', '#00363d'], light: ['#006874', '#ffffff'] },
    background: '#052a33',
    art: (
      <>
        <rect width='400' height='900' fill='#0a4b59' />
        <g transform='rotate(180 200 450)'>
          <path d='M0 0h400v250C300 330 190 210 0 320z' fill='#d8c3a1' />
          <path d='M0 0h400v205C290 280 190 170 0 268z' fill='#e6d6bb' />
          <path d='M0 320C190 210 300 330 400 250v46C300 372 180 262 0 366z' fill='#f4f8f5' opacity='.95' />
          <path d='M0 366C180 262 300 372 400 296v120C300 480 180 390 0 480z' fill='#6fb9bb' />
          <path d='M0 440c140-60 260 60 400-40v180C280 640 150 540 0 620z' fill='#2f8f9b' />
          <path d='M0 470c130-50 270 60 400-20' fill='none' stroke='#dff3f0' strokeWidth='5' opacity='.65' />
          <path d='M0 610c150-70 270 50 400-30v320H0z' fill='#0c5f6e' />
          <path d='M0 650c150-60 260 50 400-24' fill='none' stroke='#bfe6e4' strokeWidth='3' opacity='.4' />
          <path d='M0 760c130-50 280 50 400-10v150H0z' fill='#073f4c' />
        </g>
      </>
    )
  },
  {
    id: 'ink',
    name: 'Ink',
    accent: { dark: ['#c4c7c5', '#2d312f'], light: ['#444746', '#ffffff'] },
    background: '#000000',
    art: <rect width='400' height='900' fill='#000' />
  }
];

export const getWallpaper = (id: string): WallpaperDef =>
  WALLPAPERS.find((w) => w.id === id) ?? WALLPAPERS[0];

/** CSS variables `--accent` and `--on-accent` for system UI on top of a wallpaper. */
export function accentVars(id: string, theme: 'dark' | 'light'): CSSProperties {
  const [accent, on] = getWallpaper(id).accent[theme];
  return { '--accent': accent, '--on-accent': on } as CSSProperties;
}

/** Fills its positioned parent. */
export function Wallpaper({ id, className }: { id: string; className?: string }): React.JSX.Element {
  const { art, background } = getWallpaper(id);
  return (
    <svg
      aria-hidden
      viewBox='0 0 400 900'
      preserveAspectRatio='xMidYMid slice'
      className={className ?? 'absolute inset-0 h-full w-full'}
      style={{ background }}
    >
      {art}
    </svg>
  );
}
