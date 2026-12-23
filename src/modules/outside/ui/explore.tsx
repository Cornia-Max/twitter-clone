import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import {
  Bed,
  CalendarClock,
  ChevronRight,
  Coffee,
  DoorOpen,
  Footprints,
  Home,
  Landmark,
  LocateFixed,
  Map as MapIcon,
  Plane,
  Scale,
  Settings2,
  ShoppingBag,
  TreePine,
  Utensils
} from 'lucide-react';
import { clock, MINUTE, useNow } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { createSlice } from '@/kernel/slice';
import { toast } from '@/os/api';
import { Dialog } from '@/ui/dialog';
import { useSize } from '@/ui/gestures';
import { hasWebGl, MapView } from '@/ui/map';
import { Menu } from '@/ui/menu';
import { Avatar } from '@/ui/avatar';
import { Spinner } from '@/ui/spinner';
import { getPlayer, playerName } from '@/world/player';
import { metresBetween } from '../engine/geo';
import { hoursText } from '../engine/hours';
import { timeOf } from '../engine/localtime';
import { placeFromMap, placesOf, searchPlaces, spotPlace } from '../engine/places';
import { callerHere } from '../engine/arrivals';
import { appearance } from '../engine/cast';
import { placeOnTheWay } from '../engine/encounters';
import { ownHalls } from '../engine/halls';
import { answerEncounter, doorOf, enterPlace, enterVisit, lookAround, startVisit } from '../engine/scene';
import { currentPlace, currentSpot, homePlace, looks, outside } from '../engine/state';
import { PEOPLE } from '../stage/people/looks';
import type { HairStyle } from '../stage/people/looks';
import { leaveBy, visitAt, visits } from '../engine/visits';
import { goIndoors } from '../engine/walking';
import { skyFrom, skyWord } from '../engine/weather';
import { Directions, RouteCard } from './directions';
import {
  Chip,
  distanceText,
  FLOAT,
  FOCUS,
  iconOf,
  LINE,
  PlaceIcon,
  Pill,
  Round,
  Sheet,
  SheetTitle,
  SOFT,
  SURFACE
} from './kit';
import { isHere, OpenLine, PlaceSheet } from './place-sheet';
import { VisitSheet } from './plans';
import { goPath, placeIn, placePath, tripPath } from './routes';
import { useUnits } from './units';
import { PlaceLine, SearchBar } from './search';
import { SkipAhead } from './skip-ahead';
import { StreetView } from './street-view';
import { useSkyAt } from './use-sky';
import type {} from '@/contracts/justice';
import type { Place } from '@/contracts/outside';
import type { MapMarker, MapRoute } from '@/ui/map';
import type { Spot } from '../engine/geo';
import type { Sign } from '../street/world';

/** Map or street: kept while the page is open. */
export const view = createSlice('outsideView', () => ({ street: false, noStreet: false }), {
  persist: false
});

const CATEGORIES = [
  { label: 'Restaurants', tag: '[amenity=restaurant]', Icon: Utensils },
  { label: 'Coffee', tag: '[amenity=cafe]', Icon: Coffee },
  { label: 'Shopping', tag: '[shop=mall]', Icon: ShoppingBag },
  { label: 'Hotels', tag: '[tourism=hotel]', Icon: Bed },
  { label: 'Banks', tag: '[amenity=bank]', Icon: Landmark },
  { label: 'Courthouses', tag: '[amenity=courthouse]', Icon: Scale },
  { label: 'Parks', tag: '[leisure=park]', Icon: TreePine }
];

interface Props {
  path: string;
  wide: boolean;
  navigate: (to: string, opts?: { replace?: boolean }) => void;
  back: () => void;
}

/** The world as one moves in it: the map, the streets, and a card for whatever is chosen. */
export function Explore({ path, wide, navigate, back }: Props): React.JSX.Element {
  const now = useNow(MINUTE);
  const { street, noStreet } = view.use();
  const textOnly = looks.use((s) => s.textOnly);
  const indoors = outside.use((s) => s.indoors);
  const spot = outside.use((s) => s.spot) ?? currentSpot();
  const place = outside.use((s) => s.place) ?? homePlace();
  const encounter = outside.use((s) => s.encounter);
  outside.use((s) => s.visits);
  const [covered, setCovered] = useState(0);
  const [routes, setRoutes] = useState<MapRoute[]>([]);
  const [goal, setGoal] = useState<Spot | null>(null);
  const [near, setNear] = useState<Sign | null>(null);
  const cardBox = useRef<HTMLDivElement>(null);
  const cardHeight = useSize(cardBox).height;
  const [dressing, setDressing] = useState(false);
  const [moved, setCentre] = useState<{ at: Spot; zoom: number; n: number } | null>(null);
  const centre = moved ?? { at: spot, zoom: 16, n: 0 };

  const { page, params } = useMemo(() => {
    const url = new URL(path, 'http://outside');
    return { page: url.pathname, params: url.searchParams };
  }, [path]);
  const chosen = useMemo(
    () => (page === '/place' || page === '/go' ? placeIn(params) : null),
    [page, params]
  );
  const visitId = /^\/visit\/([^/]+)/.exec(page)?.[1];
  const listing = page === '/near' ? params.get('tag') : page === '/find' ? params.get('q') : null;
  const title = params.get('label') ?? params.get('q') ?? '';
  const [results, setResults] = useState<{ key: string; places: Place[] | null } | null>(null);

  useEffect(() => {
    if (!listing) return;
    let gone = false;
    const asked =
      page === '/near' ? placesOf(listing, { ...currentPlace(), ...currentSpot() }) : searchPlaces(listing);
    void asked.then((places) => !gone && setResults({ key: listing, places }));
    return () => void (gone = true);
  }, [listing, page]);
  const found = listing && results?.key === listing ? results.places : undefined;

  // The street view belongs to somebody who is outside.
  const walking =
    street && !tryService('justice')?.held() && !indoors && !noStreet && !textOnly && page !== '/go';
  const open = useCallback((next: Place): void => navigate(placePath(next)), [navigate]);
  const home = useCallback((): void => navigate('/', { replace: page !== '/' }), [navigate, page]);

  // A chosen place comes into view; everything else leaves the map where the player put it.
  useEffect(() => {
    if (chosen && page === '/place')
      setCentre((known) => ({ at: chosen, zoom: Math.max(15.5, known?.zoom ?? 16), n: (known?.n ?? 0) + 1 }));
  }, [chosen, page]);

  const coming = useUnits();
  const caller = callerHere();
  const custody = tryService('justice')?.held();
  const appointments = visits().filter(
    ({ status, byVideo, arrival }) => status === 'open' && !byVideo && !arrival
  );
  const markers: MapMarker[] = [
    { ...homePlace(), id: 'home', look: 'place', icon: 'home', onClick: () => open(homePlace()) },
    ...ownHalls()
      .filter(({ id }) => id !== chosen?.id)
      .map((hall): MapMarker => ({
        ...hall,
        look: 'place',
        icon: iconOf(hall),
        label: hall.name,
        onClick: () => open(hall)
      })),
    ...appointments
      .filter((visit) => visit.place.id !== chosen?.id)
      .map((visit): MapMarker => ({
        ...visit.place,
        id: visit.id,
        look: 'place',
        icon: iconOf(visit.place),
        label: visit.title,
        onClick: () => navigate(`/visit/${visit.id}`)
      })),
    ...(found ?? []).slice(0, 24).map((hit): MapMarker => ({
      ...hit,
      look: 'place',
      icon: iconOf(hit),
      label: hit.name,
      onClick: () => open(hit)
    })),
    ...(chosen ? [{ ...chosen, id: 'chosen', look: 'pin' as const, label: chosen.name }] : []),
    ...coming,
    { id: 'me', ...spot, look: 'dot', heading: spot.heading }
  ];

  const weather = useSkyAt(spot);
  const sky = skyFrom(weather, now, spot);
  const next = visits()
    .filter(({ status, at }) => status === 'open' && at !== undefined)
    .sort((a, b) => a.at! - b.at!)[0];
  const urgent = next && next.at! - now < 12 * 3_600_000 ? next : undefined;
  const soon = urgent && leaveBy(urgent, now);

  const doorPlace = near && walking ? placeFromMap({ ...near, ...near.spot }) : null;
  const waiting =
    walking || !indoors ? visitAt({ ...place, ...spot, id: doorPlace?.id ?? place.id }, now) : undefined;
  const stepOut = (): void => {
    goIndoors(false);
    view.set((s) => void (s.street = true));
    home();
  };
  const walkTo = (to: Place): void => {
    if (indoors) goIndoors(false);
    view.set((s) => void (s.street = true));
    setGoal({ lat: to.lat, lon: to.lon });
    home();
  };
  const locate = (): void =>
    setCentre((known) => ({ at: { lat: spot.lat, lon: spot.lon }, zoom: 16.5, n: (known?.n ?? 0) + 1 }));

  const sheet = visitId ? (
    <VisitSheet
      key={visitId}
      id={visitId}
      wide={wide}
      onClose={home}
      onDirections={(visit) => navigate(goPath(visit.place))}
      onHeight={setCovered}
    />
  ) : page === '/go' && chosen ? (
    isHere(chosen) ? (
      <PlaceSheet
        place={chosen}
        wide={wide}
        onClose={home}
        onDirections={() => undefined}
        onVisit={(id) => navigate(`/visit/${id}`)}
        onHeight={setCovered}
      />
    ) : (
      <Directions
        key={chosen.id}
        to={chosen}
        wide={wide}
        onClose={back}
        onRoute={setRoutes}
        onHeight={setCovered}
        onLeft={() => navigate('/')}
        onPlan={() => navigate(tripPath(chosen))}
      />
    )
  ) : chosen ? (
    <PlaceSheet
      place={chosen}
      wide={wide}
      onClose={home}
      onDirections={() => navigate(goPath(chosen))}
      onWalk={metresBetween(spot, chosen) < 380 && !noStreet && !textOnly ? () => walkTo(chosen) : undefined}
      onVisit={(id) => navigate(`/visit/${id}`)}
      onHeight={setCovered}
    />
  ) : listing ? (
    <Sheet wide={wide} label={title} onClose={home} onHeight={setCovered}>
      <SheetTitle title={title} onClose={home} />
      <div className='py-2'>
        {found === undefined ? (
          <p className={cn('flex items-center gap-3 px-5 py-6 text-sm', SOFT)}>
            <Spinner size={18} /> Looking around
          </p>
        ) : found === null ? (
          <p className={cn('px-5 py-6 text-sm', SOFT)}>
            Search is not answering right now. Places on the map can still be tapped.
          </p>
        ) : found.length ? (
          found.map((hit) => (
            <PlaceLine
              key={hit.id}
              place={hit}
              onClick={() => open(hit)}
              note={[hoursText(hit, now).label, hoursText(hit, now).detail, hit.address]
                .filter(Boolean)
                .join(' · ')}
            />
          ))
        ) : (
          <p className={cn('px-5 py-6 text-sm', SOFT)}>Nothing of that kind near you.</p>
        )}
      </div>
    </Sheet>
  ) : null;

  /** The door the player stands in front of, when they came here for a place and not for the street. */
  const atDoor =
    !indoors && place.kind !== 'home' && place.kind !== 'street' && isHere(place)
      ? doorOf(place, now)
      : undefined;
  const pill =
    'pointer-events-auto flex items-center gap-3 rounded-[24px] p-3 pl-4 font-google shadow-[0_1px_3px_rgba(0,0,0,.3),0_2px_10px_rgba(0,0,0,.18)]';
  const card = custody ? (
    <div className={cn(pill, SURFACE, 'flex-col items-stretch gap-3 p-4')} role='status'>
      <p className='text-[15px] leading-snug'>{custody.why}</p>
      {custody.visit && (
        <Pill
          tone='primary'
          className='w-full'
          onClick={() => {
            const problem = enterVisit(custody.visit!.id);
            if (problem) toast(problem);
          }}
        >
          {custody.visit.label}
        </Pill>
      )}
      {custody.inside && (
        <Pill
          tone={custody.visit ? 'outline' : 'primary'}
          className='w-full'
          onClick={() => {
            const problem = startVisit(custody.inside!.visit());
            if (problem) toast(problem);
          }}
        >
          {custody.inside.label}
        </Pill>
      )}
      {custody.next && custody.next.at > now && <SkipAhead to={custody.next.at} label={custody.next.label} />}
    </div>
  ) : encounter && !caller ? (
    <div className={cn(pill, SURFACE, 'flex-col items-stretch gap-3 p-4')} role='alert'>
      <p className='text-[15px] leading-snug'>{encounter.what}</p>
      <div className='flex gap-2'>
        <Pill tone='outline' className='flex-1' onClick={() => outside.set((s) => void (s.encounter = null))}>
          Walk on
        </Pill>
        <Pill
          tone='primary'
          className='flex-1'
          onClick={() => {
            const problem = answerEncounter(encounter);
            if (problem) toast(problem);
          }}
        >
          Turn to it
        </Pill>
      </div>
    </div>
  ) : caller ? (
    <div className={cn(pill, SURFACE)} role='alert'>
      <span className='min-w-0 flex-1'>
        <span className='block truncate text-[15.5px] font-medium'>
          {caller.place.kind === 'home' && indoors ? 'Someone is at the door' : caller.title}
        </span>
        <span className={cn('block text-[13px] leading-snug', SOFT)}>{caller.arrival?.sign}</span>
      </span>
      <Pill
        tone='primary'
        onClick={() => {
          const problem = enterVisit(caller.id);
          if (problem) toast(problem);
        }}
      >
        {caller.place.kind === 'home' && indoors ? 'Go to the door' : 'Turn to them'}
      </Pill>
    </div>
  ) : waiting ? (
    <div className={cn(pill, SURFACE)}>
      <span className='min-w-0 flex-1'>
        <span className='block truncate text-[15.5px] font-medium'>{waiting.title}</span>
        <span className={cn('block truncate text-[13px]', SOFT)}>
          {waiting.at
            ? `You are expected here, ${timeOf(waiting.at, waiting.place.timezone)}`
            : 'Go in whenever you like'}
        </span>
      </span>
      <Pill
        tone='primary'
        onClick={() => {
          const problem = enterVisit(waiting.id);
          if (problem) toast(problem);
        }}
      >
        Go in
      </Pill>
    </div>
  ) : doorPlace ? (
    <div className={cn(pill, SURFACE)}>
      <PlaceIcon name={iconOf(doorPlace)} size={36} />
      <button type='button' className={cn('min-w-0 flex-1 text-left', FOCUS)} onClick={() => open(doorPlace)}>
        <span className='block truncate text-[15.5px] font-medium'>{doorPlace.name}</span>
        <span className='block truncate text-[13px]'>
          <OpenLine place={doorPlace} now={now} />
        </span>
      </button>
      <Pill
        tone='primary'
        onClick={() => {
          const problem = enterPlace(doorPlace);
          if (problem) toast(problem);
        }}
      >
        {doorPlace.kind === 'street' ? 'Look around' : 'Enter'}
      </Pill>
    </div>
  ) : walking && metresBetween(spot, homePlace()) < 45 ? (
    <div className={cn(pill, SURFACE)}>
      <PlaceIcon name='home' size={36} />
      <span className='min-w-0 flex-1'>
        <span className='block text-[15.5px] font-medium'>Home</span>
        <span className={cn('block truncate text-[13px]', SOFT)}>
          {homePlace().address ?? homePlace().city}
        </span>
      </span>
      <Pill
        onClick={() => {
          goIndoors(true);
          view.set((s) => void (s.street = false));
        }}
      >
        Go inside
      </Pill>
    </div>
  ) : !walking && !textOnly ? (
    <div className={cn(pill, SURFACE)}>
      <button
        type='button'
        disabled={place.id === 'street'}
        onClick={() => open(place.kind === 'home' ? homePlace() : place)}
        className={cn('flex min-w-0 flex-1 items-center gap-3 rounded-[18px] text-left', FOCUS)}
      >
        <PlaceIcon name={iconOf(place)} size={36} />
        <span className='min-w-0 flex-1'>
          <span className='block truncate text-[15.5px] font-medium'>{whereText(place, indoors)}</span>
          <span className={cn('block truncate text-[13px]', SOFT)}>
            {atDoor && !atDoor.open
              ? atDoor.why
              : `${timeOf(now, place.timezone)}${weather ? ` · ${Math.round(sky.tempC ?? weather.tempC)}°, ${skyWord(sky.code)}` : ''}`}
          </span>
        </span>
      </button>
      {atDoor?.open ? (
        <Pill
          tone='primary'
          icon={<DoorOpen size={18} />}
          onClick={() => {
            const problem = enterPlace(place);
            if (problem) toast(problem);
          }}
        >
          Go in
        </Pill>
      ) : (
        !noStreet && (
          <Pill tone='primary' icon={<Footprints size={18} />} onClick={stepOut}>
            {indoors ? 'Go out' : 'Walk'}
          </Pill>
        )
      )}
    </div>
  ) : null;
  const ahead =
    urgent && soon && !walking && !sheet && !waiting && !caller && !custody && !encounter ? (
      <button
        type='button'
        onClick={() => navigate(`/visit/${urgent.id}`)}
        className={cn(pill, SURFACE, 'mb-2 w-full text-left', FOCUS)}
      >
        <PlaceIcon name={iconOf(urgent.place)} size={36} />
        <span className='min-w-0 flex-1'>
          <span className='block truncate text-[15.5px] font-medium'>{urgent.title}</span>
          <span className={cn('block truncate text-[13px]', SOFT)}>
            {`${timeOf(urgent.at!, urgent.place.timezone)} · `}
            <span className={now > soon.at ? 'text-[#c5221f] dark:text-[#f28b82]' : undefined}>
              {now > soon.at ? 'you should be on your way' : `leave by ${timeOf(soon.at, place.timezone)}`}
            </span>
          </span>
        </span>
        <ChevronRight size={20} className={SOFT} />
      </button>
    ) : null;

  return (
    <div className='absolute inset-0 overflow-hidden'>
      {walking ? (
        <StreetView
          wide={wide}
          covered={!!sheet}
          bottom={wide ? 0 : sheet ? covered : card ? cardHeight + 18 : 0}
          goal={goal}
          onGoal={setGoal}
          onNear={setNear}
          onSign={(sign) => {
            const target = placeFromMap({ ...sign, ...sign.spot });
            if (target) open(target);
          }}
          onPasser={(passer) => {
            const way = placeOnTheWay(clock.now());
            if (!way) return;
            const problem = lookAround(
              way.place,
              `${way.situation} The player has just spoken to or stopped one passer-by who was on their way somewhere: ${appearance(passer.look)}. Whoever that is has not expected it. They come first among the people, as the passer-by; everybody else here is busy with something of their own.`,
              passer.look
            );
            if (problem) toast(problem);
          }}
          onMap={() => view.set((s) => void (s.street = false))}
          onProblem={(kind) => {
            view.set((s) => {
              s.street = false;
              s.noStreet = kind === 'webgl';
            });
            toast(
              kind === 'webgl'
                ? 'This browser cannot draw the street. The map still works.'
                : 'The street could not be loaded. Check your connection.'
            );
          }}
        />
      ) : textOnly || !hasWebGl() ? (
        <Around onOpen={open} bottom={wide ? 0 : covered} wide={wide} />
      ) : (
        <MapView
          key='map'
          className='absolute! inset-0'
          center={centre.at}
          zoom={centre.zoom + centre.n * 1e-7}
          padding={{
            bottom: wide ? 0 : sheet ? covered : card ? cardHeight + 16 : 0,
            left: wide && sheet ? 420 : 0,
            top: wide ? 0 : 60
          }}
          fit={
            routes.length && chosen
              ? routes.flatMap(({ path: line }) => line.map(([lon, lat]) => ({ lat, lon })))
              : found?.length
                ? [spot, ...found.slice(0, 10)]
                : null
          }
          markers={markers}
          route={routes}
          onClick={(at, feature) => {
            const named = feature && placeFromMap(feature);
            if (named) open(named);
            else if (page !== '/') home();
            else void spotPlace(at).then(open);
          }}
        />
      )}

      <div
        className={cn(
          // While somebody searches the list covers everything, the card at the bottom too.
          'pointer-events-none absolute z-20 flex flex-col gap-2.5 has-[[data-searching]]:z-30',
          wide ? 'top-4 left-4 w-[392px]' : 'inset-x-3 top-3'
        )}
      >
        {page === '/go' && chosen ? (
          <RouteCard
            from={place.kind === 'home' && indoors ? 'Your location (home)' : 'Your location'}
            to={chosen.name}
            onEdit={() => navigate(placePath(chosen))}
          />
        ) : (
          <SearchBar
            wide={wide}
            text={chosen?.name ?? title}
            onPick={open}
            onClear={home}
            onSubmit={(query) => navigate(`/find?q=${encodeURIComponent(query)}`)}
            trailing={
              <Menu
                label='You'
                trigger={
                  <button
                    type='button'
                    aria-label='You'
                    className={cn('grid size-10 place-items-center rounded-full', FOCUS)}
                  >
                    <Avatar name={playerName()} src={getPlayer()?.avatarUrl} size={32} />
                  </button>
                }
                items={[
                  {
                    label: 'Your plans',
                    icon: <CalendarClock size={18} />,
                    onSelect: () => navigate('/plans')
                  },
                  {
                    label: 'Trips and receipts',
                    icon: <Footprints size={18} />,
                    onSelect: () => navigate('/plans?tab=trips')
                  },
                  'divider',
                  { label: 'How you look', icon: <Settings2 size={18} />, onSelect: () => setDressing(true) }
                ]}
              />
            }
          />
        )}
      </div>
      {page !== '/go' && !chosen && !visitId && !(walking && wide) && !custody && (
        <div
          className={cn(
            'no-scrollbar pointer-events-none absolute z-10 flex gap-2 overflow-x-auto py-1',
            wide ? 'top-[21px] right-4 left-[428px]' : 'inset-x-0 top-[68px] px-3'
          )}
        >
          <Chip icon={<Plane size={16} />} onClick={() => navigate('/travel')}>
            Travel
          </Chip>
          <Chip icon={<Home size={16} />} onClick={() => open(homePlace())}>
            Home
          </Chip>
          {CATEGORIES.map(({ label, tag, Icon }) => (
            <Chip
              key={tag}
              selected={listing === tag}
              icon={<Icon size={16} />}
              onClick={() =>
                listing === tag ? home() : navigate(`/near?tag=${encodeURIComponent(tag)}&label=${label}`)
              }
            >
              {label}
            </Chip>
          ))}
        </div>
      )}
      {!walking && !textOnly && (
        <div
          className='pointer-events-none absolute right-3 z-10 flex flex-col gap-3'
          style={{ bottom: wide ? 28 : (sheet ? covered : cardHeight + 12) + 14 }}
        >
          {!indoors && !noStreet && !custody && page !== '/go' && (
            <Round label='Show the street' size={48} onClick={() => view.set((s) => void (s.street = true))}>
              <Footprints size={21} />
            </Round>
          )}
          <Round label='Where am I' size={48} onClick={locate}>
            <LocateFixed size={22} />
          </Round>
        </div>
      )}
      {walking && wide && (
        <Round
          label='Show the map'
          className='absolute! top-5 right-5 z-10'
          onClick={() => view.set((s) => void (s.street = false))}
        >
          <MapIcon size={20} />
        </Round>
      )}
      {sheet}
      <div
        ref={cardBox}
        className={cn(
          'pointer-events-none absolute z-20',
          wide ? 'bottom-6 left-1/2 w-[440px] -translate-x-1/2' : 'inset-x-3'
        )}
        style={wide ? undefined : { bottom: (sheet ? covered : 0) + 12 }}
      >
        {ahead}
        {(!sheet || (walking && wide) || encounter || caller || custody) && card}
      </div>
      <HowYouLook open={dressing} onClose={() => setDressing(false)} />
    </div>
  );
}

const whereText = (place: Place, indoors: boolean): string =>
  place.kind === 'home'
    ? indoors
      ? 'You are at home'
      : 'You are in front of your home'
    : place.id === 'street'
      ? 'You are outdoors'
      : `You are at ${place.name}`;

/** The same world in words: what is around, how far, open or not. */
function Around({
  onOpen,
  bottom,
  wide
}: {
  onOpen: (place: Place) => void;
  bottom: number;
  wide: boolean;
}): React.JSX.Element {
  const now = useNow(MINUTE);
  const spot = outside.use((s) => s.spot) ?? currentSpot();
  const indoors = outside.use((s) => s.indoors);
  const place = outside.use((s) => s.place) ?? homePlace();
  const weather = useSkyAt(spot);
  const sky = skyFrom(weather, now, spot);
  const [places, setPlaces] = useState<Place[] | null>();
  const key = `${spot.lat.toFixed(3)},${spot.lon.toFixed(3)}`;
  useEffect(() => {
    let gone = false;
    const from = { ...currentPlace(), ...currentSpot() };
    void Promise.all(
      ['[amenity=cafe]', '[amenity=restaurant]', '[leisure=park]', '[amenity=bank]'].map((tag) =>
        placesOf(tag, from, 0.012, 8)
      )
    ).then((lists) => {
      if (gone) return;
      const all = lists.flatMap((list) => list ?? []);
      setPlaces(
        lists.every((list) => !list)
          ? null
          : all.sort((a, b) => metresBetween(from, a) - metresBetween(from, b))
      );
    });
    return () => void (gone = true);
  }, [key]);
  return (
    <div
      className={cn('thin-scrollbar absolute inset-0 overflow-y-auto pt-32 font-google', SURFACE)}
      style={{ paddingBottom: bottom + 24 }}
    >
      <div className={cn('mx-auto max-w-2xl', wide && 'mr-8 ml-[440px]')}>
        <div className={cn('mx-5 mb-4 rounded-2xl border p-4', LINE)}>
          <p className='text-[16px] font-medium'>{whereText(place, indoors)}</p>
          <p className={cn('text-[14px]', SOFT)}>
            {timeOf(now, place.timezone)},{' '}
            {sky.altitude > 0 ? 'daylight' : sky.altitude > -6 ? 'dusk' : 'dark'}
            {weather ? `, ${Math.round(sky.tempC ?? weather.tempC)}°, ${skyWord(sky.code)}` : ''}
          </p>
          <div className='mt-3 flex flex-wrap gap-2'>
            {place.kind === 'home' ? (
              <Pill onClick={() => goIndoors(!indoors)}>{indoors ? 'Go outside' : 'Go inside'}</Pill>
            ) : (
              place.id !== 'street' && <Pill onClick={() => onOpen(place)}>{place.name}</Pill>
            )}
            {!indoors && (
              <Pill
                onClick={() => {
                  const way = placeOnTheWay(clock.now());
                  const problem =
                    way &&
                    lookAround(way.place, `${way.situation} The player looks for somebody to talk to.`);
                  if (problem) toast(problem);
                }}
              >
                Speak to somebody
              </Pill>
            )}
          </div>
        </div>
        <h2 className='px-5 pb-1 text-[18px] font-medium'>Around you</h2>
        {places === undefined ? (
          <p className={cn('flex items-center gap-3 px-5 py-6 text-sm', SOFT)}>
            <Spinner size={18} /> Looking around
          </p>
        ) : places?.length ? (
          places.map((hit) => (
            <PlaceLine
              key={hit.id}
              place={hit}
              onClick={() => onOpen(hit)}
              note={`${hit.category ?? ''}, ${distanceText(metresBetween(spot, hit), hit.countryCode)}, ${hoursText(hit, now).label.toLowerCase()}`}
            />
          ))
        ) : (
          <p className={cn('px-5 py-6 text-sm', SOFT)}>
            {places === null
              ? 'The map service is not answering.'
              : 'Nothing known within walking distance. Search for a place to go to.'}
          </p>
        )}
      </div>
    </div>
  );
}

const HAIR: [HairStyle, string][] = [
  ['crop', 'Short'],
  ['side', 'Parted'],
  ['buzz', 'Buzz cut'],
  ['curly', 'Curly'],
  ['afro', 'Afro'],
  ['locs', 'Locs'],
  ['bob', 'Bob'],
  ['long', 'Long'],
  ['ponytail', 'Ponytail'],
  ['bun', 'Bun'],
  ['bald', 'Bald']
];

function HowYouLook({ open, onClose }: { open: boolean; onClose: () => void }): React.JSX.Element {
  const chosen = looks.use();
  const group = <K extends 'presents' | 'outfit'>(
    name: K,
    label: string,
    values: [(typeof chosen)[K], string][]
  ): React.JSX.Element => (
    <fieldset className='mt-5'>
      <legend className={cn('mb-2 text-[13px] font-medium', SOFT)}>{label}</legend>
      <div className='flex gap-2'>
        {values.map(([value, text]) => (
          <label
            key={value}
            className={cn(
              'flex-1 cursor-pointer rounded-full border py-2 text-center text-[14px] has-focus-visible:ring-2 has-focus-visible:ring-[#007b8b]',
              LINE,
              chosen[name] === value &&
                'border-transparent bg-[#d2f7ff] font-medium text-[#00545f] dark:bg-[#004f59] dark:text-[#b5f1fd]'
            )}
          >
            <input
              type='radio'
              name={name}
              className='sr-only'
              checked={chosen[name] === value}
              onChange={() => looks.set((s) => void (s[name] = value))}
            />
            {text}
          </label>
        ))}
      </div>
    </fieldset>
  );
  return (
    <Dialog
      open={open}
      onClose={onClose}
      label='How you look'
      className={cn(
        'max-h-[calc(100%-2rem)] w-full max-w-[380px] overflow-y-auto rounded-[28px] p-6 font-google',
        SURFACE,
        FLOAT
      )}
    >
      <h2 className='text-[22px] font-medium'>How you look</h2>
      <p className={cn('mt-1 text-[14px]', SOFT)}>
        People notice what you wear, and when it does not fit the occasion.
      </p>
      {group('outfit', 'Clothes', [
        ['casual', 'Casual'],
        ['smart', 'Smart'],
        ['suit', 'Suit']
      ])}
      {group('presents', 'Appearance', [
        ['feminine', 'Feminine'],
        ['neutral', 'Neutral'],
        ['masculine', 'Masculine']
      ])}
      <fieldset className='mt-5'>
        <legend className={cn('mb-2 text-[13px] font-medium', SOFT)}>Skin</legend>
        <div className='flex justify-between'>
          {PEOPLE.map(({ skin }, i) => (
            <label
              key={skin}
              className={cn(
                'size-9 cursor-pointer rounded-full outline-offset-2 has-focus-visible:ring-2 has-focus-visible:ring-[#007b8b]',
                chosen.skin === i && 'outline-2 outline-[#007b8b] dark:outline-[#7fd9e8]'
              )}
              style={{ backgroundColor: skin }}
            >
              <input
                type='radio'
                name='skin'
                className='sr-only'
                aria-label={`Skin tone ${i + 1} of ${PEOPLE.length}`}
                checked={chosen.skin === i}
                onChange={() => looks.set((s) => void (s.skin = i))}
              />
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className='mt-5'>
        <legend className={cn('mb-2 text-[13px] font-medium', SOFT)}>Hair</legend>
        <div className='flex flex-wrap gap-2'>
          {HAIR.map(([value, text]) => (
            <label
              key={value}
              className={cn(
                'cursor-pointer rounded-full border px-3.5 py-1.5 text-[14px] has-focus-visible:ring-2 has-focus-visible:ring-[#007b8b]',
                LINE,
                chosen.hair === value &&
                  'border-transparent bg-[#d2f7ff] font-medium text-[#00545f] dark:bg-[#004f59] dark:text-[#b5f1fd]'
              )}
            >
              <input
                type='radio'
                name='hair'
                className='sr-only'
                checked={chosen.hair === value}
                onChange={() => looks.set((s) => void (s.hair = value))}
              />
              {text}
            </label>
          ))}
        </div>
      </fieldset>
      <button
        type='button'
        role='switch'
        aria-checked={chosen.textOnly}
        onClick={() => looks.set((s) => void (s.textOnly = !s.textOnly))}
        className={cn(
          'mt-6 flex w-full items-center justify-between gap-4 border-t pt-4 text-left text-[15px]',
          LINE
        )}
      >
        <span>
          Words instead of pictures
          <span className={cn('block text-[13px]', SOFT)}>For screen readers and slow devices</span>
        </span>
        <span
          aria-hidden
          className={cn(
            'flex h-8 w-[52px] shrink-0 items-center rounded-full border-2 transition-colors',
            chosen.textOnly
              ? 'border-[#007b8b] bg-[#007b8b] dark:border-[#7fd6e0] dark:bg-[#7fd6e0]'
              : 'border-[#747a85] dark:border-[#8f96a3]'
          )}
        >
          <span
            className={cn(
              'rounded-full transition-[transform,width,height] motion-reduce:transition-none',
              chosen.textOnly
                ? 'size-6 translate-x-[22px] bg-white dark:bg-[#00363d]'
                : 'size-4 translate-x-[6px] bg-[#747a85] dark:bg-[#8f96a3]'
            )}
          />
        </span>
      </button>
      <Pill tone='primary' className='mt-6 w-full' onClick={onClose}>
        Done
      </Pill>
    </Dialog>
  );
}
