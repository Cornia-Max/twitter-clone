import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import { openApp, openUrl, share, toast } from '@/os/api';
import { SKY_LABEL, SkyIcon, skyOf } from '@/os/shell/weather';
import { HOUR, useNow } from '@/kernel/clock';
import { settings } from '@/world/settings';
import { Spinner } from '@/ui/spinner';
import { AccountPicture, Btn, Empty, Icon, IconBtn, M3, More, TAP } from '../../shared/kit';
import { findCities } from '../../shared/places';
import { parseRoute } from '../../shared/route';
import { useImperial } from '../../shared/units';
import {
  alertsOf,
  brief,
  dayOf,
  dewPoint,
  directionOf,
  formatter,
  hoursFrom,
  moonPhase,
  moonWord,
  offsetOf,
  unitsOf,
  uvWord,
  visibilityWord,
  windWord
} from '../sky';
import { keyOf, load, plannedCities, samePlace, toggleSaved, useHere, useReading, weather } from '../state';
import { Backdrop } from './backdrop';
import type { SurfaceProps } from '@/contracts/module';
import type { HazardItem, WeatherNow } from '@/contracts/mirror';
import type { GeoPlace, Ms } from '@/contracts/common';
import type { IconName } from '../../shared/kit';
import type { City } from '../state';
import type { Units } from '../sky';

const LOOK = cn(
  M3,
  'font-google [&_svg[role=img]]:drop-shadow-[0_0_1px_#5A6B9A] dark:[&_svg[role=img]]:drop-shadow-none [--page:#EEF1FE]! [--surface:#FFFFFF]! [--high:#FFFFFF]! [--highest:#DDE3FC]! [--text:#141B3C]! [--sub:#4A5478]! [--line:#C5CCE8]! [--row:#DFE5FD]! [--pill:#B9C6FF]! [--card:rgb(255_255_255/0.88)]! [--disc:#FFFFFF]! [--ice:#3F5BD0]! [--ice2:#B9C6FF]! [--fab:#F9B5FB]! [--primary:#3550C8]!',
  'dark:[--page:#040A2F]! dark:[--surface:#0D1542]! dark:[--high:#0D1542]! dark:[--highest:#1B2560]! dark:[--text:#FBF8FF]! dark:[--sub:#C9CFFF]! dark:[--line:#2B376F]! dark:[--row:#0D1542]! dark:[--pill:#293BA1]! dark:[--card:#000000]! dark:[--disc:#000000]! dark:[--ice:#A9C2FF]! dark:[--ice2:#293BA1]! dark:[--fab:#FDA0FC]! dark:[--primary:#B9C6FF]! dark:[--on-primary:#0D1542]!'
);

const pathOf = (city: City): string =>
  `/city/${keyOf(city)}?${new URLSearchParams({ name: city.city, region: city.region, country: city.country })}`;

const TOPICS = ['uv', 'sun', 'wind', 'visibility', 'pressure', 'humidity', 'moon', 'rain'] as const;
type Topic = (typeof TOPICS)[number];

export default function Weather({ path, navigate, back }: SurfaceProps): React.JSX.Element {
  const { segments, query } = parseRoute(path);
  const units = unitsOf(useImperial());
  const here = useHere();
  let page = <Places here={here} units={units} go={navigate} />;
  if (segments[0] === 'search') page = <Search units={units} go={navigate} back={back} />;
  if (segments[0] === 'city') {
    const [lat, lon] = (segments[1] ?? '').split(',').map(Number);
    const city: City | null =
      segments[1] === 'here'
        ? here
        : Number.isFinite(lat) && Number.isFinite(lon)
          ? {
              lat,
              lon,
              city: query.get('name') ?? '',
              region: query.get('region') ?? '',
              country: query.get('country') ?? ''
            }
          : null;
    const topic = TOPICS.find((id) => id === segments[2]);
    if (city)
      page = topic ? (
        <Detail city={city} topic={topic} units={units} back={back} />
      ) : (
        <CityPage
          key={keyOf(city)}
          city={city}
          units={units}
          here={!!here && samePlace(here, city)}
          go={navigate}
          back={back}
        />
      );
  }
  return (
    <div className={cn(LOOK, '@container relative h-full overflow-hidden bg-(--page) text-(--text)')}>
      {page}
    </div>
  );
}

/* ------------------------------------------------------- places -------------------------------------------------- */

function Places({
  here,
  units,
  go
}: {
  here: City | null;
  units: Units;
  go: SurfaceProps['navigate'];
}): React.JSX.Element {
  const saved = weather.use((s) => s.saved);
  const now = useNow(60_000);
  const planned = plannedCities(here, now).filter(
    ({ city }) => !saved.some((other) => samePlace(other, city))
  );
  const setting = settings.use((s) => s.units);
  const heading = (icon: IconName, text: string): React.JSX.Element => (
    <h2 className='flex items-center gap-3 px-2 pt-6 pb-3 text-sm'>
      <Icon name={icon} size={20} /> {text}
    </h2>
  );
  return (
    <>
      <div className='thin-scrollbar h-full overflow-y-auto px-4 pb-32'>
        <div className='mx-auto max-w-2xl'>
          <header className='flex h-16 items-center gap-2 pl-2'>
            <h1 className='flex-1 text-2xl'>Weather</h1>
            <More
              label='Units'
              items={(
                [
                  ['auto', 'Units of my country'],
                  ['imperial', 'Fahrenheit, miles'],
                  ['metric', 'Celsius, kilometres']
                ] as const
              ).map(([id, label]) => ({
                label,
                checked: setting === id,
                onSelect: () => settings.set((s) => void (s.units = id))
              }))}
            />
            <button
              type='button'
              aria-label='Google Account'
              className={cn('rounded-full', TAP)}
              onClick={() => openUrl('https://myaccount.google.com/', { preferApp: true })}
            >
              <AccountPicture />
            </button>
          </header>
          {here && (
            <>
              {heading('my_location', 'Current location')}
              <Row city={here} units={units} onOpen={() => go('/city/here')} />
            </>
          )}
          {planned.length > 0 && (
            <>
              {heading('event_upcoming', 'Recommended location based on your plans')}
              <div className='flex flex-col gap-2'>
                {planned.map(({ city, title }) => (
                  <Row
                    key={keyOf(city)}
                    city={city}
                    units={units}
                    note={title}
                    onOpen={() => go(pathOf(city))}
                  />
                ))}
              </div>
            </>
          )}
          {heading('location_on', 'Saved locations')}
          <div className='flex flex-col gap-2'>
            {saved.map((city) => (
              <Row key={keyOf(city)} city={city} units={units} onOpen={() => go(pathOf(city))} />
            ))}
          </div>
          {!saved.length && (
            <p className='px-2 text-sm text-(--sub)'>Search for a city and save it to see it here.</p>
          )}
        </div>
      </div>
      <div className='absolute right-5 bottom-6'>
        <button
          type='button'
          aria-label='Search for a city'
          onClick={() => go('/search')}
          className={cn(
            'grid size-20 place-items-center rounded-[20px] bg-(--fab) text-[#3B0A3C] shadow-lg',
            TAP
          )}
        >
          <Icon name='search' size={30} />
        </button>
      </div>
    </>
  );
}

function Row({
  city,
  units,
  note,
  onOpen
}: {
  city: City;
  units: Units;
  note?: string;
  onOpen: () => void;
}): React.JSX.Element {
  const { reading, failed } = useReading(city);
  const now = useNow(60_000);
  const today = reading && dayOf(reading.now, now);
  const [alert] = reading
    ? alertsOf(reading.hazards, now).filter(({ severity }) => severity !== 'minor')
    : [];
  return (
    <button
      type='button'
      onClick={onOpen}
      className={cn(
        'flex min-h-[104px] w-full items-center gap-4 rounded-[40px] px-5 text-left',
        note ? 'bg-(--pill)' : 'bg-(--row)',
        TAP
      )}
    >
      <span className='grid size-15 shrink-0 place-items-center rounded-full bg-(--disc)'>
        {reading ? (
          <SkyIcon code={reading.now.code} isDay={reading.now.isDay} size={32} />
        ) : (
          <Icon name={failed ? 'cloud_off' : 'cloud'} className='text-(--sub)' />
        )}
      </span>
      <span className='min-w-0 flex-1'>
        <span className='block truncate text-xl'>{city.city}</span>
        <span className='flex items-center gap-1.5 truncate text-sm text-(--sub)'>
          {alert ? (
            <>
              <Icon name='warning_fill' size={16} className='text-(--text)' />{' '}
              <b className='truncate font-medium text-(--text)'>{alert.title}</b>
            </>
          ) : (
            (note ?? (reading ? SKY_LABEL[skyOf(reading.now.code)] : failed ? 'No connection' : 'Loading'))
          )}
        </span>
        {today && (
          <span className='block text-sm text-(--sub)'>
            {units.degrees(today.maxC)} {units.degrees(today.minC)}
          </span>
        )}
      </span>
      {reading && <span className='text-[30px]'>{units.degrees(reading.now.tempC)}</span>}
    </button>
  );
}

function Search({
  units,
  go,
  back
}: {
  units: Units;
  go: SurfaceProps['navigate'];
  back: () => void;
}): React.JSX.Element {
  const [text, setText] = useState('');
  const [found, setFound] = useState<{ query: string; cities: GeoPlace[] | null }>();
  const [attempt, setAttempt] = useState(0);
  const recent = weather.use((s) => s.recent);
  const query = text.trim();
  useEffect(() => {
    if (query.length < 2) return;
    let gone = false;
    // One question a second is what the map service allows, so wait for a pause in typing.
    const timer = setTimeout(
      () => void findCities(query).then((cities) => !gone && setFound({ query, cities })),
      450
    );
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [query, attempt]);
  const open = (city: City): void => {
    const { lat, lon, region, country, city: name } = city;
    weather.set(
      (s) =>
        void (s.recent = [
          { lat, lon, region, country, city: name },
          ...s.recent.filter((other) => !samePlace(other, city))
        ].slice(0, 6))
    );
    go(pathOf(city));
  };
  const current = query.length >= 2 ? (found?.query === query ? found : 'busy') : undefined;
  const list = current === 'busy' ? [] : current ? (current.cities ?? []) : recent;
  return (
    <div className='flex h-full flex-col'>
      <div className='mx-auto flex w-full max-w-2xl items-center px-4 pt-3'>
        <div className='flex h-14 w-full items-center rounded-full bg-(--row) pr-1'>
          <IconBtn icon='arrow_back' label='Back' onClick={back} />
          <input
            autoFocus
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder='Search for a city'
            aria-label='Search for a city'
            className='h-full min-w-0 flex-1 bg-transparent px-2 text-base outline-none placeholder:text-(--sub)'
          />
          {text && <IconBtn icon='close' label='Clear' onClick={() => setText('')} />}
        </div>
      </div>
      <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto px-4 pt-3'>
        <div className='mx-auto max-w-2xl'>
          {current === 'busy' && (
            <div className='flex justify-center pt-10'>
              <Spinner variant='android' size={32} />
            </div>
          )}
          {!current && recent.length > 0 && (
            <h2 className='px-2 pt-2 pb-1 text-sm text-(--sub)'>Recent searches</h2>
          )}
          {list.map((city) => (
            <button
              key={keyOf(city)}
              type='button'
              onClick={() => open(city)}
              className={cn('flex min-h-16 w-full items-center gap-4 rounded-3xl px-3 text-left', TAP)}
            >
              <Icon name={current ? 'location_on' : 'history'} className='text-(--sub)' />
              <span className='min-w-0'>
                <span className='block truncate text-base'>{city.city}</span>
                <span className='block truncate text-sm text-(--sub)'>
                  {[city.region, city.country].filter(Boolean).join(', ')}
                </span>
              </span>
              <Known city={city} units={units} />
            </button>
          ))}
          {current && current !== 'busy' && current.cities?.length === 0 && (
            <Empty icon='search_off' title={`No city called “${query}”`}>
              Check the spelling, or add the country.
            </Empty>
          )}
          {current && current !== 'busy' && current.cities === null && (
            <Empty icon='cloud_off' title='The search is not reachable'>
              <Btn
                look='tonal'
                className='mt-3'
                onClick={() => {
                  setFound(undefined);
                  setAttempt(attempt + 1);
                }}
              >
                Try again
              </Btn>
            </Empty>
          )}
        </div>
      </div>
    </div>
  );
}

/** Only what is known already: a list of hits must not start a dozen forecasts. */
function Known({ city, units }: { city: City; units: Units }): React.JSX.Element | null {
  const reading = weather.use((s) => s.readings[keyOf(city)]);
  return reading ? <span className='ml-auto text-lg'>{units.degrees(reading.now.tempC)}</span> : null;
}

/* -------------------------------------------------------- city --------------------------------------------------- */

const SOURCE = 'https://open-meteo.com/';

function CityPage({
  city,
  units,
  here,
  go,
  back
}: {
  city: City;
  units: Units;
  here: boolean;
  go: SurfaceProps['navigate'];
  back: () => void;
}): React.JSX.Element {
  const { reading, failed, busy, reload } = useReading(city);
  const now = useNow(30_000);
  const saved = weather.use((s) => s.saved.some((other) => samePlace(other, city)));
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(true);
  const w = reading?.now;
  const show = useMemo(() => formatter(offsetOf(w?.daily[0]?.at ?? 0)), [w]);
  const today = w && dayOf(w, now);
  const old = !!reading && now - reading.at > 2 * HOUR;
  const topic = (id: Topic) => (): void => go(pathOf(city).replace('?', `/${id}?`));
  return (
    <>
      {w && <Backdrop code={w.code} isDay={w.isDay} wind={w.windKph} />}
      <div className={cn(LOOK, 'relative flex h-full flex-col text-(--text)', w && !w.isDay && 'dark')}>
        <header
          className={cn(
            'z-10 flex h-16 shrink-0 items-center px-1 transition-colors',
            scrolled && 'bg-black/15'
          )}
        >
          <IconBtn icon='arrow_back' label='Back' onClick={back} />
          <div className='min-w-0 flex-1 px-3'>
            <h1 className='truncate text-xl leading-6'>{city.city}</h1>
            {reading && (
              <p className='text-xs'>
                Updated {show.time(reading.at)}
                {failed && ' · No connection'}
              </p>
            )}
          </div>
          {w && today && (
            <IconBtn
              icon='share'
              label='Share'
              onClick={() =>
                void share({
                  title: `Weather in ${city.city}`,
                  text: `${city.city}: ${units.degrees(w.tempC)}, ${SKY_LABEL[skyOf(w.code)].toLowerCase()}. ${brief(w, now, units)}`
                })
              }
            />
          )}
          {!here && (
            <IconBtn
              icon={saved ? 'bookmark_added_fill' : 'bookmark_add'}
              label={saved ? 'Remove from saved locations' : 'Save location'}
              onClick={() => {
                const on = toggleSaved(city);
                toast(
                  on ? `${city.city} saved` : `${city.city} removed`,
                  on ? undefined : { label: 'Undo', run: () => void toggleSaved(city) }
                );
              }}
            />
          )}
          <IconBtn
            icon='refresh'
            label='Refresh'
            disabled={busy}
            onClick={reload}
            className={cn(busy && '[&_svg]:animate-spin')}
          />
        </header>
        <div
          className='thin-scrollbar min-h-0 flex-1 overflow-y-auto px-4 pb-8'
          onScroll={(event) => setScrolled(event.currentTarget.scrollTop > 12)}
        >
          {!w && !failed && (
            <div className='flex justify-center pt-24'>
              <Spinner variant='android' size={40} />
            </div>
          )}
          {!w && failed && (
            <Empty icon='cloud_off' title='Weather is not available right now'>
              <Btn look='filled' className='mt-3' onClick={reload}>
                Try again
              </Btn>
            </Empty>
          )}
          {w && today && reading && (
            <div className='mx-auto max-w-5xl'>
              <section className='flex flex-col items-center pt-5 pb-10 text-center'>
                <p className='flex items-center gap-2.5 text-xl'>
                  <SkyIcon code={w.code} isDay={w.isDay} size={28} /> {SKY_LABEL[skyOf(w.code)]}
                </p>
                <p className='pl-6 text-[104px] leading-[116px] font-medium tracking-[-4px]'>
                  {units.degrees(w.tempC)}
                </p>
                <p className='pt-1 text-lg'>Feels like {units.degrees(w.feelsLikeC)}</p>
                <p className='text-lg'>
                  High {units.degrees(today.maxC)} • Low {units.degrees(today.minC)}
                </p>
                {old && (
                  <p className='mt-3 rounded-full bg-black/30 px-4 py-1.5 text-sm text-white'>
                    This reading is old. It is refreshed as soon as there is a connection
                  </p>
                )}
              </section>
              <div className='grid grid-cols-1 gap-2 text-(--text) @3xl:grid-cols-2 [&_p]:text-inherit'>
                {alertsOf(reading.hazards, now).map((alert, i) => (
                  <Warning
                    key={alert.id}
                    first={!i}
                    alert={alert}
                    time={(at) => `${show.weekday(at)} ${show.time(at)}`}
                  />
                ))}
                <Card
                  icon='article'
                  title='Weather Brief'
                  className='@3xl:col-span-2'
                  action={
                    <IconBtn
                      icon={open ? 'expand_less' : 'expand_more'}
                      label={open ? 'Show less' : 'Show more'}
                      size={36}
                      onClick={() => setOpen(!open)}
                    />
                  }
                >
                  {open && <p className='text-[15px] leading-6'>{brief(w, now, units)}</p>}
                </Card>
                <Card icon='schedule_fill' title='Hourly forecast' className='@3xl:col-span-2'>
                  <Hours weather={w} now={now} units={units} hour={show.hour} />
                </Card>
                <Days weather={w} now={now} units={units} show={show} />
                <Tiles weather={w} now={now} units={units} show={show} topic={topic} />
              </div>
              <p className='flex flex-wrap justify-center gap-x-4 gap-y-1 pt-6 text-xs'>
                <button
                  type='button'
                  className='underline underline-offset-2'
                  onClick={() => openUrl(SOURCE)}
                >
                  Weather data by Open-Meteo and MET Norway
                </button>
                <button
                  type='button'
                  className='underline underline-offset-2'
                  onClick={() => openApp('maps', `/@${city.lat},${city.lon},10z`)}
                >
                  Show on map
                </button>
              </p>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

function Card({
  icon,
  title,
  action,
  children,
  className
}: {
  icon: IconName;
  title: string;
  action?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}): React.JSX.Element {
  return (
    <section className={cn('min-w-0 rounded-3xl bg-(--card) p-5', className)}>
      <h2 className='flex h-6 items-center gap-3 text-base'>
        <Icon name={icon} size={20} /> <span className='flex-1'>{title}</span>
        {action}
      </h2>
      {children && <div className='pt-3'>{children}</div>}
    </section>
  );
}

function Warning({
  alert,
  time,
  first
}: {
  alert: HazardItem;
  time: (at: Ms) => string;
  /** The worst one is open from the start. */
  first: boolean;
}): React.JSX.Element {
  const [open, setOpen] = useState(first);
  const [more, setMore] = useState(false);
  const bad = alert.severity === 'severe' || alert.severity === 'extreme';
  return (
    <section
      className={cn('rounded-3xl px-5 text-white @3xl:col-span-2', bad ? 'bg-[#861E20]' : 'bg-[#6B4300]')}
    >
      <h2>
        <button
          type='button'
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className='flex min-h-14 w-full items-center gap-3 text-left text-base'
        >
          <Icon name='warning' size={22} />
          <span className='flex-1'>{alert.title}</span>
          <Icon name={open ? 'expand_less' : 'expand_more'} />
        </button>
      </h2>
      {open && (
        <div className='pb-4'>
          <p className={cn('text-[15px] leading-6 whitespace-pre-line', !more && 'line-clamp-4')}>
            {alert.detail}
          </p>
          {alert.endsAt && <p className='pt-2 text-sm opacity-85'>Until {time(alert.endsAt)}</p>}
          <div className='-ml-3 flex flex-wrap pt-2'>
            {alert.detail.length > 180 && (
              <Btn className='text-white' onClick={() => setMore(!more)}>
                {more ? 'Show less' : 'Show more'}
              </Btn>
            )}
            {alert.url && (
              <Btn className='text-white' icon='open_in_new' onClick={() => openUrl(alert.url!)}>
                Official source
              </Btn>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function Hours({
  weather: w,
  now,
  units,
  hour
}: {
  weather: WeatherNow;
  now: Ms;
  units: Units;
  hour: (at: Ms) => string;
}): React.JSX.Element {
  const midnight = w.daily.find(({ at }) => at > now);
  return (
    <ul className='-mx-5 flex overflow-x-auto px-3 [scrollbar-width:none]'>
      {hoursFrom(w, now, 36).map(({ at, tempC, code, precipProb }, i) => {
        const day = w.daily.findLast((d) => d.at <= at);
        const light =
          !day?.sunriseAt || !day.sunsetAt ? w.isDay : at + HOUR / 2 > day.sunriseAt && at < day.sunsetAt;
        return (
          <Fragment key={at}>
            {midnight && at === midnight.at && (
              <li aria-hidden className='mx-1 my-2 w-px shrink-0 bg-(--line)' />
            )}
            <li className='flex w-[52px] shrink-0 flex-col items-center gap-2 text-sm'>
              <span className={cn('text-[15px]', !i && 'font-bold')}>
                {units.degrees(i ? tempC : w.tempC)}
              </span>
              <SkyIcon code={i ? code : w.code} isDay={light} size={26} />
              <span className={cn(precipProb < 10 ? 'invisible' : 'text-(--ice)')}>
                {Math.round(precipProb)}%
              </span>
              <span className={cn('text-xs whitespace-nowrap', i ? 'text-(--sub)' : 'font-bold')}>
                {i ? hour(at) : 'Now'}
              </span>
            </li>
          </Fragment>
        );
      })}
    </ul>
  );
}

type Show = ReturnType<typeof formatter>;

function Days({
  weather: w,
  now,
  units,
  show
}: {
  weather: WeatherNow;
  now: Ms;
  units: Units;
  show: Show;
}): React.JSX.Element {
  const days = w.daily.filter(({ at }, i) => (w.daily[i + 1]?.at ?? at + 24 * HOUR) > now);
  const [picked, setPicked] = useState(0);
  const day = days[Math.min(picked, days.length - 1)];
  const low = Math.min(...days.map(({ minC }) => minC));
  const high = Math.max(...days.map(({ maxC }) => maxC));
  const range = Math.max(1, high - low);
  return (
    <Card icon='calendar_today' title={`${days.length}-day forecast`} className='@3xl:col-span-2'>
      <ul className='-mx-5 flex gap-1 overflow-x-auto px-5 [scrollbar-width:none] @3xl:justify-between'>
        {days.map((d, i) => (
          <li key={d.at} className='shrink-0'>
            <button
              type='button'
              aria-pressed={i === picked}
              aria-label={`${show.weekday(d.at, 'long')}: ${SKY_LABEL[skyOf(d.code)]}, ${units.degrees(d.maxC)} to ${units.degrees(d.minC)}`}
              onClick={() => setPicked(i)}
              className={cn(
                'flex w-15 flex-col items-center rounded-full border pt-3 pb-3.5 text-sm',
                i === picked ? 'border-transparent bg-(--pill)' : 'border-(--line)',
                TAP
              )}
            >
              <span className='text-[15px]'>{units.degrees(d.maxC)}</span>
              <span className='relative my-2 h-20 w-1.5 rounded-full bg-(--line)'>
                <span
                  className='absolute inset-x-0 rounded-full bg-(--ice)'
                  style={{
                    top: `${((high - d.maxC) / range) * 100}%`,
                    bottom: `${((d.minC - low) / range) * 100}%`,
                    minHeight: 6
                  }}
                />
              </span>
              <span className='pb-2 text-[15px] text-(--sub)'>{units.degrees(d.minC)}</span>
              <SkyIcon code={d.code} isDay size={26} />
              <span className={cn('pt-1 text-xs', d.precipProb < 10 && 'invisible')}>
                {Math.round(d.precipProb)}%
              </span>
              <span className='pt-1 text-xs'>{i ? show.weekday(d.at) : 'Today'}</span>
            </button>
          </li>
        ))}
      </ul>
      {day && (
        <div className='pt-4 text-[15px]'>
          <p>
            {picked ? `${show.weekday(day.at, 'long')}, ${show.date(day.at)}` : 'Today'}:{' '}
            {SKY_LABEL[skyOf(day.code)].toLowerCase()}, {units.degrees(day.maxC)} / {units.degrees(day.minC)}
          </p>
          <p className='pt-1 text-sm text-(--sub)'>
            Chance of rain or snow {Math.round(day.precipProb)}%
            {day.sunriseAt &&
              day.sunsetAt &&
              ` · Sunrise ${show.time(day.sunriseAt)} · Sunset ${show.time(day.sunsetAt)}`}
          </p>
        </div>
      )}
    </Card>
  );
}

/** A disc with a wavy edge, as Pixel draws the UV index and the visibility. */
function wave(waves: number, depth: number): string {
  const points = Array.from({ length: 180 }, (_, i) => {
    const angle = (i / 180) * 2 * Math.PI;
    const r = 50 - depth + depth * Math.cos(angle * waves);
    return `${(50 + r * Math.sin(angle)).toFixed(2)} ${(50 - r * Math.cos(angle)).toFixed(2)}`;
  });
  return `M${points.join('L')}Z`;
}
const SCALLOP = wave(12, 2.6);
const SOFT = wave(16, 1.8);

const UV_COLOURS = ['#4CAF50', '#FFCA28', '#FB8C00', '#E53935', '#8E24AA'];

function Tiles({
  weather: w,
  now,
  units,
  show,
  topic
}: {
  weather: WeatherNow;
  now: Ms;
  units: Units;
  show: Show;
  topic: (id: Topic) => () => void;
}): React.JSX.Element {
  const today = dayOf(w, now);
  const tile = 'relative aspect-square w-full overflow-hidden text-left';
  const label = (icon: IconName, text: string): React.JSX.Element => (
    <span className='flex items-center justify-center gap-1.5 text-sm whitespace-nowrap'>
      <Icon name={icon} size={18} /> {text}
    </span>
  );
  const uv = w.uvIndex ?? 0;
  const uvStep = ['Low', 'Moderate', 'High', 'Very high', 'Extreme'].indexOf(uvWord(uv));
  const sun =
    today?.sunriseAt && today.sunsetAt
      ? Math.min(1, Math.max(0, (now - today.sunriseAt) / (today.sunsetAt - today.sunriseAt)))
      : null;
  const height = sun === null ? 0 : Math.sin(sun * Math.PI);
  const visibility = w.visibilityKm !== undefined ? units.distance(w.visibilityKm) : null;
  const pressure = w.pressureHpa !== undefined ? units.pressure(w.pressureHpa) : null;
  // 960 to 1060 hPa on three quarters of a circle.
  const dial = Math.min(1, Math.max(0, ((w.pressureHpa ?? 0) - 960) / 100)) * 0.75;
  const phase = moonPhase(now);
  return (
    <section
      aria-label='More about today'
      className='grid grid-cols-2 gap-2 @lg:grid-cols-3 @3xl:col-span-2 @3xl:grid-cols-4'
    >
      {w.uvIndex !== undefined && (
        <button type='button' onClick={topic('uv')} className={cn(tile, 'text-center')}>
          <svg viewBox='0 0 100 100' className='absolute inset-0 fill-(--card)'>
            <path d={SCALLOP} />
            {UV_COLOURS.map((colour, i) => {
              const angle = ((i - 2) * 26 * Math.PI) / 180;
              return (
                <circle
                  key={colour}
                  cx={50 - Math.sin(-angle) * 37}
                  cy={50 + Math.cos(angle) * 37}
                  r={i === uvStep ? 4 : 2.2}
                  fill={colour}
                  opacity={i === uvStep ? 1 : 0.55}
                />
              );
            })}
          </svg>
          <span className='relative flex h-full flex-col items-center justify-center pb-4'>
            {label('wb_sunny', 'UV index')}
            <span className='text-[44px] leading-13'>{Math.round(uv)}</span>
            <span className='text-sm'>{uvWord(uv)}</span>
          </span>
        </button>
      )}
      {today?.sunriseAt && today.sunsetAt && (
        <button type='button' onClick={topic('sun')} className={cn(tile, 'rounded-3xl bg-(--card)')}>
          <svg viewBox='0 0 100 100' className='absolute inset-0'>
            <path d='M0 58 Q50 -8 100 58 V100 H0Z' fill='var(--ice2)' opacity='.75' />
            <rect y='58' width='100' height='42' fill='var(--card)' />
            <path d='M0 58H100' stroke='var(--line)' />
            {sun !== null && sun > 0 && sun < 1 && (
              <circle cx={sun * 100} cy={58 - height * 33} r='5.5' fill='#FDC43F' />
            )}
          </svg>
          <span className='absolute inset-x-0 bottom-0 flex flex-col gap-0.5 p-4 text-sm'>
            <span className='flex items-center gap-2'>
              <Icon name='wb_sunny' size={18} /> {show.time(today.sunriseAt)}
            </span>
            <span className='flex items-center gap-2'>
              <Icon name='wb_twilight' size={18} /> {show.time(today.sunsetAt)}
            </span>
          </span>
        </button>
      )}
      <button
        type='button'
        onClick={topic('wind')}
        className={cn(tile, 'flex flex-col justify-between rounded-3xl bg-(--card) p-4')}
      >
        <span className='self-start'>{label('air', 'Wind')}</span>
        <span className='text-[40px] leading-11'>
          {units.speed(w.windKph)[0]} <span className='text-lg'>{units.speed(w.windKph)[1]}</span>
        </span>
        <span className='flex items-center gap-2 text-sm'>
          {w.windDirection !== undefined && (
            <span className='grid size-8 shrink-0 place-items-center rounded-full bg-(--pill)'>
              <Icon
                name='navigation'
                size={18}
                style={{ transform: `rotate(${w.windDirection + 180}deg)` }}
              />
            </span>
          )}
          <span>
            {windWord(w.windKph)}
            {w.windDirection !== undefined && `, from ${directionOf(w.windDirection)}`}
          </span>
        </span>
      </button>
      {visibility && (
        <button type='button' onClick={topic('visibility')} className={cn(tile, 'rounded-full text-center')}>
          <svg viewBox='0 0 100 100' className='absolute inset-0'>
            <circle cx='50' cy='50' r='50' fill='var(--card)' />
            <path d={SOFT} fill='var(--pill)' transform='translate(6 6) scale(.88)' />
          </svg>
          <span className='relative flex h-full flex-col items-center justify-center'>
            {label('visibility', 'Visibility')}
            <span className='text-[38px] leading-12'>
              {visibility[0]} <span className='text-xl'>{visibility[1]}</span>
            </span>
            <span className='text-sm'>{visibilityWord(w.visibilityKm!)}</span>
          </span>
        </button>
      )}
      {pressure && (
        <button type='button' onClick={topic('pressure')} className={cn(tile, 'rounded-full text-center')}>
          <svg viewBox='0 0 100 100' className='absolute inset-0'>
            <circle cx='50' cy='50' r='50' fill='var(--card)' />
            <g fill='none' strokeWidth='4' strokeLinecap='round' transform='rotate(135 50 50)'>
              <circle cx='50' cy='50' r='43' pathLength='1' stroke='var(--ice2)' strokeDasharray='.75 1' />
              <circle
                cx='50'
                cy='50'
                r='43'
                pathLength='1'
                stroke='var(--ice)'
                strokeDasharray={`${dial} 1`}
              />
            </g>
          </svg>
          <span className='relative flex h-full flex-col items-center justify-center'>
            {label('compress', 'Pressure')}
            <span className='text-[36px] leading-12'>{pressure[0]}</span>
            <span className='text-sm'>{pressure[1]}</span>
          </span>
        </button>
      )}
      <button
        type='button'
        onClick={topic('humidity')}
        className={cn(tile, 'flex flex-col justify-between rounded-3xl bg-(--card) p-4')}
      >
        <svg viewBox='0 0 100 100' preserveAspectRatio='none' className='absolute inset-0 size-full'>
          <path d={`M0 ${102 - w.humidity} q12.5 -5 25 0 t25 0 t25 0 t25 0 V100 H0Z`} fill='var(--pill)' />
        </svg>
        <span className='relative self-start'>{label('water_drop', 'Humidity')}</span>
        <span className='relative text-[44px] leading-11'>{Math.round(w.humidity)}%</span>
        <span className='relative flex items-center gap-2 text-sm'>
          <span className='grid h-8 min-w-8 place-items-center rounded-full bg-(--fab) px-1 text-[#3B0A3C]'>
            {units.degrees(dewPoint(w.tempC, w.humidity))}
          </span>{' '}
          Dew point
        </span>
      </button>
      <button
        type='button'
        onClick={topic('rain')}
        className={cn(tile, 'flex flex-col justify-between rounded-3xl bg-(--card) p-4')}
      >
        <span className='self-start'>{label('umbrella', 'Rain or snow')}</span>
        <span className='text-[44px] leading-11'>
          {Math.round(Math.max(0, ...hoursFrom(w, now, 12).map(({ precipProb }) => precipProb)))}%
        </span>
        <span className='text-sm'>Highest chance in 12 hours</span>
      </button>
      <button
        type='button'
        onClick={topic('moon')}
        className={cn(
          tile,
          'flex flex-col items-center justify-center gap-2 rounded-full bg-(--card) text-center'
        )}
      >
        <Moon phase={phase} size={64} />
        <span className='px-6 text-sm'>{moonWord(phase)}</span>
      </button>
    </section>
  );
}

function Moon({ phase, size }: { phase: number; size: number }): React.JSX.Element {
  // The lit half is an outer half circle plus an ellipse that swells or shrinks with the phase.
  const waxing = phase < 0.5;
  const squeeze = Math.cos(phase * 2 * Math.PI) * 48;
  const gibbous = squeeze < 0;
  return (
    <svg viewBox='0 0 100 100' width={size} height={size} role='img' aria-label={moonWord(phase)}>
      <circle cx='50' cy='50' r='48' fill='#3A4169' />
      <path
        d={`M50 2A48 48 0 0 ${waxing ? 1 : 0} 50 98A${Math.abs(squeeze)} 48 0 0 ${waxing === gibbous ? 1 : 0} 50 2`}
        fill='#F1EBD8'
      />
    </svg>
  );
}

/* ------------------------------------------------------- details ------------------------------------------------- */

function Detail({
  city,
  topic,
  units,
  back
}: {
  city: City;
  topic: Topic;
  units: Units;
  back: () => void;
}): React.JSX.Element {
  const { reading, failed } = useReading(city);
  const now = useNow(60_000);
  const w = reading?.now;
  const show = formatter(offsetOf(w?.daily[0]?.at ?? 0));
  const today = w && dayOf(w, now);
  const page = w && today ? describe(topic, w, today, now, units, show) : undefined;
  return (
    <div className='flex h-full flex-col'>
      <header className='flex h-16 shrink-0 items-center px-1'>
        <IconBtn icon='arrow_back' label='Back' onClick={back} />
        <div className='px-3'>
          <h1 className='text-xl leading-6'>{page?.title ?? 'Weather'}</h1>
          <p className='text-xs text-(--sub)'>
            {city.city}
            {reading && ` · Updated ${show.time(reading.at)}`}
          </p>
        </div>
      </header>
      <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto px-4 pb-8'>
        <div className='mx-auto max-w-2xl'>
          {page ? (
            <>
              <section className='rounded-3xl bg-(--card) p-5'>
                <p className='text-sm text-(--sub)'>{page.label}</p>
                <p className='text-[40px] leading-13'>{page.value}</p>
                <p className='text-[15px]'>{page.word}</p>
                {page.chart}
              </section>
              {page.text.map((paragraph) => (
                <p key={paragraph} className='px-1 pt-5 text-[15px] leading-6'>
                  {paragraph}
                </p>
              ))}
            </>
          ) : failed ? (
            <Empty icon='cloud_off' title='Weather is not available right now'>
              <Btn look='filled' className='mt-3' onClick={() => void load(city, true)}>
                Try again
              </Btn>
            </Empty>
          ) : (
            <div className='flex justify-center pt-24'>
              <Spinner variant='android' size={40} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

interface Description {
  title: string;
  label: string;
  value: string;
  word: string;
  text: string[];
  chart?: React.ReactNode;
}

function describe(
  topic: Topic,
  w: WeatherNow,
  today: WeatherNow['daily'][number],
  now: Ms,
  units: Units,
  show: Show
): Description {
  const wind = units.speed(w.windKph);
  switch (topic) {
    case 'uv': {
      const uv = w.uvIndex ?? 0;
      return {
        title: 'UV index',
        label: 'Right now',
        value: String(Math.round(uv)),
        word: uvWord(uv),
        text: [
          'The UV index says how strongly the sun burns skin. It is highest around noon, in summer, in the mountains and near the equator, and thin clouds do not stop it.',
          uv < 3
            ? 'At this level no protection is needed.'
            : uv < 8
              ? 'At this level shade around noon, a shirt, a hat and sunscreen are recommended.'
              : 'At this level avoid the sun around noon. A shirt, a hat, sunglasses and sunscreen are a must.'
        ]
      };
    }
    case 'sun': {
      const { sunriseAt = now, sunsetAt = now } = today;
      const minutes = Math.round((sunsetAt - sunriseAt) / 60_000);
      return {
        title: 'Sunrise and sunset',
        label: 'Daylight today',
        value: `${Math.floor(minutes / 60)} h ${minutes % 60} min`,
        word: `Sunrise ${show.time(sunriseAt)}, sunset ${show.time(sunsetAt)}`,
        text: ['In the coming days:'],
        chart: (
          <ul className='pt-4 text-[15px]'>
            {w.daily
              .filter(({ at }) => at > today.at)
              .map((day) => (
                <li key={day.at} className='flex justify-between border-t border-(--line) py-2.5'>
                  <span>
                    {show.weekday(day.at, 'long')}, {show.date(day.at)}
                  </span>
                  <span className='text-(--sub)'>
                    {day.sunriseAt && show.time(day.sunriseAt)} to {day.sunsetAt && show.time(day.sunsetAt)}
                  </span>
                </li>
              ))}
          </ul>
        )
      };
    }
    case 'wind':
      return {
        title: 'Wind',
        label: 'Right now',
        value: wind.join(' '),
        word: `${windWord(w.windKph)}${w.windDirection === undefined ? '' : ` from the ${directionOf(w.windDirection)}`}`,
        text: [
          w.gustKph === undefined ? '' : `Gusts reach ${units.speed(w.gustKph).join(' ')}.`,
          'Wind is named after where it comes from: a west wind blows towards the east. It makes cold air feel colder, because it carries away the warm layer around the skin.'
        ].filter(Boolean)
      };
    case 'visibility':
      return {
        title: 'Visibility',
        label: 'Right now',
        value: units.distance(w.visibilityKm ?? 0).join(' '),
        word: visibilityWord(w.visibilityKm ?? 0),
        text: [
          'Visibility is how far away a large dark object can still be told from the sky. Fog, rain, snow, smoke and dust shorten it. Below 1 kilometre, or about half a mile, meteorologists speak of fog.'
        ]
      };
    case 'pressure':
      return {
        title: 'Pressure',
        label: 'Right now, at sea level',
        value: units.pressure(w.pressureHpa ?? 0).join(' '),
        word: (w.pressureHpa ?? 0) >= 1022 ? 'High' : (w.pressureHpa ?? 0) <= 1002 ? 'Low' : 'Average',
        text: [
          'Air pressure is the weight of the air above us. The average at sea level is 1013 hPa, or 29.92 inHg.',
          'High pressure usually brings calm, dry weather. When pressure falls quickly, wind and rain are often on their way.'
        ]
      };
    case 'humidity':
      return {
        title: 'Humidity',
        label: 'Right now',
        value: `${Math.round(w.humidity)}%`,
        word: `Dew point ${units.degrees(dewPoint(w.tempC, w.humidity))}`,
        text: [
          'Relative humidity, commonly known as just humidity, is the amount of moisture in the air compared with what the air could hold at this temperature. When it is high, sweat dries slowly and warm air feels warmer.',
          'The dew point is the temperature at which dew forms. When it is close to the air temperature, fog or rain is more likely.'
        ]
      };
    case 'rain':
      return {
        title: 'Rain or snow',
        label: 'Highest chance in the next 12 hours',
        value: `${Math.round(Math.max(0, ...hoursFrom(w, now, 12).map(({ precipProb }) => precipProb)))}%`,
        word: SKY_LABEL[skyOf(w.code)],
        text: [
          'The chance says how likely it is that at least a little rain or snow falls in that hour. It says nothing about how much.'
        ],
        chart: <Chances hours={hoursFrom(w, now, 24)} hour={show.hour} />
      };
    case 'moon': {
      const phase = moonPhase(now);
      const toFull = ((0.5 - phase + 1) % 1) * 29.53;
      return {
        title: 'Moon',
        label: 'Tonight',
        value: moonWord(phase),
        word: `${Math.round(((1 - Math.cos(phase * 2 * Math.PI)) / 2) * 100)}% lit`,
        text: [
          toFull < 0.75
            ? 'The moon is full tonight.'
            : `The next full moon is in ${Math.round(toFull)} ${Math.round(toFull) === 1 ? 'day' : 'days'}.`,
          'Seen from the southern half of the world, the lit side is on the other side.'
        ],
        chart: (
          <div className='flex justify-center pt-6 pb-2'>
            <Moon phase={phase} size={150} />
          </div>
        )
      };
    }
  }
}

function Chances({
  hours,
  hour
}: {
  hours: WeatherNow['hourly'];
  hour: (at: Ms) => string;
}): React.JSX.Element {
  const list = useRef<HTMLUListElement>(null);
  return (
    <ul ref={list} className='-mx-5 flex gap-1 overflow-x-auto px-5 pt-5 [scrollbar-width:none]'>
      {hours.map(({ at, precipProb }, i) => (
        <li key={at} className='flex w-11 shrink-0 flex-col items-center gap-1.5 text-xs'>
          <span className='flex h-28 w-6 items-end overflow-hidden rounded-full bg-(--line)'>
            <span
              className='flex w-full items-start justify-center rounded-full bg-(--ice) pt-1 text-(--card)'
              style={{ height: `${Math.max(precipProb, 0)}%` }}
            >
              {precipProb >= 25 && <Icon name='water_drop_fill' size={14} />}
            </span>
          </span>
          <span className='text-(--text)'>{Math.round(precipProb)}%</span>
          <span className='whitespace-nowrap text-(--sub)'>{i ? hour(at) : 'Now'}</span>
        </li>
      ))}
    </ul>
  );
}
