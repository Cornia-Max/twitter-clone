/** The shop's own icons, where the usual set looks different. */
interface IconProps {
  size?: number;
  className?: string;
}

/** The cart with the number of things in it. */
export function CartIcon({
  count,
  size = 30,
  colour
}: {
  count: number;
  size?: number;
  colour: string;
}): React.JSX.Element {
  return (
    <svg width={size} height={(size * 28) / 36} viewBox='0 0 36 28' fill='none' aria-hidden>
      <path
        d='M1.5 4.2h5.2l5.1 14.2h16.4L33.6 6.4'
        stroke={colour}
        strokeWidth='2.4'
        strokeLinejoin='round'
        strokeLinecap='round'
      />
      <circle cx='14.6' cy='24' r='2.3' fill={colour} />
      <circle cx='26.4' cy='24' r='2.3' fill={colour} />
      <text
        x='20.6'
        y='13'
        textAnchor='middle'
        fontSize='13'
        fontWeight='700'
        fill={colour === '#fff' ? '#fff' : '#0f1111'}
      >
        {count > 99 ? '99+' : count}
      </text>
    </svg>
  );
}

export const HomeIcon = ({ size = 24, className }: IconProps): React.JSX.Element => (
  <svg
    width={size}
    height={size}
    viewBox='0 0 24 24'
    fill='none'
    stroke='currentColor'
    strokeWidth='1.9'
    strokeLinejoin='round'
    className={className}
    aria-hidden
  >
    <path d='M3.5 10.5L12 3.5l8.5 7V20.5h-5.6v-6.2a2.9 2.9 0 0 0-5.8 0v6.2H3.5z' />
  </svg>
);

export const LensIcon = ({ size = 24, className }: IconProps): React.JSX.Element => (
  <svg
    width={size}
    height={size}
    viewBox='0 0 24 24'
    fill='none'
    stroke='currentColor'
    strokeWidth='1.8'
    strokeLinecap='round'
    strokeLinejoin='round'
    className={className}
    aria-hidden
  >
    <path d='M13 5H6.5L5 7H4a1.6 1.6 0 0 0-1.6 1.6V18A1.6 1.6 0 0 0 4 19.6h14a1.6 1.6 0 0 0 1.6-1.6v-7' />
    <circle cx='11' cy='13' r='3.6' />
    <path
      d='M19 1.8c.3 2 1.2 2.9 3.2 3.2-2 .3-2.9 1.2-3.2 3.2-.3-2-1.2-2.9-3.2-3.2 2-.3 2.9-1.2 3.2-3.2z'
      fill='currentColor'
      strokeWidth='.6'
    />
  </svg>
);

/** The blue "a" of Alexa for Shopping. */
export const AlexaMark = ({ size = 26, className }: IconProps): React.JSX.Element => (
  <svg width={size} height={size} viewBox='0 0 32 32' fill='none' className={className} aria-hidden>
    <defs>
      <linearGradient id='amazon-alexa' x1='4' y1='26' x2='28' y2='4' gradientUnits='userSpaceOnUse'>
        <stop stopColor='#1a45ff' />
        <stop offset='1' stopColor='#2fd3ff' />
      </linearGradient>
    </defs>
    <path
      d='M23.5 6.5C15.5 5 6.5 11 5.6 18.5c-.6 5 3.6 7 7.9 5.2 4.8-2 8.5-8.7 10-17.2-1.4 6.2-2.3 11.5-1.5 14.8.8 3 4 3.2 6.5.2'
      stroke='url(#amazon-alexa)'
      strokeWidth='4.2'
      strokeLinecap='round'
      strokeLinejoin='round'
    />
  </svg>
);
