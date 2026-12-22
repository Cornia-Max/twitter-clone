import { useId } from 'react';

/** The folded ribbon of light behind Stripe's sign-in and landing pages. Drawn for 1280x900. */
export function Wave({ className }: { className?: string }): React.JSX.Element {
  const id = useId().replace(/\W/g, '');
  const fill = (name: string): string => `url(#${id}${name})`;
  const stripes = Array.from({ length: 26 }, (_, i) => i);
  return (
    <svg viewBox='0 0 1280 900' preserveAspectRatio='xMidYMin slice' className={className} aria-hidden>
      <defs>
        <linearGradient id={`${id}a`} x1='190' y1='0' x2='960' y2='120' gradientUnits='userSpaceOnUse'>
          <stop offset='0' stopColor='#d9f0ff' />
          <stop offset='0.28' stopColor='#a9d2ff' />
          <stop offset='0.46' stopColor='#c9b7de' />
          <stop offset='0.58' stopColor='#fbab1e' />
          <stop offset='0.78' stopColor='#ff8a00' />
          <stop offset='0.92' stopColor='#ff5a36' />
          <stop offset='1' stopColor='#ff4b4b' />
        </linearGradient>
        <linearGradient id={`${id}b`} x1='820' y1='0' x2='1230' y2='880' gradientUnits='userSpaceOnUse'>
          <stop offset='0' stopColor='#ff4a2e' />
          <stop offset='0.35' stopColor='#ff6d4d' />
          <stop offset='0.65' stopColor='#ff9a4a' />
          <stop offset='1' stopColor='#ffbf6e' />
        </linearGradient>
        <linearGradient id={`${id}c`} x1='1000' y1='0' x2='1240' y2='800' gradientUnits='userSpaceOnUse'>
          <stop offset='0' stopColor='#c93f9a' />
          <stop offset='0.4' stopColor='#f07fae' />
          <stop offset='0.75' stopColor='#ff7fc0' />
          <stop offset='1' stopColor='#7a53ff' />
        </linearGradient>
        <linearGradient id={`${id}d`} x1='800' y1='300' x2='1200' y2='760' gradientUnits='userSpaceOnUse'>
          <stop offset='0' stopColor='#ff8a00' />
          <stop offset='0.6' stopColor='#ff7a1a' />
          <stop offset='1' stopColor='#ff4d52' />
        </linearGradient>
        <linearGradient id={`${id}e`} x1='880' y1='500' x2='1180' y2='900' gradientUnits='userSpaceOnUse'>
          <stop offset='0' stopColor='#ff9fe5' />
          <stop offset='1' stopColor='#fb5fd6' />
        </linearGradient>
        <filter id={`${id}soft`} x='-5%' y='-5%' width='110%' height='110%'>
          <feGaussianBlur stdDeviation='2.2' />
        </filter>
      </defs>
      <g filter={`url(#${id}soft)`}>
        <path d='M840 480C960 560 1090 640 1190 790l20 130h-60C1050 830 950 760 860 690z' fill={fill('e')} />
        <path
          d='M186 -10h660c60 90 130 200 180 320 60 150 130 310 160 410C1080 610 960 540 860 470 620 330 420 240 340 150 280 90 230 40 186-10z'
          fill={fill('a')}
        />
        <path
          d='M880 150c70 90 150 200 200 330 50 120 90 180 110 260C1090 650 980 580 890 520z'
          fill={fill('d')}
        />
        <path
          d='M800-10h234c70 130 120 290 152 480 30 180 50 320 46 440h-60c-10-190-70-360-150-510C950 260 880 120 800-10z'
          fill={fill('b')}
        />
        <path
          d='M1030-10c90 150 140 310 160 480 40 60 70 120 100 160v290h-66C1236 640 1180 330 1030-10z'
          fill={fill('c')}
        />
        <path d='M1190 480c40 60 70 110 100 145v110c-40-90-80-170-100-255z' fill='#ff8f7a' />
      </g>
      <g stroke='#fff' strokeOpacity='0.09' fill='none'>
        {stripes.map((i) => (
          <path
            key={i}
            d={`M${560 + i * 13}-10c${70 + i * 2} 130 ${190 + i * 3} 300 ${470 - i * 4} ${560 - i * 3}`}
          />
        ))}
        {stripes.slice(0, 12).map((i) => (
          <path key={`r${i}`} d={`M${860 + i * 16}-10c90 150 200 330 ${330 - i * 6} ${830 - i * 4}`} />
        ))}
      </g>
    </svg>
  );
}
