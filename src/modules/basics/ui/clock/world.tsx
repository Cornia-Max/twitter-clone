import { useEffect, useState } from 'react';
import cn from 'clsx';
import { clock, MINUTE, SECOND, useNow } from '@/kernel/clock';
import { mirror } from '@/mirror';
import { skyOf, useWeather } from '@/os/shell/weather';
import { Overlay } from '@/os/surface';
import { useLongPress } from '@/ui/gestures';
import { usePlayer } from '@/world/player';
import { settings as phone } from '@/world/settings';
import { clocks, nextRing } from '../../engine/clock/clocks';
import {
  clockText,
  dayAt,
  dayText,
  daysBetween,
  deviceZone,
  minutesAt,
  offsetAt,
  wallAt
} from '../../engine/time';
import { Empty, Fab, Icon, SearchField, TAP } from '../kit';
import { Time } from './app';
import { CITIES, cityFrom } from './cities';
import type { WeatherNow } from '@/contracts/mirror';
import type { IconName } from '../kit';
import type { City } from './cities';

export function weatherIcon(code: number, day: boolean): IconName {
  const sky = skyOf(code);
  if (sky === 'clear') return day ? 'light_mode' : 'clear_night';
  if (sky === 'partly') return day ? 'partly_cloudy_day' : 'cloud';
  return (
    { cloudy: 'cloud', fog: 'foggy', rain: 'rainy', snow: 'weather_snowy', storm: 'thunderstorm' } as const
  )[sky];
}

const known = new Map<string, Promise<WeatherNow | null>>();
/** The weather in a city, looked up once per visit. Null while unknown or offline. */
function useCityWeather(city: City): WeatherNow | null {
  const [weather, setWeather] = useState<WeatherNow | null>(null);
  useEffect(() => {
    let alive = true;
    const { key, name, place } = city;
    const asked =
      known.get(key) ??
      mirror
        .searchPlace(
          place && !/^(America|Europe|Asia|Africa|Pacific|Atlantic|Indian|Australia|Arctic)$/.test(place)
            ? `${name}, ${place}`
            : name
        )
        .then(([found]) => (found ? mirror.weather(found.lat, found.lon) : null))
        .catch(() => null);
    known.set(key, asked);
    void asked.then((w) => {
      if (!w) known.delete(key);
      if (alive) setWeather(w);
    });
    return () => void (alive = false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [city.key]);
  return weather;
}

export function WorldClock({ full, back }: { full: boolean; back: () => void }): React.JSX.Element {
  const { cities, alarms, settings } = clocks.use();
  const now = useNow(SECOND);
  const zone = deviceZone();
  const { weather, temperature } = useWeather();
  const [adding, setAdding] = useState(false);
  const next = alarms
    .filter(({ enabled }) => enabled)
    .flatMap((a) => a.snoozedUntil ?? nextRing(a, now, zone) ?? [])
    .sort((a, b) => a - b)[0];
  const { hour, minute, second } = wallAt(now, zone);
  const time = clockText(now, zone);
  const shown = settings.seconds ? time.replace(/(\d+:\d+)/, `$1:${String(second).padStart(2, '0')}`) : time;
  const date = dayText(dayAt(now, zone), { weekday: 'short', month: 'short', day: 'numeric' });

  if (adding) return <AddCity onDone={() => setAdding(false)} />;
  return (
    <>
      <div className='px-4 pb-32'>
        <div className='flex flex-col items-center pt-6 pb-10'>
          {settings.analog ? (
            <Dial hour={hour} minute={minute} second={settings.seconds ? second : undefined} />
          ) : (
            <Time
              text={shown}
              className={settings.seconds ? 'text-[76px] leading-20' : 'text-[96px] leading-24'}
              small='text-[0.3em]'
            />
          )}
        </div>
        <div className='flex items-center justify-between text-sm'>
          <span>{date}</span>
          {weather && (
            <span className='flex items-center gap-1.5'>
              <Icon name={weatherIcon(weather.code, weather.isDay)} size={18} />{' '}
              {temperature.replace(/[CF]$/, '')}
            </span>
          )}
          {next && (
            <span className='flex items-center gap-1.5'>
              <Icon name='alarm' size={18} />
              {dayText(dayAt(next, zone), { weekday: 'short' })} {clockText(next, zone)}
            </span>
          )}
        </div>
        <h2 className='pt-6 pb-3 text-sm text-(--sub)'>Locations</h2>
        <ul className='space-y-0.5 overflow-hidden rounded-3xl'>
          {cities.map((key) => (
            <CityCard key={key} city={cityFrom(key)} now={now} />
          ))}
        </ul>
        {!cities.length && (
          <p className='rounded-3xl bg-(--surface) px-5 py-8 text-center text-sm text-(--sub)'>
            Add a city to see what time it is there
          </p>
        )}
      </div>
      <Fab
        icon='add'
        label='Add city'
        onClick={() => setAdding(true)}
        look='size-20! rounded-[22px]! bg-(--pink) text-(--pink-ink)'
        className='absolute right-4 bottom-4'
      />
      {full && (
        <Overlay>
          <button
            type='button'
            aria-label='Close screen saver'
            autoFocus
            onClick={back}
            className='absolute inset-0 grid place-items-center bg-black font-google text-[#8D97D8] outline-none'
          >
            <span
              style={{
                translate: `${((Math.floor(now / MINUTE) * 37) % 60) - 30}px ${((Math.floor(now / MINUTE) * 53) % 200) - 100}px`
              }}
            >
              <Time text={time} className='text-[88px] leading-24' />
              <span className='mt-2 block text-lg'>{date}</span>
            </span>
          </button>
        </Overlay>
      )}
    </>
  );
}

function Dial({
  hour,
  minute,
  second
}: {
  hour: number;
  minute: number;
  second?: number;
}): React.JSX.Element {
  const hand = (turn: number, length: number, width: number, color: string): React.JSX.Element => (
    <line
      x1='0'
      y1='0'
      x2='0'
      y2={-length}
      stroke={color}
      strokeWidth={width}
      strokeLinecap='round'
      transform={`rotate(${turn * 360})`}
    />
  );
  return (
    <svg
      viewBox='-100 -100 200 200'
      className='w-64'
      role='img'
      aria-label={`${hour % 12 || 12}:${String(minute).padStart(2, '0')}`}
    >
      <circle r='98' fill='var(--surface)' />
      {Array.from({ length: 12 }, (_, i) => (
        <circle key={i} r={i % 3 ? 2 : 4} cy='-84' fill='var(--sub)' transform={`rotate(${i * 30})`} />
      ))}
      {hand(((hour % 12) + minute / 60) / 12, 46, 13, 'var(--text)')}
      {hand((minute + (second ?? 0) / 60) / 60, 70, 8, 'var(--on)')}
      {second !== undefined && hand(second / 60, 76, 2.5, 'var(--pink)')}
      <circle r='4' fill='var(--page)' />
    </svg>
  );
}

function CityCard({ city, now }: { city: City; now: number }): React.JSX.Element {
  const here = deviceZone();
  const { units } = phone.use();
  const country = usePlayer()?.home?.countryCode;
  const weather = useCityWeather(city);
  const [open, setOpen] = useState(false);
  const hold = useLongPress(() => setOpen(!open));
  const hours = (offsetAt(now, city.zone) - offsetAt(now, here)) / 60;
  const day = daysBetween(dayAt(now, here), dayAt(now, city.zone));
  const minutes = minutesAt(now, city.zone);
  const light = weather ? weather.isDay : minutes >= 6 * 60 && minutes < 19 * 60;
  const imperial = units === 'imperial' || (units === 'auto' && country === 'US');
  return (
    <li {...hold} className='flex min-h-29 items-center gap-3 bg-(--surface) py-4 pr-5 pl-5'>
      <div className='min-w-0 flex-1'>
        <p className='truncate text-2xl'>{city.name}</p>
        <p className='mt-1 flex items-center gap-2 text-sm text-(--sub)'>
          {hours
            ? `${hours > 0 ? '+' : '−'}${Math.floor(Math.abs(hours))}${Math.abs(hours) % 1 ? `:${String((Math.abs(hours) % 1) * 60).padStart(2, '0')}` : ''} h`
            : 'Same time'}
          {day !== 0 && <span>{day > 0 ? 'Tomorrow' : 'Yesterday'}</span>}
          <Icon
            name={weather ? weatherIcon(weather.code, weather.isDay) : light ? 'light_mode' : 'clear_night'}
            size={16}
          />
          {weather &&
            `${Math.round(imperial ? weather.tempC * 1.8 + 32 : weather.tempC)}°${imperial ? 'F' : 'C'}`}
        </p>
      </div>
      {open ? (
        <button
          type='button'
          onClick={() => clocks.set((s) => void (s.cities = s.cities.filter((c) => c !== city.key)))}
          className={cn('flex h-10 items-center gap-2 rounded-full bg-(--button) px-4 text-sm', TAP)}
        >
          <Icon name='delete' size={18} /> Remove
        </button>
      ) : (
        <button
          type='button'
          aria-label={`Options for ${city.name}`}
          onClick={() => setOpen(true)}
          className={cn('rounded-2xl', TAP)}
        >
          <Time text={clockText(now, city.zone)} className='text-[50px] leading-14' />
        </button>
      )}
    </li>
  );
}

function AddCity({ onDone }: { onDone: () => void }): React.JSX.Element {
  const [text, setText] = useState('');
  const { cities } = clocks.use();
  const now = clock.now();
  const wanted = text.trim().toLowerCase();
  const found = wanted
    ? CITIES.filter(
        (c) =>
          c.name.toLowerCase().startsWith(wanted) ||
          c.place.toLowerCase().startsWith(wanted) ||
          c.name.toLowerCase().includes(` ${wanted}`)
      )
    : CITIES;
  return (
    <section className='absolute inset-0 z-10 flex flex-col bg-(--page)'>
      <SearchField
        value={text}
        onChange={setText}
        onClose={onDone}
        placeholder='Search for a city'
        className='border-b border-(--hair)'
      />
      <ul className='min-h-0 flex-1 overflow-y-auto pb-6'>
        {found.slice(0, wanted ? 80 : 600).map((city) => (
          <li key={city.key} className='[contain-intrinsic-size:auto_64px] [content-visibility:auto]'>
            <button
              type='button'
              onClick={() => {
                clocks.set((s) => {
                  if (!s.cities.includes(city.key)) s.cities.push(city.key);
                });
                onDone();
              }}
              className={cn('flex h-16 w-full items-center gap-4 px-5 text-left', TAP)}
            >
              <span className='min-w-0 flex-1'>
                <span className='block truncate'>{city.name}</span>
                <span className='block truncate text-sm text-(--sub)'>{city.place}</span>
              </span>
              {cities.includes(city.key) && <Icon name='check' size={20} className='text-(--primary)' />}
              <span className='text-(--sub) tabular-nums'>{clockText(now, city.zone)}</span>
            </button>
          </li>
        ))}
      </ul>
      {!found.length && (
        <Empty
          icon='public'
          title='No city found'
          text={`Nothing matches “${text.trim()}”. Try the nearest big city.`}
        />
      )}
    </section>
  );
}
