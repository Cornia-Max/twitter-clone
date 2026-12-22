import { useId } from 'react';
import { clock } from '@/kernel/clock';
import { ICON_PATHS } from './brand-icons';
import type { ReactNode } from 'react';

interface Mark {
  viewBox: string;
  art: ReactNode;
}

/** The Calendar icon shows today's date on Android. */
const Today = (): string => String(clock.date().getDate());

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

/** Marks that need more than one colour. Everything else is a single path in brand-icons.ts. */
export const MARKS: Record<string, Mark> = {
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
  clock: {
    viewBox: '0 0 24 24',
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
  }
};
