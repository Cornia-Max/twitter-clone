import { ICONS } from './icon-paths';
import type { CSSProperties } from 'react';

export type IconName = keyof typeof ICONS;

export function Icon({
  name,
  size = 24,
  className,
  style
}: {
  name: IconName;
  size?: number;
  className?: string;
  style?: CSSProperties;
}): React.JSX.Element {
  return (
    <svg
      viewBox='0 -960 960 960'
      width={size}
      height={size}
      fill='currentColor'
      aria-hidden
      className={className}
      style={{ flexShrink: 0, ...style }}
    >
      <path d={ICONS[name]} />
    </svg>
  );
}

/** Hat and glasses. */
export const Incognito = ({
  size = 24,
  className
}: {
  size?: number;
  className?: string;
}): React.JSX.Element => (
  <svg viewBox='0 0 24 24' width={size} height={size} fill='currentColor' aria-hidden className={className}>
    <path d='M17.06 13c-1.86 0-3.42 1.33-3.82 3.1-.95-.41-1.82-.3-2.48-.01C10.35 14.31 8.79 13 6.94 13 4.77 13 3 14.79 3 17s1.77 4 3.94 4c2.06 0 3.74-1.62 3.9-3.68.34-.24 1.23-.69 2.32.02.18 2.05 1.84 3.66 3.9 3.66 2.17 0 3.94-1.79 3.94-4s-1.77-4-3.94-4ZM6.94 19.86c-1.56 0-2.81-1.28-2.81-2.86s1.26-2.86 2.81-2.86c1.56 0 2.81 1.28 2.81 2.86s-1.25 2.86-2.81 2.86Zm10.12 0c-1.56 0-2.81-1.28-2.81-2.86s1.25-2.86 2.81-2.86 2.82 1.28 2.82 2.86-1.27 2.86-2.82 2.86ZM22 10.5H2V12h20v-1.5Zm-6.47-7.87c-.22-.49-.78-.75-1.31-.58L12 2.79l-2.23-.74-.05-.01a1.06 1.06 0 0 0-1.29.67L6 9h12l-2.44-6.32-.03-.05Z' />
  </svg>
);

/** Google's four colours in the microphone. */
export const GoogleMic = ({ size = 24 }: { size?: number }): React.JSX.Element => (
  <svg viewBox='0 0 24 24' width={size} height={size} aria-hidden>
    <path fill='#4285f4' d='M12 15c1.66 0 3-1.31 3-2.97v-7.02a3 3 0 1 0-6 0v7.02A2.98 2.98 0 0 0 12 15Z' />
    <path fill='#34a853' d='M11 18.92h2V22h-2z' />
    <path fill='#fbbc04' d='M7 12H5c0 1.93.78 3.68 2.05 4.95l1.42-1.42A4.97 4.97 0 0 1 7 12Z' />
    <path
      fill='#ea4335'
      d='M12 17a4.98 4.98 0 0 1-3.53-1.47l-1.42 1.42A6.99 6.99 0 0 0 12 19c3.87 0 7-3.14 7-7h-2a5 5 0 0 1-5 5Z'
    />
  </svg>
);

export const GoogleLens = ({ size = 24 }: { size?: number }): React.JSX.Element => (
  <svg viewBox='0 -960 960 960' width={size} height={size} aria-hidden>
    <circle cx='480' cy='-440' r='120' fill='#4285f4' />
    <circle cx='720' cy='-240' r='80' fill='#34a853' />
    <path fill='#fbbc04' d='M280-120q-66 0-113-47t-47-113v-80h80v80q0 33 23.5 56.5T280-200h200v80H280Z' />
    <path
      fill='#ea4335'
      d='M200-600v120h-80v-120q0-66 47-113t113-47h80l40-80h80v160H280q-33 0-56.5 23.5T200-600Z'
    />
    <path
      fill='#4285f4'
      d='M760-440v-160q0-33-23.5-56.5T680-680H480v-160h80l40 80h80q66 0 113 47t47 113v160h-80Z'
    />
  </svg>
);
