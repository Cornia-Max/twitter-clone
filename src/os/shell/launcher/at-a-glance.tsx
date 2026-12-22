import { useEffect, useState } from 'react';
import cn from 'clsx';
import { TriangleAlert } from 'lucide-react';
import { clock, HOUR, MINUTE } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { getApp, isInstalled, openApp } from '../../api';
import { useMetrics } from '../metrics';
import { clockDate, clockTime, useMinute } from '../time';
import { SKY_LABEL, SkyIcon, skyOf, useWeather } from '../weather';
import type { CalendarEvent } from '@/contracts/system';

/** The next thing in the calendar that is worth showing now: under way, or starting within twelve hours. */
export function useNextEvent(): CalendarEvent | null {
  const now = useMinute();
  const { starting } = useMetrics();
  const [event, setEvent] = useState<CalendarEvent | null>(null);
  useEffect(() => {
    const read = (): void => {
      const at = clock.now();
      const soon = tryService('calendar')
        ?.events({ from: at, to: at + 12 * HOUR })
        .filter((e) => e.endsAt > at)
        .sort((a, b) => a.startsAt - b.startsAt)[0];
      setEvent(soon ?? null);
    };
    read();
  }, [now, starting]);
  return event;
}

export function eventLine(event: CalendarEvent, now: number): string {
  const minutes = Math.round((event.startsAt - now) / MINUTE);
  if (minutes <= 0) return `Now · until ${clockTime(event.endsAt)}`;
  if (minutes < 60) return `${clockTime(event.startsAt)} · in ${minutes} min`;
  return `${clockTime(event.startsAt)} – ${clockTime(event.endsAt)}`;
}

/** Date, weather and what is next, at the top of the main page. */
export function AtAGlance(): React.JSX.Element {
  const now = useMinute();
  const { short } = useMetrics();
  const event = useNextEvent();
  const { weather, alert, temperature } = useWeather();
  const has = (id: string): boolean => Boolean(getApp(id)) && isInstalled(id);
  const open = (id: string) => (): void => {
    if (has(id)) openApp(id);
  };
  const link =
    'rounded-md text-left outline-white drop-shadow-[0_1px_3px_rgb(0_0_0/.35)] focus-visible:outline-2 focus-visible:outline-offset-4';
  return (
    <div
      className={cn(
        'flex h-full flex-col justify-start gap-1 px-3 font-google text-white',
        short ? 'pt-0' : 'pt-5'
      )}
    >
      {event ? (
        <>
          <button className={`${link} max-w-full truncate text-[22px] leading-7`} onClick={open('calendar')}>
            {event.title}
          </button>
          <span className='flex items-center gap-2 text-[14px] font-medium'>
            <button className={link} onClick={open('calendar')}>
              {eventLine(event, now)}
            </button>
            {weather && (
              <Weather onClick={open('weather')} className={link} text={temperature} weather={weather} />
            )}
          </span>
        </>
      ) : (
        <>
          <button className={`${link} text-[22px] leading-7`} onClick={open('calendar')}>
            {clockDate(now)}
          </button>
          {weather && (
            <Weather sky onClick={open('weather')} className={link} text={temperature} weather={weather} />
          )}
        </>
      )}
      {alert && !short && (
        <button
          className={`${link} flex items-center gap-1.5 truncate text-[13px] font-medium`}
          onClick={open('weather')}
        >
          <TriangleAlert size={15} className='shrink-0 text-amber-300' aria-hidden />
          <span className='truncate'>{alert.title}</span>
        </button>
      )}
    </div>
  );
}

function Weather({
  weather,
  text,
  sky,
  onClick,
  className
}: {
  /** In words, when nothing else needs the line. */
  sky?: boolean;
  weather: { code: number; isDay: boolean };
  text: string;
  onClick: () => void;
  className: string;
}): React.JSX.Element {
  return (
    <button
      className={`${className} flex items-center gap-1.5 text-[14px] font-medium`}
      aria-label={`${SKY_LABEL[skyOf(weather.code)]}, ${text}`}
      onClick={onClick}
    >
      <SkyIcon code={weather.code} isDay={weather.isDay} size={20} />
      {text}
      {sky && <span>• {SKY_LABEL[skyOf(weather.code)]}</span>}
    </button>
  );
}
