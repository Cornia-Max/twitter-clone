import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { os } from '@/os/api';
import { iconColour, iconPath, isIconName } from './map/icons';
import { thinOut } from './map/labels';
import { mapStyle } from './map/style';
import type { ReactNode } from 'react';
import type { GeoJSONSource, Map as LibreMap, Marker } from 'maplibre-gl';
import type { MapTheme } from './map/style';

export interface MapPoint {
  lat: number;
  lon: number;
}

export interface MapMarker extends MapPoint {
  id: string;
  /** `pin` the red one, `dot` where the player is, `place` a round icon, `stop` a small ring on a route. */
  look?: 'pin' | 'dot' | 'place' | 'stop';
  /** For `place`: 'coffee', 'work', 'court', 'plane'… (src/ui/map/icons.ts). */
  icon?: string;
  /** Shown beside the marker and read out. */
  label?: string;
  /** `dot`: the way they look, degrees clockwise from north. */
  heading?: number;
  onClick?: () => void;
}

export interface MapRoute {
  id: string;
  /** [lon, lat] */
  path: [number, number][];
  look?: 'drive' | 'walk' | 'air' | 'faded';
}

/** Something the player tapped on the map that has a name there. */
export interface MapFeature extends MapPoint {
  name: string;
  /** Class and subclass of the vector tiles: 'cafe', 'courthouse'. */
  className: string;
  subclass?: string;
}

export interface MapViewProps {
  center: MapPoint;
  zoom?: number;
  pitch?: number;
  bearing?: number;
  /** Default: the theme of the device. */
  theme?: MapTheme;
  markers?: MapMarker[];
  route?: MapRoute | MapRoute[] | null;
  /** Shows these points instead of `center`; changes of the list move the map. */
  fit?: MapPoint[] | null;
  /** Space covered by sheets and cards, in pixels. */
  padding?: { top?: number; right?: number; bottom?: number; left?: number };
  /** Fingers and wheel move the map. On by default. */
  interactive?: boolean;
  /** Changes of `center` glide instead of jumping. On by default. */
  animate?: boolean;
  onClick?: (at: MapPoint, feature: MapFeature | null) => void;
  /** The player moved the map with their own hands. */
  onDrag?: () => void;
  onReady?: (map: LibreMap) => void;
  /** Instead of the built-in notice when there is no WebGL or no network. */
  fallback?: (problem: 'webgl' | 'network') => ReactNode;
  onProblem?: (problem: 'webgl' | 'network') => void;
  label?: string;
  className?: string;
}

const ROUTE_COLOUR = { drive: '#1a0dcf', walk: '#1a73e8', air: '#1a73e8', faded: '#9aa8dd' };
const ROUTE_NIGHT = { drive: '#8ab4f8', walk: '#8ab4f8', air: '#8ab4f8', faded: '#53688c' };

const routesOf = (route: MapViewProps['route']): MapRoute[] =>
  !route ? [] : Array.isArray(route) ? route : [route];

const collection = (routes: MapRoute[], theme: MapTheme) => ({
  type: 'FeatureCollection' as const,
  features: routes
    .filter(({ path }) => path.length > 1)
    .map(({ path, look = 'drive' }) => ({
      type: 'Feature' as const,
      properties: {
        look,
        colour: (theme === 'dark' ? ROUTE_NIGHT : ROUTE_COLOUR)[look],
        order: look === 'faded' ? 0 : 1
      },
      geometry: { type: 'LineString' as const, coordinates: path }
    }))
});

let webGl: boolean | undefined;
/** Asked once: every try costs one of the few contexts a page may hold. */
export function hasWebGl(): boolean {
  if (typeof document === 'undefined') return true;
  return (webGl ??= findWebGl());
}
function findWebGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('webgl2');
    context?.getExtension('WEBGL_lose_context')?.loseContext();
    return !!context;
  } catch {
    return false;
  }
}

function paintMarker(root: HTMLElement, marker: MapMarker, theme: MapTheme): void {
  const { look = 'pin', icon = 'other', label, heading } = marker;
  const dark = theme === 'dark';
  root.style.cursor = marker.onClick ? 'pointer' : '';
  root.style.pointerEvents = marker.onClick ? 'auto' : 'none';
  root.setAttribute('role', marker.onClick ? 'button' : 'img');
  root.setAttribute('aria-label', label ?? (look === 'dot' ? 'You are here' : 'Marked place'));
  root.tabIndex = marker.onClick ? 0 : -1;
  const svg =
    look === 'dot'
      ? `<svg width="72" height="72" viewBox="-36 -36 72 72" style="display:block;overflow:visible">${
          heading === undefined
            ? ''
            : `<g transform="rotate(${heading})" data-heading><path d="M0 0-17-31A35 35 0 0 1 17-31z" fill="#4285f4" fill-opacity=".34"/></g>`
        }<circle r="11" fill="#fff" style="filter:drop-shadow(0 1px 2px rgba(0,0,0,.4))"/><circle r="8" fill="#1a73e8"/></svg>`
      : look === 'stop'
        ? `<svg width="18" height="18" viewBox="-9 -9 18 18" style="display:block"><circle r="6" fill="#fff" stroke="${dark ? '#aecbfa' : '#202124'}" stroke-width="3"/></svg>`
        : look === 'place'
          ? `<svg width="34" height="34" viewBox="-17 -17 34 34" style="display:block;filter:drop-shadow(0 1px 2px rgba(0,0,0,.35))"><circle r="16" fill="#fff"/><circle r="14" fill="${iconColour(isIconName(icon) ? icon : 'other')}"/><path transform="translate(-9 -9) scale(.75)" d="${iconPath(isIconName(icon) ? icon : 'other')}" fill="none" stroke="#fff" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/></svg>`
          : `<svg width="28" height="40" viewBox="0 0 28 40" style="display:block;filter:drop-shadow(0 2px 2px rgba(0,0,0,.3))"><path d="M14 39.5c-.9 0-1.4-.7-1.7-1.6C10 29.500 1 24 1 14a13 13 0 0 1 26 0c0 10-9 15.500-11.300 23.900-.3.9-.8 1.600-1.700 1.600z" fill="#ea4335" stroke="#b3140c" stroke-width=".8"/><circle cx="14" cy="14" r="4.700" fill="#7a0d08"/></svg>`;
  root.innerHTML = svg;
  if (label && look !== 'dot') {
    const text = document.createElement('span');
    text.textContent = label;
    text.setAttribute('aria-hidden', 'true');
    text.style.cssText = `position:absolute;left:100%;top:${look === 'pin' ? '6px' : '50%'};${look === 'pin' ? '' : 'transform:translateY(-50%);'}margin-left:4px;max-width:130px;width:max-content;font:500 12.500px/1.150 var(--font-google);color:${look === 'pin' ? (dark ? '#f6aea9' : '#b3140c') : dark ? '#e8eaed' : '#3c4043'};text-shadow:${['1px 0', '-1px 0', '0 1px', '0 -1px', '0 0 3px'].map((o) => `${o}${o.split(' ').length < 3 ? ' 0' : ''} ${dark ? '#1c2530' : '#fff'}`).join(',')}`;
    root.append(text);
  }
}

/**
 * A real map of anywhere: streets, buildings and places from OpenStreetMap, by way of OpenFreeMap. Fills its container,
 * which needs a size. The credit line must stay visible.
 */
export function MapView(props: MapViewProps): React.JSX.Element {
  const device = os.use((s) => s.theme);
  const {
    center,
    zoom = 15,
    pitch = 0,
    bearing = 0,
    theme = device,
    markers,
    route,
    fit,
    padding,
    className
  } = props;
  const holder = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  useLayoutEffect(() => void (latest.current = props));
  const [map, setMap] = useState<LibreMap | null>(null);
  const [styled, setStyled] = useState(0);
  const [problem, setProblem] = useState<'webgl' | 'network' | null>(() => (hasWebGl() ? null : 'webgl'));
  const [attempt, setAttempt] = useState(0);
  const themeNow = useRef(theme);
  /** A new style takes a moment, and until then nothing can be added to it. */
  const ready = useRef(false);
  useEffect(() => {
    if (problem) latest.current.onProblem?.(problem);
  }, [problem]);

  useEffect(() => {
    const element = holder.current;
    if (!element || !hasWebGl()) return;
    let gone = false;
    let made: LibreMap | undefined;
    let sizes: ResizeObserver | undefined;
    void import('./map/engine')
      .then(({ mapLibrary, supplyIcons }) => {
        if (gone) return;
        const start = latest.current;
        themeNow.current = start.theme ?? os.get().theme;
        made = new (mapLibrary().Map)({
          container: element,
          style: mapStyle(themeNow.current),
          center: [start.center.lon, start.center.lat],
          zoom: start.zoom ?? 15,
          pitch: start.pitch ?? 0,
          bearing: start.bearing ?? 0,
          maxPitch: 75,
          interactive: start.interactive ?? true,
          attributionControl: false,
          fadeDuration: 150,
          canvasContextAttributes: { antialias: true }
        });
        const instance = made;
        supplyIcons(instance);
        ready.current = false;
        instance.on('style.load', () => {
          ready.current = true;
          setStyled((n) => n + 1);
        });
        let got = false;
        let failures = 0;
        instance.on('error', (event) => {
          const { error, sourceId } = event as typeof event & { sourceId?: string };
          // A single missing tile is normal; without the tile index, or with no tile at all, there is no map.
          const source = instance.getSource('openmaptiles') as { tiles?: string[] } | undefined;
          if (got || sourceId !== 'openmaptiles' || (source?.tiles && ++failures < 4)) return;
          setProblem((known) => known ?? (/webgl/i.test(error?.message ?? '') ? 'webgl' : 'network'));
        });
        instance.on('sourcedata', ({ tile, sourceId }) => {
          if (!tile || sourceId !== 'openmaptiles') return;
          got = true;
          setProblem(null);
        });
        instance.on('dragstart', ({ originalEvent }) => originalEvent && latest.current.onDrag?.());
        instance.on('click', (event) => {
          const { onClick } = latest.current;
          if (!onClick) return;
          const { x, y } = event.point;
          const layers = ['poi-near', 'poi-mid', 'poi-far', 'airport'].filter((id) => instance.getLayer(id));
          const [hit] = instance.queryRenderedFeatures(
            [
              [x - 6, y - 6],
              [x + 6, y + 6]
            ],
            { layers }
          );
          const named = hit?.geometry.type === 'Point' ? hit : undefined;
          const [lon, lat] =
            named?.geometry.type === 'Point' ? named.geometry.coordinates : event.lngLat.toArray();
          onClick(
            { lat, lon },
            named
              ? {
                  lat,
                  lon,
                  name: String(named.properties.name_en ?? named.properties.name ?? ''),
                  className: named.layer.id === 'airport' ? 'airport' : String(named.properties.class ?? ''),
                  subclass: named.properties.subclass as string | undefined
                }
              : null
          );
        });
        sizes = new ResizeObserver(() => instance.resize());
        sizes.observe(element);
        setMap(instance);
        latest.current.onReady?.(instance);
      })
      .catch((error: unknown) => {
        console.warn('[map]', error);
        if (!gone) setProblem(/webgl/i.test(String(error)) ? 'webgl' : 'network');
      });
    return () => {
      gone = true;
      sizes?.disconnect();
      made?.remove();
      setMap(null);
    };
  }, [attempt]);

  useEffect(() => {
    if (!map || themeNow.current === theme) return;
    themeNow.current = theme;
    ready.current = false;
    map.setStyle(mapStyle(theme), { diff: false });
  }, [map, theme]);

  const fitKey = fit?.map(({ lat, lon }) => `${lat.toFixed(5)},${lon.toFixed(5)}`).join(' ');
  const room = JSON.stringify(padding ?? {});
  useEffect(() => {
    if (!map) return;
    const inset = { top: 0, right: 0, bottom: 0, left: 0, ...padding };
    const points = latest.current.fit;
    const smooth = latest.current.animate !== false;
    if (points && points.length > 1) {
      const lons = points.map(({ lon }) => lon);
      const lats = points.map(({ lat }) => lat);
      const { clientWidth, clientHeight } = map.getContainer();
      const edge = Math.min(48, clientWidth / 8, Math.max(8, (clientHeight - inset.top - inset.bottom) / 6));
      // The map adds the insets it already has from the last move.
      const known = { top: 0, right: 0, bottom: 0, left: 0, ...map.getPadding() };
      map.fitBounds([Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)], {
        padding: {
          top: inset.top + edge - (known.top ?? 0),
          right: inset.right + edge - (known.right ?? 0),
          bottom: inset.bottom + edge - (known.bottom ?? 0),
          left: inset.left + edge - (known.left ?? 0)
        },
        maxZoom: 17,
        pitch,
        bearing,
        duration: smooth ? 700 : 0
      });
      return;
    }
    const to = { center: [center.lon, center.lat] as [number, number], zoom, pitch, bearing, padding: inset };
    if (smooth) map.easeTo({ ...to, duration: 600 });
    else map.jumpTo(to);
    // `room` and `fitKey` stand for the objects they were made from.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, center.lat, center.lon, zoom, pitch, bearing, room, fitKey]);

  const routeKey = JSON.stringify(
    routesOf(route).map(({ id, look, path }) => [id, look, path.length, path[0], path.at(-1)])
  );
  useEffect(() => {
    if (!map || !styled || !ready.current) return;
    const data = collection(routesOf(latest.current.route), theme);
    const source = map.getSource<GeoJSONSource>('route');
    if (source) return void source.setData(data);
    map.addSource('route', { type: 'geojson', data });
    const below = map.getLayer('house-number') ? 'house-number' : undefined;
    const line = { 'line-join': 'round', 'line-cap': 'round', 'line-sort-key': ['get', 'order'] } as const;
    map.addLayer(
      {
        id: 'route-edge',
        type: 'line',
        source: 'route',
        filter: ['!', ['in', ['get', 'look'], ['literal', ['walk', 'air']]]],
        layout: line as never,
        paint: {
          'line-color': theme === 'dark' ? '#174ea6' : '#0b0673',
          'line-width': 8.5,
          'line-opacity': 0.55
        }
      },
      below
    );
    map.addLayer(
      {
        id: 'route-line',
        type: 'line',
        source: 'route',
        filter: ['!', ['in', ['get', 'look'], ['literal', ['walk', 'air']]]],
        layout: line as never,
        paint: { 'line-color': ['get', 'colour'], 'line-width': 6 }
      },
      below
    );
    map.addLayer(
      {
        id: 'route-dots',
        type: 'line',
        source: 'route',
        filter: ['in', ['get', 'look'], ['literal', ['walk', 'air']]],
        layout: line as never,
        paint: { 'line-color': ['get', 'colour'], 'line-width': 6.5, 'line-dasharray': [0, 1.7] }
      },
      below
    );
  }, [map, styled, routeKey, theme]);

  const shown = useRef(new Map<string, { marker: Marker; key: string }>());
  useEffect(() => {
    if (!map) return;
    let gone = false;
    const known = shown.current;
    const tidy = (): void => thinOut([...known.values()].map(({ marker }) => marker));
    map.on('moveend', tidy);
    void import('./map/engine').then(({ mapLibrary }) => {
      if (gone) return;
      const wanted = new Set(markers?.map(({ id }) => id));
      for (const [id, { marker }] of known)
        if (!wanted.has(id)) {
          marker.remove();
          known.delete(id);
        }
      for (const spot of markers ?? []) {
        const key = [
          spot.look,
          spot.icon,
          spot.label,
          theme,
          spot.look === 'dot' && spot.heading === undefined,
          !!spot.onClick
        ].join('|');
        const old = known.get(spot.id);
        if (old && old.key === key) {
          old.marker.setLngLat([spot.lon, spot.lat]);
          if (spot.heading !== undefined)
            old.marker
              .getElement()
              .querySelector('[data-heading]')
              ?.setAttribute('transform', `rotate(${spot.heading})`);
          continue;
        }
        old?.marker.remove();
        const element = document.createElement('div');
        paintMarker(element, spot, theme);
        const press = (event: Event): void => {
          event.stopPropagation();
          latest.current.markers?.find(({ id }) => id === spot.id)?.onClick?.();
        };
        if (spot.onClick) {
          element.addEventListener('click', press);
          element.addEventListener(
            'keydown',
            (event) => (event.key === 'Enter' || event.key === ' ') && press(event)
          );
        }
        const marker = new (mapLibrary().Marker)({
          element,
          anchor: (spot.look ?? 'pin') === 'pin' ? 'bottom' : 'center',
          rotationAlignment: spot.look === 'dot' ? 'map' : 'auto',
          pitchAlignment: spot.look === 'dot' ? 'map' : 'auto'
        })
          .setLngLat([spot.lon, spot.lat])
          .addTo(map);
        known.set(spot.id, { marker, key });
      }
      tidy();
    });
    return () => {
      gone = true;
      map.off('moveend', tidy);
    };
  }, [map, markers, theme]);
  useEffect(() => {
    const known = shown.current;
    return () => known.clear();
  }, [map]);

  return (
    <div
      className={cn(
        'relative overflow-hidden',
        theme === 'dark' ? 'bg-[#232e3b]' : 'bg-[#f8f7f7]',
        className
      )}
      role='region'
      aria-label={props.label ?? 'Map'}
    >
      <div ref={holder} className={cn('absolute! inset-0 size-full', problem && 'invisible')} />
      {problem ? (
        (props.fallback?.(problem) ?? (
          <div className='absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center font-google text-sm text-neutral-600 dark:text-neutral-300'>
            <p>
              {problem === 'webgl' ? 'This browser cannot draw the map.' : 'The map could not be loaded.'}
            </p>
            {problem === 'network' && (
              <button
                className='rounded-full bg-[#d2f7ff] px-4 py-2 font-medium text-[#00545f] dark:bg-[#004f59] dark:text-[#b5f1fd]'
                onClick={() => {
                  setProblem(null);
                  setAttempt((n) => n + 1);
                }}
              >
                Try again
              </button>
            )}
          </div>
        ))
      ) : (
        <p
          className={cn(
            'pointer-events-none absolute rounded-[3px] px-1 font-google text-[9px] leading-[13px]',
            theme === 'dark' ? 'bg-[#1b2530]/80 text-white/60' : 'bg-white/75 text-black/55'
          )}
          style={{ bottom: (padding?.bottom ?? 0) + 3, right: 6 }}
        >
          OpenFreeMap © OpenMapTiles Data from OpenStreetMap
        </p>
      )}
    </div>
  );
}
