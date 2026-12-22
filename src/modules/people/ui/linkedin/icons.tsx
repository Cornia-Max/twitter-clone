import type { Reaction } from '../../engine/types';

/** The filled glyphs of LinkedIn's navigation and post actions. */
const PATHS = {
  home: 'M23 9v2h-2v7a3 3 0 0 1-3 3h-4v-6h-4v6H6a3 3 0 0 1-3-3v-7H1V9l11-7 5 3.18V2h3v5.09L23 9Z',
  network:
    'M12 16v6H3v-6a3 3 0 0 1 3-3h3a3 3 0 0 1 3 3Zm5.5-3A3.5 3.5 0 1 0 14 9.5a3.5 3.5 0 0 0 3.5 3.5Zm1 2h-2a2.5 2.5 0 0 0-2.5 2.5V22h7v-4.5a2.5 2.5 0 0 0-2.5-2.5ZM7.5 2A4.5 4.5 0 1 0 12 6.5 4.49 4.49 0 0 0 7.5 2Z',
  jobs: 'M17 6V5a3 3 0 0 0-3-3h-4a3 3 0 0 0-3 3v1H2v4a3 3 0 0 0 3 3h14a3 3 0 0 0 3-3V6h-5ZM9 5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v1H9V5Zm10 9a4 4 0 0 0 3-1.38V17a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3v-4.38A4 4 0 0 0 5 14h14Z',
  message:
    'M16 4H8a7 7 0 0 0 0 14h4v4l8.16-5.39A6.78 6.78 0 0 0 23 11a7 7 0 0 0-7-7Zm-8 8.25A1.25 1.25 0 1 1 9.25 11 1.25 1.25 0 0 1 8 12.25Zm4 0A1.25 1.25 0 1 1 13.25 11 1.25 1.25 0 0 1 12 12.25Zm4 0A1.25 1.25 0 1 1 17.25 11 1.25 1.25 0 0 1 16 12.25Z',
  bell: 'M22 19h-8.28a2 2 0 1 1-3.44 0H2v-1a4.52 4.52 0 0 1 1.17-2.83l1-1.17h15.7l1 1.17A4.42 4.42 0 0 1 22 18v1ZM18.21 7.44A6.27 6.27 0 0 0 12 2a6.27 6.27 0 0 0-6.21 5.44L5 13h14l-.79-5.56Z',
  post: 'M19 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2Zm-2 10h-4v4h-2v-4H7v-2h4V7h2v4h4v2Z',
  search:
    'M21.41 18.59l-5.27-5.28A6.83 6.83 0 0 0 17 10a7 7 0 1 0-7 7 6.83 6.83 0 0 0 3.31-.86l5.28 5.27a2 2 0 0 0 2.82-2.82ZM5 10a5 5 0 1 1 5 5 5 5 0 0 1-5-5Z',
  like: 'M19.46 11l-3.91-3.91a7 7 0 0 1-1.69-2.74l-.49-1.47A2.76 2.76 0 0 0 10.76 1 2.75 2.75 0 0 0 8 3.74v1.12a9.19 9.19 0 0 0 .46 2.85L8.89 9H4.12A2.12 2.12 0 0 0 2 11.12a2.16 2.16 0 0 0 .92 1.76A2.11 2.11 0 0 0 2 14.62a2.14 2.14 0 0 0 1.28 2 2 2 0 0 0-.28 1 2.12 2.12 0 0 0 2 2.12v.14A2.12 2.12 0 0 0 7.12 22h7.49a8.08 8.08 0 0 0 3.58-.84l.31-.16H21V11h-1.54ZM19 19h-1l-.73.37a6.14 6.14 0 0 1-2.69.63H7.72a1 1 0 0 1-1-.72l-.25-.87-.85-.41A1 1 0 0 1 5 17l.17-1-.76-.74A1 1 0 0 1 4.27 14l.66-1.09-.73-1.1a.49.49 0 0 1 .08-.7.48.48 0 0 1 .34-.11h7.05l-1.31-3.92A7 7 0 0 1 10 4.86V3.75a.77.77 0 0 1 .75-.75.75.75 0 0 1 .71.51L12 5a9 9 0 0 0 2.13 3.5l4.5 4.5H19v6Z',
  comment:
    'M7 9h10v1H7V9Zm0 4h7v-1H7v1Zm16-2a6.78 6.78 0 0 1-2.84 5.61L12 22v-4H8A7 7 0 0 1 8 4h8a7 7 0 0 1 7 7Zm-2 0a5 5 0 0 0-5-5H8a5 5 0 0 0 0 10h6v2.28L19 15a4.79 4.79 0 0 0 2-4Z',
  repost:
    'M13.96 5H6c-.55 0-1 .45-1 1v10H3V6c0-1.66 1.34-3 3-3h7.96L12 0h2.37L17 4l-2.63 4H12l1.96-3ZM19 18c0 .55-.45 1-1 1h-7.96L12 16H9.63L7 20l2.63 4H12l-1.96-3H18c1.66 0 3-1.34 3-3V8h-2v10Z',
  send: 'M21 3L0 10l7.66 4.26L16 8l-6.26 8.34L14 24l7-21Z',
  globe:
    'M8 1a7 7 0 1 0 7 7 7 7 0 0 0-7-7ZM3 8a5 5 0 0 1 1-3l.55.55A1.5 1.5 0 0 1 5 6.62v1.07a.75.75 0 0 0 .22.53l.56.56a.75.75 0 0 0 .53.22H7v.69a.75.75 0 0 0 .22.53l.56.56a.75.75 0 0 1 .22.53V13a5 5 0 0 1-5-5Zm6.24 4.83l2-2.46a.75.75 0 0 0 .09-.8l-.58-1.16A.76.76 0 0 0 10 8H7v-.19a.51.51 0 0 1 .28-.45l.38-.19a.74.74 0 0 1 .3-.07.75.75 0 0 1 .42.13l.32.22a.73.73 0 0 0 .38.12h.25a.5.5 0 0 0 .5-.5V6.5a.5.5 0 0 0-.5-.5H8.5a.5.5 0 0 1-.5-.5v-.19a.5.5 0 0 1 .15-.35l1-1A.5.5 0 0 0 9.21 3.5 5 5 0 0 1 9.24 12.83Z'
} as const;
export type IconName = keyof typeof PATHS;

export function Icon({
  name,
  size = 24,
  className
}: {
  name: IconName;
  size?: number;
  className?: string;
}): React.JSX.Element {
  return (
    <svg
      viewBox={name === 'globe' ? '0 0 16 16' : '0 0 24 24'}
      width={size}
      height={size}
      fill='currentColor'
      aria-hidden
      className={className}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

export function Wordmark({ height = 34, dark }: { height?: number; dark?: boolean }): React.JSX.Element {
  const blue = dark ? '#ffffff' : '#0A66C2';
  return (
    <span
      role='img'
      aria-label='LinkedIn'
      className='inline-flex items-center gap-[1px]'
      style={{ height, color: blue }}
    >
      <b className='font-bold tracking-[-.035em]' style={{ fontSize: height * 0.86, lineHeight: 1 }}>
        Linked
      </b>
      <InMark size={height * 0.86} />
    </span>
  );
}
/** The square "in". */
export function InMark({
  size = 34,
  color = '#0A66C2',
  ink = '#ffffff'
}: {
  size?: number;
  color?: string;
  ink?: string;
}): React.JSX.Element {
  return (
    <svg viewBox='0 0 34 34' width={size} height={size} aria-hidden>
      <rect width='34' height='34' rx='3.5' fill={color} />
      <path
        fill={ink}
        d='M5 13h5v16H5V13Zm2.5-8a2.9 2.9 0 1 1 0 5.8 2.9 2.9 0 0 1 0-5.8ZM13.2 13H18v2.2h.1c.7-1.3 2.3-2.6 4.7-2.6 5 0 6.2 3.3 6.2 7.6V29h-5v-7.8c0-1.9 0-4.2-2.6-4.2s-3.1 2-3.1 4.1V29h-5V13Z'
      />
    </svg>
  );
}

export const REACTION: Record<Reaction, { label: string; color: string; ring: string }> = {
  like: { label: 'Like', color: '#378fe9', ring: '#0a66c2' },
  celebrate: { label: 'Celebrate', color: '#6dae4f', ring: '#44712e' },
  support: { label: 'Support', color: '#a872e8', ring: '#7a3fbe' },
  love: { label: 'Love', color: '#df704d', ring: '#b24020' },
  insightful: { label: 'Insightful', color: '#f5bb5c', ring: '#915907' },
  funny: { label: 'Funny', color: '#5bb8cb', ring: '#165f6b' }
};
const FACE: Record<Reaction, React.ReactNode> = {
  like: (
    <path
      d='M9.2 20.5h-2V13h2v7.5Zm11-6.4c0-.9-.7-1.5-1.6-1.5h-3.9l.6-3c.2-1.1-.4-2-1.3-2-.5 0-.8.3-1 .8l-2.4 4.7v7l1 .5h5.6c.8 0 1.4-.6 1.4-1.4 0-.3-.1-.5-.2-.7.7-.2 1.1-.7 1.1-1.4 0-.3-.1-.6-.3-.9.6-.2 1-.8 1-1.4v-.7Z'
      fill='#fff'
      stroke='#0a66c2'
      strokeWidth='.9'
      strokeLinejoin='round'
    />
  ),
  celebrate: (
    <path
      d='M12.4 7.7c.8-.4 1.5 0 1.9.7l2.6 5.3.5-1.6c.3-.9 1.8-.8 1.9.3l.3 3.6c.2 2.2-1 4-3 4.8-2 .7-3.9.2-5.2-1.4l-4.3-5.1c-.7-1 .5-2.1 1.4-1.4l-.9-1.3c-.7-1.1.8-2.1 1.6-1.1l.6.8-1-1.8c-.6-1.2 1-2 1.7-.9l3 4.5-2-4c-.3-.6-.1-1.1.9-1.4Z'
      fill='#dcf0cb'
      stroke='#44712e'
      strokeWidth='.9'
      strokeLinejoin='round'
    />
  ),
  support: (
    <>
      <path
        d='M14 13.4c-1-1.9-4.1-1.6-4.1.8 0 1.8 2.3 3.2 4.1 4.6 1.8-1.4 4.1-2.8 4.1-4.6 0-2.4-3.1-2.7-4.1-.8Z'
        transform='translate(0 -4)'
        fill='#efe2fd'
        stroke='#7a3fbe'
        strokeWidth='.8'
      />
      <path
        d='M7 17.5c2-.6 3.5 0 4.6 1.2h3.2c1 0 1 1.4 0 1.5h-2.4 3.2l3.3-2c1-.6 1.9.7 1.1 1.4L16.5 22H10l-3-1v-3.5Z'
        fill='#efe2fd'
        stroke='#7a3fbe'
        strokeWidth='.8'
        strokeLinejoin='round'
      />
    </>
  ),
  love: (
    <path
      d='M14 10.4c-1.9-3.3-7.4-2.4-7.4 1.8 0 3.3 4 5.6 7.4 8.3 3.4-2.7 7.4-5 7.4-8.3 0-4.2-5.5-5.1-7.4-1.8Z'
      fill='#fde2d9'
      stroke='#b24020'
      strokeWidth='.9'
    />
  ),
  insightful: (
    <>
      <path
        d='M14 6.6a5 5 0 0 0-3 9c.6.5.8 1.1.8 1.8h4.4c0-.7.2-1.3.8-1.8a5 5 0 0 0-3-9Z'
        fill='#fff3d6'
        stroke='#915907'
        strokeWidth='.9'
      />
      <path d='M12 19h4m-3.4 1.8h2.8' stroke='#915907' strokeWidth='1' strokeLinecap='round' />
    </>
  ),
  funny: (
    <>
      <circle cx='14' cy='14' r='7.2' fill='#d7f1f6' stroke='#165f6b' strokeWidth='.9' />
      <path d='M9.8 14.4h8.4c-.2 2.6-2 4.3-4.2 4.3s-4-1.7-4.2-4.3Z' fill='#165f6b' />
      <path
        d='M10.2 11.7c.5-.9 1.7-.9 2.2 0m3.2 0c.5-.9 1.7-.9 2.2 0'
        stroke='#165f6b'
        strokeWidth='1'
        fill='none'
        strokeLinecap='round'
      />
    </>
  )
};
export function ReactionIcon({ kind, size = 16 }: { kind: Reaction; size?: number }): React.JSX.Element {
  return (
    <svg
      viewBox='0 0 28 28'
      width={size}
      height={size}
      role='img'
      aria-label={REACTION[kind].label}
      className='shrink-0'
    >
      <circle cx='14' cy='14' r='13.5' fill={REACTION[kind].color} />
      {FACE[kind]}
    </svg>
  );
}
