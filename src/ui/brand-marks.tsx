import { useId } from 'react';
import { clock, MINUTE, useNow } from '@/kernel/clock';
import { ICON_PATHS } from './brand-icons';
import type { ReactNode } from 'react';

interface Mark {
  viewBox: string;
  art: ReactNode;
  /** In one colour, as Android wants it for the status bar. Without it the outline of `art` is filled. */
  mono?: ReactNode;
  /** On the launcher tile, where the colour of the brand fills the whole tile instead of a box inside it. */
  tile?: ReactNode;
}

const INK = 'currentColor';

/** A solid shape with lines cut out of it, so that what is behind shows through. */
function Cut({ shape, children }: { shape: string; children: ReactNode }): React.JSX.Element {
  const id = useId();
  return (
    <>
      <mask id={id} maskUnits='userSpaceOnUse' x={0} y={0} width={24} height={24}>
        <path d={shape} fill='#fff' />
        <g stroke='#000' strokeLinecap='round'>
          {children}
        </g>
      </mask>
      <path d={shape} fill={INK} mask={`url(#${id})`} />
    </>
  );
}

/** The Calendar icon shows today's date on Android, also after midnight and after days that were skipped. */
const Today = (): string => {
  useNow(MINUTE);
  return String(clock.date().getDate());
};

/** Blue star with red, yellow and green light on three of its tips. */
function GeminiStar(): React.JSX.Element {
  const id = useId();
  return (
    <>
      {[
        ['r', '#EA4335', 12, 1],
        ['y', '#FBBC04', 1, 12],
        ['g', '#34A853', 12, 23]
      ].map(([key, colour, cx, cy]) => (
        <radialGradient key={key} id={`${id}${key}`} gradientUnits='userSpaceOnUse' cx={cx} cy={cy} r={11}>
          <stop stopColor={String(colour)} />
          <stop offset={0.35} stopColor={String(colour)} />
          <stop offset={1} stopColor={String(colour)} stopOpacity={0} />
        </radialGradient>
      ))}
      <path fill='#3186FF' d={ICON_PATHS.googlegemini} />
      {['g', 'y', 'r'].map((key) => (
        <path key={key} fill={`url(#${id}${key})`} d={ICON_PATHS.googlegemini} />
      ))}
    </>
  );
}

const SPHERON =
  'M53.71 1.21V17.41C53.71 17.83 53.6 18.24 53.4 18.61C53.19 18.97 52.9 19.28 52.54 19.5L52.43 19.56L48.65 21.74L26.61 34.41L23.93 35.95C23.89 35.97 23.84 36 23.8 36.03C23.64 36.14 23.5 36.29 23.41 36.47C23.31 36.64 23.26 36.84 23.26 37.04C23.26 37.24 23.31 37.44 23.41 37.62C23.5 37.79 23.64 37.94 23.8 38.06L23.91 38.11L26.92 39.86L37.23 45.8L37.41 45.9C37.58 46.02 37.71 46.16 37.8 46.34C37.89 46.51 37.94 46.71 37.94 46.9C37.94 47.1 37.89 47.29 37.8 47.47C37.71 47.64 37.58 47.79 37.41 47.9L37.24 48L18.4 58.85L18.3 58.91C17.94 59.11 17.54 59.21 17.13 59.21C16.77 59.21 16.41 59.12 16.08 58.97L15.98 58.91L15.82 58.82L4.9 52.54L1.28 50.46C1.25 50.44 1.21 50.42 1.18 50.4C0.83 50.19 0.54 49.89 0.34 49.53C0.12 49.17 0 48.75 2.16e-06 48.32V31.42C-0 31 0.1 30.59 0.31 30.23C0.51 29.87 0.8 29.57 1.15 29.35C1.16 29.34 1.17 29.33 1.18 29.33C1.22 29.3 1.26 29.28 1.3 29.26L1.32 29.25L4.89 27.19L16.96 20.25L31.51 11.88L51.81 0.21C51.84 0.19 51.87 0.17 51.91 0.15C52.09 0.05 52.29 -7.66e-05 52.49 1.81e-06C52.65 -0 52.81 0.03 52.96 0.09C53.11 0.15 53.24 0.24 53.36 0.36C53.47 0.47 53.56 0.6 53.62 0.75C53.68 0.9 53.72 1.06 53.72 1.22L53.71 1.21ZM70.68 35.82V52.72C70.68 53.14 70.57 53.55 70.36 53.92C70.15 54.28 69.86 54.59 69.5 54.81L69.39 54.87L65.78 56.95L61.21 59.58L53.72 63.89L39.17 72.25L18.87 83.93C18.84 83.95 18.81 83.97 18.77 83.99C18.59 84.09 18.39 84.14 18.19 84.14C18.03 84.14 17.87 84.1 17.72 84.04C17.57 83.98 17.43 83.89 17.32 83.78C17.21 83.67 17.12 83.53 17.06 83.38C16.99 83.23 16.96 83.08 16.96 82.92V66.72C16.96 66.3 17.07 65.89 17.28 65.52C17.48 65.16 17.78 64.85 18.14 64.63C18.19 64.6 18.24 64.58 18.29 64.55L22.03 62.39L44.07 49.72L46.71 48.2L46.88 48.1L46.89 48.09C47.06 47.98 47.19 47.83 47.28 47.66C47.37 47.48 47.42 47.29 47.42 47.09C47.42 46.89 47.37 46.7 47.27 46.52C47.18 46.34 47.04 46.19 46.88 46.08C46.84 46.05 46.8 46.03 46.76 46.01L43.75 44.27L33.44 38.34L33.25 38.22C33.09 38.11 32.96 37.96 32.87 37.79C32.78 37.62 32.74 37.43 32.74 37.23C32.74 37.04 32.78 36.85 32.87 36.68C32.96 36.51 33.09 36.36 33.25 36.25L33.46 36.13C33.47 36.12 33.48 36.12 33.49 36.11L52.28 25.3L52.42 25.22C52.77 25.03 53.16 24.94 53.56 24.94C53.95 24.94 54.34 25.03 54.69 25.22L54.85 25.31L65.8 31.61L69.42 33.69C69.45 33.71 69.49 33.73 69.52 33.75C69.87 33.96 70.16 34.26 70.36 34.61C70.58 34.98 70.69 35.4 70.69 35.83L70.68 35.82Z';

const LINKEDIN_IN =
  'M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 0 1-2.063-2.065 2.064 2.064 0 1 1 2.063 2.065zm1.782 13.019H3.555V9h3.564v11.452z';

const RACK =
  'M4 2.5h16A1.5 1.5 0 0 1 21.5 4v3.5H2.5V4A1.5 1.5 0 0 1 4 2.5ZM2.5 9.5h19v5h-19Zm0 7h19V20a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 20ZM5 4.200v1.600h1.600V4.200Zm0 7v1.600h1.600v-1.600Zm0 7v1.600h1.600v-1.600ZM8 4.200v1.600h1.600V4.200Zm0 7v1.600h1.600v-1.600Zm0 7v1.600h1.600v-1.600Z';

const SMILE =
  'M1.6 8.7c.3-.4.7-.4 1.2-.1 2.9 1.7 6 2.6 9.3 2.6 2.6 0 5.1-.5 7.5-1.5.8-.3 1.3.4.7 1-2.2 1.9-5.3 2.9-8.3 2.9-3.9 0-7.5-1.5-10.2-4-.3-.3-.4-.6-.2-.9ZM22.9 7.1c.5.7-.1 3.3-1.6 4.7-.3.2-.6.1-.5-.2.4-.9 1-2.7.7-3.1-.3-.4-2-.3-3-.1-.3 0-.4-.3-.1-.5 1.5-1 4.1-1.3 4.5-.8Z';

/** Marks that need more than one colour. Everything else is a single path in brand-icons.ts. */
export const MARKS: Record<string, Mark> = {
  linkedin: {
    viewBox: '0 0 24 24',
    art: (
      <>
        <rect width={24} height={24} rx={1.8} fill='#0A66C2' />
        <path fill='#fff' d={LINKEDIN_IN} />
      </>
    ),
    tile: <path fill='#fff' d={LINKEDIN_IN} />,
    mono: (
      <Cut shape='M1.8 0h20.4A1.8 1.8 0 0 1 24 1.8v20.4a1.8 1.8 0 0 1-1.8 1.8H1.8A1.8 1.8 0 0 1 0 22.2V1.8A1.8 1.8 0 0 1 1.8 0Z'>
        <path fill='#000' stroke='none' d={LINKEDIN_IN} />
      </Cut>
    )
  },
  amazon: {
    viewBox: '0 0 24 24',
    art: (
      <>
        <rect width={24} height={24} rx={5.4} fill='#FF6200' />
        <g transform='translate(12 12) scale(.84) translate(-12 -10)'>
          <path fill='#fff' d={SMILE} />
        </g>
      </>
    ),
    tile: (
      <g transform='translate(-3.6 -1) scale(1.3)'>
        <path fill='#fff' d={SMILE} />
      </g>
    ),
    mono: (
      <g transform='translate(0 2)'>
        <path fill={INK} d={SMILE} />
      </g>
    )
  },
  news: {
    viewBox: '0 0 24 24',
    mono: <path fill={INK} d={ICON_PATHS.googlenews} />,
    art: (
      <>
        <path fill='#34A853' d='M5.6 1.5h13a1 1 0 0 1 1 1V12h-15V2.5a1 1 0 0 1 1-1Z' />
        <path fill='#FBBC04' d='m1.9 5.6 11.8-3a.9.9 0 0 1 1.1.6L17 12H3.5L1.3 6.7a.9.9 0 0 1 .6-1.1Z' />
        <path fill='#EA4335' d='m22.6 5-9.3-1.7a.9.9 0 0 0-1 .7L10.8 12H22l1.3-5.9a.9.9 0 0 0-.7-1.1Z' />
        <path
          fill='#4285F4'
          d='M1 7h22a1 1 0 0 1 1 1v13a1.5 1.5 0 0 1-1.5 1.5h-21A1.5 1.5 0 0 1 0 21V8a1 1 0 0 1 1-1Z'
        />
        <path
          fill='#fff'
          d='M13.7 11h6.6v1.7h-6.6Zm0 3h7.6v1.7h-7.6Zm0 3h6.6v1.7h-6.6ZM7.3 14v1.7h2.4c-.2 1-1.1 1.8-2.4 1.8a2.7 2.7 0 1 1 1.7-4.7l1.3-1.3A4.5 4.5 0 1 0 7.3 19.3c2.6 0 4.3-1.8 4.3-4.4 0-.3 0-.6-.1-.9Z'
        />
      </>
    )
  },
  datacenter: {
    viewBox: '0 0 24 24',
    mono: <path fill={INK} fillRule='evenodd' d={RACK} />,
    art: <path fill='#FF9830' fillRule='evenodd' d={RACK} />
  },
  slack: {
    viewBox: '-14 -14 150.8 150.8',
    art: (
      <>
        <path
          fill='#e01e5a'
          d='M25.8 77.6c0 7.1-5.8 12.9-12.9 12.9S0 84.7 0 77.6s5.8-12.9 12.9-12.9h12.9v12.9zm6.5 0c0-7.1 5.8-12.9 12.9-12.9s12.9 5.8 12.9 12.9v32.3c0 7.1-5.8 12.9-12.9 12.9s-12.9-5.8-12.9-12.9V77.6z'
        />
        <path
          fill='#36c5f0'
          d='M45.2 25.8c-7.1 0-12.9-5.8-12.9-12.9S38.1 0 45.2 0s12.9 5.8 12.9 12.9v12.9H45.2zm0 6.5c7.1 0 12.9 5.8 12.9 12.9s-5.8 12.9-12.9 12.9H12.9C5.8 58.1 0 52.3 0 45.2s5.8-12.9 12.9-12.9h32.3z'
        />
        <path
          fill='#2eb67d'
          d='M97 45.2c0-7.1 5.8-12.9 12.9-12.9s12.9 5.8 12.9 12.9-5.8 12.9-12.9 12.9H97V45.2zm-6.5 0c0 7.1-5.8 12.9-12.9 12.9s-12.9-5.8-12.9-12.9V12.9C64.7 5.8 70.5 0 77.6 0s12.9 5.8 12.9 12.9v32.3z'
        />
        <path
          fill='#ecb22e'
          d='M77.6 97c7.1 0 12.9 5.8 12.9 12.9s-5.8 12.9-12.9 12.9-12.9-5.8-12.9-12.9V97h12.9zm0-6.5c-7.1 0-12.9-5.8-12.9-12.9s5.8-12.9 12.9-12.9h32.3c7.1 0 12.9 5.8 12.9 12.9s-5.8 12.9-12.9 12.9H77.6z'
        />
      </>
    )
  },
  /* What was said, with the line under it that somebody drew. */
  /* An open notebook with its red margin. */
  story: {
    viewBox: '0 0 24 24',
    mono: (
      <path
        fill={INK}
        fillRule='evenodd'
        d='M4.5 2.5H18a2 2 0 0 1 2 2v15a2 2 0 0 1-2 2H4.5ZM7 2.5v19h1.3v-19ZM10.8 7.2v1.8h6.2V7.2Zm0 4v1.8h6.2v-1.8Zm0 4v1.8h4v-1.8Z'
      />
    ),
    art: (
      <>
        <path d='M4.5 2.500H18a2 2 0 0 1 2 2v15a2 2 0 0 1-2 2H4.500Z' fill='#1F2A44' />
        <path d='M7 2.500H18a2 2 0 0 1 2 2v15a2 2 0 0 1-2 2H7Z' fill='#EEF3FA' />
        <path d='M9.500 2.500V21.500' stroke='#C8402F' strokeWidth={1.1} />
        <path
          d='M11.800 8h5.400M11.800 12h5.400M11.800 16h3.200'
          stroke='#1F2A44'
          strokeWidth={1.5}
          strokeLinecap='round'
        />
      </>
    )
  },
  inpublic: {
    viewBox: '0 0 24 24',
    mono: (
      <>
        <path
          d='M4.2 13.4c0-4 1.9-6.9 5.50-8.20l.9 1.90c-2 .9-3 2.20-3.10 3.70h2.60v5.20H4.20Zm8.90 0c0-4 1.90-6.90 5.50-8.20l.9 1.90c-2 .9-3 2.20-3.10 3.70H19v5.20h-5.90Z'
          fill={INK}
        />
        <path d='M3.8 20.2c4-1.30 10.50-1.50 16.40-.5' stroke={INK} strokeWidth={2.2} strokeLinecap='round' />
      </>
    ),
    art: (
      <>
        <path
          d='M4.2 13.4c0-4 1.9-6.9 5.5-8.200l.9 1.900c-2 .9-3 2.2-3.1 3.700h2.600v5.200H4.200Zm8.9 0c0-4 1.9-6.9 5.5-8.200l.9 1.900c-2 .9-3 2.2-3.1 3.700H19v5.200h-5.900Z'
          fill='#1D1B16'
        />
        <path d='M3.8 20.2c4-1.3 10.5-1.5 16.4-.5' stroke='#D6402B' strokeWidth={2.2} strokeLinecap='round' />
      </>
    )
  },
  /* Two hands up: one of them is yours. */
  notjustme: {
    viewBox: '0 0 24 24',
    art: (
      <>
        <path d='M7.5 21V8.500M16.5 21V4' stroke='#ffffff' strokeWidth={4.2} strokeLinecap='round' />
        <circle cx={7.5} cy={3.9} r={1.9} fill='#FFD9A0' />
      </>
    )
  },
  partners: {
    viewBox: '0 0 24 24',
    mono: (
      <>
        <circle cx={8.3} cy={12} r={6.2} stroke={INK} strokeWidth={2.6} />
        <circle cx={15.7} cy={12} r={6.2} stroke={INK} strokeWidth={2.6} />
      </>
    ),
    art: (
      <>
        <circle cx={8.3} cy={12} r={6.2} stroke='#ffffff' strokeWidth={2.6} />
        <circle cx={15.7} cy={12} r={6.2} stroke='#F5C66B' strokeWidth={2.6} />
        <path d='M12 7.02a6.2 6.2 0 0 1 2.4 3.75' stroke='#ffffff' strokeWidth={2.6} />
      </>
    )
  },
  admin: {
    viewBox: '0 0 24 24',
    mono: (
      <>
        <path d='M3 4h18v16H3zM9.5 4v16M9.5 9.5H21' stroke={INK} strokeWidth={2.2} strokeLinejoin='round' />
        <path d='M13.30 16.7v-3M16.80 16.7v-4.2' stroke={INK} strokeWidth={2} />
      </>
    ),
    art: (
      <>
        <path d='M3 4h18v16H3z' fill='none' stroke='#ffffff' strokeWidth={2} strokeLinejoin='round' />
        <path d='M9.5 4v16M9.5 9.5H21' stroke='#ffffff' strokeWidth={2} />
        <path d='M13 16.5v-3M16.5 16.5V12' stroke='#5DD39E' strokeWidth={2} />
      </>
    )
  },
  /* The rosette that certificates are sealed with. */
  company: {
    viewBox: '0 0 24 24',
    mono: (
      <path
        fill={INK}
        fillRule='evenodd'
        d='M12 1.5a8.2 8.2 0 1 0 0 16.4 8.2 8.2 0 0 0 0-16.4Zm0 4.2a4 4 0 1 1 0 8 4 4 0 0 1 0-8ZM6.8 17.6V23.5l5.2-2 5.2 2v-5.9a9.9 9.9 0 0 1-10.4 0Z'
      />
    ),
    art: (
      <>
        <path d='M7.2 14.5 5.2 23l4-1.7 2.8 2.9V14Z' fill='#8FA3F5' />
        <path d='M16.8 14.5 18.8 23l-4-1.7-2.8 2.9V14Z' fill='#6F87EE' />
        <path
          d='M12.00 1.92L12.62 1.76L13.30 1.40L14.04 1.10L14.76 1.12L15.34 1.53L15.77 2.20L16.11 2.90L16.51 3.39L17.11 3.62L17.87 3.73L18.64 3.92L19.22 4.36L19.45 5.03L19.40 5.83L19.26 6.59L19.30 7.23L19.64 7.76L20.20 8.30L20.71 8.91L20.92 9.60L20.71 10.29L20.20 10.90L19.64 11.44L19.30 11.97L19.26 12.61L19.40 13.37L19.45 14.17L19.22 14.84L18.64 15.28L17.87 15.47L17.11 15.58L16.51 15.81L16.11 16.30L15.77 17.00L15.34 17.67L14.76 18.08L14.04 18.10L13.30 17.80L12.62 17.44L12.00 17.28L11.38 17.44L10.70 17.80L9.96 18.10L9.24 18.08L8.66 17.67L8.23 17.00L7.89 16.30L7.49 15.81L6.89 15.58L6.13 15.47L5.36 15.28L4.78 14.84L4.55 14.17L4.60 13.37L4.74 12.61L4.70 11.97L4.36 11.44L3.80 10.90L3.29 10.29L3.08 9.60L3.29 8.91L3.80 8.30L4.36 7.76L4.70 7.23L4.74 6.59L4.60 5.83L4.55 5.03L4.78 4.36L5.36 3.92L6.13 3.73L6.89 3.62L7.49 3.39L7.89 2.90L8.23 2.20L8.66 1.53L9.24 1.12L9.96 1.10L10.70 1.40L11.38 1.76Z'
          fill='#2A4BD7'
        />
        <circle cx={12} cy={9.6} r={4.4} stroke='#ffffff' strokeWidth={1.9} />
      </>
    )
  },
  spheron: {
    viewBox: '-20 -13 110 110',
    mono: <path fill={INK} d={SPHERON} />,
    art: (
      <>
        <rect x={-20} y={-13} width={110} height={110} rx={24} fill='#0A0F1F' />
        <path fill='#ffffff' d={SPHERON} />
      </>
    )
  },
  google: {
    viewBox: '0 0 24 24',
    art: (
      <>
        <path
          fill='#4285F4'
          d='M23.5 12.27c0-.85-.08-1.67-.22-2.45H12v4.64h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.09 3.57-5.16 3.57-8.81z'
        />
        <path
          fill='#34A853'
          d='M12 24c3.24 0 5.96-1.07 7.94-2.91l-3.87-3a7.2 7.2 0 0 1-10.73-3.78H1.35v3.1A12 12 0 0 0 12 24z'
        />
        <path fill='#FBBC05' d='M5.34 14.31a7.2 7.2 0 0 1 0-4.62v-3.1H1.35a12 12 0 0 0 0 10.82l3.99-3.1z' />
        <path
          fill='#EA4335'
          d='M12 4.76c1.76 0 3.34.61 4.59 1.8l3.43-3.44A11.98 11.98 0 0 0 1.35 6.59l3.99 3.1A7.16 7.16 0 0 1 12 4.76z'
        />
      </>
    )
  },
  chrome: {
    viewBox: '0 0 48 48',
    art: (
      <>
        <circle cx={24} cy={24} r={12} fill='#fff' />
        <path
          fill='#EA4335'
          d='M24 12h20.78a23.994 23.994 0 0 0-41.56.003L13.608 30l.009-.002A11.985 11.985 0 0 1 24 12z'
        />
        <circle cx={24} cy={24} r={9.5} fill='#1A73E8' />
        <path
          fill='#FBBC04'
          d='M34.391 30.003 24.001 48A23.994 23.994 0 0 0 44.78 12.003H23.999l-.003.009a11.985 11.985 0 0 1 10.395 17.991z'
        />
        <path
          fill='#34A853'
          d='M13.609 30.003 3.218 12.006A23.994 23.994 0 0 0 24.003 48l10.39-17.997-.007-.007a11.985 11.985 0 0 1-20.777.007z'
        />
      </>
    )
  },
  gmail: {
    viewBox: '52 34 88 88',
    art: (
      <>
        <path fill='#4285F4' d='M58 108h14V74L52 59v43c0 3.32 2.69 6 6 6' />
        <path fill='#34A853' d='M120 108h14c3.32 0 6-2.69 6-6V59l-20 15' />
        <path fill='#FBBC04' d='M120 48v26l20-15v-8c0-7.42-8.47-11.65-14.4-7.2' />
        <path fill='#EA4335' d='M72 74V48l24 18 24-18v26L96 92' />
        <path fill='#C5221F' d='M52 51v8l20 15V48l-5.6-4.2c-5.94-4.45-14.4-.22-14.4 7.2' />
      </>
    )
  },
  play: {
    viewBox: '0 0 24 24',
    art: (
      <>
        <path fill='#4285F4' d='M2.1 3.05v17.9c0 .3.06.6.18.86L12.1 12 2.28 2.19a2.1 2.1 0 0 0-.18.86z' />
        <path fill='#34A853' d='M16.6 7.52 5.02.93A2.1 2.1 0 0 0 2.28 2.2L12.1 12z' />
        <path fill='#EA4335' d='M16.6 16.48 5.02 23.07a2.1 2.1 0 0 1-2.74-1.27L12.1 12z' />
        <path fill='#FBBC04' d='M21.2 10.14 16.6 7.52 12.1 12l4.5 4.48 4.6-2.62a2.14 2.14 0 0 0 0-3.72z' />
      </>
    )
  },
  photos: {
    viewBox: '0 0 24 24',
    art: (
      <>
        <path fill='#F9BC15' d='M6 5.5A6 6 0 0 0 0 11.4c0 .33.27.6.6.6H12v-.5a6 6 0 0 0-6-6z' />
        <path fill='#EA4335' d='M18.5 6A6 6 0 0 0 12.6 0a.6.6 0 0 0-.6.6V12h.5a6 6 0 0 0 6-6z' />
        <path fill='#4285F4' d='M18 18.5a6 6 0 0 0 6-5.9.6.6 0 0 0-.6-.6H12v.5a6 6 0 0 0 6 6z' />
        <path fill='#34A853' d='M5.5 18a6 6 0 0 0 5.9 6c.33 0 .6-.27.6-.6V12h-.5a6 6 0 0 0-6 6z' />
      </>
    )
  },
  calendar: {
    viewBox: '0 0 200 200',
    art: (
      <>
        <path fill='#fff' d='M47.4 47.4h105.2v105.2H47.4z' />
        <path fill='#EA4335' d='M152.6 200 200 152.6h-47.4z' />
        <path fill='#FBBC04' d='M200 47.4h-47.4v105.2H200z' />
        <path fill='#34A853' d='M152.6 152.6H47.4V200h105.2z' />
        <path fill='#188038' d='M0 152.6v31.6A15.8 15.8 0 0 0 15.8 200h31.6v-47.4z' />
        <path fill='#1967D2' d='M200 47.4V15.8A15.8 15.8 0 0 0 184.2 0h-31.6v47.4z' />
        <path fill='#4285F4' d='M15.8 0A15.8 15.8 0 0 0 0 15.8v136.8h47.4V47.4h105.2V0z' />
        <text
          x={100}
          y={125}
          textAnchor='middle'
          fontSize={70}
          fontWeight={500}
          fontFamily="'Google Sans Flex Variable', Roboto, Arial, sans-serif"
          fill='#4285F4'
        >
          <Today />
        </text>
      </>
    )
  },
  drive: {
    viewBox: '0 -4.65 87.3 87.3',
    art: (
      <>
        <path
          fill='#0066DA'
          d='m6.6 66.85 3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3l13.75-23.8H0c0 1.55.4 3.1 1.2 4.5z'
        />
        <path
          fill='#00AC47'
          d='M43.65 25 29.9 1.2c-1.35.8-2.5 1.9-3.3 3.3l-25.4 44A9.06 9.06 0 0 0 0 53h27.5z'
        />
        <path
          fill='#EA4335'
          d='M73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l1.6-2.75 7.65-13.25c.8-1.4 1.2-2.95 1.2-4.5H59.8l5.85 11.5z'
        />
        <path fill='#00832D' d='M43.65 25 57.4 1.2C56.05.4 54.5 0 52.9 0H34.4c-1.6 0-3.15.45-4.5 1.2z' />
        <path
          fill='#2684FC'
          d='M59.8 53H27.5L13.75 76.8c1.35.8 2.9 1.2 4.5 1.2h50.8c1.6 0 3.15-.45 4.5-1.2z'
        />
        <path
          fill='#FFBA00'
          d='m73.4 26.5-12.7-22c-.8-1.4-1.95-2.5-3.3-3.3L43.65 25 59.8 53h27.45c0-1.55-.4-3.1-1.2-4.5z'
        />
      </>
    )
  },
  gemini: { viewBox: '0 0 24 24', art: <GeminiStar /> },
  termux: {
    viewBox: '0 0 24 24',
    art: <path fill='#ffffff' d='M5.2 5.6 6.8 4l8 8-8 8-1.6-1.6 6.4-6.4zM14.6 17.8h5.6V20h-5.6z' />
  },
  terminal: {
    viewBox: '0 0 24 24',
    art: (
      <path
        d='m4 6 6 6-6 6M12.5 18.5H20'
        stroke='#E6EDF3'
        strokeWidth={2.6}
        strokeLinecap='round'
        strokeLinejoin='round'
      />
    )
  },
  mastercard: {
    viewBox: '0 0 24 24',
    art: (
      <>
        <circle cx={7.4} cy={12} r={7.4} fill='#EB001B' />
        <circle cx={16.6} cy={12} r={7.4} fill='#F79E1B' />
        <path fill='#FF5F00' d='M12 6.2a7.4 7.4 0 0 1 0 11.6 7.4 7.4 0 0 1 0-11.6z' />
      </>
    )
  },
  googlehome: {
    viewBox: '0 0 24 24',
    art: (
      <>
        <path fill='#FBBC04' d='M12 1.6 1.5 10v5.2h5.2v-2.700L12 8.200z' />
        <path fill='#EA4335' d='M12 1.6 22.500 10v2.500h-5.200L12 8.200z' />
        <path fill='#4285F4' d='M17.300 12.500h5.200v8.200a1.700 1.700 0 0 1-1.700 1.700H12v-5.200h5.300z' />
        <path fill='#34A853' d='M1.500 15.200h5.200v2H12v5.200H3.200a1.700 1.700 0 0 1-1.700-1.700z' />
      </>
    )
  },
  phone: {
    viewBox: '0 0 24 24',
    art: (
      <path
        fill='#1A73E8'
        d='M20.01 15.38c-1.23 0-2.42-.2-3.53-.56a.98.98 0 0 0-1.01.24l-1.57 1.97c-2.83-1.35-5.48-3.9-6.89-6.83l1.95-1.66c.27-.28.35-.67.24-1.02-.37-1.11-.56-2.3-.56-3.53 0-.54-.45-.99-.99-.99H4.19C3.65 3 3 3.24 3 3.99 3 13.28 10.73 21 20.01 21c.71 0 .99-.63.99-1.18v-3.45c0-.54-.45-.99-.99-.99z'
      />
    )
  },
  settings: {
    viewBox: '0 0 24 24',
    art: (
      <path
        fill='#5F6368'
        d='M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6A3.6 3.6 0 1 1 12 8.4a3.6 3.6 0 0 1 0 7.2z'
      />
    )
  },
  contacts: {
    viewBox: '0 0 24 24',
    art: (
      <>
        <circle cx={12} cy={7} r={5} fill='#4285F4' />
        <path fill='#1A73E8' d='M12 14c-5.1 0-9.6 2.6-9.6 6.3V22h19.2v-1.7C21.6 16.6 17.1 14 12 14z' />
      </>
    )
  },
  safety: {
    viewBox: '0 0 24 24',
    mono: (
      <Cut shape='M12 1.6 3 5v6.4c0 5.4 3.8 9.4 9 11 5.2-1.6 9-5.6 9-11V5z'>
        <path d='M12 7.2v9.6M7.85 9.6l8.3 4.8M16.15 9.6l-8.3 4.8' strokeWidth={2.4} />
      </Cut>
    ),
    art: (
      <>
        <path fill='#4285F4' d='M12 1.6 3 5v6.4c0 5.4 3.8 9.4 9 11V1.6z' />
        <path fill='#1A73E8' d='M12 1.6 21 5v6.4c0 5.4-3.8 9.4-9 11V1.6z' />
        <path
          d='M12 7.2v9.6M7.85 9.6l8.3 4.8M16.15 9.6l-8.3 4.8'
          stroke='#fff'
          strokeWidth={2.2}
          strokeLinecap='round'
        />
      </>
    )
  },
  clock: {
    viewBox: '0 0 24 24',
    mono: (
      <path
        fill={INK}
        fillRule='evenodd'
        d='M12 1a11 11 0 1 0 0 22 11 11 0 0 0 0-22Zm-1.1 5.2h2.2v5.3l4.2 2.5-1.1 1.9-5.3-3.2Z'
      />
    ),
    art: (
      <>
        <circle cx={12} cy={12} r={12} fill='#4285F4' />
        <circle cx={12} cy={12} r={9.2} fill='#E8F0FE' />
        <path d='M12 12V6.2' stroke='#1967D2' strokeWidth={2} strokeLinecap='round' />
        <path d='m12 12 4.3 2.5' stroke='#1967D2' strokeWidth={2} strokeLinecap='round' />
        <circle cx={12} cy={12} r={1.5} fill='#EA4335' />
      </>
    )
  },
  wallet: {
    viewBox: '0 -2 34 34',
    mono: (
      <path
        fill={INK}
        fillRule='evenodd'
        d='M6 0h22a6 6 0 0 1 6 6v18a6 6 0 0 1-6 6H6a6 6 0 0 1-6-6V6a6 6 0 0 1 6-6ZM0 10.5v2.5h34v-2.5ZM0 17v2.5c5 0 7 .8 10.5 2.4 5.600 2.5 9.2 2.4 13-.4L34 14.5v-1.5L23 19c-3 1.8-5.5 1.8-10 0-4.5-1.7-7-2-13-2Z'
      />
    ),
    art: (
      <>
        <rect width={34} height={30} rx={6} fill='#34A853' />
        <path d='M0 9a4 4 0 0 1 4-4h26a4 4 0 0 1 4 4v15a6 6 0 0 1-6 6H6a6 6 0 0 1-6-6Z' fill='#FBBC04' />
        <path d='M0 14a4 4 0 0 1 4-4h26a4 4 0 0 1 4 4v10a6 6 0 0 1-6 6H6a6 6 0 0 1-6-6Z' fill='#EA4335' />
        <path
          d='M0 14.5c4 0 6 .4 9 1.6l8.5 3.5c3 1.2 5.4.7 7.7-1.1L34 13v11a6 6 0 0 1-6 6H6a6 6 0 0 1-6-6Z'
          fill='#4285F4'
        />
      </>
    )
  },
  calculator: {
    viewBox: '0 0 24 24',
    art: (
      <>
        <path d='M7 3v8M3 7h8' stroke='#4285F4' strokeWidth={2.6} strokeLinecap='round' />
        <path d='M14 7h7' stroke='#34A853' strokeWidth={2.6} strokeLinecap='round' />
        <path d='m4 14 5.8 5.8M9.8 14 4 19.8' stroke='#EA4335' strokeWidth={2.6} strokeLinecap='round' />
        <path d='M14 15.2h7M14 19.4h7' stroke='#FBBC04' strokeWidth={2.6} strokeLinecap='round' />
      </>
    )
  },
  notes: {
    viewBox: '0 0 24 24',
    mono: (
      <path
        fill={INK}
        fillRule='evenodd'
        d='M5 1h9.5L20 6.5V21a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2ZM11.5 8.5A4.2 4.2 0 0 0 9.3 16.2V17.2h4.4v-1A4.2 4.2 0 0 0 11.5 8.5ZM9.3 18.2v1.4h4.4v-1.4Z'
      />
    ),
    art: (
      <>
        <path fill='#FBBC04' d='M5 0h9.5L21 6.5V22a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V2a2 2 0 0 1 2-2z' />
        <path fill='#EA8600' d='M14.5 0 21 6.5h-4.5a2 2 0 0 1-2-2z' />
        <path
          fill='#fff'
          d='M12 9a4.3 4.3 0 0 0-2.4 7.9V18h4.8v-1.1A4.3 4.3 0 0 0 12 9zM9.6 19h4.8v1.3H9.6z'
        />
      </>
    )
  },
  files: {
    viewBox: '0 0 24 24',
    mono: (
      <path fill={INK} d='M10 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8Z' />
    ),
    art: (
      <>
        <path fill='#1967D2' d='M2 3h7.2l2.6 2.8H22A2 2 0 0 1 24 7.8V12H0V5a2 2 0 0 1 2-2z' />
        <path fill='#4285F4' d='M0 8.8h24V19a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2z' />
        <path fill='#FBBC04' d='M15 8.8h9V17z' opacity={0.95} />
      </>
    )
  },
  camera: {
    viewBox: '0 0 24 24',
    mono: (
      <path
        fill={INK}
        fillRule='evenodd'
        d='M9 3 7.2 5H4a2.5 2.5 0 0 0-2.5 2.5v11A2.5 2.5 0 0 0 4 21h16a2.5 2.5 0 0 0 2.5-2.5v-11A2.5 2.5 0 0 0 20 5h-3.2L15 3ZM12 8a5 5 0 1 1 0 10 5 5 0 0 1 0-10Zm0 2.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6Z'
      />
    ),
    art: (
      <>
        <path
          fill='#5F6368'
          d='M8.6 3 6.8 5H3a2.5 2.5 0 0 0-2.5 2.5v11A2.5 2.5 0 0 0 3 21h18a2.5 2.5 0 0 0 2.5-2.5v-11A2.5 2.5 0 0 0 21 5h-3.8l-1.8-2z'
        />
        <circle cx={12} cy={13} r={5.8} fill='#fff' />
        <circle cx={12} cy={13} r={4.2} fill='#4285F4' />
        <circle cx={13.5} cy={11.5} r={1.2} fill='#D2E3FC' />
      </>
    )
  },
  weather: {
    viewBox: '0 0 24 24',
    art: (
      <>
        <circle cx={9} cy={9} r={6.2} fill='#FBBC04' />
        <path
          fill='#E8EAED'
          stroke='#fff'
          strokeWidth={0.6}
          d='M8.5 21a4.7 4.7 0 0 1-.5-9.38 6.2 6.2 0 0 1 11.9 1.5A4 4 0 0 1 19.5 21z'
        />
      </>
    )
  },
  mirrorworld: {
    viewBox: '15 6 66 36',
    art: (
      <>
        <circle cx='34' cy='24' r='17' fill='#17171a' />
        <circle cx='62' cy='24' r='16' stroke='#17171a' strokeWidth='2.5' />
      </>
    )
  },
  openrouter: {
    viewBox: '0 -5 30 30',
    art: (
      <path
        fill='#6566F1'
        fillRule='evenodd'
        d='M10 0h13a6.5 6.5 0 0 1 3.2 12.1L30 16.500V20h-6.500L18 14.600 A10 10 0 1 1 10 0Zm0 5.200a4.800 4.800 0 1 0 0 9.600 4.800 4.800 0 0 0 0-9.600Z'
      />
    )
  },
  maps: {
    viewBox: '-20 0 132.3 132.3',
    art: (
      <>
        <path fill='#1A73E8' d='M60.2 2.2C55.8.8 51 0 46.1 0 32 0 19.3 6.4 10.8 16.5l21.8 18.3L60.2 2.2z' />
        <path fill='#EA4335' d='M10.8 16.5C4.1 24.5 0 34.9 0 46.1c0 8.7 1.7 15.7 4.6 22l28-33.3-21.8-18.3z' />
        <path
          fill='#4285F4'
          d='M46.2 28.5c9.8 0 17.7 7.9 17.7 17.7 0 4.3-1.6 8.3-4.2 11.4 0 0 13.9-16.6 27.5-32.7-5.6-10.8-15.3-19-27-22.7L32.6 34.8c3.3-3.8 8.1-6.3 13.6-6.3'
        />
        <path
          fill='#FBBC04'
          d='M46.2 63.8c-9.8 0-17.7-7.9-17.7-17.7 0-4.3 1.5-8.3 4.1-11.3l-28 33.3c4.8 10.6 12.8 19.2 21 29.9l34.1-40.5c-3.3 3.9-8.1 6.3-13.5 6.3'
        />
        <path
          fill='#34A853'
          d='M59.1 109.2c15.4-24.1 33.3-35 33.3-63 0-7.7-1.9-14.9-5.2-21.3L25.6 98c2.6 3.4 5.3 7.3 7.9 11.3 9.4 14.5 6.8 23.1 12.8 23.1s3.4-8.7 12.8-23.2'
        />
      </>
    )
  },
  youtube: {
    viewBox: '0 0 24 24',
    art: (
      <>
        <path fill='#FFFFFF' d='M9 8h8v8H9z' />
        <path
          fill='#FF0033'
          d='M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z'
        />
      </>
    )
  }
};
