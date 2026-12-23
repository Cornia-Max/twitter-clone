import { useId } from 'react';
import cn from 'clsx';

/* What a camera at home sees. Drawn, and true: the door is open when it was left open, a server that is gone leaves a gap. */

export interface Seen {
  view: 'door' | 'room';
  /** 0..24, at the place. */
  hour: number;
  /** The street has no power: no lamp, no lit window. */
  dark: boolean;
  /** Left open and damaged. */
  open: boolean;
  who: 'person' | 'two' | 'cat' | null;
  /** Something is carried. */
  carries?: boolean;
  /** Runs or stands empty, one per server. */
  servers: ('on' | 'off' | 'gone')[];
  light?: boolean;
}

const still = (): boolean =>
  typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Somebody in a jacket with a hood, from behind and a little above. */
function Person({
  x,
  y,
  size,
  carries,
  flip
}: {
  x: number;
  y: number;
  size: number;
  carries?: boolean;
  flip?: boolean;
}): React.JSX.Element {
  return (
    <g transform={`translate(${x} ${y}) scale(${flip ? -size : size} ${size})`}>
      <ellipse cx={2} cy={0} rx={17} ry={3.4} fill='#000' opacity={0.45} />
      <g>
        {!still() && (
          <animateTransform
            attributeName='transform'
            type='translate'
            values='0 0;0 -1.4;0 0;0 -1.4;0 0'
            dur='1.5s'
            repeatCount='indefinite'
          />
        )}
        <path
          d='M-6 -34C-7 -22 -10 -12 -11 -2L-4 -1C-2 -12 0 -20 1 -27C3 -19 6 -10 7 -1L14 -2C13 -14 10 -24 8 -35Z'
          fill='#262a2e'
        />
        <path d='M-12 -2.6H-3.6L-3 0H-13.4ZM6.4 -2.4H14.6L16.6 0H6.4Z' fill='#d6d9da' />
        <path d='M-9 -34C-12 -48 -10 -62 1 -63C12 -62 14 -48 11 -33C5 -30 -3 -30 -9 -34Z' fill='#4b5258' />
        <path d='M-2 -61C-9 -64 -9 -78 1.5 -79C11 -78 11.5 -65 5 -61Z' fill='#5b6369' />
        <path d='M3.4 -74C8.4 -73 9.4 -68 7 -64C4.6 -65 3 -70 3.4 -74Z' fill='#a7adb0' />
        <path
          d={
            carries
              ? 'M8 -56C16 -52 19 -46 20 -39L15 -37C13 -43 10 -46 6 -48Z'
              : 'M9 -56C15 -48 16 -38 15 -29L10 -29C10 -38 8 -44 5 -49Z'
          }
          fill='#3d444a'
        />
        {carries && (
          <g>
            <path d='M12 -47L38 -44V-28L12 -30Z' fill='#7d858a' />
            <path d='M12 -47L18 -50L43 -47L38 -44Z' fill='#a1a8ac' />
            <path d='M16 -42L34 -40M16 -38L34 -36M16 -34L34 -32' stroke='#4a5156' strokeWidth={1.2} />
          </g>
        )}
        <path d='M-8 -56C-14 -48 -15 -38 -13 -30L-8 -30C-9 -39 -7 -45 -3 -50Z' fill='#3d444a' />
      </g>
    </g>
  );
}

function Cat({ x, y }: { x: number; y: number }): React.JSX.Element {
  return (
    <g transform={`translate(${x} ${y})`}>
      <ellipse cx={0} cy={0.5} rx={16} ry={2.2} fill='#000' opacity={0.4} />
      <g>
        {!still() && (
          <animateTransform
            attributeName='transform'
            type='translate'
            values='-26 0;26 0'
            dur='7s'
            repeatCount='indefinite'
          />
        )}
        <path
          d='M-13 -11C-19 -14 -19 -21 -23 -23'
          stroke='#8b9296'
          strokeWidth={2.4}
          strokeLinecap='round'
          fill='none'
        />
        <path
          d='M-13 -12C-8 -15 4 -15 10 -12C13 -11 13 -7 11 -6L11 0H8.6L8 -5.4C2 -4.4 -4 -4.4 -8 -5.4L-9 0H-11.4L-12 -6C-14 -8 -14 -10 -13 -12Z'
          fill='#8b9296'
        />
        <path
          d='M8 -15L9.4 -20L12 -17.4H15L17.6 -20L18.6 -15C19 -11 16 -9.4 13 -9.6C10 -9.8 8 -12 8 -15Z'
          fill='#9ba2a6'
        />
        <circle cx={11.6} cy={-14.4} r={0.9} fill='#f4fff4' />
        <circle cx={15.6} cy={-14.4} r={0.9} fill='#f4fff4' />
      </g>
    </g>
  );
}

function Door({ hour, dark, open, who, carries, light }: Seen): React.JSX.Element {
  const id = useId();
  const night = hour < 6 || hour >= 18.6;
  const c = night
    ? {
        sky: ['#0b0d0f', '#23282b'],
        far: '#171b1d',
        wall: '#8b9396',
        wallTo: '#4c5356',
        trim: '#aab1b4',
        door: '#3c4346',
        path: '#767e81',
        grass: '#3a4144',
        leaf: '#5d666a'
      }
    : {
        sky: ['#8fc3ea', '#dff0fa'],
        far: '#7e9b86',
        wall: '#f0dfc2',
        wallTo: '#d9c19a',
        trim: '#ffffff',
        door: '#1f5f63',
        path: '#cfc7b8',
        grass: '#6f9c56',
        leaf: '#3f7a43'
      };
  return (
    <>
      <defs>
        <linearGradient id={`${id}s`} x1='0' y1='0' x2='0' y2='1'>
          <stop stopColor={c.sky[0]} />
          <stop offset='1' stopColor={c.sky[1]} />
        </linearGradient>
        <linearGradient id={`${id}w`} x1='1' y1='0' x2='0' y2='0'>
          <stop stopColor={c.wallTo} />
          <stop offset='1' stopColor={c.wall} />
        </linearGradient>
        <radialGradient id={`${id}l`} cx='.5' cy='.5' r='.5'>
          <stop stopColor='#fff' stopOpacity={light ? 0.62 : 0.34} />
          <stop offset='1' stopColor='#fff' stopOpacity='0' />
        </radialGradient>
      </defs>
      <rect width='320' height='180' fill={`url(#${id}s)`} />
      <path d='M150 92V70L172 56L196 70V62H232V84L250 74L282 88H320V120H150Z' fill={c.far} />
      {night && !dark && (
        <g fill='#e7ebec'>
          <rect x='168' y='74' width='8' height='9' opacity='.75' />
          <rect x='212' y='70' width='7' height='8' opacity='.55' />
          <circle cx='290' cy='34' r='4' />
          <circle cx='290' cy='34' r='34' fill={`url(#${id}l)`} />
        </g>
      )}
      <path
        d='M290 36C290 28 282 27 276 28M291 36V118'
        stroke={night ? '#2d3336' : '#6b7377'}
        strokeWidth='2.6'
        fill='none'
      />
      <path d='M140 112H320V126H140Z' fill={night ? '#33393c' : '#8a8f93'} />
      <path
        d='M212 106C213 96 222 95 227 95H250C257 95 262 101 265 105L279 108C283 109 283 118 281 119H209C207 116 208 108 212 106Z'
        fill={night ? '#5a6266' : '#a63d34'}
      />
      <path
        d='M225 98H238V105H219C220 101 222 98 225 98ZM241 98H250C255 99 258 102 260 105H241Z'
        fill={night ? '#1b1f21' : '#bfd6e2'}
      />
      <circle cx='223' cy='119' r='6' fill='#141617' />
      <circle cx='266' cy='119' r='6' fill='#141617' />
      <path d='M118 126H320V180H86Z' fill={c.grass} />
      <path d='M118 126H176L214 180H78Z' fill={c.path} />
      <path d='M122 134H182M112 146H190M104 162H202' stroke='#000' strokeOpacity='.14' />
      <g stroke={night ? '#a6adb0' : '#f7f7f4'} strokeWidth='2.4'>
        {[196, 208, 220, 232, 244, 256, 268, 280, 292, 304, 316].map((x) => (
          <path key={x} d={`M${x} 124V141`} />
        ))}
        <path d='M190 128H320M190 136H320' strokeWidth='1.8' />
      </g>
      <path d='M300 180C286 160 292 142 306 134C304 146 314 140 320 136V180Z' fill={c.leaf} />
      <path d='M0 0H128L118 130L70 180H0Z' fill={`url(#${id}w)`} />
      <path d='M0 0H150L128 10H0Z' fill={night ? '#5b6366' : '#c9b48c'} />
      <path d='M30 26L98 32L93 141L24 164Z' fill={c.trim} />
      <path d='M36 32L92 37L88 138L31 157Z' fill={open ? '#050607' : c.door} />
      {open ? (
        <>
          <path d='M36 32L60 44L55 147L31 157Z' fill={c.door} />
          <path d='M41 42L55 49L52 92L38 90Z' fill='#000' opacity='.2' />
          <path
            d='M92 78L97 82L92 86L98 91L91 95L95 101'
            stroke={night ? '#e9edee' : '#8a6a3c'}
            strokeWidth='2.2'
            fill='none'
          />
          <path
            d='M70 150L78 146L82 150L76 154ZM88 152L93 150L95 154Z'
            fill={night ? '#c9cfd1' : '#b48b52'}
          />
        </>
      ) : (
        <>
          <path
            d='M43 41L84 45L82 82L40 85ZM39 94L81 90L79 128L35 139Z'
            fill='none'
            stroke='#000'
            strokeOpacity='.28'
            strokeWidth='2'
          />
          <circle cx='82' cy='90' r='2.8' fill={night ? '#e6eaeb' : '#d8b25a'} />
        </>
      )}
      <path d='M22 166L98 142L112 147L30 178Z' fill={night ? '#6c7477' : '#a99c86'} />
      {night && <ellipse cx='112' cy='130' rx='150' ry='84' fill={`url(#${id}l)`} />}
      {who === 'two' && <Person x={206} y={152} size={0.72} flip />}
      {(who === 'person' || who === 'two') && <Person x={142} y={166} size={1.06} carries={carries} />}
      {who === 'cat' && <Cat x={150} y={158} />}
    </>
  );
}

function Room({ hour, dark, who, carries, servers }: Seen): React.JSX.Element {
  const night = hour < 6.5 || hour >= 18.4 || dark;
  const c = night
    ? { wall: '#656d70', floor: '#41484b', box: '#1a1d1f', edge: '#8f979a', face: '#33393c' }
    : { wall: '#e4e0d8', floor: '#b79b78', box: '#26292d', edge: '#4b5157', face: '#3a3f45' };
  const rows = servers.slice(0, 5);
  const height = Math.min(26, 104 / Math.max(3, rows.length));
  return (
    <>
      <path d='M0 0H320V180H0Z' fill={c.wall} />
      <path d='M0 128H320V180H0Z' fill={c.floor} />
      <path d='M0 128H320' stroke='#000' strokeOpacity='.3' strokeWidth='3' />
      <path d='M232 26H296V132H232Z' fill={night ? '#525a5d' : '#c9c2b4'} />
      <path d='M238 32H290V132H238Z' fill={night ? '#3b4245' : '#8a6b4a'} />
      <circle cx='246' cy='86' r='2.6' fill='#d9dee0' />
      <path
        d='M20 34H64V74H20Z'
        fill={night ? '#0e1113' : '#a9d2ef'}
        stroke={night ? '#8a9295' : '#fff'}
        strokeWidth='3'
      />
      <path d='M42 34V74M20 54H64' stroke={night ? '#8a9295' : '#fff'} strokeWidth='2' />
      <ellipse cx='146' cy='156' rx='62' ry='7' fill='#000' opacity='.35' />
      <path d='M94 30H198V156H94Z' fill={c.box} stroke={c.edge} strokeWidth='2.6' />
      <path d='M104 36V150M188 36V150' stroke={c.edge} strokeWidth='1.6' strokeDasharray='1.6 3' />
      {rows.map((state, i) => {
        const y = 40 + i * (height + 3);
        if (state === 'gone')
          return (
            <g key={i}>
              <path d={`M106 ${y}H186V${y + height}H106Z`} fill='#070809' />
              <path
                d={`M110 ${y + 2}C118 ${y + height + 6} 128 ${y + height - 4} 132 ${y + height + 9}M176 ${y + 2}C172 ${y + 12} 180 ${y + 18} 174 ${y + height + 7}`}
                stroke='#aab1b4'
                strokeWidth='1.6'
                fill='none'
              />
            </g>
          );
        return (
          <g key={i}>
            <path d={`M106 ${y}H186V${y + height}H106Z`} fill={c.face} stroke={c.edge} strokeOpacity='.6' />
            {Array.from({ length: 11 }, (_, n) => (
              <path
                key={n}
                d={`M${113 + n * 5} ${y + 4}V${y + height - 4}`}
                stroke='#000'
                strokeOpacity='.45'
                strokeWidth='2.4'
              />
            ))}
            <circle cx='176' cy={y + height / 2 - 3} r='1.9' fill={state === 'on' ? '#7dffb0' : '#5a6063'}>
              {state === 'on' && !still() && (
                <animate
                  attributeName='opacity'
                  values='1;.35;1;.8;1'
                  dur={`${1.1 + i * 0.37}s`}
                  repeatCount='indefinite'
                />
              )}
            </circle>
            <circle cx='176' cy={y + height / 2 + 4} r='1.6' fill={state === 'on' ? '#8fd0ff' : '#5a6063'} />
          </g>
        );
      })}
      {!rows.length && <path d='M106 132H186V148H106Z' fill={c.face} stroke={c.edge} strokeOpacity='.6' />}
      {who === 'two' && <Person x={256} y={160} size={0.98} flip />}
      {(who === 'person' || who === 'two') && <Person x={214} y={172} size={1.22} carries={carries} flip />}
    </>
  );
}

export function Picture({
  className,
  label,
  ...seen
}: Seen & { className?: string; label: string }): React.JSX.Element {
  const night = seen.hour < 6 || seen.hour >= 18.6;
  return (
    <svg
      viewBox='0 0 320 180'
      role='img'
      aria-label={label}
      preserveAspectRatio='xMidYMid slice'
      className={cn('block size-full', className)}
    >
      {seen.view === 'room' ? <Room {...seen} /> : <Door {...seen} />}
      {seen.dark && night && <rect width='320' height='180' fill='#000' opacity='.34' />}
    </svg>
  );
}
