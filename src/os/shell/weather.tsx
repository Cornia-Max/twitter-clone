import { useEffect } from 'react';
import { clock, MINUTE } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { mirror } from '@/mirror';
import { player } from '@/world/player';
import { settings } from '@/world/settings';
import type { HazardItem, WeatherNow } from '@/contracts/mirror';

const REFRESH = 20 * MINUTE;

const sky = createSlice(
  'osSky',
  () => ({ at: 0, place: '', now: null as WeatherNow | null, alert: null as HazardItem | null }),
  { persist: false }
);

async function refresh(): Promise<void> {
  const home = player.get().me?.home;
  if (!home) return;
  const place = `${home.lat},${home.lon}`;
  const { at, place: last } = sky.get();
  if (place === last && clock.now() - at < REFRESH) return;
  sky.set((s) => void Object.assign(s, { at: clock.now(), place }));
  const [now, hazards] = await Promise.all([
    mirror.weather(home.lat, home.lon).catch(() => null),
    mirror.hazards(home.lat, home.lon).catch(() => [])
  ]);
  const alert = hazards.find(
    (h) => (h.severity === 'extreme' || h.severity === 'severe') && (!h.endsAt || h.endsAt > clock.now())
  );
  sky.set((s) => {
    // Offline: keep the last reading for a while rather than blinking.
    if (now) s.now = now;
    else if (clock.now() - at > 6 * REFRESH) s.now = null;
    s.alert = alert ?? null;
  });
}

/** Real weather at the player's home, shared by the lock screen and At a Glance. Null until (or unless) known. */
export function useWeather(): { weather: WeatherNow | null; alert: HazardItem | null; temperature: string } {
  const home = player.use((s) => s.me?.home);
  const units = settings.use((s) => s.units);
  const { now, alert } = sky.use((s) => ({ now: s.now, alert: s.alert }));

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), MINUTE);
    return () => clearInterval(timer);
  }, [home?.lat, home?.lon]);

  const imperial = units === 'imperial' || (units === 'auto' && home?.countryCode === 'US');
  const degrees = now && Math.round(imperial ? now.tempC * 1.8 + 32 : now.tempC);
  return { weather: now, alert, temperature: degrees === null ? '' : `${degrees}°${imperial ? 'F' : 'C'}` };
}

type Sky = 'clear' | 'partly' | 'cloudy' | 'fog' | 'rain' | 'snow' | 'storm';
/** WMO weather interpretation codes. */
export function skyOf(code: number): Sky {
  if (code === 0) return 'clear';
  if (code <= 2) return 'partly';
  if (code === 3) return 'cloudy';
  if (code <= 48) return 'fog';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if (code >= 95) return 'storm';
  return 'rain';
}
export const SKY_LABEL: Record<Sky, string> = {
  clear: 'Clear',
  partly: 'Partly cloudy',
  cloudy: 'Cloudy',
  fog: 'Fog',
  rain: 'Rain',
  snow: 'Snow',
  storm: 'Thunderstorms'
};

const CLOUD = 'M17.6 18.5H7.2a4.2 4.2 0 0 1-.5-8.4 5.6 5.6 0 0 1 10.7 1.2 3.6 3.6 0 0 1 .2 7.2z';
const LOW_CLOUD = 'M17.6 15.5H7.2a4.2 4.2 0 0 1-.5-8.4 5.6 5.6 0 0 1 10.7 1.2 3.6 3.6 0 0 1 .2 7.2z';

/** Small filled weather mark in the colours of the Pixel weather app. */
export function SkyIcon({
  code,
  isDay,
  size = 22
}: {
  code: number;
  isDay: boolean;
  size?: number;
}): React.JSX.Element {
  const kind = skyOf(code);
  const orb = isDay ? '#fdc43f' : '#c9d7ff';
  const moon = 'M19.5 14.6A8 8 0 1 1 10 4.3a6.6 6.6 0 0 0 9.5 10.3z';
  return (
    <svg viewBox='0 0 24 24' width={size} height={size} role='img' aria-label={SKY_LABEL[kind]}>
      {kind === 'clear' &&
        (isDay ? <circle cx='12' cy='12' r='7.2' fill={orb} /> : <path d={moon} fill={orb} />)}
      {kind === 'partly' && (
        <>
          <circle cx='15.5' cy='8.5' r='5' fill={orb} />
          <path d={CLOUD} fill='#e8edf7' />
        </>
      )}
      {kind === 'cloudy' && (
        <>
          <path d={LOW_CLOUD} fill='#a9b6cc' transform='translate(3 -2)' />
          <path d={CLOUD} fill='#e8edf7' />
        </>
      )}
      {kind === 'fog' && (
        <>
          <path d={LOW_CLOUD} fill='#cfd7e6' transform='translate(0 -2)' />
          <path d='M5 17h14M7 20.5h10' stroke='#cfd7e6' strokeWidth='1.8' strokeLinecap='round' />
        </>
      )}
      {(kind === 'rain' || kind === 'snow' || kind === 'storm') && (
        <path d={LOW_CLOUD} fill={kind === 'storm' ? '#a9b6cc' : '#dbe3f0'} transform='translate(0 -1)' />
      )}
      {kind === 'rain' && (
        <path
          d='M8 17l-1 3M12.5 17l-1 3M17 17l-1 3'
          stroke='#5aa7ff'
          strokeWidth='1.9'
          strokeLinecap='round'
        />
      )}
      {kind === 'snow' && (
        <g fill='#cfe6ff'>
          <circle cx='7.5' cy='18.5' r='1.3' />
          <circle cx='12' cy='20.5' r='1.3' />
          <circle cx='16.5' cy='18.5' r='1.3' />
        </g>
      )}
      {kind === 'storm' && <path d='M12.8 13.5l-3.6 5h2.7l-1 4 4.2-5.6h-2.8l1.6-3.4z' fill='#fdc43f' />}
    </svg>
  );
}
