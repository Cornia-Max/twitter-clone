import { useEffect, useRef, useState } from 'react';
import { LoaderCircle, LocateFixed, MapPin, Search, X } from 'lucide-react';
import { useNow, MINUTE } from '@/kernel/clock';
import { mirror, useMirror } from '@/mirror';
import { computerZone } from '@/os/phone-zone';
import { settings } from '@/world/settings';
import { closest, folded, slips } from '@/mirror/spelling';
import { cityForZone, findCities, placeDetail } from './cities';
import { Button, FOCUS } from './controls';
import type { GeoPlace } from '@/contracts/common';

const DENIED: Record<number, string> = {
  1: 'Location is blocked for this page. Allow it in your browser, or search for your city.',
  2: 'Your device could not find its position. Search for your city instead.',
  3: 'Finding your position took too long. Try again, or search for your city.'
};

async function locate(): Promise<GeoPlace> {
  if (!navigator.geolocation) throw new Error(DENIED[2]);
  const { coords } = await new Promise<GeolocationPosition>((resolve, reject) =>
    navigator.geolocation.getCurrentPosition(resolve, (error) => reject(new Error(DENIED[error.code])), {
      enableHighAccuracy: false,
      timeout: 12_000,
      maximumAge: 10 * MINUTE
    })
  );
  // About a kilometre is enough for the weather, and all that is ever kept.
  const lat = Math.round(coords.latitude * 100) / 100;
  const lon = Math.round(coords.longitude * 100) / 100;
  const place = await mirror.reverseGeocode(lat, lon);
  if (!place)
    throw new Error('Your position is known, but the map service did not answer. Search for your city.');
  return { ...place, timezone: place.timezone || computerZone() };
}

const samePlace = (a: GeoPlace | null, b: GeoPlace | null): boolean =>
  !!a && !!b && a.lat === b.lat && a.lon === b.lon;

function PlaceRow({
  place,
  note,
  selected,
  onPick
}: {
  place: GeoPlace;
  note?: string;
  selected?: boolean;
  onPick: (place: GeoPlace) => void;
}): React.JSX.Element {
  return (
    <button
      type='button'
      aria-pressed={selected}
      className={`flex min-h-16 w-full items-center gap-4 rounded-[4px] bg-(--m-card) px-4 py-2.5 text-left first:rounded-t-[20px] last:rounded-b-[20px] hover:brightness-105 aria-pressed:bg-(--m-tonal) aria-pressed:text-(--m-on-tonal) dark:hover:brightness-125 ${FOCUS} focus-visible:-outline-offset-2`}
      onClick={() => onPick(place)}
    >
      <MapPin size={22} className='shrink-0 opacity-75' />
      <span className='min-w-0'>
        <span className='block truncate text-[16px]'>{place.city || place.region || place.country}</span>
        <span className='block truncate text-[14px] opacity-75'>
          {[placeDetail(place), note].filter(Boolean).join(' · ')}
        </span>
      </span>
    </button>
  );
}

/**
 * Position from the device, or a city by name. Works without the network from a built-in list of large cities.
 * `auto`: asks the device by itself while nothing is chosen, and starts from the time zone until it answers.
 */
export function PlacePicker({
  value,
  onPick,
  auto
}: {
  value: GeoPlace | null;
  onPick: (place: GeoPlace) => void;
  auto?: boolean;
}): React.JSX.Element {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ query: string; places: GeoPlace[] } | null>(null);
  const [locating, setLocating] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [guess] = useState(() => cityForZone(computerZone()));
  const turn = useRef(0);
  const wanted = query.trim();

  useEffect(() => {
    const mine = ++turn.current;
    if (wanted.length < 2) return;
    const timer = setTimeout(async () => {
      const real = await mirror.searchPlace(wanted);
      if (mine === turn.current) setFound({ query: wanted, places: real.length ? real : findCities(wanted) });
    }, 260);
    return () => clearTimeout(timer);
  }, [wanted]);

  const choose = (place: GeoPlace): void => {
    alone.current = false;
    onPick(place);
    setQuery('');
    setProblem(null);
  };
  const findMe = async (): Promise<void> => {
    setLocating(true);
    setProblem(null);
    try {
      choose(await locate());
    } catch (error) {
      setProblem((error as Error).message);
    } finally {
      setLocating(false);
    }
  };

  // Once, on arrival. Whoever types or taps in the meantime has decided for themselves.
  const alone = useRef(!!auto && !value);
  useEffect(() => {
    if (!alone.current) return;
    if (guess) onPick(guess);
    setLocating(true);
    void locate()
      .then((place) => alone.current && onPick(place))
      // Not asked for, so nothing to complain about: the guess stays.
      .catch(() => undefined)
      .finally(() => setLocating(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const searching = wanted.length >= 2;
  const results = searching && found?.query === wanted ? found.places.slice(0, 6) : null;
  const typed = folded(wanted.split(',')[0]);
  const misspelled =
    !!results?.length &&
    results.every(({ city }) => slips(typed, folded(city)) > 0) &&
    !results.some(({ city }) => folded(city).startsWith(typed)) &&
    closest(typed, results, ({ city }) => city).length > 0;
  return (
    <div className='flex flex-col gap-4'>
      <Button look='tonal' busy={locating} onClick={() => void findMe()} className='w-full'>
        {!locating && <LocateFixed size={20} />}
        {locating ? 'Finding you' : 'Use my location'}
      </Button>
      {problem && (
        <p role='alert' className='px-1 text-[14px] leading-5 text-(--m-error)'>
          {problem}
        </p>
      )}
      <div className='flex h-14 items-center gap-3 rounded-full bg-(--m-card) px-5 outline-(--m-accent) focus-within:outline-2'>
        <Search size={20} className='shrink-0 text-(--m-sub)' />
        <input
          type='search'
          enterKeyHint='search'
          aria-label='Search for a city'
          placeholder='Search for a city'
          autoComplete='off'
          value={query}
          className='h-full min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-(--m-sub) [&::-webkit-search-cancel-button]:hidden'
          onChange={(event) => {
            alone.current = false;
            setQuery(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return;
            // Enter picks the first match; only an empty field submits the page.
            if (searching) event.preventDefault();
            if (results?.[0]) choose(results[0]);
          }}
        />
        {searching && !results && <LoaderCircle size={20} className='animate-spin text-(--m-sub)' />}
        {query && (
          <button
            type='button'
            aria-label='Clear'
            className='-mr-2 grid h-9 w-9 place-items-center rounded-full hover:bg-(--m-text)/8'
            onClick={() => setQuery('')}
          >
            <X size={20} />
          </button>
        )}
      </div>
      {searching ? (
        results &&
        (results.length ? (
          <div className='flex flex-col gap-0.5'>
            {misspelled && (
              <p className='px-1 pb-2 text-[14px] leading-5 text-(--m-sub)'>
                Nothing is called “{wanted}”. Did you mean:
              </p>
            )}
            {results.map((place) => (
              <PlaceRow key={`${place.lat},${place.lon}`} place={place} onPick={choose} />
            ))}
          </div>
        ) : (
          <p className='px-1 text-[14px] leading-5 text-(--m-sub)'>
            No city called “{wanted}” was found. Check the spelling, or try the next larger city.
          </p>
        ))
      ) : value ? (
        <>
          <PlaceCard place={value} />
          {samePlace(value, guess) && !locating && (
            <p className='px-1 text-[14px] leading-5 text-(--m-sub)'>
              Guessed from your time zone. If you live somewhere else, search for it above.
            </p>
          )}
        </>
      ) : (
        guess && (
          <div className='flex flex-col gap-0.5'>
            <PlaceRow
              place={guess}
              note='from your time zone'
              selected={samePlace(value, guess)}
              onPick={choose}
            />
          </div>
        )
      )}
    </div>
  );
}

const SKY: [number, string][] = [
  [0, 'clear'],
  [2, 'partly cloudy'],
  [3, 'overcast'],
  [48, 'fog'],
  [57, 'drizzle'],
  [67, 'rain'],
  [77, 'snow'],
  [82, 'showers'],
  [86, 'snow showers'],
  [99, 'thunderstorm']
];
const skyWord = (code: number): string => SKY.find(([upTo]) => code <= upTo)?.[1] ?? '';

/** The chosen place with its time and weather right now, which is what it is needed for. */
export function PlaceCard({ place }: { place: GeoPlace }): React.JSX.Element {
  const now = useNow(MINUTE);
  const units = settings.use((s) => s.units);
  const { data: weather } = useMirror(() => mirror.weather(place.lat, place.lon), [place.lat, place.lon]);
  const time = new Date(now).toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: place.timezone
  });
  const degrees =
    weather &&
    (units === 'imperial' || (units === 'auto' && place.countryCode === 'US')
      ? `${Math.round(weather.tempC * 1.8 + 32)}°F`
      : `${Math.round(weather.tempC)}°C`);
  return (
    <div className='rounded-[24px] bg-(--m-tonal) p-5 text-(--m-on-tonal)'>
      <p className='text-[14px] opacity-80'>{placeDetail(place) || 'Your city'}</p>
      <p className='mt-0.5 text-[28px] leading-9'>{place.city || place.region}</p>
      <p className='mt-3 text-[15px]'>
        {[time, weather && `${degrees}, ${skyWord(weather.code)}`].filter(Boolean).join(' · ')}
      </p>
    </div>
  );
}
