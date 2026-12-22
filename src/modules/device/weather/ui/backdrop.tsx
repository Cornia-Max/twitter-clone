import { useMemo } from 'react';
import cn from 'clsx';
import { rng } from '@/kernel/rng';
import { skyOf } from '@/os/shell/weather';

type Look = ReturnType<typeof skyOf>;

/** Top and bottom of the sky, by day and by night, in the dark and the light theme. */
const SKIES: Record<Look, { day: string; night: string; light: string }> = {
  clear: { day: '#1D4E9E,#4C82D6', night: '#050B2E,#23316E', light: '#7DB6FF,#DCEBFF' },
  partly: { day: '#2A4F94,#6283C4', night: '#0A1238,#2C3A77', light: '#8DBBF5,#E1ECFD' },
  cloudy: { day: '#33456F,#64759F', night: '#10162F,#343E66', light: '#A9BAD6,#E6ECF6' },
  fog: { day: '#465270,#7C879F', night: '#171C2E,#434B62', light: '#BCC6D6,#EDF1F6' },
  rain: { day: '#26367A,#4A5FA8', night: '#0A1034,#27346F', light: '#92A6DD,#DFE6FA' },
  snow: { day: '#46619B,#8FA6D3', night: '#141D42,#46568C', light: '#B4CBEF,#F0F5FD' },
  storm: { day: '#1C2352,#454D85', night: '#070A20,#252B57', light: '#8A92BC,#DADDEE' }
};

const STYLE = `
@keyframes weather-fall { to { transform: translate3d(var(--dx), 115cqh, 0); } }
@keyframes weather-drift { from { transform: translate3d(-60%, 0, 0); } to { transform: translate3d(100cqw, 0, 0); } }
@keyframes weather-twinkle { 50% { opacity: .15; } }
@keyframes weather-glow { 50% { transform: scale(1.12); opacity: .8; } }
@keyframes weather-flash { 0%, 91%, 94%, 97%, 100% { opacity: 0; } 92%, 95% { opacity: .55; } }
@media (prefers-reduced-motion: reduce) { .weather-sky * { animation-play-state: paused !important; } }`;

/** The moving sky behind a city: drops, flakes, clouds, stars or the sun. */
export function Backdrop({
  code,
  isDay,
  wind = 0
}: {
  code: number;
  isDay: boolean;
  wind?: number;
}): React.JSX.Element {
  const look = skyOf(code);
  const heavy = [65, 67, 75, 82, 86, 95, 96, 99].includes(code);
  const bits = useMemo(() => {
    const r = rng(`sky:${look}:${heavy}`);
    return Array.from({ length: 60 }, () => ({
      x: r.next(),
      y: r.next(),
      size: r.next(),
      pace: r.next(),
      wait: r.next()
    }));
  }, [look, heavy]);
  const { day, night, light } = SKIES[look];
  const falling =
    look === 'rain' || look === 'storm' ? (heavy ? 60 : 34) : look === 'snow' ? (heavy ? 60 : 36) : 0;
  const clouds = { clear: 0, partly: 3, cloudy: 5, fog: 5, rain: 3, snow: 3, storm: 5 }[look];
  const lean = Math.min(30, wind / 2);
  return (
    <div
      aria-hidden
      className='weather-sky absolute inset-0 overflow-hidden'
      style={{ containerType: 'size' }}
    >
      <style>{STYLE}</style>
      <div
        className='absolute inset-0 hidden dark:block'
        style={{ background: `linear-gradient(${isDay ? day : night})` }}
      />
      <div
        className='absolute inset-0 dark:hidden'
        style={{ background: `linear-gradient(${isDay ? light : night})` }}
      />
      {!isDay &&
        (look === 'clear' || look === 'partly') &&
        bits.map((bit, i) => (
          <span
            key={i}
            className='absolute rounded-full bg-white'
            style={{
              left: `${bit.x * 100}%`,
              top: `${bit.y * 70}%`,
              width: 1 + bit.size * 1.6,
              height: 1 + bit.size * 1.6,
              opacity: 0.35 + bit.pace * 0.5,
              animation: i % 3 ? undefined : `weather-twinkle ${2 + bit.pace * 4}s ${bit.wait * 4}s infinite`
            }}
          />
        ))}
      {isDay && (look === 'clear' || look === 'partly') && (
        <span
          className='absolute -top-24 -right-20 size-80 rounded-full'
          style={{
            background: 'radial-gradient(circle, #FFE9A8 0 14%, #FFD66B66 30%, transparent 68%)',
            animation: 'weather-glow 9s ease-in-out infinite'
          }}
        />
      )}
      {bits.slice(0, clouds).map((bit, i) => (
        <span
          key={i}
          className={cn(
            'absolute rounded-full blur-3xl',
            isDay ? 'bg-white/20 dark:bg-white/10' : 'bg-white/8'
          )}
          style={{
            top: `${(i / clouds) * 70 + bit.y * 8}%`,
            width: `${70 + bit.size * 60}%`,
            height: 90 + bit.x * 80,
            animation: `weather-drift ${46 + bit.pace * 50 - lean}s ${-bit.wait * 90}s linear infinite`
          }}
        />
      ))}
      {bits.slice(0, falling).map((bit, i) => {
        const snow = look === 'snow';
        const seconds = snow ? 7 + bit.pace * 7 : 1.1 + bit.pace * 1.3;
        return (
          <span
            key={i}
            className={cn(
              'absolute -top-6 rounded-full',
              snow ? 'bg-white/80' : 'bg-linear-to-b from-transparent to-[#C9D8FF]/70'
            )}
            style={
              {
                left: `${bit.x * 115 - 5}%`,
                width: snow ? 2 + bit.size * 4 : 2,
                height: snow ? 2 + bit.size * 4 : 10 + bit.size * 14,
                '--dx': `${(snow ? (bit.y - 0.5) * 90 : 0) - lean * 3}px`,
                animation: `weather-fall ${seconds}s ${-bit.wait * seconds}s linear infinite`
              } as React.CSSProperties
            }
          />
        );
      })}
      {look === 'storm' && (
        <span
          className='absolute inset-0 bg-white opacity-0'
          style={{ animation: 'weather-flash 11s linear infinite' }}
        />
      )}
    </div>
  );
}
