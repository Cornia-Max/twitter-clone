import { useCallback, useEffect, useMemo, useState } from 'react';
import cn from 'clsx';
import { DAY, useNow } from '@/kernel/clock';
import { mirror } from '@/mirror';
import { openUrl, toast } from '@/os/api';
import { getPlayer } from '@/world/player';
import { useActor } from '@/world/actors';
import { SimMark } from '@/ui/sim-mark';
import { rulesAt } from '../../engine/country';
import { brokerOf, describe, firmOf, look, onMarket } from '../../engine/market';
import { offer, visit, write } from '../../engine/pursuit';
import { cash, listingById, property, pursuitOf, sqft } from '../../engine/state';
import type { Actor } from '@/contracts/actors';
import type { GeoPlace, Id } from '@/contracts/common';
import type { SurfaceProps } from '@/contracts/module';
import type { Listing, Portal, Pursuit } from '@/contracts/property';

const HOME: Record<Portal, string> = {
  loopnet: 'New York',
  crexi: 'New York',
  propertyads: 'Kingston, Jamaica',
  rightmove: 'London',
  immoscout: 'Berlin'
};
const COUNTRY: Partial<Record<Portal, string>> = {
  crexi: 'US',
  propertyads: 'JM',
  rightmove: 'GB',
  immoscout: 'DE'
};

export type Kind = Listing['kind'];
export interface Query {
  q: string;
  deal: '' | Listing['deal'];
  kind: '' | Kind;
  min: number;
  max: number;
  minSize: number;
  maxSize: number;
  minKw: number;
  text: string;
  sort: 'new' | 'low' | 'high' | 'large';
  map: boolean;
}
const EMPTY: Query = {
  q: '',
  deal: '',
  kind: '',
  min: 0,
  max: 0,
  minSize: 0,
  maxSize: 0,
  minKw: 0,
  text: '',
  sort: 'new',
  map: false
};

/** Town and kind of deal as the real sites carry them in their address: /search/warehouses/ashburn-va/for-lease/. */
function inPath(path: string): { q?: string; deal?: Query['deal'] } {
  const way = path.split(/[?#]/)[0];
  const town =
    /^\/search\/[\w-]+\/([a-z-]+)\/for-(?:sale|lease)/i.exec(way)?.[1].replace(/-(\w\w)$/, ', $1') ??
    /^\/Suche\/de\/[\w-]+\/([\w-]+)\/[\w-]+/.exec(way)?.[1].replace(/-kreis$/, '') ??
    /^\/commercial-property-[a-z-]+\/([\w-]+)\.html/.exec(way)?.[1].replace(/^find$/, '');
  const lease = /for-lease|mieten|to-let/.test(way);
  return {
    q: town?.replace(/-/g, ' '),
    deal: lease ? 'lease' : /for-sale|kaufen/.test(way) ? 'sale' : undefined
  };
}

export function readQuery(path: string): Query {
  const params = new URLSearchParams(path.split('?')[1]?.split('#')[0] ?? '');
  const number = (key: string): number => Math.max(0, Number(params.get(key)) || 0);
  const real = inPath(path);
  return {
    q: params.get('q') ?? real.q ?? '',
    deal: (params.get('deal') ?? (real.q && real.deal) ?? '') as Query['deal'],
    kind: (params.get('kind') ?? '') as Query['kind'],
    min: number('min'),
    max: number('max'),
    minSize: number('minSize'),
    maxSize: number('maxSize'),
    minKw: number('minKw'),
    text: params.get('text') ?? '',
    sort: (params.get('sort') ?? 'new') as Query['sort'],
    map: params.get('map') === '1'
  };
}
export function queryString(query: Query): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query))
    if (value && value !== EMPTY[key as keyof Query]) params.set(key, value === true ? '1' : String(value));
  const text = params.toString();
  return text ? `?${text}` : '';
}
export const filtersSet = (query: Query): number =>
  [query.kind, query.min, query.max, query.minSize, query.maxSize, query.minKw, query.text].filter(Boolean)
    .length;

function matches(one: Listing, query: Query): boolean {
  const size = one.floorM2 || one.lotM2;
  const words = query.text.toLowerCase().split(/\s+/).filter(Boolean);
  const text = `${one.title} ${one.body} ${one.address} ${one.zoning.code}`.toLowerCase();
  return (
    (!query.deal || one.deal === query.deal) &&
    (!query.kind || one.kind === query.kind) &&
    (!query.min || one.ask >= query.min) &&
    (!query.max || one.ask <= query.max) &&
    (!query.minSize || size >= query.minSize) &&
    (!query.maxSize || size <= query.maxSize) &&
    (!query.minKw || one.powerKw >= query.minKw) &&
    words.every((word) => text.includes(word))
  );
}
const ORDER: Record<Query['sort'], (a: Listing, b: Listing) => number> = {
  new: (a, b) => b.postedAt - a.postedAt,
  low: (a, b) => a.ask - b.ask,
  high: (a, b) => b.ask - a.ask,
  large: (a, b) => (b.floorM2 || b.lotM2) - (a.floorM2 || a.lotM2)
};

export interface Market {
  place?: GeoPlace;
  listings: Listing[];
  /** 'nowhere': no such town. 'offline': the map did not answer. */
  state: 'loading' | 'ready' | 'nowhere' | 'offline';
  query: Query;
  /** Changes the search. Everything is in the address, so back and reload work. */
  search: (change: Partial<Query>) => void;
  reload: () => void;
}
const found = new Map<string, GeoPlace>();

export function useMarket(
  portal: Portal,
  { path, navigate }: Pick<SurfaceProps, 'path' | 'navigate'>,
  base: string
): Market {
  const query = useMemo(() => readQuery(path), [path]);
  const home = getPlayer()?.home;
  const only = COUNTRY[portal];
  const near = home?.countryCode && rulesAt(home).portals.includes(portal) ? home : undefined;
  const wanted = query.q.trim() || (near ? '' : HOME[portal]);
  const key = `${portal}:${wanted}`;
  const [place, setPlace] = useState<GeoPlace | undefined>(() => (wanted ? found.get(key) : near));
  const [state, setState] = useState<Market['state']>('loading');
  const [turn, setTurn] = useState(0);
  // The offers change under the player's hands: new texts, cuts, gone ones.
  const all = property.use((s) => s.listings);

  useEffect(() => {
    let live = true;
    const go = async (): Promise<void> => {
      setState('loading');
      let target = wanted ? found.get(key) : near;
      if (!target) {
        const hits = await mirror
          .searchPlace(only === 'JM' && !/jamaica/i.test(wanted) ? `${wanted}, Jamaica` : wanted)
          .catch(() => null);
        if (!hits) return void (live && setState('offline'));
        target = hits.find(({ countryCode }) => !only || countryCode.toUpperCase() === only);
        if (!target) return void (live && setState('nowhere'));
        found.set(key, target);
      }
      if (!live) return;
      setPlace(target);
      const items = await look(target, portal).catch(() => null);
      if (live) setState(items ? 'ready' : 'offline');
    };
    void go();
    return () => void (live = false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the search word decides
  }, [key, turn]);

  const listings = useMemo(
    () =>
      place
        ? onMarket(place, portal)
            .filter((one) => all[one.id] && matches(one, query))
            .sort(ORDER[query.sort])
        : [],
    [place, portal, query, all]
  );
  const search = useCallback(
    (change: Partial<Query>) => navigate(`${base}${queryString({ ...query, ...change })}`),
    [navigate, base, query]
  );
  return { place, listings, state, query, search, reload: () => setTurn((n) => n + 1) };
}

export interface Offer {
  one: Listing;
  broker: Actor;
  firm: { name: string; domain: string };
  pursuit?: Pursuit;
}
/** One listing with the person behind it. */
export function useOffer(id: Id | undefined): Offer | undefined {
  const one = property.use((s) => (id ? s.listings[id] : undefined));
  const pursuit = property.use(() => (id ? pursuitOf(id) : undefined));
  const brokerId = one?.brokerId;
  useEffect(() => {
    if (one) {
      brokerOf(one);
      if (!one.body) void describe(one.place, one.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per listing
  }, [id]);
  useActor(brokerId);
  if (!one) return undefined;
  const broker = brokerOf(one);
  return { one, broker, firm: firmOf(broker), pursuit };
}

export const useSaved = (id: Id): [boolean, () => void] => {
  const saved = property.use((s) => s.saved.includes(id));
  return [
    saved,
    () => property.set((s) => void (s.saved = saved ? s.saved.filter((one) => one !== id) : [...s.saved, id]))
  ];
};

const short = (value: number): string =>
  value >= 1e9
    ? `${(value / 1e9).toFixed(1)}B`
    : value >= 1e6
      ? `${(value / 1e6).toFixed(value >= 1e7 ? 0 : 1)}M`
      : value >= 1000
        ? `${Math.round(value / 1000)}K`
        : String(Math.round(value));
/** '$12M', for tags on a map. */
export const tag = ({ ask, currency }: Listing): string =>
  `${cash(1, currency).replace(/[\d.,\s]/g, '')}${short(ask)}`;
export const priceOf = (one: Listing): string => cash(one.ask, one.currency);
/** Street and quarter, or only the quarter below a title that is the street. */
export const where = (one: Listing): string =>
  one.title === one.address ? one.area : `${one.address}, ${one.area}`;
export const sf = (one: Listing): string => `${sqft(one.floorM2 || one.lotM2).toLocaleString('en-US')} SF`;
export const acres = ({ lotM2 }: Listing): string => `${(lotM2 / 4046.86).toFixed(2)} AC`;
export function useAge(): (at: number) => string {
  const now = useNow(60_000);
  return (at) => {
    const days = Math.max(0, Math.floor((now - at) / DAY));
    return days === 0
      ? 'today'
      : days === 1
        ? '1 day ago'
        : days < 14
          ? `${days} days ago`
          : days < 60
            ? `${Math.round(days / 7)} weeks ago`
            : `${Math.round(days / 30)} months ago`;
  };
}

/* ---------------------------------------------------- what one can do -------------------------------------------- */

export const contact = (id: Id, text: string): string | null => {
  const sent = write(id, text);
  if (sent.ok) toast('Your message is in the broker\u2019s inbox. The answer comes to Gmail.');
  return sent.ok ? null : sent.message;
};
export const askToSee = (id: Id): string | null => {
  const done = visit(id);
  if (done.ok) toast('Viewing arranged. It is in Outside with time and place.');
  return done.ok ? null : done.message;
};
export const sendOffer = (
  id: Id,
  amount: number,
  months: number | undefined,
  note: string
): string | null => {
  const done = offer({ listingId: id, amount, months, note });
  if (done.ok) toast('Your letter of intent is on its way.');
  return done.ok ? null : done.message;
};
export { listingById };

/** Real roof, invented offer. Said once on every page where one could mistake it. */
export function Invented({ className }: { className?: string }): React.JSX.Element {
  return (
    <span className={className}>
      <SimMark provenance='simulated' className='mr-1.5' />
      Invented offer on a real building. Nobody there has said it is for sale or to let. Outlines:{' '}
      <button className='underline' onClick={() => openUrl('https://www.openstreetmap.org/copyright')}>
        OpenStreetMap
      </button>
    </span>
  );
}

export function Picture({
  one,
  index = 0,
  className,
  credit
}: {
  one: Listing;
  index?: number;
  className?: string;
  credit?: boolean;
}): React.JSX.Element {
  const [broken, setBroken] = useState<string>();
  const [loaded, setLoaded] = useState<string>();
  const image = one.pictures[index];
  if (!image || broken === image.url) return <Outline one={one} className={className} />;
  return (
    <span className={cn('relative block overflow-hidden', className)}>
      {loaded !== image.url && <Outline one={one} className='absolute inset-0 h-full w-full' />}
      <img
        src={image.url}
        alt={image.what === 'aerial' ? `${one.address} from above` : 'A comparable property'}
        loading='lazy'
        decoding='async'
        className={cn('relative h-full w-full object-cover', loaded !== image.url && 'opacity-0')}
        onLoad={() => setLoaded(image.url)}
        onError={() => setBroken(image.url)}
      />
      {!credit && loaded === image.url && image.what === 'similar' && (
        <span className='absolute bottom-1 left-1 rounded-[2px] bg-black/60 px-1.5 text-[10px] leading-4 text-white'>
          Comparable
        </span>
      )}
      {credit && loaded === image.url && (
        <span className='absolute inset-x-0 bottom-0 truncate bg-black/55 px-2 py-0.5 text-left text-[10px] leading-4 text-white'>
          {image.what === 'aerial' ? 'From above' : 'Comparable property'}
          {image.credit ? `, ${image.credit}` : ''}
        </span>
      )}
    </span>
  );
}

/** The building as the map knows it, where no photo is to be had. */
export function Outline({ one, className }: { one: Listing; className?: string }): React.JSX.Element {
  const reach = Math.max(20, ...one.outline.flat().map(Math.abs)) * 1.6;
  const bar = [10, 20, 50, 100].find((m) => m > reach * 0.35) ?? 100;
  return (
    <svg
      viewBox={`${-reach * 1.4} ${-reach} ${reach * 2.8} ${reach * 2}`}
      preserveAspectRatio='xMidYMid slice'
      className={`block bg-[#e9ecee] ${className ?? ''}`}
      role='img'
      aria-label={`Outline of ${one.address}`}
    >
      <defs>
        <pattern id='grid' width='10' height='10' patternUnits='userSpaceOnUse'>
          <path d='M10 0H0V10' fill='none' stroke='#d6dbde' strokeWidth='0.25' />
        </pattern>
      </defs>
      <rect x={-reach * 1.4} y={-reach} width={reach * 2.8} height={reach * 2} fill='url(#grid)' />
      <polygon
        points={one.outline.map(([x, y]) => `${x},${-y}`).join(' ')}
        fill={one.kind === 'land' ? '#d9e4cf' : '#b9c2c9'}
        stroke={one.kind === 'land' ? '#7d9a63' : '#6e7a83'}
        strokeWidth={reach / 90}
        strokeDasharray={one.kind === 'land' ? `${reach / 20} ${reach / 30}` : undefined}
      />
      <g
        transform={`translate(${-reach * 0.86} ${reach * 0.8})`}
        stroke='#55606a'
        strokeWidth={reach / 120}
        fill='#55606a'
      >
        <path
          d={`M0 0H${bar}M0 ${-reach / 40}V${reach / 40}M${bar} ${-reach / 40}V${reach / 40}`}
          fill='none'
        />
        <text x={bar / 2} y={-reach / 18} fontSize={reach / 11} textAnchor='middle' stroke='none'>
          {bar} m
        </text>
      </g>
    </svg>
  );
}
