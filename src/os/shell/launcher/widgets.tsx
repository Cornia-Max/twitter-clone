import { useEffect, useState } from 'react';
import cn from 'clsx';
import { Plus } from 'lucide-react';
import { clock, DAY, HOUR, SECOND, useNow } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { useLongPress } from '@/ui/gestures';
import { WIDGETS } from '../../home-layout';
import { openApp } from '../../api';
import { useMetrics } from '../metrics';
import { clockDate, clockTime, useMinute } from '../time';
import { SKY_LABEL, SkyIcon, skyOf, useWeather } from '../weather';
import type { CalendarEvent } from '@/contracts/system';
import type { WidgetId } from '../../home-layout';
import type { IconPress } from './app-icon';

const PLATE =
  'fill-[color-mix(in_oklab,var(--accent)_22%,#fdfcf5)] dark:fill-[color-mix(in_oklab,var(--accent)_24%,#0d0e14)]';
const INK = 'color-mix(in oklab, var(--accent) 80%, currentColor)';

/** The outline of Pixel's clock: a disc with twelve soft bulges. */
const SCALLOP = ((): string => {
  const points = Array.from({ length: 144 }, (_, i) => {
    const angle = (i / 144) * 2 * Math.PI;
    const r = 93 + 4.5 * Math.cos(12 * angle);
    return `${(100 + r * Math.cos(angle)).toFixed(1)} ${(100 + r * Math.sin(angle)).toFixed(1)}`;
  });
  return `M${points.join('L')}Z`;
})();

function ClockFace(): React.JSX.Element {
  const now = useNow(SECOND);
  const date = new Date(now);
  const minutes = date.getMinutes() + date.getSeconds() / 60;
  const hours = (date.getHours() % 12) + minutes / 60;
  const seconds = (date.getSeconds() / 60) * 2 * Math.PI;
  const day = date
    .toLocaleDateString('en-US', { weekday: 'short', day: 'numeric' })
    .split(' ')
    .reverse()
    .join(' ');
  return (
    <svg viewBox='0 0 200 200' className='h-full w-full' aria-hidden>
      <path d={SCALLOP} className={PLATE} />
      <path id='widget-date' d='M34 100a66 66 0 0 1 132 0' transform='rotate(38 100 100)' fill='none' />
      <text
        fontSize='19'
        fontWeight='500'
        className='fill-neutral-800 dark:fill-neutral-100'
        textAnchor='middle'
      >
        <textPath href='#widget-date' startOffset='50%'>
          {day}
        </textPath>
      </text>
      <g strokeLinecap='round' stroke={INK}>
        <path d='M100 100V62' strokeWidth='17' transform={`rotate(${hours * 30} 100 100)`} />
        <path d='M100 100V42' strokeWidth='17' opacity='.7' transform={`rotate(${minutes * 6} 100 100)`} />
      </g>
      <circle
        cx={100 + 72 * Math.sin(seconds)}
        cy={100 - 72 * Math.cos(seconds)}
        r='7'
        fill='var(--accent)'
      />
    </svg>
  );
}

function WeatherFace(): React.JSX.Element {
  const { weather, temperature } = useWeather();
  return (
    <span className='relative block h-full w-full'>
      <svg viewBox='0 0 200 200' className='absolute inset-0 h-full w-full' aria-hidden>
        <rect
          x='-14'
          y='32'
          width='228'
          height='136'
          rx='68'
          transform='rotate(-45 100 100) scale(.97) translate(3 3)'
          className={PLATE}
        />
      </svg>
      {weather ? (
        <>
          <span className='absolute top-[21%] right-[11%] text-[29cqmin] leading-none font-medium text-[color-mix(in_oklab,var(--accent)_80%,currentColor)]'>
            {temperature.replace(/[CF]$/, '')}
          </span>
          <span className='absolute bottom-[17%] left-[16%] h-[42%] w-[42%] [&>svg]:h-full [&>svg]:w-full'>
            <SkyIcon code={weather.code} isDay={weather.isDay} size={60} />
          </span>
        </>
      ) : (
        <span className='absolute inset-0 grid place-items-center text-[13px]'>No weather yet</span>
      )}
    </span>
  );
}

function CalendarFace(): React.JSX.Element {
  const now = useMinute();
  const { starting } = useMetrics();
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  useEffect(() => {
    const read = (): void => {
      const at = clock.now();
      const next = tryService('calendar')?.events({ from: at, to: at + 7 * DAY }) ?? [];
      setEvents(
        next
          .filter((e) => e.endsAt > at)
          .sort((a, b) => a.startsAt - b.startsAt)
          .slice(0, 6)
      );
    };
    read();
  }, [now, starting]);
  const when = (event: CalendarEvent): string =>
    `${new Date(event.startsAt).toDateString() === new Date(now).toDateString() ? '' : `${clockDate(event.startsAt)}, `}${
      event.endsAt - event.startsAt >= 23 * HOUR
        ? 'All day'
        : `${clockTime(event.startsAt)} – ${clockTime(event.endsAt)}`
    }`;
  return (
    <span className='flex h-full w-full flex-col gap-1 overflow-hidden rounded-[26px] bg-[color-mix(in_oklab,var(--accent)_22%,#fdfcf5)] p-2.5 text-left dark:bg-[color-mix(in_oklab,var(--accent)_24%,#0d0e14)]'>
      <span className='flex h-8 shrink-0 items-center pr-14 pl-2 text-[15px] font-medium'>
        {clockDate(now)}
      </span>
      {events.length ? (
        events.map((event) => (
          <span key={event.id} className='block shrink-0 rounded-[9px] bg-[#1a73e8] px-2.5 py-1 text-white'>
            <span className='block truncate text-[13px] leading-[17px] font-medium'>{event.title}</span>
            <span className='block truncate text-[12px] leading-4 opacity-90'>{when(event)}</span>
          </span>
        ))
      ) : (
        <span className='grid flex-1 place-items-center pb-3 text-[13px] opacity-75'>
          Nothing planned this week
        </span>
      )}
    </span>
  );
}

const FACES: Record<WidgetId, { app: string; face: () => React.JSX.Element }> = {
  'widget:clock': { app: 'clock', face: ClockFace },
  'widget:weather': { app: 'weather', face: WeatherFace },
  'widget:calendar': { app: 'calendar', face: CalendarFace }
};

export function WidgetFace({ id }: { id: WidgetId }): React.JSX.Element {
  const { face: Face } = FACES[id];
  return (
    <span className='[container-type:size] block h-full w-full font-google text-neutral-900 [text-shadow:none] dark:text-neutral-100'>
      <Face />
    </span>
  );
}

/** A widget on the home screen: tap opens its app, press and hold moves or removes it. */
export function Widget({
  id,
  lifted,
  onHold,
  onNudge
}: {
  id: WidgetId;
  lifted: boolean;
  onHold: (press: IconPress) => void;
  onNudge: (key: string) => void;
}): React.JSX.Element {
  const { weather, temperature } = useWeather();
  const hold = useLongPress(({ target, x, y }) => onHold({ id, tile: target, x, y }), { ms: 420 });
  const round = id !== 'widget:calendar';
  const label =
    id === 'widget:weather' && weather
      ? `Weather widget, ${SKY_LABEL[skyOf(weather.code)]}, ${temperature}`
      : `${WIDGETS[id].name} widget`;
  return (
    <div className={cn('relative h-full w-full transition-opacity', lifted && 'opacity-0')}>
      <button
        {...hold}
        data-icon={id}
        aria-label={label}
        className={cn(
          'absolute inset-0 m-auto block outline-white transition-[scale] duration-150 focus-visible:outline-2 active:scale-[.97]',
          round
            ? 'aspect-square max-h-full max-w-full rounded-full'
            : 'h-[calc(100%-10px)] w-[calc(100%-10px)] rounded-[26px]'
        )}
        onClick={() => openApp(FACES[id].app)}
        onKeyDown={(event) => {
          if (!event.altKey || !event.key.startsWith('Arrow')) return;
          event.preventDefault();
          onNudge(event.key);
        }}
      >
        <WidgetFace id={id} />
      </button>
      {id === 'widget:calendar' && (
        <button
          aria-label='New event'
          className='absolute top-[14px] right-[14px] grid h-8 w-13 place-items-center rounded-full bg-[var(--accent)] text-[var(--on-accent)] outline-white focus-visible:outline-2'
          onClick={() => openApp('calendar', '/new')}
        >
          <Plus size={20} />
        </button>
      )}
    </div>
  );
}
