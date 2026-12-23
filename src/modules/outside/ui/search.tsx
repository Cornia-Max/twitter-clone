import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { ArrowLeft, CalendarClock, History, Home, Search, X } from 'lucide-react';
import { clock } from '@/kernel/clock';
import { Spinner } from '@/ui/spinner';
import { ownHalls } from '../engine/halls';
import { hoursText } from '../engine/hours';
import { metresBetween } from '../engine/geo';
import { searchPlaces } from '../engine/places';
import { currentSpot, homePlace, outside } from '../engine/state';
import { visits } from '../engine/visits';
import { distanceText, FLOAT, FOCUS, iconOf, LINE, PlaceIcon, SOFT, SURFACE } from './kit';
import type { ReactNode } from 'react';
import type { Place } from '@/contracts/outside';

/** One line of a result list. */
export function PlaceLine({
  place,
  onClick,
  icon,
  note
}: {
  place: Place;
  onClick: () => void;
  icon?: ReactNode;
  note?: string;
}): React.JSX.Element {
  const away = metresBetween(currentSpot(), place);
  return (
    <button
      type='button'
      onClick={onClick}
      className={cn(
        'flex w-full items-center gap-4 px-4 py-2.5 text-left font-google hover:bg-black/4 dark:hover:bg-white/5',
        FOCUS,
        'focus-visible:ring-inset'
      )}
    >
      <span className='flex w-12 shrink-0 flex-col items-center gap-0.5'>
        {icon ?? <PlaceIcon name={iconOf(place)} size={30} />}
        <span className={cn('text-[11px] whitespace-nowrap', SOFT)}>
          {distanceText(away, homePlace().countryCode)}
        </span>
      </span>
      <span className={cn('min-w-0 flex-1 border-b py-1.5', LINE)}>
        <span className='block truncate text-[15px]'>{place.name}</span>
        <span className={cn('block truncate text-[13px]', SOFT)}>
          {note ??
            ([place.address, place.address ? '' : place.category].filter(Boolean).join(' · ') || place.city)}
        </span>
      </span>
    </button>
  );
}

/** The search pill, which opens into a page on a phone and into a list on a wide window. */
export function SearchBar({
  wide,
  text,
  onPick,
  onClear,
  onSubmit,
  trailing
}: {
  wide: boolean;
  /** What is being shown right now: a place, a category. */
  text: string;
  onPick: (place: Place) => void;
  onClear: () => void;
  onSubmit: (query: string) => void;
  trailing: ReactNode;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ query: string; places: Place[] | null } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const recent = outside.use((s) => s.recent);
  const wanted = query.trim();
  const busy = open && wanted.length > 2 && found?.query !== wanted;

  useEffect(() => {
    if (!open || wanted.length < 3) return;
    let gone = false;
    const timer = setTimeout(() => {
      void searchPlaces(wanted).then((places) => !gone && setFound({ query: wanted, places }));
    }, 450);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [open, wanted]);
  useEffect(() => {
    if (!open || !wide) return;
    const away = (event: PointerEvent): void => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', away);
    return () => window.removeEventListener('pointerdown', away);
  }, [open, wide]);

  const close = (): void => {
    setOpen(false);
    field.current?.blur();
  };
  const pick = (place: Place): void => {
    close();
    setQuery('');
    onPick(place);
  };
  const upcoming = visits().filter(
    ({ status, byVideo, arrival }) => status === 'open' && !byVideo && !arrival
  );
  const now = clock.now();
  // What is the player's own is found by its name too: no public map knows it.
  const said = wanted.toLowerCase();
  const mine = [
    ...upcoming.map(({ place, title }) => ({ place, note: title })),
    ...ownHalls().map((place) => ({ place, note: `${place.category} · ${place.city}` }))
  ].filter(({ place, note }) => `${place.name} ${note}`.toLowerCase().includes(said));

  return (
    <div
      ref={root}
      role='search'
      data-searching={open || undefined}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return;
        event.stopPropagation();
        close();
      }}
      className={cn(
        'pointer-events-auto font-google',
        SURFACE,
        open && !wide
          ? // Over the whole app, not only over the strip at the top that holds the field and the chips.
            'absolute -inset-x-3 -top-3 z-40 flex h-[100cqh] flex-col'
          : cn('relative', FLOAT, open ? 'rounded-[24px] rounded-b-2xl' : 'rounded-[27px]')
      )}
    >
      <form
        className={cn(
          'flex h-[52px] shrink-0 items-center gap-1 pr-2 pl-1.5',
          open && cn('border-b', LINE),
          open && !wide && 'h-16 px-2'
        )}
        onSubmit={(event) => {
          event.preventDefault();
          if (!wanted) return;
          close();
          onSubmit(wanted);
        }}
      >
        {open ? (
          <button
            type='button'
            aria-label='Back'
            onClick={close}
            className={cn('grid size-10 place-items-center rounded-full', FOCUS)}
          >
            <ArrowLeft size={21} />
          </button>
        ) : (
          <span className='grid size-10 place-items-center'>
            <svg viewBox='0 0 28 40' width='17' height='24' aria-hidden>
              <path
                d='M14 39.5c-.9 0-1.4-.7-1.7-1.6C10 29.5 1 24 1 14a13 13 0 0 1 26 0c0 10-9 15.5-11.3 23.9-.3.9-.8 1.6-1.7 1.6z'
                fill='#007b8b'
              />
              <circle cx='14' cy='14' r='5' fill='#fff' />
            </svg>
          </span>
        )}
        <input
          ref={field}
          value={open ? query : text}
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            setOpen(true);
            setQuery(event.target.value);
          }}
          placeholder='Search here'
          aria-label='Search for a place or an address'
          enterKeyHint='search'
          autoComplete='off'
          className='h-full min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-[#5e6166] dark:placeholder:text-[#a6adb6]'
        />
        {open ? (
          busy ? (
            <span className='grid size-10 place-items-center'>
              <Spinner size={18} />
            </span>
          ) : (
            query && (
              <button
                type='button'
                aria-label='Clear'
                onClick={() => setQuery('')}
                className={cn('grid size-10 place-items-center rounded-full', FOCUS)}
              >
                <X size={20} />
              </button>
            )
          )
        ) : (
          <>
            {text && (
              <button
                type='button'
                aria-label='Close'
                onClick={onClear}
                className={cn('grid size-10 place-items-center rounded-full', FOCUS)}
              >
                <X size={20} />
              </button>
            )}
            {trailing}
          </>
        )}
      </form>
      {open && (
        <div className={cn('thin-scrollbar overflow-y-auto py-1.5', wide ? 'max-h-[60cqh]' : 'flex-1')}>
          {wanted.length < 3 ? (
            <>
              <PlaceLine
                place={homePlace()}
                note={homePlace().address}
                onClick={() => pick(homePlace())}
                icon={
                  <span className='grid size-[30px] place-items-center rounded-full bg-[#d2f7ff] text-[#00545f] dark:bg-[#004f59] dark:text-[#b5f1fd]'>
                    <Home size={16} />
                  </span>
                }
              />
              {ownHalls().map((hall) => (
                <PlaceLine
                  key={hall.id}
                  place={hall}
                  note={`${hall.category} · ${hall.city}`}
                  onClick={() => pick(hall)}
                />
              ))}
              {upcoming.map((visit) => (
                <PlaceLine
                  key={visit.id}
                  place={visit.place}
                  note={visit.title}
                  onClick={() => pick(visit.place)}
                  icon={
                    <span className='grid size-[30px] place-items-center rounded-full bg-[#d2f7ff] text-[#00545f] dark:bg-[#004f59] dark:text-[#b5f1fd]'>
                      <CalendarClock size={16} />
                    </span>
                  }
                />
              ))}
              {recent.length > 0 && (
                <p className={cn('px-5 pt-3 pb-1 text-[13px] font-medium', SOFT)}>Recent</p>
              )}
              {recent.map((place) => (
                <PlaceLine
                  key={place.id}
                  place={place}
                  onClick={() => pick(place)}
                  icon={
                    <span className='grid size-[30px] place-items-center rounded-full bg-[#eff1f3] dark:bg-[#2c343c]'>
                      <History size={16} />
                    </span>
                  }
                />
              ))}
            </>
          ) : (
            mine.map(({ place, note }) => (
              <PlaceLine key={`${place.id} ${note}`} place={place} note={note} onClick={() => pick(place)} />
            ))
          )}
          {wanted.length < 3 ? null : found?.query === wanted ? (
            found.places === null ? (
              <p className={cn('px-6 py-8 text-center text-sm', SOFT)}>
                Search is not answering. Places on the map and your recent places still work.
              </p>
            ) : found.places.length ? (
              found.places.map((place) => (
                <PlaceLine
                  key={place.id}
                  place={place}
                  note={
                    !place.category || ['Address', 'City or area'].includes(place.category)
                      ? undefined
                      : place.kind === 'street'
                        ? [place.category, place.address].filter(Boolean).join(' · ')
                        : `${hoursText(place, now).label} · ${place.address ?? place.category}`
                  }
                  onClick={() => pick(place)}
                />
              ))
            ) : mine.length ? null : (
              <p className={cn('px-6 py-8 text-center text-sm', SOFT)}>
                No place called &ldquo;{wanted}&rdquo; found. Try the street, or add a city.
              </p>
            )
          ) : (
            <p className={cn('flex items-center gap-3 px-6 py-5 text-sm', SOFT)}>
              <Search size={17} /> Searching for &ldquo;{wanted}&rdquo;
            </p>
          )}
        </div>
      )}
    </div>
  );
}
