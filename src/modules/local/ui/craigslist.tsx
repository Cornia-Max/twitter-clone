import { useCallback, useEffect, useState } from 'react';
import cn from 'clsx';
import {
  AlignJustify,
  Bell,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  EyeOff,
  Flag,
  Grid3x3,
  Image as Picture,
  List,
  LocateFixed,
  Map as MapIcon,
  Search,
  Share,
  Star
} from 'lucide-react';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { openApp, openUrl, share } from '@/os/api';
import { LivePage } from '@/ui/live-page';
import { MapView } from '@/ui/map';
import { SimMark } from '@/ui/sim-mark';
import { cash } from '../engine/money';
import { milesBetween } from '../engine/streets';
import { getPlayer } from '@/world/player';
import { mirror } from '@/mirror';
import { cityOf, listings, loadListings, ownerOf, pageKey, siteTitle } from '../engine/property';
import type { ReactNode } from 'react';
import type { PageMessage } from '@/contracts/mirror';
import type { SurfaceProps } from '@/contracts/module';
import type { Listing, Section } from '../engine/property';

const SECTIONS: Record<Section, string> = {
  off: 'office & commercial',
  apa: 'apartments / housing for rent'
};
/** The other parts of "housing" are the real pages. */
const HOUSING: [string, string][] = [
  ['apa', SECTIONS.apa],
  ['swp', 'housing swap'],
  ['off', SECTIONS.off],
  ['prk', 'parking & storage'],
  ['rea', 'real estate for sale'],
  ['roo', 'rooms & shares'],
  ['sub', 'sublets & temporary'],
  ['vac', 'vacation rentals']
];
/** The top of the site's own tree; all but housing are the real pages. */
const TREE: [string, string][] = [
  ['ccc', 'community'],
  ['eee', 'events'],
  ['sss', 'for sale'],
  ['ggg', 'gigs'],
  ['hhh', 'housing'],
  ['jjj', 'jobs'],
  ['rrr', 'resumes'],
  ['bbb', 'services']
];
const CITIES =
  'newyork sfbay losangeles chicago boston seattle miami austin denver atlanta washingtondc caribbean london toronto'.split(
    ' '
  );

const Peace = ({ size, colour = '#551a8b' }: { size: number; colour?: string }): React.JSX.Element => (
  <svg
    width={size}
    height={size}
    viewBox='0 0 20 20'
    fill='none'
    stroke={colour}
    strokeWidth='1.8'
    aria-hidden
  >
    <circle cx='10' cy='10' r='8.6' />
    <path d='M10 1.4v17.2M10 10l-6 6M10 10l6 6' />
  </svg>
);

const ago = (at: number): string => {
  const past = clock.now() - at;
  if (past < HOUR) return '<1hr ago';
  if (past < DAY) return `${Math.floor(past / HOUR)}h ago`;
  return new Date(at).toLocaleDateString('en-US', { month: 'numeric', day: 'numeric' });
};
const agoLong = (at: number): string => {
  const past = clock.now() - at;
  if (past < 2 * MINUTE) return 'just now';
  if (past < HOUR) return `${Math.floor(past / MINUTE)} minutes ago`;
  if (past < DAY) return `about ${Math.max(1, Math.round(past / HOUR))} hours ago`;
  const days = Math.round(past / DAY);
  return days === 1 ? '1 day ago' : `${days} days ago`;
};
const price = (one: Listing): string => cash(one.rent, one.currency).replace(/\.00$/, '');
const slug = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
const pathOf = (one: Listing): string => `/${one.section}/d/${slug(one.title) || 'listing'}/${one.id}.html`;

/** craigslist. The two places where something to rent is found belong to this world; everything else is the real site. */
export default function Craigslist(props: SurfaceProps): React.JSX.Element {
  const [route, query = ''] = props.path.split(/[?#]/);
  const section = /^\/search\/(?:[a-z]{3}\/)?(off|apa)\/?$/.exec(route)?.[1] as Section | undefined;
  const id = /\/(\d{10})(?:\.html)?$/.exec(route)?.[1];
  const known = listings.use((s) => ({ one: id ? s.items[id] : undefined })).one;
  const host = props.host === 'craigslist.org' || props.host === 'www.craigslist.org' ? '' : props.host;
  if (section && host)
    return (
      <Results {...props} section={section} key={`${host}${section}`} start={new URLSearchParams(query)} />
    );
  if (known) return <Posting {...props} one={known} />;
  return <RealSite {...props} />;
}

function RealSite({ host, path, navigate }: SurfaceProps): React.JSX.Element {
  const onMessage = useCallback(
    (message: PageMessage) => {
      if (message.type !== 'mirror:navigate') return;
      const url = new URL(message.url);
      if (url.host === host && !message.newTab) navigate(url.pathname + url.search + url.hash);
      else openUrl(url.href, { newTab: message.newTab });
    },
    [host, navigate]
  );
  return (
    <LivePage
      key={path}
      url={`https://${host}${path}`}
      theme='light'
      onMessage={onMessage}
      className='size-full'
    />
  );
}

function Page({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <div className='@container relative size-full overflow-y-auto bg-white font-[Helvetica,Arial,sans-serif] text-[16px] leading-[normal] text-[#222] [&_a]:cursor-pointer'>
      {children}
    </div>
  );
}

function Pick({
  value,
  options,
  onPick,
  label,
  className
}: {
  value: string;
  options: [string, string][];
  onPick: (value: string) => void;
  label: string;
  className?: string;
}): React.JSX.Element {
  return (
    <span className={cn('relative block h-[34px] rounded-[4px] border border-[#ccc] bg-white', className)}>
      <select
        aria-label={label}
        value={value}
        onChange={(event) => onPick(event.target.value)}
        className='size-full cursor-pointer appearance-none truncate bg-transparent pr-8 pl-4 outline-none @max-2xl:pr-6 @max-2xl:pl-2'
      >
        {options.map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
      <ChevronDown
        strokeWidth={3}
        className='pointer-events-none absolute top-1/2 right-1.5 size-[22px] -translate-y-1/2 @max-2xl:right-1 @max-2xl:size-4'
      />
    </span>
  );
}

type Look = 'list' | 'thumb' | 'grid' | 'gallery' | 'map';
const LOOKS: [Look, typeof List, string][] = [
  ['list', AlignJustify, 'titles only'],
  ['thumb', List, 'thumbnails'],
  ['grid', Grid3x3, 'grid'],
  ['gallery', Picture, 'gallery'],
  ['map', MapIcon, 'map']
];

const numeric = (text: string): number | undefined =>
  text.trim() && Number.isFinite(Number(text)) ? Number(text) : undefined;
const inside = (value: number, min: string, max: string): boolean =>
  value >= (numeric(min) ?? 0) && value <= (numeric(max) ?? Infinity);

function Results({
  host,
  section,
  navigate,
  start
}: SurfaceProps & { section: Section; start: URLSearchParams }): React.JSX.Element {
  const site = host.split('.')[0];
  const { items, loaded, saved } = listings.use((s) => s);
  const key = pageKey(site, section, clock.now());
  const [failed, setFailed] = useState(false);
  const [look, setLook] = useState<Look>('gallery');
  const [sort, setSort] = useState('date');
  const [typed, setTyped] = useState(start.get('query') ?? '');
  const [query, setQuery] = useState(typed);
  const [titles, setTitles] = useState(false);
  const [image, setImage] = useState(false);
  const [today, setToday] = useState(false);
  const [starred, setStarred] = useState(false);
  const [doubles, setDoubles] = useState(false);
  const [quarter, setQuarter] = useState('');
  const [near, setNear] = useState({ miles: '', zip: '' });
  const [origin, setOrigin] = useState<{ lat: number; lon: number }>();
  const [periods, setPeriods] = useState<string[]>([]);
  const [dates, setDates] = useState('');
  const [folded, setFolded] = useState(false);
  const [chip, setChip] = useState('');
  const [pricing, setPricing] = useState(false);
  const [cost, setCost] = useState({ min: '', max: '' });
  const [size, setSize] = useState({ min: '', max: '' });
  const [beds, setBeds] = useState('');
  const [hidden, setHidden] = useState<string[]>([]);
  useEffect(() => {
    void loadListings(host, section).then(() => setFailed(!listings.get().loaded[key]));
  }, [host, section, key]);

  const all = Object.values(items).filter(
    (one) => one.city === site && one.section === section && !one.goneAt
  );
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = all
    .filter(
      (one) =>
        !hidden.includes(one.id) &&
        words.every((word) =>
          `${one.title} ${titles ? '' : `${one.body} ${one.area} ${one.address} ${one.kind} ${one.beds === undefined ? '' : one.beds ? `${one.beds}br` : 'studio'} ${one.facts.join(' ')}`}`
            .toLowerCase()
            .includes(word)
        ) &&
        (!image || one.pictures.length > 0) &&
        (!today || clock.now() - one.postedAt < DAY) &&
        (!starred || saved.includes(one.id)) &&
        inside(one.rent, cost.min, cost.max) &&
        inside(one.squareFeet, size.min, size.max) &&
        (!beds || (one.beds ?? 0) >= Number(beds)) &&
        (!quarter || one.area === quarter) &&
        (!origin || milesBetween(origin, one.place) <= (numeric(near.miles) ?? 5)) &&
        (!periods.length || periods.includes('monthly')) &&
        dates !== 'later'
    )
    .sort((a, b) =>
      sort === 'date' ? b.postedAt - a.postedAt : sort === 'cheap' ? a.rent - b.rent : b.rent - a.rent
    );
  const star = (id: string): void =>
    listings.set(
      (s) => void (s.saved = s.saved.includes(id) ? s.saved.filter((one) => one !== id) : [...s.saved, id])
    );
  const reset = (): void => {
    setTitles(false);
    setImage(false);
    setToday(false);
    setStarred(false);
    setDoubles(false);
    setNear({ miles: '', zip: '' });
    setOrigin(undefined);
    setPeriods([]);
    setDates('');
    setQuarter('');
    setCost({ min: '', max: '' });
    setSize({ min: '', max: '' });
    setBeds('');
    setHidden([]);
    setTyped('');
    setQuery('');
  };
  const apply = (): void => {
    setQuery(typed);
    if (near.zip.trim())
      void mirror.searchPlace(`${near.zip} ${all[0]?.place.country ?? ''}`).then(([hit]) => setOrigin(hit));
  };
  const quarters = [...new Set(all.map(({ area }) => area))].sort();
  const symbol = all[0] ? price(all[0]).replace(/[\d,.\s]/g, '') : '$';
  const cities = [...new Set([site, ...CITIES])].map((name): [string, string] => [
    name,
    siteTitle(`${name}.craigslist.org`)
  ]);
  const box =
    'h-[23px] min-w-0 rounded-[3px] border border-[#ccc] px-1 text-[13.3px] outline-none focus:border-[#00e]';
  const range = (
    label: string,
    value: { min: string; max: string },
    set: (value: { min: string; max: string }) => void,
    sign: string
  ): React.JSX.Element => (
    <fieldset className='mt-[14px]'>
      <legend className='text-[11.7px] uppercase'>{label}</legend>
      <div className='flex items-center gap-[3px] text-[11px] whitespace-nowrap'>
        {sign}
        <input
          aria-label={`least ${label}`}
          inputMode='numeric'
          placeholder='min'
          value={value.min}
          onChange={(e) => set({ ...value, min: e.target.value })}
          className={cn(box, 'w-full')}
        />
        – {sign}
        <input
          aria-label={`most ${label}`}
          inputMode='numeric'
          placeholder='max'
          value={value.max}
          onChange={(e) => set({ ...value, max: e.target.value })}
          className={cn(box, 'w-full')}
        />
      </div>
    </fieldset>
  );
  const distance = (
    <fieldset className='mt-[17px]'>
      <legend className='text-[11.7px] uppercase'>miles from location</legend>
      <div className='flex items-center gap-1'>
        <input
          aria-label='miles'
          inputMode='numeric'
          placeholder='miles'
          value={near.miles}
          onChange={(e) => setNear({ ...near, miles: e.target.value })}
          className={cn(box, 'w-[78px]')}
        />
        <input
          aria-label='from zip'
          placeholder='from zip'
          value={near.zip}
          onChange={(e) => setNear({ ...near, zip: e.target.value })}
          className={cn(box, 'w-[78px]')}
        />
        <button
          type='button'
          aria-label='from where I live'
          aria-pressed={!!origin}
          onClick={() => setOrigin(origin ? undefined : getPlayer()?.home)}
          className={cn('ml-0.5 cursor-pointer', origin && 'text-[#00e]')}
        >
          <LocateFixed size={16} strokeWidth={2.4} />
        </button>
      </div>
      <button
        type='button'
        onClick={() => setLook('map')}
        className='mt-1 cursor-pointer text-[14.4px] text-[#00e] hover:underline'
      >
        use map...
      </button>
    </fieldset>
  );
  const bedrooms = (
    <label className='mt-[14px] block text-[11.7px] uppercase'>
      bedrooms
      <select
        value={beds}
        onChange={(event) => setBeds(event.target.value)}
        className={cn(box, 'block w-full bg-white normal-case')}
      >
        {['', '1', '2', '3'].map((n) => (
          <option key={n} value={n}>
            {n ? `${n}+` : 'any'}
          </option>
        ))}
      </select>
    </label>
  );
  const filters = (
    <>
      {(
        [
          ['search titles only', titles, setTitles],
          ['has image', image, setImage],
          ['posted today', today, setToday],
          ['show duplicates', doubles, setDoubles]
        ] as const
      ).map(([label, on, set]) => (
        <label key={label} className='flex h-[22px] cursor-pointer items-center gap-[3px] text-[14.4px]'>
          <input
            type='checkbox'
            checked={on}
            onChange={(event) => set(event.target.checked)}
            className='size-[13px]'
          />
          {label}
        </label>
      ))}
      {distance}
      {range('price', cost, setCost, symbol)}
      <Histogram rents={all.map(({ rent }) => rent)} symbol={symbol} />
      {section === 'apa' && bedrooms}
      {range('sq ft', size, setSize, '')}
      <details className='group mt-3 text-[14.4px]'>
        <summary className='flex cursor-pointer list-none items-center gap-2 text-[#00e]'>
          <span className='border-y-[4px] border-l-[5px] border-y-transparent border-l-[#00e] group-open:rotate-90' />
          rent period
        </summary>
        {['daily', 'weekly', 'monthly'].map((period) => (
          <label key={period} className='flex h-[22px] cursor-pointer items-center gap-[3px] pl-3'>
            <input
              type='checkbox'
              checked={periods.includes(period)}
              onChange={(event) =>
                setPeriods(
                  event.target.checked ? [...periods, period] : periods.filter((one) => one !== period)
                )
              }
              className='size-[13px]'
            />
            {period}
          </label>
        ))}
      </details>
      <select
        aria-label='move-in date'
        value={dates}
        onChange={(event) => setDates(event.target.value)}
        className='mt-3 block h-5 w-[124px] border border-[#767676] bg-white text-[13.3px]'
      >
        <option value=''>all dates</option>
        <option value='soon'>within 30 days</option>
        <option value='later'>beyond 30 days</option>
      </select>
      <div className='mt-4 flex gap-4'>
        {(
          [
            ['reset', reset],
            ['apply', apply]
          ] as const
        ).map(([label, act]) => (
          <button
            key={label}
            type='button'
            onClick={act}
            className='h-[34px] w-[84px] cursor-pointer rounded-[5px] border border-[#ccc] bg-white hover:bg-[#f2f2f2]'
          >
            {label}
          </button>
        ))}
      </div>
    </>
  );

  return (
    <Page>
      <header className='flex h-[45px] items-center gap-[10px] border-b border-[#ccc] bg-[#eee] px-[10px] @max-2xl:gap-0.5 @max-2xl:px-2'>
        <button
          type='button'
          onClick={() => navigate('/')}
          className='flex cursor-pointer items-center gap-1.5 text-[18px] text-[#551a8b] @max-2xl:mr-1.5'
          aria-label='craigslist'
        >
          <span className='@max-2xl:hidden'>
            <Peace size={20} />
          </span>
          <span className='hidden @max-2xl:block'>
            <Peace size={28} />
          </span>
          <span className='@max-2xl:hidden'>CL</span>
        </button>
        <Pick
          label='area'
          value={site}
          options={cities}
          onPick={(name) => openUrl(`https://${name}.craigslist.org/search/${section}`)}
          className='w-[175px] @max-2xl:w-auto @max-2xl:max-w-[110px] @max-2xl:border-[#ddd] @max-2xl:bg-[#e6e6fa] @max-2xl:text-[13px] @max-2xl:text-[#00e]'
        />
        <Pick
          label='part of the city'
          value={quarter}
          options={[
            ['', `all ${siteTitle(host)}`],
            ...quarters.map((name): [string, string] => [name, name.toLowerCase()])
          ]}
          onPick={setQuarter}
          className='w-[147px] @max-3xl:hidden'
        />
        <Pick
          label='section'
          value='hhh'
          options={TREE}
          onPick={(code) => navigate(`/search/${code}`)}
          className='w-[114px] @max-3xl:hidden'
        />
        <Pick
          label='category'
          value={section}
          options={HOUSING}
          onPick={(code) => navigate(`/search/${code}`)}
          className='w-[261px] @max-2xl:w-auto @max-2xl:min-w-0 @max-2xl:flex-1 @max-2xl:border-[#ddd] @max-2xl:bg-[#e6e6fa] @max-2xl:text-[13px] @max-2xl:text-[#00e]'
        />
        <span className='ml-auto flex gap-[10px] @max-2xl:pl-2'>
          {(saved.length > 0 || starred) && (
            <button
              type='button'
              aria-pressed={starred}
              onClick={() => setStarred(!starred)}
              className='w-[44px] cursor-pointer text-center text-[10px] text-black @max-2xl:hidden'
            >
              <Star
                size={20}
                className='mx-auto my-0.5'
                strokeWidth={1.4}
                fill={starred ? '#ffc600' : 'none'}
              />
              favorites
            </button>
          )}
          {(
            [
              ['✍️', 'post', 'https://post.craigslist.org/'],
              ['👤', 'acct', 'https://accounts.craigslist.org/login/home']
            ] as const
          ).map(([picture, label, url]) => (
            <button
              key={label}
              type='button'
              onClick={() => openUrl(url)}
              className='w-[34px] cursor-pointer text-center text-[10px] text-black'
            >
              <span className='block text-[20px] leading-[24px]'>{picture}</span>
              {label}
            </button>
          ))}
        </span>
      </header>
      <div className='flex'>
        {folded ? (
          <button
            type='button'
            aria-label='show filters'
            onClick={() => setFolded(false)}
            className='mt-4 hidden h-6 w-7 shrink-0 cursor-pointer place-items-center text-[#00e] @3xl:grid'
          >
            <ChevronRight size={20} strokeWidth={3} />
          </button>
        ) : (
          <aside className='relative hidden min-h-[840px] w-[200px] shrink-0 p-[8px] pb-12 @3xl:block'>
            <button
              type='button'
              aria-label='hide filters'
              onClick={() => setFolded(true)}
              className='absolute top-[15px] right-0.5 cursor-pointer text-[#00e]'
            >
              <ChevronLeft size={20} strokeWidth={3} />
            </button>
            <h1 className='mt-1 mb-2 pr-6 text-[20.8px] leading-[24px] text-[#00e]'>{SECTIONS[section]}</h1>
            {filters}
            <p className='absolute top-[793px] left-[14px] grid justify-items-start gap-[11px] text-[13.3px] text-[#00e]'>
              <button
                type='button'
                className='cursor-pointer hover:underline'
                onClick={() => openUrl('https://www.craigslist.org/about/FHA')}
              >
                fair housing
              </button>
              <button
                type='button'
                className='cursor-pointer hover:underline'
                onClick={() => openUrl('https://www.craigslist.org/about/help/safety/scams')}
              >
                avoiding scams
              </button>
            </p>
          </aside>
        )}
        <div className='min-w-0 flex-1'>
          <div className='px-2 pt-[10px] @max-3xl:bg-[#f7f7f7] @max-3xl:pb-3'>
            <form
              className='flex gap-[10px]'
              onSubmit={(event) => {
                event.preventDefault();
                setQuery(typed);
              }}
            >
              <span className='flex h-[34px] min-w-0 flex-1 items-center gap-1 rounded-[5px] border border-[#ccc] bg-white px-1.5'>
                <Search size={18} strokeWidth={3} className='shrink-0 text-[#aaa]' />
                <input
                  value={typed}
                  onChange={(event) => setTyped(event.target.value)}
                  placeholder={`search ${SECTIONS[section]}`}
                  aria-label='search'
                  className='min-w-0 flex-1 bg-transparent px-1 outline-none'
                />
              </span>
              <button
                type='submit'
                aria-label='search'
                className='grid h-[34px] w-[38px] cursor-pointer place-items-center rounded-[5px] border border-[#ccc] bg-white text-[#00e]'
              >
                <Search size={18} strokeWidth={4} />
              </button>
              <button
                type='button'
                aria-label='save search'
                onClick={() => openUrl('https://accounts.craigslist.org/login?rt=L')}
                className='grid h-[34px] w-[38px] cursor-pointer place-items-center rounded-[5px] border border-[#ccc] bg-white text-[#00e]'
              >
                <Bell size={18} fill='currentColor' />
              </button>
            </form>
            <div className='mt-[10px] flex gap-[10px] overflow-x-auto [scrollbar-width:none] @3xl:hidden'>
              {(
                [
                  ['all', '+'],
                  ['price', 'price'],
                  ...(section === 'apa' ? [['beds', 'beds']] : []),
                  ['size', 'sq ft'],
                  ['near', 'miles from']
                ] as [string, string][]
              ).map(([id, label]) => (
                <button
                  key={id}
                  type='button'
                  aria-label={id === 'all' ? 'all filters' : label}
                  aria-expanded={chip === id}
                  onClick={() => setChip(chip === id ? '' : id)}
                  className={cn(
                    'h-[34px] min-w-[38px] shrink-0 cursor-pointer rounded-[5px] border px-2',
                    chip === id ? 'border-2 border-[#0000c8] bg-[#b9cdec]' : 'border-[#ccc] bg-white'
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
            {chip && (
              <div className='mt-2 max-w-[240px] pb-1 @3xl:hidden'>
                {chip === 'price'
                  ? range('price', cost, setCost, symbol)
                  : chip === 'size'
                    ? range('sq ft', size, setSize, '')
                    : chip === 'beds'
                      ? bedrooms
                      : chip === 'near'
                        ? distance
                        : filters}
              </div>
            )}
            <div className='mt-[15px] flex flex-wrap items-center gap-x-[44px] gap-y-3 @max-3xl:mt-[10px] @max-3xl:justify-between'>
              <span className='flex'>
                {LOOKS.map(([id, Icon, label], i) => (
                  <button
                    key={id}
                    type='button'
                    aria-label={label}
                    aria-pressed={look === id}
                    onClick={() => setLook(id)}
                    className={cn(
                      'grid h-[34px] w-[38px] cursor-pointer place-items-center border text-[#00e]',
                      i === 0 && 'rounded-l-[5px]',
                      id === 'grid' && '@3xl:hidden',
                      i === LOOKS.length - 1 && 'rounded-r-[5px]',
                      look === id ? 'border-2 border-[#0000c8] bg-[#b9cdec]' : 'border-[#ccc] bg-white'
                    )}
                  >
                    <Icon size={18} strokeWidth={id === 'list' || id === 'thumb' ? 3 : 2} />
                  </button>
                ))}
              </span>
              <Pick
                label='sort'
                value={sort}
                onPick={setSort}
                options={[
                  ['date', 'newest'],
                  ['cheap', '$ → $$$'],
                  ['dear', '$$$ → $']
                ]}
                className='w-[128px]'
              />
              <span className='relative @max-3xl:hidden'>
                <button
                  type='button'
                  aria-expanded={pricing}
                  onClick={() => setPricing(!pricing)}
                  className='h-[34px] cursor-pointer rounded-[5px] border border-[#ccc] bg-white px-2'
                >
                  price
                </button>
                {pricing && (
                  <span className='absolute top-[38px] left-0 z-20 block w-[210px] rounded-[5px] border border-[#ccc] bg-white p-3 pt-0 shadow-lg'>
                    {range('price', cost, setCost, symbol)}
                  </span>
                )}
              </span>
              <span className='ml-auto @max-3xl:w-full @max-3xl:text-right'>
                {shown.length ? `1 - ${shown.length} of ${shown.length}` : '0 results'}
              </span>
            </div>
          </div>
          <div className='px-2 pt-[45px] pb-16 @max-3xl:pt-4'>
            {section === 'apa' && all.length > 0 && (
              <p className='mb-6 flex gap-2 overflow-x-auto text-[14.4px] font-bold whitespace-nowrap text-[#1a5fb4] [scrollbar-width:none] @3xl:hidden'>
                {['studio', '1BR', '2BR', '3BR', 'laundry', 'cats ok', 'dishwasher'].map((word, i) => (
                  <button
                    key={word}
                    type='button'
                    className={cn('cursor-pointer', i && 'border-l-2 border-[#222] pl-2')}
                    onClick={() => {
                      setTyped(word);
                      setQuery(word);
                    }}
                  >
                    {word.replace(/^(\d)BR/, '$1-BR')}
                  </button>
                ))}
              </p>
            )}
            {!all.length ? (
              <p className='py-16 text-center text-[#666]'>
                {failed
                  ? 'No postings could be loaded. Check the connection and open the page again.'
                  : loaded[key]
                    ? 'no results'
                    : 'loading'}
              </p>
            ) : look === 'map' ? (
              <MapView
                className='h-[520px] w-full border border-[#ccc]'
                center={all[0].place}
                theme='light'
                fit={shown.length ? shown.map(({ place }) => place) : null}
                padding={{ top: 50, right: 50, bottom: 50, left: 50 }}
                markers={shown.map((one) => ({
                  id: one.id,
                  lat: one.place.lat,
                  lon: one.place.lon,
                  look: 'pin' as const,
                  label: price(one),
                  onClick: () => navigate(pathOf(one))
                }))}
                label='postings'
              />
            ) : (
              <ul
                className={cn(
                  look === 'grid'
                    ? 'grid grid-cols-3 gap-1'
                    : look === 'gallery'
                      ? 'grid grid-cols-1 gap-x-4 gap-y-[28px] @xl:grid-cols-2 @5xl:grid-cols-3'
                      : 'divide-y divide-[#ddd]'
                )}
              >
                {shown.map((one) => (
                  <Result
                    key={one.id}
                    one={one}
                    look={look}
                    starred={saved.includes(one.id)}
                    onStar={() => star(one.id)}
                    onHide={() => setHidden([...hidden, one.id])}
                    onOpen={() => navigate(pathOf(one))}
                  />
                ))}
              </ul>
            )}
            <Fine />
          </div>
        </div>
      </div>
    </Page>
  );
}

/** How the asking prices of the page are spread, with their average. */
function Histogram({ rents, symbol }: { rents: number[]; symbol: string }): React.JSX.Element | null {
  if (rents.length < 3) return null;
  const sorted = [...rents].sort((a, b) => a - b);
  const typical = sorted[Math.floor(sorted.length * 0.8)];
  const unit = 10 ** Math.floor(Math.log10(typical / 5));
  const step = [1, 2, 5, 10].map((n) => n * unit).find((n) => n * 5 >= typical) ?? unit * 10;
  const bins = Array.from(
    { length: 11 },
    (_, i) => rents.filter((rent) => Math.min(10, Math.floor(rent / (step / 2))) === i).length
  );
  const most = Math.max(...bins);
  const average = rents.reduce((sum, rent) => sum + rent, 0) / rents.length;
  const short = (n: number): string =>
    `${symbol}${n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${+(n / 1000).toFixed(1)}k` : n}`;
  const mean = 6 + Math.min(10.5, average / (step / 2)) * 12.6;
  return (
    <svg viewBox='0 0 184 96' className='mt-2 block w-[184px] text-[10px]' role='img' aria-label='prices'>
      <text x='8' y='11' fontSize='11'>
        avg: {symbol}
        {Math.round(average).toLocaleString('en-US')}
      </text>
      <path d={`M${mean} 18V80`} stroke='#999' strokeDasharray='3 2' />
      {bins.map((count, i) => (
        <rect
          key={i}
          x={6 + i * 12.6}
          y={80 - (count / most) * 56}
          width='10.6'
          height={(count / most) * 56}
          fill='#1a66b2'
        />
      ))}
      <path d='M4 80.5H146M144 77l7 3.5-7 3.5z' stroke='#000' fill='#000' />
      <text x='153' y='84'>
        {short(sorted.at(-1) ?? 0)}
      </text>
      {[0, 1, 2, 3, 4].map((i) => (
        <text key={i} x={6 + i * 25.2 + (i ? 6 : 0)} y='95' textAnchor='middle'>
          {short(i * step)}
        </text>
      ))}
    </svg>
  );
}

const Fine = (): React.JSX.Element => (
  <p className='mt-12 flex flex-wrap items-center gap-2 text-[12.8px] leading-5 text-[#666]'>
    <SimMark provenance='fictional' verbose /> Postings, prices and advertisers on this page are invented.
    Streets are real, pictures come from Wikimedia Commons.
  </p>
);

function Result({
  one,
  look,
  starred,
  onStar,
  onHide,
  onOpen
}: {
  one: Listing;
  look: Look;
  starred: boolean;
  onStar: () => void;
  onHide: () => void;
  onOpen: () => void;
}): React.JSX.Element {
  const [at, setAt] = useState(0);
  const picture = one.pictures[at];
  const meta = (
    <div className='flex items-center text-[14px] leading-5 text-[#666]'>
      <button
        type='button'
        aria-label='favorite'
        aria-pressed={starred}
        onClick={onStar}
        className='mr-2 cursor-pointer'
      >
        <Star size={18} strokeWidth={1.4} fill={starred ? '#ffc600' : 'none'} />
      </button>
      <span className='min-w-0 flex-1 truncate'>
        {ago(one.postedAt)} • {one.beds !== undefined && one.beds > 0 && `${one.beds}br • `}
        {one.squareFeet}ft<sup className='text-[10px]'>2</sup> • {one.area}
      </span>
      <button type='button' aria-label='hide' onClick={onHide} className='cursor-pointer text-[#aaa]'>
        <EyeOff size={18} strokeWidth={1.6} />
      </button>
    </div>
  );
  if (look === 'grid')
    return (
      <li>
        <button
          type='button'
          onClick={onOpen}
          aria-label={one.title}
          className='relative grid aspect-square w-full cursor-pointer place-items-center bg-[#f4f4f4] text-[12px] text-[#888]'
        >
          {picture ? (
            <img src={picture.url} alt='' loading='lazy' className='size-full object-cover' />
          ) : (
            'no image'
          )}
          <span className='absolute top-0 left-0 rounded-br-[5px] bg-white px-[3px] text-[14px] text-[#090]'>
            {price(one)}
          </span>
        </button>
      </li>
    );
  if (look !== 'gallery')
    return (
      <li className='flex gap-3 py-2'>
        {look === 'thumb' && (
          <button
            type='button'
            onClick={onOpen}
            className='size-[72px] shrink-0 cursor-pointer bg-[#f4f4f4]'
            aria-label={one.title}
          >
            {picture && <img src={picture.url} alt='' loading='lazy' className='size-full object-cover' />}
          </button>
        )}
        <div className='min-w-0 flex-1'>
          <button
            type='button'
            onClick={onOpen}
            className='max-w-full cursor-pointer truncate text-left text-[#00e] hover:underline'
          >
            {one.title}
          </button>
          <div className='flex gap-3'>
            <span className='text-[#090]'>{price(one)}</span>
            <div className='min-w-0 flex-1'>{meta}</div>
          </div>
        </div>
      </li>
    );
  return (
    <li className='relative overflow-hidden rounded-[5px] border border-[#ccc] shadow-[0_0_7px_#ddd]'>
      <span className='absolute top-0 left-0 z-10 rounded-br-[5px] bg-white px-[3px] py-px text-[#090]'>
        {price(one)}
      </span>
      <button
        type='button'
        onClick={onOpen}
        aria-label={one.title}
        className='grid aspect-[4/3] w-full cursor-pointer place-items-center bg-white'
      >
        {picture ? (
          <img src={picture.url} alt='' loading='lazy' className='size-full object-cover' />
        ) : (
          <span className='text-[32px] font-bold text-[#888]'>no image</span>
        )}
      </button>
      <div className='flex h-[20px] items-center justify-center'>
        {one.pictures.map((_, i) => (
          <button
            key={i}
            type='button'
            aria-label={`picture ${i + 1}`}
            onClick={() => setAt(i)}
            className='grid h-[20px] w-[18px] cursor-pointer place-items-center'
          >
            <span className={cn('size-[5px] rounded-full', i === at ? 'bg-[#090]' : 'bg-[#ccc]')} />
          </button>
        ))}
      </div>
      <div className='px-[6px] pb-[5px]'>
        <button
          type='button'
          onClick={onOpen}
          className='mb-[9px] block w-full cursor-pointer truncate pt-1 text-left leading-[22px] text-[#00e] hover:underline'
        >
          {one.title}
        </button>
        {meta}
      </div>
    </li>
  );
}

const SERIF = "font-['Bitstream_Vera_Serif','Times_New_Roman',Times,serif]";

function Posting({ one, host, navigate }: SurfaceProps & { one: Listing }): React.JSX.Element {
  const [at, setAt] = useState(0);
  const [replying, setReplying] = useState(false);
  const starred = listings.use((s) => s.saved).includes(one.id);
  const picture = one.pictures[at];
  const [area, setArea] = useState(siteTitle(host));
  useEffect(() => {
    void cityOf(host).then((place) => place && setArea(siteTitle(host)));
  }, [host]);
  const url = `https://${host}${pathOf(one)}`;
  const act =
    'flex cursor-pointer flex-col items-center gap-0.5 text-[14px] text-[#333] @max-3xl:[&_span]:hidden';
  const link = 'cursor-pointer text-[#00e] hover:underline';
  return (
    <Page>
      <header className='flex h-[42px] items-center gap-1.5 border-b border-[#ccc] bg-[#eee] px-[5px] text-[15px]'>
        <button
          type='button'
          onClick={() => navigate('/')}
          className='h-[26px] w-[30px] cursor-pointer rounded-full border border-[#ccc] bg-white text-[16px] leading-4 text-[#00e]'
        >
          CL
        </button>
        <button type='button' className={link} onClick={() => navigate('/')}>
          {area}
        </button>
        <span className='flex gap-1.5 @max-xl:hidden'>
          &gt;
          <button type='button' className={link} onClick={() => navigate('/search/hhh')}>
            housing
          </button>
        </span>
        &gt;
        <button
          type='button'
          className={cn(link, 'truncate')}
          onClick={() => navigate(`/search/${one.section}`)}
        >
          {SECTIONS[one.section]}
        </button>
        <span className='ml-auto flex gap-2 text-[14.4px] @max-xl:hidden'>
          <button type='button' className={link} onClick={() => openUrl('https://post.craigslist.org/')}>
            post
          </button>
          <span className='border-l border-[#aaa] pl-2'>
            <button
              type='button'
              className={link}
              onClick={() => openUrl('https://accounts.craigslist.org/login/home')}
            >
              account
            </button>
          </span>
        </span>
      </header>
      <article className='mx-auto max-w-[978px] px-[9px] pt-[27px] pb-12'>
        <div className='relative flex items-start gap-[44px] @max-3xl:justify-between @max-3xl:gap-6 @max-3xl:pr-10'>
          <button
            type='button'
            aria-expanded={replying}
            onClick={() => {
              ownerOf(one);
              setReplying(!replying);
            }}
            disabled={!!one.goneAt}
            className='h-[32px] w-[62px] cursor-pointer rounded-[4px] border border-[#b481c9] bg-[#ece3ef] text-[#7b1fa2]'
          >
            reply
          </button>
          <button
            type='button'
            className={act}
            aria-pressed={starred}
            onClick={() =>
              listings.set(
                (s) => void (s.saved = starred ? s.saved.filter((id) => id !== one.id) : [...s.saved, one.id])
              )
            }
          >
            <Star size={18} strokeWidth={1.4} color='#999' fill={starred ? '#ffc600' : 'none'} />
            <span>favorite</span>
          </button>
          <button type='button' className={act} onClick={() => navigate(`/search/${one.section}`)}>
            <EyeOff size={18} strokeWidth={1.5} color='#aaa' />
            <span>hide</span>
          </button>
          <button
            type='button'
            className={act}
            onClick={() => openUrl('https://www.craigslist.org/about/help/safety/scams')}
          >
            <Flag size={18} strokeWidth={1.4} color='#aaa' />
            <span>flag</span>
          </button>
          <button type='button' className={act} onClick={() => void share({ url, text: one.title })}>
            <Share size={17} strokeWidth={1.6} color='#666' />
            <span>share</span>
          </button>
          <span className='ml-9 self-center text-[13.33px] @max-3xl:hidden'>
            Posted <span className='border-b border-dotted border-[#222]'>{agoLong(one.postedAt)}</span>
          </span>
          {replying && <Reply one={one} url={url} />}
        </div>
        <h1 className={cn(SERIF, 'mt-[11px] text-[22.4px] leading-[27px] font-bold')}>
          {price(one)} / {one.beds !== undefined && `${one.beds || 'studio'}${one.beds ? 'br - ' : ' - '}`}
          {one.squareFeet}ft<sup className='text-[15.68px] leading-none'>2</sup> - {one.title} ({one.area})
        </h1>
        <p className={cn(SERIF, 'text-[20px] leading-[25px]')}>
          {one.address}, {one.place.city}
        </p>
        {one.goneAt && <p className='mt-3 bg-[#ffffcc] p-3'>This posting has been deleted by its author.</p>}
        <div className='mt-3 grid gap-x-[53px] gap-y-5 @3xl:grid-cols-[600px_1fr]'>
          <div>
            {picture && (
              <div className='relative -mx-[9px] aspect-[4/3] bg-[#f4f4f4] @3xl:mx-0'>
                <img src={picture.url} alt={one.title} className='size-full object-cover' />
                {one.pictures.length > 1 &&
                  (['‹', '›'] as const).map((arrow, i) => (
                    <button
                      key={arrow}
                      type='button'
                      aria-label={i ? 'next picture' : 'previous picture'}
                      onClick={() => setAt((at + (i ? 1 : one.pictures.length - 1)) % one.pictures.length)}
                      className={cn(
                        'absolute top-1/2 -translate-y-1/2 cursor-pointer px-2 text-[56px] leading-none text-white [text-shadow:0_0_5px_#333]',
                        i ? 'right-0' : 'left-0'
                      )}
                    >
                      {arrow}
                    </button>
                  ))}
              </div>
            )}
            {one.pictures.length > 1 && (
              <div className='mt-0.5 flex'>
                {one.pictures.map((small, i) => (
                  <button
                    key={i}
                    type='button'
                    aria-label={`picture ${i + 1}`}
                    onClick={() => setAt(i)}
                    className={cn(
                      'size-[50px] cursor-pointer border-2',
                      i === at ? 'border-[#f90]' : 'border-white'
                    )}
                  >
                    <img src={small.url} alt='' className='size-full object-cover' />
                  </button>
                ))}
              </div>
            )}
            <div
              className={cn(SERIF, 'mt-[17px] text-[16px] leading-[18px] break-words whitespace-pre-wrap')}
            >
              {one.body ||
                `${one.facts.map((fact) => `• ${fact}`).join('\n')}\n\nViewing by appointment. Reply with a few words about yourself and when you could move in.`}
            </div>
            <ul className={cn(SERIF, 'mt-6 list-disc pl-10 text-[16px]')}>
              <li>do NOT contact me with unsolicited services or offers</li>
            </ul>
            <p className='mt-6 flex flex-wrap gap-x-4 text-[12px]'>
              <span>post id: {one.id}</span>
              <span>posted: {agoLong(one.postedAt)}</span>
              {picture?.credit && (
                <span>
                  picture:{' '}
                  {picture.page ? (
                    <button type='button' className={link} onClick={() => openUrl(picture.page!)}>
                      {picture.credit}
                    </button>
                  ) : (
                    picture.credit
                  )}
                </span>
              )}
            </p>
            <Fine />
          </div>
          <div>
            <MapView
              className='h-[300px] w-full'
              center={one.place}
              zoom={14}
              theme='light'
              markers={[{ id: one.id, lat: one.place.lat, lon: one.place.lon, look: 'pin' }]}
              label={one.address}
            />
            <p className='mt-1 text-right'>{one.address}</p>
            <p className='mt-1 text-right text-[13.33px]'>
              <button
                type='button'
                className={link}
                onClick={() =>
                  openUrl(
                    `https://www.google.com/maps/search/${encodeURIComponent(`${one.address}, ${one.place.city}`)}`
                  )
                }
              >
                google map
              </button>
            </p>
            <dl className='mt-4 grid gap-[14px] pl-[9px] font-bold'>
              <div>
                {one.beds !== undefined && `${one.beds || 'studio'}${one.beds ? `BR / ${one.baths}Ba` : ''} `}
                {one.squareFeet}ft<sup className='text-[11px]'>2</sup>
              </div>
              <div>
                rent period: <span className='font-normal text-[#00e]'>monthly</span>
              </div>
              {one.kind !== 'home' && (
                <div>
                  electrical service: <span className='font-normal'>{one.powerKw} kW</span>
                </div>
              )}
            </dl>
          </div>
        </div>
      </article>
    </Page>
  );
}

/** The choice craigslist gives: mail through its own relay, or a text. */
function Reply({ one, url }: { one: Listing; url: string }): React.JSX.Element {
  const owner = ownerOf(one);
  const subject = `${one.title} - ${price(one)}`;
  const row =
    'flex w-full cursor-pointer items-center justify-between gap-4 border-t border-[#ccc] px-4 py-3 text-left first:border-0 hover:bg-[#f2f2f2]';
  return (
    <div className='absolute top-[38px] left-0 z-20 w-[min(330px,90cqw)] rounded-[4px] border border-[#ccc] bg-white shadow-lg'>
      <button
        type='button'
        className={row}
        onClick={() =>
          openApp(
            'gmail',
            `/compose?to=${encodeURIComponent(owner.handles.email ?? '')}&subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(`\n\n${url}`)}`
          )
        }
      >
        <span className='font-bold'>email</span>
        <span className='truncate text-[13px] text-[#00e]'>{owner.handles.email}</span>
      </button>
      {owner.handles.phone && (
        <button
          type='button'
          className={row}
          onClick={() => openApp('messages', `/new?to=${encodeURIComponent(owner.handles.phone ?? '')}`)}
        >
          <span className='font-bold'>text</span>
          <span className='text-[#00e]'>{owner.handles.phone}</span>
        </button>
      )}
      <p className='border-t border-[#ccc] px-4 py-2 text-[13px]'>
        contact name: {owner.name.split(' ')[0]}. Invented person.
      </p>
    </div>
  );
}
