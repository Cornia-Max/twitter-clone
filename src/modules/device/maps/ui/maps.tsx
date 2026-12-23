import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import { openApp, openUrl, os, share, toast } from '@/os/api';
import { clock, useNow } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { mirror } from '@/mirror';
import { BrandLogo } from '@/ui/brand-logo';
import { shortDate, timeOfDay } from '@/ui/format';
import { useSize } from '@/ui/gestures';
import { MapView } from '@/ui/map';
import { Spinner } from '@/ui/spinner';
import { player } from '@/world/player';
import { AccountPicture, Btn, Empty, Icon, IconBtn, M3, Sheet, Switch, TAP } from '../../shared/kit';
import { findSpots, metresBetween, searchAround, standing } from '../../shared/places';
import { parseRoute, routeTo } from '../../shared/route';
import { useImperial } from '../../shared/units';
import {
  goPath,
  maps,
  NEARBY,
  normalPath,
  placeIn,
  placeOf,
  placePath,
  remember,
  samePlace,
  toggleSaved,
  viewIn
} from '../places';
import { Contribute, FactRows, OpenLine, OwnStars, PlacePicture, RateIt, useFacts } from './facts';
import { jamOf, lengthText, trafficNow, tripText, waysBetween } from '../routes';
import type { Map as LibreMap } from 'maplibre-gl';
import type { SurfaceProps } from '@/contracts/module';
import type { MapMarker, MapPoint, MapRoute } from '@/ui/map';
import type { IconName } from '../../shared/kit';
import type { MapPlace } from '../places';
import type { Jam } from '../routes';
import type { Step, Travel, Way } from '../routes';

const LOOK = cn(
  M3,
  '[--surface:#FFFFFF]! [--high:#F2F2F2]! [--text:#1F1F1F]! [--sub:#5E5E5E]! [--line:#DADCE0]! [--hair:#E8EAED]! [--primary:#007B8B]! [--on-primary:#FFFFFF]! [--active:#D2F7FF]! [--on-active:#004B56]! [--rail:#F4FBFC]',
  'dark:[--surface:#1B1F20]! dark:[--high:#2B3133]! dark:[--text:#E3E3E3]! dark:[--sub:#BDC1C6]! dark:[--line:#3C4043]! dark:[--hair:#2F3536]! dark:[--primary:#5ED4E6]! dark:[--on-primary:#00363D]! dark:[--active:#0B4A54]! dark:[--on-active:#C4F3FC]! dark:[--rail:#141819]'
);

type Go = SurfaceProps['navigate'];

/** Something of this world that has a place on the map. */
interface Mark {
  id: string;
  lat: number;
  lon: number;
  title: string;
  kind: 'site' | 'hazard' | 'visit';
  detail: string;
  place?: MapPlace;
  url?: string;
  until?: number;
  simulated?: boolean;
}

/** The player's data centres and appointments, and what threatens them and their home, from the services that know. */
function useMarks(home: MapPoint | null): Mark[] {
  const layers = maps.use((s) => s.layers);
  const minute = Math.floor(useNow(60_000) / 60_000);
  const [warnings, setWarnings] = useState<Mark[]>([]);
  const key = home ? `${home.lat.toFixed(1)},${home.lon.toFixed(1)}` : '';
  useEffect(() => {
    if (!key || !layers.hazards) return;
    let gone = false;
    const [lat, lon] = key.split(',').map(Number);
    mirror.hazards(lat, lon).then(
      (list) =>
        !gone &&
        setWarnings(
          list.slice(0, 12).map((h, i) => ({
            id: `h:${h.id}`,
            // Warnings for an area have no point of their own: they are fanned out beside the home they are for.
            lat: h.lat ?? lat + 0.02 * Math.cos(i * 1.3) * (1 + i / 4),
            lon: h.lon ?? lon + 0.028 * Math.sin(i * 1.3) * (1 + i / 4),
            title: h.title,
            kind: 'hazard' as const,
            detail: h.detail,
            url: h.url,
            until: h.endsAt
          }))
        ),
      () => undefined
    );
    return () => void (gone = true);
  }, [key, layers.hazards]);

  return useMemo(() => {
    void minute;
    const compute = tryService('compute');
    const regions = new Map(compute?.regions().map((region) => [region.id, region]));
    const out: Mark[] = [];
    if (layers.sites)
      for (const site of tryService('datacenter')?.sites() ?? []) {
        const region = regions.get(site.regionId);
        if (!region || site.status === 'closed') continue;
        const state = {
          building: `Under construction, ready ${shortDate(site.readyAt)}`,
          active: 'In operation',
          past_due: 'In operation, bill overdue',
          suspended: 'Suspended',
          closed: ''
        }[site.status];
        out.push({
          id: `s:${site.id}`,
          lat: region.lat,
          lon: region.lon,
          title: site.name,
          kind: 'site',
          detail: `${state}. ${site.racks} racks, ${site.powerKw.toLocaleString('en-US')} kW.`,
          place: {
            lat: region.lat,
            lon: region.lon,
            name: site.name,
            address: [region.city, region.countryCode].filter(Boolean).join(', '),
            category: 'Your data center',
            icon: 'work'
          }
        });
      }
    for (const visit of tryService('outside')?.visits() ?? []) {
      if (visit.status !== 'open' || visit.arrival) continue;
      const { lat, lon, name, address } = visit.place;
      out.push({
        id: `v:${visit.id}`,
        lat,
        lon,
        title: visit.title,
        kind: 'visit',
        detail: '',
        place: {
          lat,
          lon,
          name,
          address: address ?? '',
          category: `${visit.title}${visit.at ? `, ${shortDate(visit.at)} ${timeOfDay(visit.at)}` : ''}`,
          icon: 'ticket'
        }
      });
    }
    if (layers.hazards) {
      for (const h of compute?.hazards({ active: true }) ?? []) {
        const region = h.regionId ? regions.get(h.regionId) : undefined;
        if (!region) continue;
        out.push({
          id: `c:${h.id}`,
          lat: region.lat + 0.01,
          lon: region.lon + 0.012,
          title: h.title,
          kind: 'hazard',
          detail: h.detail,
          until: h.endsAt,
          url: h.sourceUrl,
          simulated: h.source === 'simulated'
        });
      }
      out.push(...warnings);
    }
    return out;
  }, [layers, warnings, minute]);
}

export default function Maps({ path, navigate, back, surface }: SurfaceProps): React.JSX.Element {
  const route = parseRoute(normalPath(path));
  const { pathname, query } = route;
  const page = route.segments[0] ?? '';
  const root = useRef<HTMLDivElement>(null);
  const map = useRef<LibreMap>(null);
  const { width, height } = useSize(root);
  const wide = width >= 760;
  const imperial = useImperial();
  const theme = os.use((s) => s.theme);
  const { layers, saved } = maps.use((s) => ({ layers: s.layers, saved: s.saved }));
  const lives = player.use((s) => s.me?.home);
  // Where the door is, as soon as the world outside has given it a street.
  const homePlace = tryService('outside')?.home?.() ?? lives;
  const me = standing();
  const home: MapPlace | null = homePlace
    ? {
        lat: homePlace.lat,
        lon: homePlace.lon,
        name: 'Home',
        address: [homePlace.city, homePlace.region, homePlace.country].filter(Boolean).join(', '),
        category: 'Your home',
        icon: 'home'
      }
    : null;

  const search = query.toString();
  const place = useMemo(
    () => (page === 'place' || page === 'dir' ? placeIn(new URLSearchParams(search)) : null),
    [page, search]
  );
  const start = useMemo<MapPlace | null>(() => {
    const params = new URLSearchParams(search);
    const [lat, lon] = (params.get('from') ?? '').split(',').map(Number);
    return page === 'dir' && Number.isFinite(lat) && Number.isFinite(lon)
      ? { lat, lon, name: params.get('fromName') || 'Start', address: '', category: '', icon: 'other' }
      : null;
  }, [page, search]);

  const [layerSheet, setLayerSheet] = useState(false);
  const [mark, setMark] = useState<Mark>();
  const [sheet, setSheet] = useState(320);
  const [here, setHere] = useState<MapPoint | null>(null);

  /* What is asked for on this page: hits of a search, or ways to a place. */
  const near = here ?? viewIn(pathname) ?? maps.get().view ?? me ?? { lat: 20, lon: 0 };
  const term = page === 'search' ? (query.get('q') ?? '') : '';
  const tag = page === 'search' ? query.get('tag') : null;
  const around = query.get('near');
  const [attempt, setAttempt] = useState(0);
  const [hits, setHits] = useState<{ key: string; places: MapPlace[] | null }>();
  const asked = page === 'search' ? `${tag ?? term}|${around ?? ''}|${attempt}` : '';
  const nearNow = useRef(near);
  useEffect(() => {
    nearNow.current = near;
  });
  useEffect(() => {
    if (!asked) return;
    let gone = false;
    const [lat, lon] = (around ?? '').split(',').map(Number);
    const centre = around && Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : nearNow.current;
    void (
      tag
        ? findSpots(tag, { near: centre, limit: 20, bounded: true, radius: 0.06 })
        : searchAround(term, centre)
    ).then((spots) => {
      if (gone) return;
      const places = spots?.map(placeOf).filter(({ name }) => name) ?? null;
      if (tag) places?.sort((a, b) => metresBetween(centre, a) - metresBetween(centre, b));
      setHits({ key: asked, places });
    });
    return () => void (gone = true);
  }, [asked, around, tag, term]);
  const found = hits?.key === asked ? hits.places : undefined;

  const [travel, setTravel] = useState<Travel>('car');
  const [picked, setPicked] = useState(0);
  const [ways, setWays] = useState<Record<string, Way[] | null>>({});
  const origin: MapPlace | null =
    start ?? (me && { ...me, name: 'Your location', address: me.name, category: '', icon: 'home' });
  const trip =
    page === 'dir' && place && origin ? `${origin.lat},${origin.lon};${place.lat},${place.lon}` : '';
  useEffect(() => {
    if (!trip) return;
    let gone = false;
    const [from, to] = trip
      .split(';')
      .map((point) => point.split(',').map(Number))
      .map(([lat, lon]) => ({ lat, lon }));
    const far = metresBetween(from, to) > 60_000;
    for (const mode of ['car', 'walk', 'bike'] as const)
      void (far && mode !== 'car' ? Promise.resolve([]) : waysBetween(from, to, mode)).then(
        (list) => !gone && setWays((old) => ({ ...old, [`${trip}:${mode}`]: list }))
      );
    return () => void (gone = true);
  }, [trip, attempt]);
  const options = ways[`${trip}:${travel}`];
  const way = options?.[Math.min(picked, options.length - 1)];

  const marks = useMarks(home);
  const markers = useMemo<MapMarker[]>(() => {
    const out: MapMarker[] = [];
    if (me) out.push({ id: 'me', lat: me.lat, lon: me.lon, look: 'dot' });
    if (home && me && metresBetween(home, me) > 200)
      out.push({
        id: 'home',
        ...home,
        look: 'place',
        icon: 'home',
        label: 'Home',
        onClick: () => navigate(placePath(home))
      });
    if (page === '' || page.startsWith('@') || page === 'place')
      for (const m of marks)
        out.push({
          id: m.id,
          lat: m.lat,
          lon: m.lon,
          look: 'place',
          icon: { site: 'work', hazard: 'hazard', visit: 'ticket' }[m.kind],
          label: m.title,
          onClick: () => (m.place ? navigate(placePath(m.place)) : setMark(m))
        });
    if (page === '' || page === 'saved')
      for (const p of saved)
        out.push({
          id: `p:${p.lat},${p.lon}`,
          lat: p.lat,
          lon: p.lon,
          look: 'place',
          icon: p.icon,
          label: p.name,
          onClick: () => navigate(placePath(p))
        });
    if (page === 'search')
      for (const [i, p] of (found ?? []).entries())
        out.push({
          id: `f:${p.lat},${p.lon},${p.name}`,
          lat: p.lat,
          lon: p.lon,
          look: 'place',
          icon: p.icon,
          label: i < 7 ? p.name : undefined,
          onClick: () => navigate(placePath(p))
        });
    if (place) out.push({ id: 'to', lat: place.lat, lon: place.lon, look: 'pin', label: place.name });
    if (page === 'dir' && start)
      out.push({ id: 'from', lat: start.lat, lon: start.lon, look: 'stop', label: start.name });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- places are compared by their coordinates
  }, [marks, saved, found, place, start, page, me?.lat, me?.lon, home?.lat, home?.lon]);

  const lines = useMemo<MapRoute[]>(() => {
    if (page !== 'dir') return [];
    return (options ?? [])
      .map((option, i): MapRoute => ({
        id: `${travel}${i}`,
        path: option.path,
        look: option === way ? (travel === 'car' ? 'drive' : 'walk') : 'faded'
      }))
      .sort((a) => (a.look === 'faded' ? -1 : 1));
  }, [options, way, travel, page]);

  const fit = useMemo<MapPoint[] | null>(() => {
    if (page === 'dir' && way) {
      const every = Math.max(1, Math.floor(way.path.length / 60));
      return way.path
        .filter((_, i) => i % every === 0 || i === way.path.length - 1)
        .map(([lon, lat]) => ({ lat, lon }));
    }
    if (page === 'dir' && place && origin) return [origin, place];
    if (page === 'search' && found && found.length > 1) return found.slice(0, 12);
    return null;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a trip is known by its two ends
  }, [page, way, found, trip]);

  const asView = viewIn(pathname);
  const [first] = useState(() => maps.get().view);
  const single = page === 'search' && found?.length === 1 ? found[0] : null;
  const target = place ?? single;
  const centre = target ?? asView ?? first ?? me ?? { lat: 25, lon: 0 };
  const zoom = target
    ? /City|area/.test(target.category)
      ? 11
      : 15.5
    : (asView?.zoom ?? first?.zoom ?? (me ? 12 : 1.5));
  const sheetOpen = page !== '' && !pathname.startsWith('/@');

  const ready = useCallback((ready: LibreMap): void => {
    map.current = ready;
    ready.on('moveend', () => {
      const { lat, lng } = ready.getCenter();
      const view = { lat, lon: lng, zoom: ready.getZoom() };
      setHere(view);
      maps.set((s) => void (s.view = view));
    });
  }, []);

  const lookFor = (text: string): void => {
    const wanted = text.trim();
    if (wanted.length < 2) return;
    maps.set(
      (s) => void (s.searches = [wanted, ...s.searches.filter((other) => other !== wanted)].slice(0, 10))
    );
    navigate(routeTo('/search', { q: wanted }));
  };
  const nearby = (label: string, wanted: string, spot: MapPoint = near): void =>
    navigate(
      routeTo('/search', { q: label, tag: wanted, near: `${spot.lat.toFixed(4)},${spot.lon.toFixed(4)}` })
    );

  const locate = (): void => {
    if (!me) return toast('Set your home in Settings first');
    map.current?.flyTo({
      center: [me.lon, me.lat],
      zoom: Math.max(14, map.current.getZoom()),
      duration: 900,
      ...(wide && { offset: [sheetOpen ? 200 : 0, 0] as [number, number] })
    });
  };

  let panel: React.ReactNode = null;
  const close = (): void => navigate('/');
  if (page === 'search')
    panel = (
      <Results
        title={term}
        places={found}
        from={me}
        imperial={imperial}
        onOpen={(p) => navigate(placePath(p))}
        onGo={(p) => navigate(goPath(p))}
        onClose={close}
        onRetry={() => setAttempt(attempt + 1)}
      />
    );
  if (page === 'place')
    panel = place ? (
      <PlacePanel
        key={placePath(place)}
        place={place}
        from={me}
        imperial={imperial}
        go={navigate}
        onClose={close}
        onNearby={nearby}
      />
    ) : (
      <Missing onClose={close} />
    );
  if (page === 'dir')
    panel =
      place && origin ? (
        <Directions
          key={trip}
          from={origin}
          to={place}
          travel={travel}
          options={options}
          picked={way ? options!.indexOf(way) : 0}
          times={Object.fromEntries(
            (['car', 'walk', 'bike'] as const).map((mode) => [mode, ways[`${trip}:${mode}`]?.[0]?.ms])
          )}
          imperial={imperial}
          onTravel={(mode) => {
            setTravel(mode);
            setPicked(0);
          }}
          onPick={setPicked}
          onClose={() => navigate(placePath(place), { replace: true })}
          onRetry={() => setAttempt(attempt + 1)}
        />
      ) : (
        <Missing onClose={close} />
      );
  if (page === 'saved') panel = <Saved home={home} go={navigate} onClose={close} />;
  if (page === 'contribute')
    panel = (
      <Contribute
        go={navigate}
        look={LOOK}
        close={<Round icon='close' label='Close' flat onClick={close} />}
      />
    );

  return (
    <div ref={root} className={cn(LOOK, '@container relative h-full overflow-hidden bg-(--rail)')}>
      {width > 0 && (
        <MapView
          className='absolute! inset-0'
          label='Map'
          theme={theme}
          center={centre}
          zoom={zoom}
          pitch={layers.buildings ? 55 : 0}
          markers={markers}
          route={lines}
          fit={fit}
          padding={
            wide
              ? { left: sheetOpen ? 500 : 72, top: 72, right: 60, bottom: 40 }
              : {
                  top: page === 'dir' ? 150 : 130,
                  bottom: sheetOpen ? Math.min(sheet, height * 0.6) : 20,
                  left: 24,
                  right: 24
                }
          }
          onReady={ready}
          onClick={(at, feature) => {
            const spot = { lat: feature?.lat ?? at.lat, lon: feature?.lon ?? at.lon };
            if (feature) {
              const clean = placeOf({
                id: '',
                name: feature.name,
                address: '',
                ...spot,
                key: /place|city|town/.test(feature.className) ? 'place' : 'amenity',
                value: feature.subclass ?? feature.className,
                city: '',
                region: '',
                country: '',
                countryCode: ''
              });
              navigate(placePath(clean));
            } else if (sheetOpen && page !== 'search') close();
            else
              navigate(placePath({ ...spot, name: 'Dropped pin', address: '', category: '', icon: 'other' }));
          }}
        />
      )}

      {wide && <Rail go={navigate} page={page} surface={surface} />}
      {page === 'dir' && place && origin && !wide ? (
        <TripCard from={origin} to={place} go={navigate} back={back} className='absolute inset-x-3 top-3' />
      ) : (
        <SearchBar
          key={term || place?.name || 'free'}
          text={page === 'dir' ? '' : term || (page === 'place' ? (place?.name ?? '') : '')}
          open={page !== ''}
          wide={wide}
          near={near}
          onSearch={lookFor}
          onPick={(p) => navigate(placePath(p))}
          onBack={page === '' ? undefined : close}
          onDirections={() => navigate(place ? goPath(place) : '/saved')}
        />
      )}
      {(page === '' || wide) && page !== 'dir' && (
        <div
          className={cn(
            'absolute z-10 flex gap-2 overflow-x-auto px-3 py-1 [scrollbar-width:none]',
            wide ? 'top-5 right-44 left-[504px]' : 'inset-x-0 top-[72px]'
          )}
        >
          {home && !wide && <Chip icon='home_fill' label='Home' onClick={() => navigate(placePath(home))} />}
          {NEARBY.map(({ label, tag: wanted, icon }) => (
            <Chip key={label} icon={icon} label={label} onClick={() => nearby(label, wanted)} />
          ))}
        </div>
      )}
      {wide && (
        <div className='absolute top-4 right-5 z-10 flex items-center gap-2'>
          <button
            type='button'
            aria-label='Google Account'
            className={cn('rounded-full', TAP)}
            onClick={() => openUrl('https://myaccount.google.com/', { preferApp: true })}
          >
            <AccountPicture />
          </button>
        </div>
      )}

      {page !== 'dir' && !wide && (
        <div className='absolute top-[128px] right-3 z-10'>
          <Round icon='layers' label='Layers' onClick={() => setLayerSheet(true)} />
        </div>
      )}
      {wide && (
        <div className={cn('absolute bottom-6 z-10', sheetOpen ? 'left-[508px]' : 'left-[96px]')}>
          <button
            type='button'
            onClick={() => setLayerSheet(true)}
            className={cn(
              'flex h-10 items-center gap-2 rounded-lg bg-(--surface) px-3 text-sm font-medium shadow-md',
              TAP
            )}
          >
            <Icon name='layers' size={20} /> Layers
          </button>
        </div>
      )}
      <div
        className='absolute right-3 z-10 flex flex-col gap-2 transition-[bottom]'
        style={{ bottom: wide ? 40 : sheetOpen ? Math.min(sheet, height * 0.6) + 36 : 84 }}
      >
        <Round icon='my_location' label='Your location' onClick={locate} />
        {wide && (
          <>
            <Round icon='add' label='Zoom in' onClick={() => map.current?.zoomIn()} />
            <Round icon='remove' label='Zoom out' onClick={() => map.current?.zoomOut()} />
          </>
        )}
      </div>

      {panel &&
        (wide ? (
          <aside className='thin-scrollbar absolute inset-y-0 left-[72px] z-[5] w-[416px] overflow-y-auto rounded-r-[24px] bg-(--surface) pt-20 shadow-lg'>
            {panel}
          </aside>
        ) : (
          <Bottom
            key={page}
            height={height}
            onHeight={setSheet}
            tall={page === 'saved' || page === 'contribute'}
            top={page === 'dir' ? 116 : 76}
          >
            {panel}
          </Bottom>
        ))}

      {!wide && page === '' && (
        <nav className='absolute inset-x-0 bottom-0 z-10 flex h-16 border-t border-(--hair) bg-(--surface)'>
          {(
            [
              ['location_on_fill', 'Explore', () => navigate('/', { replace: true })],
              ['bookmark', 'You', () => navigate('/saved')],
              ['add_circle', 'Contribute', () => navigate('/contribute')]
            ] as [IconName, string, () => void][]
          ).map(([icon, label, run], i) => (
            <button
              key={label}
              type='button'
              aria-current={!i ? 'page' : undefined}
              onClick={run}
              className={cn(
                'flex flex-1 flex-col items-center justify-center gap-1 text-xs font-medium',
                i ? 'text-(--sub)' : 'text-(--on-active)',
                TAP
              )}
            >
              <span className={cn('grid h-7 w-14 place-items-center rounded-full', !i && 'bg-(--active)')}>
                <Icon name={icon} size={22} />
              </span>
              {label}
            </button>
          ))}
        </nav>
      )}

      <Sheet open={layerSheet} onClose={() => setLayerSheet(false)} label='Map details' className={LOOK}>
        <div className='px-6 pb-3'>
          <div className='flex items-center justify-between pb-3'>
            <h2 className='text-[22px]'>Map type</h2>
            <Round icon='close' label='Close' flat onClick={() => setLayerSheet(false)} />
          </div>
          <div className='flex gap-6 pb-5'>
            {(
              [
                [false, 'Default', 'map'],
                [true, 'Raised buildings', 'domain']
              ] as [boolean, string, IconName][]
            ).map(([value, label, icon]) => (
              <button
                key={label}
                type='button'
                aria-pressed={layers.buildings === value}
                onClick={() => maps.set((s) => void (s.layers.buildings = value))}
                className='flex w-24 flex-col items-center gap-2 text-sm'
              >
                <span
                  className={cn(
                    'grid size-16 place-items-center rounded-2xl bg-(--active) text-(--on-active) ring-2 ring-offset-2 ring-offset-(--surface)',
                    layers.buildings === value ? 'ring-(--primary)' : 'ring-transparent'
                  )}
                >
                  <Icon name={icon} size={30} />
                </span>
                <span className={cn(layers.buildings === value && 'text-(--primary)')}>{label}</span>
              </button>
            ))}
          </div>
          <h2 className='border-t border-(--hair) pt-4 pb-1 text-[22px]'>Map details</h2>
          {(
            [
              ['sites', 'Your data centers', 'dns'],
              ['hazards', 'Warnings and outages', 'warning']
            ] as ['sites' | 'hazards', string, IconName][]
          ).map(([key, label, icon]) => (
            <div key={key} className='flex min-h-14 items-center gap-4'>
              <Icon name={icon} className='text-(--sub)' />
              <span className='flex-1'>{label}</span>
              <Switch
                label={label}
                on={layers[key]}
                onChange={(on) => maps.set((s) => void (s.layers[key] = on))}
              />
            </div>
          ))}
        </div>
      </Sheet>
      <Sheet open={!!mark} onClose={() => setMark(undefined)} label={mark?.title ?? ''} className={LOOK}>
        {mark && (
          <div className='px-6 pb-3'>
            <h2 className='flex items-center gap-3 text-[22px] text-(--error)'>
              <Icon name='warning' /> {mark.title}
            </h2>
            <p className='pt-3 text-[15px] leading-6 whitespace-pre-line'>{mark.detail}</p>
            {mark.until && (
              <p className='pt-2 text-sm text-(--sub)'>
                Until {shortDate(mark.until)}, {timeOfDay(mark.until)}
              </p>
            )}
            {mark.simulated && (
              <p className='pt-2 text-sm text-(--sub)'>Happens in this world, not in reality.</p>
            )}
            {mark.url && (
              <Btn look='tonal' className='mt-4' icon='open_in_new' onClick={() => openUrl(mark.url!)}>
                Official source
              </Btn>
            )}
          </div>
        )}
      </Sheet>
    </div>
  );
}

/* ------------------------------------------------------- pieces -------------------------------------------------- */

function Round({
  icon,
  label,
  onClick,
  flat
}: {
  icon: IconName;
  label: string;
  onClick: () => void;
  flat?: boolean;
}): React.JSX.Element {
  return (
    <button
      type='button'
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn(
        'grid size-10 shrink-0 place-items-center',
        flat ? 'rounded-full bg-(--high)' : 'size-11 rounded-xl bg-(--surface) shadow-md',
        TAP
      )}
    >
      <Icon name={icon} size={22} />
    </button>
  );
}

const Chip = ({
  icon,
  label,
  onClick
}: {
  icon: IconName;
  label: string;
  onClick: () => void;
}): React.JSX.Element => (
  <button
    type='button'
    onClick={onClick}
    className={cn(
      'flex h-9 shrink-0 items-center gap-2 rounded-full bg-(--surface) px-3.5 text-sm font-medium whitespace-nowrap shadow-md',
      TAP
    )}
  >
    <Icon name={icon} size={18} /> {label}
  </button>
);

function Rail({
  go,
  page,
  surface
}: {
  go: Go;
  page: string;
  surface: SurfaceProps['surface'];
}): React.JSX.Element {
  const recent = maps.use((s) => s.recent).slice(0, 5);
  return (
    <nav className='absolute inset-y-0 left-0 z-10 flex w-[72px] flex-col items-center gap-1 bg-(--rail) pt-5 text-xs font-medium text-(--sub)'>
      <button
        type='button'
        aria-label='Google Maps'
        onClick={() => go('/')}
        className={cn('mb-3 rounded-xl p-2', TAP)}
      >
        <BrandLogo brand='maps' size={30} />
      </button>
      <button
        type='button'
        aria-current={page === 'saved' ? 'page' : undefined}
        onClick={() => go('/saved')}
        className={cn(
          'flex w-16 flex-col items-center gap-1 rounded-xl py-2.5',
          page === 'saved' && 'bg-(--active) text-(--on-active)',
          TAP
        )}
      >
        <Icon name='bookmark' /> Saved
      </button>
      {recent.length > 0 && <span className='my-2 h-px w-11 bg-(--line)' />}
      {recent.map((place) => (
        <button
          key={placePath(place)}
          type='button'
          title={place.name}
          onClick={() => go(placePath(place))}
          className={cn('flex w-16 flex-col items-center gap-1 rounded-xl py-2 text-center', TAP)}
        >
          <span className='grid size-9 place-items-center rounded-xl bg-(--active) text-(--on-active)'>
            <Icon name='location_on' size={20} />
          </span>
          <span className='line-clamp-2 w-full px-0.5 text-[11px] leading-[13px] break-words'>
            {place.name}
          </span>
        </button>
      ))}
      <span className='flex-1' />
      {surface === 'web' && (
        <button
          type='button'
          onClick={() => openApp('maps')}
          className={cn('mb-5 flex w-16 flex-col items-center gap-1 rounded-xl py-2', TAP)}
        >
          <Icon name='smartphone' /> Get app
        </button>
      )}
    </nav>
  );
}

function SearchBar({
  text: given,
  open,
  wide,
  near,
  onSearch,
  onPick,
  onBack,
  onDirections
}: {
  text: string;
  open: boolean;
  wide: boolean;
  near: MapPoint;
  onSearch: (text: string) => void;
  onPick: (place: MapPlace) => void;
  onBack?: () => void;
  onDirections: () => void;
}): React.JSX.Element {
  const [text, setText] = useState(given);
  const [focus, setFocus] = useState(false);
  const [hits, setHits] = useState<{ query: string; places: MapPlace[] }>();
  const { recent, searches } = maps.use((s) => ({ recent: s.recent, searches: s.searches }));
  const input = useRef<HTMLInputElement>(null);
  const query = text.trim();
  const spot = useRef(near);
  useEffect(() => {
    spot.current = near;
  });
  useEffect(() => {
    if (!focus || query.length < 3 || query === given) return;
    let gone = false;
    const timer = setTimeout(
      () =>
        void searchAround(query, spot.current, 6).then(
          (spots) =>
            !gone && spots && setHits({ query, places: spots.map(placeOf).filter(({ name }) => name) })
        ),
      600
    );
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [query, focus, given]);
  const needle = query.toLowerCase();
  const past = searches.filter((item) => item.toLowerCase().includes(needle)).slice(0, query ? 2 : 4);
  const known = recent.filter(({ name }) => name.toLowerCase().includes(needle)).slice(0, query ? 3 : 6);
  const fresh =
    query.length >= 3 && hits && needle.startsWith(hits.query.toLowerCase().slice(0, 3))
      ? hits.places.filter((p) => !known.some((other) => samePlace(other, p)))
      : [];
  const listed = focus && (past.length > 0 || known.length > 0 || fresh.length > 0);
  const leave = (): void => {
    setFocus(false);
    input.current?.blur();
  };
  const row = (
    key: string,
    icon: IconName,
    title: string,
    detail: string,
    run: () => void
  ): React.JSX.Element => (
    <button
      key={key}
      type='button'
      // Before the field loses focus and takes the list with it.
      onPointerDown={(event) => event.preventDefault()}
      onClick={() => {
        leave();
        run();
      }}
      className={cn('flex min-h-13 w-full items-center gap-4 px-4 py-1.5 text-left', TAP)}
    >
      <Icon name={icon} size={22} className='text-(--sub)' />
      <span className='min-w-0'>
        <span className='block truncate text-[15px]'>{title}</span>
        {detail && <span className='block truncate text-[13px] text-(--sub)'>{detail}</span>}
      </span>
    </button>
  );
  return (
    <form
      role='search'
      className={cn(
        'absolute z-20 overflow-hidden bg-(--surface) shadow-md',
        wide ? 'top-4 left-[88px] w-[384px]' : 'inset-x-3 top-3',
        listed ? 'rounded-3xl' : 'rounded-[28px]'
      )}
      onSubmit={(event) => {
        event.preventDefault();
        leave();
        onSearch(text);
      }}
    >
      <div className={cn('flex items-center', wide ? 'h-12 pl-4' : 'h-13 pl-2')}>
        {!wide &&
          (onBack ? (
            <IconBtn icon='arrow_back' label='Back to the map' size={40} onClick={onBack} />
          ) : (
            <span className='pr-1 pl-2'>
              <BrandLogo brand='maps' size={24} />
            </span>
          ))}
        <input
          ref={input}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          onKeyDown={(event) => event.key === 'Escape' && leave()}
          placeholder={wide ? 'Search Google Maps' : 'Search here'}
          aria-label='Search Google Maps'
          enterKeyHint='search'
          className='h-full min-w-0 flex-1 bg-transparent px-1.5 text-[15px] outline-none placeholder:text-(--sub)'
        />
        {text && (
          <IconBtn
            icon='close'
            label='Clear search'
            size={40}
            onClick={() => {
              setText('');
              if (onBack) onBack();
              else input.current?.focus();
            }}
          />
        )}
        {wide ? (
          <>
            <button
              type='submit'
              aria-label='Search'
              className={cn('grid size-10 place-items-center rounded-full', TAP)}
            >
              <Icon name='search' />
            </button>
            <IconBtn
              icon='directions_fill'
              label='Directions'
              size={44}
              className='text-(--primary)'
              onClick={onDirections}
            />
          </>
        ) : (
          !open && (
            <button
              type='button'
              aria-label='Google Account'
              className={cn('mr-2.5 rounded-full', TAP)}
              onClick={() => openUrl('https://myaccount.google.com/', { preferApp: true })}
            >
              <AccountPicture />
            </button>
          )
        )}
      </div>
      {listed && (
        <div className='thin-scrollbar max-h-[60cqh] overflow-y-auto border-t border-(--hair) py-2'>
          {past.map((item) => row(`s:${item}`, 'history', item, '', () => onSearch(item)))}
          {known.map((p) => row(`k:${placePath(p)}`, 'schedule', p.name, p.address, () => onPick(p)))}
          {fresh.map((p) => row(`f:${placePath(p)}`, 'location_on', p.name, p.address, () => onPick(p)))}
        </div>
      )}
    </form>
  );
}

/** Bottom sheet that follows the finger and rests at three heights. The map stays usable above it. */
function Bottom({
  height,
  onHeight,
  tall,
  top = 76,
  children
}: {
  height: number;
  onHeight: (height: number) => void;
  tall?: boolean;
  /** What stays free above it at its tallest. */
  top?: number;
  children: React.ReactNode;
}): React.JSX.Element {
  const rests = [Math.min(190, height * 0.25), height * 0.46, height - top];
  const [at, setAt] = useState(tall ? 2 : 1);
  const [drag, setDrag] = useState<number>();
  const from = useRef<{ y: number; height: number; moved: boolean }>(null);
  const now = drag ?? rests[at];
  useEffect(() => onHeight(rests[at]), [at, height]); // eslint-disable-line react-hooks/exhaustive-deps -- the rests follow from the height
  return (
    <section
      className={cn(
        'absolute inset-x-0 bottom-0 z-20 flex flex-col rounded-t-[28px] bg-(--surface) shadow-[0_-2px_14px_rgb(0_0_0/0.22)]',
        drag === undefined && 'transition-[height] duration-300 ease-out'
      )}
      style={{ height: now }}
    >
      <button
        type='button'
        aria-label={at === 2 ? 'Make the sheet smaller' : 'Make the sheet larger'}
        className='grid h-6 w-full shrink-0 cursor-grab touch-none place-items-center'
        onClick={() => !from.current?.moved && setAt(at === 2 ? 1 : at + 1)}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          from.current = { y: event.clientY, height: rests[at], moved: false };
        }}
        onPointerMove={(event) => {
          const { current } = from;
          if (!current || !event.buttons) return;
          if (Math.abs(event.clientY - current.y) > 5) current.moved = true;
          if (current.moved)
            setDrag(Math.min(rests[2], Math.max(80, current.height + current.y - event.clientY)));
        }}
        onPointerUp={() => {
          if (drag === undefined) return;
          setAt(
            rests.reduce(
              (best, rest, i) => (Math.abs(rest - drag) < Math.abs(rests[best] - drag) ? i : best),
              0
            )
          );
          setDrag(undefined);
        }}
      >
        <span aria-hidden className='h-1 w-9 rounded-full bg-(--line)' />
      </button>
      <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto pb-6'>{children}</div>
    </section>
  );
}

const Missing = ({ onClose }: { onClose: () => void }): React.JSX.Element => (
  <Empty icon='location_off' title='This place can’t be shown'>
    <Btn onClick={onClose}>Back to the map</Btn>
  </Empty>
);

function Results({
  title,
  places,
  from,
  imperial,
  onOpen,
  onGo,
  onClose,
  onRetry
}: {
  title: string;
  places: MapPlace[] | null | undefined;
  from: MapPoint | null;
  imperial: boolean;
  onOpen: (place: MapPlace) => void;
  onGo: (place: MapPlace) => void;
  onClose: () => void;
  onRetry: () => void;
}): React.JSX.Element {
  return (
    <div>
      <header className='flex items-center gap-3 px-5 pb-3'>
        <h1 className='min-w-0 flex-1 truncate text-[22px] leading-8'>{title}</h1>
        <Round icon='close' label='Close results' flat onClick={onClose} />
      </header>
      {places === undefined && (
        <div className='flex justify-center py-12'>
          <Spinner variant='android' size={36} />
        </div>
      )}
      {places === null && (
        <Empty icon='cloud_off' title='The search is not reachable'>
          <Btn look='tonal' className='mt-3' onClick={onRetry}>
            Try again
          </Btn>
        </Empty>
      )}
      {places?.length === 0 && (
        <Empty icon='search_off' title='No results found'>
          Move the map to another area, or try other words.
        </Empty>
      )}
      <ul>
        {places?.map((place) => (
          <li
            key={`${place.lat},${place.lon},${place.name}`}
            className='border-t-8 border-(--high) px-5 py-4 first:border-0 first:pt-1'
          >
            <button type='button' onClick={() => onOpen(place)} className='block w-full text-left'>
              <span className='block text-lg leading-6 font-medium'>{place.name}</span>
              <span className='block text-sm text-(--sub)'>
                {[place.category, from && lengthText(metresBetween(from, place), imperial)]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
              {place.address && <span className='block truncate text-sm text-(--sub)'>{place.address}</span>}
              <OpenLine place={place} />
              <OwnStars place={place} />
            </button>
            <div className='-mx-5 flex gap-2 overflow-x-auto px-5 pt-3 [scrollbar-width:none]'>
              <Pill icon='directions' label='Directions' onClick={() => onGo(place)} />
              {place.more?.phone && (
                <Pill icon='call' label='Call' onClick={() => callThem(place.more!.phone!)} />
              )}
              <Pill icon='share' label='Share' onClick={() => sharePlace(place)} />
            </div>
          </li>
        ))}
      </ul>
      {!!places?.length && <p className='px-5 pt-3 text-xs text-(--sub)'>Places from OpenStreetMap</p>}
    </div>
  );
}

const Pill = ({
  icon,
  label,
  onClick,
  filled
}: {
  icon: IconName;
  label: string;
  onClick: () => void;
  filled?: boolean;
}): React.JSX.Element => (
  <button
    type='button'
    onClick={onClick}
    className={cn(
      'flex h-10 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-medium',
      filled ? 'bg-(--primary) text-(--on-primary)' : 'bg-(--active) text-(--on-active)',
      TAP
    )}
  >
    <Icon name={icon} size={20} /> {label}
  </button>
);

const linkOf = ({ lat, lon }: MapPoint): string =>
  `https://www.openstreetmap.org/?mlat=${lat.toFixed(5)}&mlon=${lon.toFixed(5)}#map=17/${lat.toFixed(5)}/${lon.toFixed(5)}`;
const sharePlace = (place: MapPlace): void =>
  void share({
    title: place.name,
    text: [place.name, place.address].filter(Boolean).join('\n'),
    url: linkOf(place)
  });

const callThem = (phone: string): void =>
  void openApp('phone', `/dial?number=${encodeURIComponent(phone.split(/[;,/]/)[0].trim())}`);

function PlacePanel({
  place: bare,
  from,
  imperial,
  go,
  onClose,
  onNearby
}: {
  place: MapPlace;
  from: MapPoint | null;
  imperial: boolean;
  go: Go;
  onClose: () => void;
  onNearby: (label: string, tag: string, spot: MapPoint) => void;
}): React.JSX.Element {
  const more = useFacts(bare);
  const place = more === bare.more ? bare : { ...bare, more };
  const isSaved = maps.use((s) => s.saved.some((other) => samePlace(other, place)));
  const [region, setRegion] = useState('');
  const [drive, setDrive] = useState<Way>();
  const pin = place.name === 'Dropped pin';
  const here = !!from && metresBetween(from, place) < 60;
  useEffect(() => {
    if (!pin) remember(place);
    let gone = false;
    if (!place.address)
      mirror.reverseGeocode(place.lat, place.lon).then(
        (spot) =>
          !gone && spot && setRegion([spot.city, spot.region, spot.country].filter(Boolean).join(', ')),
        () => undefined
      );
    if (from && !here && metresBetween(from, place) < 1_500_000)
      void waysBetween(from, place, 'car').then((ways) => !gone && setDrive(ways?.[0]));
    return () => void (gone = true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the panel is made anew for every place
  }, []);
  const address = place.address || region;
  const coordinates = `${place.lat.toFixed(5)}, ${place.lon.toFixed(5)}`;
  const copy = (text: string): void =>
    void navigator.clipboard.writeText(text).then(
      () => toast('Copied'),
      () => toast('Copying is not allowed here')
    );
  const row = (icon: IconName, text: string, run: () => void, action?: string): React.JSX.Element => (
    <button
      key={text}
      type='button'
      onClick={run}
      className={cn('flex min-h-13 w-full items-center gap-5 px-5 py-2 text-left text-[15px]', TAP)}
    >
      <Icon name={icon} size={22} className='text-(--primary)' />
      <span className='min-w-0 flex-1 break-words'>{text}</span>
      {action && <span className='text-sm text-(--sub)'>{action}</span>}
    </button>
  );
  return (
    <div>
      <header className='flex items-start gap-2 px-5'>
        <div className='min-w-0 flex-1'>
          <h1 className='text-[22px] leading-7 break-words'>{place.name}</h1>
          <p className='pt-1 text-sm text-(--sub)'>
            {place.category || (pin ? (region ? `Near ${region}` : 'Somewhere on the map') : 'Place')}
            {drive && (
              <>
                {' · '}
                <Icon name='directions_car' size={16} className='inline align-[-3px]' />{' '}
                {tripText(drive.ms * trafficNow(clock.now()))}
              </>
            )}
          </p>
          <OpenLine place={place} />
        </div>
        <Round
          icon={isSaved ? 'bookmark_fill' : 'bookmark'}
          label={isSaved ? 'Remove from saved places' : 'Save'}
          flat
          onClick={() =>
            toast(
              toggleSaved(pin ? { ...place, address } : place)
                ? 'Saved to your places'
                : 'Removed from your places'
            )
          }
        />
        <Round icon='share' label='Share' flat onClick={() => sharePlace({ ...place, address })} />
        <Round icon='close' label='Close' flat onClick={onClose} />
      </header>
      <div className='flex gap-2 overflow-x-auto px-5 pt-4 pb-4 [scrollbar-width:none]'>
        <Pill icon='directions' label='Directions' filled onClick={() => go(goPath(place))} />
        <Pill icon='navigation' label='Start' onClick={() => startTrip(place)} />
        {more?.phone && <Pill icon='call' label='Call' onClick={() => callThem(more.phone!)} />}
        <Pill
          icon='restaurant'
          label='Food nearby'
          onClick={() => onNearby('Restaurants', '[amenity=restaurant]', place)}
        />
        <Pill
          icon='hotel'
          label='Hotels nearby'
          onClick={() => onNearby('Hotels', '[tourism=hotel]', place)}
        />
      </div>
      <PlacePicture key={more?.picture} place={place} />
      <div className='border-t border-(--hair) pt-1'>
        {address && row('location_on', address, () => copy(address), 'Copy')}
        <FactRows place={place} />
        {row('my_location', coordinates, () => copy(coordinates), 'Copy')}
        {from &&
          !here &&
          row(
            'straighten',
            `${lengthText(metresBetween(from, place), imperial)} away as the crow flies`,
            () => go(goPath(place))
          )}
        {row('partly_cloudy_day', 'Weather here', () =>
          openApp(
            'weather',
            `/city/${place.lat.toFixed(3)},${place.lon.toFixed(3)}?name=${encodeURIComponent(pin ? region.split(',')[0] || 'Dropped pin' : place.name)}`
          )
        )}
        {!pin &&
          place.icon !== 'home' &&
          row('search', 'Search the web', () =>
            openUrl(
              `https://www.google.com/search?q=${encodeURIComponent([place.name, address.split(',').slice(-3)[0]?.trim()].filter(Boolean).join(' '))}`
            )
          )}
      </div>
      {!pin && place.icon !== 'home' && !/City|area|Street/.test(place.category) && (
        <RateIt place={place} look={LOOK} />
      )}
    </div>
  );
}

/** The world outside does the travelling; Maps only shows the way. */
function startTrip(place: MapPlace): void {
  openApp(
    'outside',
    routeTo('/go', {
      lat: String(place.lat),
      lon: String(place.lon),
      name: place.name,
      ...(place.icon === 'home' && { kind: 'home' })
    })
  );
}

function TripCard({
  from,
  to,
  go,
  back,
  className
}: {
  from: MapPlace;
  to: MapPlace;
  go: Go;
  back?: () => void;
  className?: string;
}): React.JSX.Element {
  const swap = (): void => go(goPath(from, to), { replace: true });
  return (
    <div className={cn('z-20 flex items-center rounded-3xl bg-(--surface) py-1 pr-1 shadow-md', className)}>
      {back ? <IconBtn icon='arrow_back' label='Back' size={44} onClick={back} /> : <span className='w-4' />}
      <div className='grid min-w-0 flex-1 grid-cols-[28px_1fr] items-center text-[15px]'>
        <Icon name='my_location' size={18} className='text-[#1A73E8]' />
        <span className='flex h-10 items-center truncate border-b border-(--hair) text-[#1A73E8] dark:text-[#8AB4F8]'>
          {from.name}
        </span>
        <Icon name='location_on_fill' size={20} className='-ml-px text-[#EA4335]' />
        <span className='flex h-10 items-center'>
          <span className='truncate'>{to.name}</span>
        </span>
      </div>
      <IconBtn icon='swap_vert' label='Swap start and destination' onClick={swap} />
    </div>
  );
}

const STEP_ICON: Record<Step['icon'], [IconName, string?]> = {
  straight: ['arrow_upward'],
  start: ['trip_origin'],
  left: ['arrow_back'],
  right: ['arrow_forward'],
  round: ['sync'],
  turn: ['undo'],
  end: ['location_on']
};

const JAM: Record<Jam, { words: string; colour: string }> = {
  light: { words: 'light traffic as usual', colour: 'text-[#188038] dark:text-[#81C995]' },
  usual: { words: 'the usual traffic', colour: 'text-[#B06000] dark:text-[#FDD663]' },
  heavy: { words: 'heavier traffic than most of the day', colour: 'text-[#C5221F] dark:text-[#F28B82]' }
};

function Directions({
  from,
  to,
  travel,
  options,
  picked,
  times,
  imperial,
  onTravel,
  onPick,
  onClose,
  onRetry
}: {
  from: MapPlace;
  to: MapPlace;
  travel: Travel;
  options: Way[] | null | undefined;
  picked: number;
  times: Partial<Record<Travel, number>>;
  imperial: boolean;
  onTravel: (travel: Travel) => void;
  onPick: (index: number) => void;
  onClose: () => void;
  onRetry: () => void;
}): React.JSX.Element {
  const now = useNow(30_000);
  const [steps, setSteps] = useState(false);
  const names = { car: 'Drive', walk: 'Walk', bike: 'Bike' };
  const icons: Record<Travel, IconName> = {
    car: 'directions_car',
    walk: 'directions_walk',
    bike: 'directions_bike'
  };
  const way = options?.[picked];
  const slower = trafficNow(now);
  const jam = JAM[jamOf(slower)];
  const lasts = (ms: number, mode = travel): number => (mode === 'car' ? ms * slower : ms);
  return (
    <div>
      <header className='flex items-center gap-2 px-5 pb-2'>
        <h1 className='flex-1 text-[22px]'>{names[travel]}</h1>
        <Round icon='share' label='Share' flat onClick={() => sharePlace(to)} />
        <Round icon='close' label='Close directions' flat onClick={onClose} />
      </header>
      <p className='hidden truncate px-5 pb-1 text-sm text-(--sub) @min-[760px]:block'>
        {from.name} to {to.name}
      </p>
      <div role='tablist' className='flex border-b border-(--hair) px-3'>
        {(['car', 'walk', 'bike'] as const).map((mode) => (
          <button
            key={mode}
            type='button'
            role='tab'
            aria-selected={travel === mode}
            aria-label={names[mode]}
            onClick={() => onTravel(mode)}
            className={cn(
              'relative flex h-11 flex-1 items-center justify-center gap-2 text-sm font-medium',
              travel === mode ? 'text-(--primary)' : 'text-(--sub)'
            )}
          >
            <Icon name={icons[mode]} size={20} />{' '}
            {times[mode] !== undefined ? tripText(lasts(times[mode], mode)) : '–'}
            {travel === mode && (
              <span className='absolute inset-x-4 bottom-0 h-[3px] rounded-t bg-(--primary)' />
            )}
          </button>
        ))}
      </div>
      {options === undefined && (
        <div className='flex justify-center py-12'>
          <Spinner variant='android' size={36} />
        </div>
      )}
      {options === null && (
        <Empty icon='cloud_off' title='Directions are not reachable'>
          <Btn look='tonal' className='mt-3' onClick={onRetry}>
            Try again
          </Btn>
        </Empty>
      )}
      {options?.length === 0 && (
        <Empty
          icon='directions'
          title={
            travel === 'car'
              ? 'There is no way by road'
              : `Too far to ${travel === 'walk' ? 'walk' : 'cycle'}`
          }
        >
          {travel === 'car' ? 'You can fly there. Start the trip to see how.' : 'Try the car.'}
          {travel === 'car' && (
            <Btn look='filled' className='mt-3' onClick={() => startTrip(to)}>
              Start
            </Btn>
          )}
        </Empty>
      )}
      <ul className='divide-y divide-(--hair)'>
        {options?.map((option, i) => (
          <li key={i} className={cn(i === picked && 'bg-(--high)/60')}>
            <button
              type='button'
              aria-pressed={i === picked}
              onClick={() => onPick(i)}
              className='flex w-full items-center gap-3 px-5 py-3 text-left'
            >
              <span className='min-w-0 flex-1'>
                <span className='block text-lg font-medium'>
                  <span className={cn(i === picked && (travel === 'car' ? jam.colour : JAM.light.colour))}>
                    {tripText(lasts(option.ms))}
                  </span>{' '}
                  <span className='text-base font-normal text-(--sub)'>
                    ({lengthText(option.metres, imperial)})
                  </span>
                </span>
                <span className='block truncate text-sm text-(--sub)'>
                  {option.via && `via ${option.via} · `}Arrive {timeOfDay(now + lasts(option.ms))}
                </span>
                {travel === 'car' && i === 0 && (
                  <span className={cn('block text-sm', jam.colour)}>Fastest route now, {jam.words}</span>
                )}
              </span>
            </button>
            {i === picked && (
              <div className='flex gap-2 px-5 pb-4'>
                <Pill icon='navigation' label='Start' filled onClick={() => startTrip(to)} />
                <Pill
                  icon={steps ? 'expand_less' : 'list'}
                  label={steps ? 'Hide steps' : 'Steps'}
                  onClick={() => setSteps(!steps)}
                />
              </div>
            )}
          </li>
        ))}
      </ul>
      {steps && way && (
        <ol className='border-t-8 border-(--high) px-5 pt-2'>
          {way.steps.map((step, i) => (
            <li key={i} className='flex gap-5 border-b border-(--hair) py-3 last:border-0'>
              <Icon name={STEP_ICON[step.icon][0]} size={22} className='mt-0.5' />
              <span>
                <span className='block text-[15px]'>{step.text}</span>
                {step.metres > 0 && (
                  <span className='block text-sm text-(--sub)'>{lengthText(step.metres, imperial)}</span>
                )}
              </span>
            </li>
          ))}
        </ol>
      )}
      {!!options?.length && (
        <p className='px-5 pt-3 text-xs text-(--sub)'>
          Routes by OSRM on OpenStreetMap data. Traffic is what is usual at this hour, not live.
        </p>
      )}
    </div>
  );
}

function Saved({
  home,
  go,
  onClose
}: {
  home: MapPlace | null;
  go: Go;
  onClose: () => void;
}): React.JSX.Element {
  const { saved, recent } = maps.use((s) => ({ saved: s.saved, recent: s.recent }));
  const row = (place: MapPlace, icon: IconName): React.JSX.Element => (
    <li key={placePath(place)} className='flex items-center'>
      <button
        type='button'
        onClick={() => go(placePath(place))}
        className={cn('flex min-h-16 min-w-0 flex-1 items-center gap-4 px-5 text-left', TAP)}
      >
        <span className='grid size-10 shrink-0 place-items-center rounded-full bg-(--active) text-(--on-active)'>
          <Icon name={icon} size={20} />
        </span>
        <span className='min-w-0'>
          <span className='block truncate text-base'>{place.name}</span>
          <span className='block truncate text-sm text-(--sub)'>{place.address || place.category}</span>
        </span>
      </button>
      <IconBtn
        icon='directions'
        label={`Directions to ${place.name}`}
        className='mr-2 text-(--primary)'
        onClick={() => go(goPath(place))}
      />
    </li>
  );
  return (
    <div>
      <header className='flex items-center px-5 pb-2'>
        <h1 className='flex-1 text-[22px]'>Your places</h1>
        <Round icon='close' label='Close' flat onClick={onClose} />
      </header>
      <ul>
        {home && row(home, 'home_fill')}
        {saved.map((place) => row(place, 'bookmark_fill'))}
      </ul>
      {!saved.length && (
        <p className='px-5 pt-2 pb-4 text-sm text-(--sub)'>Save a place on its page to find it here.</p>
      )}
      {recent.length > 0 && (
        <>
          <div className='flex items-center justify-between border-t border-(--hair) pt-2 pr-2 pl-5'>
            <h2 className='text-base font-medium'>Recently viewed</h2>
            <Btn onClick={() => maps.set((s) => void (s.recent = []))}>Clear</Btn>
          </div>
          <ul>
            {recent
              .filter((place) => !saved.some((other) => samePlace(other, place)))
              .map((place) => row(place, 'schedule'))}
          </ul>
        </>
      )}
    </div>
  );
}
