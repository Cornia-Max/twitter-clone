import { useState } from 'react';
import cn from 'clsx';
import { Camera, Home, Mail, MapPin, Phone, Search } from 'lucide-react';
import { SimMark } from '@/ui/sim-mark';
import { openApp } from '@/os/api';
import { getPlayer, playerName } from '@/world/player';
import { NumberField, PlaceField } from './parts';
import { Nothing } from './loopnet';
import { PriceMap } from './price-map';
import {
  acres,
  askToSee,
  contact,
  Invented,
  Picture,
  priceOf,
  queryString,
  readQuery,
  sendOffer,
  sf,
  tag,
  useAge,
  useMarket,
  useOffer,
  useSaved
} from './shared';
import { factsOf } from '../../engine/market';
import type { SurfaceProps } from '@/contracts/module';
import type { Id } from '@/contracts/common';
import type { Listing } from '@/contracts/property';
import type { Kind, Market, Query } from './shared';

const GREEN = '#2ba24c';
const NAVY = '#1b2a5b';
const PER_PAGE = 24;
const KIND: Record<Kind, string> = {
  warehouse: 'Warehouse',
  industrial: 'Factory / Industrial',
  land: 'Commercial Land',
  converted: 'Equipment Building'
};
const label = (one: Listing): string => `${KIND[one.kind]} for ${one.deal === 'sale' ? 'Sale' : 'Rent'}`;
const priceTag = (one: Listing): string =>
  `JMD$${tag(one).replace(/^[^\d]+/, '')}${one.deal === 'lease' ? ' p.m.' : ''}`;
const mark = (element: HTMLButtonElement, _: Listing, chosen: boolean): void => {
  element.innerHTML = `<svg width="26" height="34" viewBox="0 0 26 34"><path d="M13 33S25 20 25 12.5A12 12 0 0 0 1 12.5C1 20 13 33 13 33Z" fill="${chosen ? NAVY : GREEN}" stroke="#fff" stroke-width="1.5"/><circle cx="13" cy="12.5" r="4.5" fill="#fff"/></svg>`;
};

export default function PropertyAds({ path, navigate }: SurfaceProps): React.JSX.Element {
  const id = /^\/(prop_\w+)/.exec(path)?.[1];
  const market = useMarket('propertyads', { path, navigate }, '/search.asp');
  const bar = 'px-2.5 py-1.5 text-[12px] text-white/90 hover:text-white';
  return (
    <div
      className='@container h-full overflow-y-auto bg-white text-[14px] text-[#444]'
      style={{ fontFamily: 'Arial, Helvetica, sans-serif' }}
    >
      <div className='bg-[#4a4a4a]'>
        <div className='mx-auto flex max-w-[1140px] px-2'>
          <button className={bar} onClick={() => navigate('/')}>
            Home
          </button>
          <button className={bar} onClick={() => navigate('/search.asp?deal=sale')}>
            For Sale
          </button>
          <button className={bar} onClick={() => navigate('/search.asp?deal=lease')}>
            For Rent
          </button>
          <button className={cn(bar, 'ml-auto')} onClick={() => openApp('gmail')}>
            Messages
          </button>
        </div>
      </div>
      <header className='mx-auto flex max-w-[1140px] flex-wrap items-center gap-3 px-4 py-4'>
        <button
          onClick={() => navigate('/')}
          className='flex items-center gap-2 text-[22px] font-bold @2xl:text-[27px]'
          style={{ color: NAVY }}
        >
          <Home size={32} color={GREEN} fill={GREEN} strokeWidth={1.4} />
          <span>
            Property<span style={{ color: GREEN }}>AdsJa</span>
            <span className='text-[14px] text-[#777]'>.com</span>
          </span>
        </button>
        <button
          onClick={() => navigate('/search.asp')}
          className='ml-auto flex items-center gap-2 rounded border-2 px-4 py-2 font-bold'
          style={{ borderColor: GREEN, color: GREEN }}
        >
          <Search size={16} /> Search
        </button>
      </header>
      {id ? (
        <Item id={id} market={market} navigate={navigate} />
      ) : path === '/' || path.startsWith('/?') ? (
        <Front market={market} navigate={navigate} />
      ) : (
        <Results market={market} path={path} navigate={navigate} />
      )}
      <footer className='mt-10 bg-[#3b3b3b] px-4 py-8 text-[13px] text-white/80'>
        <div className='mx-auto grid max-w-[1140px] gap-6 @2xl:grid-cols-3'>
          <div className='space-y-1.5'>
            <b className='text-white'>Quick links</b>
            {(Object.keys(KIND) as Kind[]).map((kind) => (
              <button
                key={kind}
                className='block hover:underline'
                onClick={() => navigate(`/search.asp?kind=${kind}`)}
              >
                {KIND[kind]}
              </button>
            ))}
          </div>
          <div className='space-y-1.5'>
            <b className='text-white'>Areas</b>
            {['Kingston', 'Spanish Town', 'Portmore', 'Montego Bay', 'Mandeville'].map((town) => (
              <button
                key={town}
                className='block hover:underline'
                onClick={() => navigate(`/search.asp?q=${encodeURIComponent(town)}`)}
              >
                {town}
              </button>
            ))}
          </div>
          <p>
            <b className='mb-1.5 block text-white'>Legal</b>
            <Invented />
          </p>
        </div>
      </footer>
    </div>
  );
}

function SearchForm({
  query,
  go
}: {
  query: Query;
  go: (change: Partial<Query>) => void;
}): React.JSX.Element {
  const [draft, setDraft] = useState(query);
  const field =
    'h-10 w-full min-w-0 rounded border border-[#ccc] bg-white px-2.5 outline-none focus:border-[#2ba24c]';
  return (
    <div className='grid gap-2 @lg:grid-cols-2 @3xl:grid-cols-[1.4fr_1fr_1.2fr_1fr_1fr_auto]'>
      <PlaceField
        value={draft.q}
        onSearch={(q) => go({ ...draft, q })}
        placeholder='Town or parish'
        className={field}
      >
        {(submit) => (
          <>
            <select
              aria-label='Sale or rent'
              className={field}
              value={draft.deal}
              onChange={(event) => setDraft({ ...draft, deal: event.target.value as Query['deal'] })}
            >
              <option value=''>Sale or Rent</option>
              <option value='sale'>For Sale</option>
              <option value='lease'>For Rent</option>
            </select>
            <select
              aria-label='Type'
              className={field}
              value={draft.kind}
              onChange={(event) => setDraft({ ...draft, kind: event.target.value as Query['kind'] })}
            >
              <option value=''>Any type</option>
              {(Object.keys(KIND) as Kind[]).map((kind) => (
                <option key={kind} value={kind}>
                  {KIND[kind]}
                </option>
              ))}
            </select>
            <NumberField
              label='Lowest price'
              value={draft.min}
              onCommit={(min) => setDraft((d) => ({ ...d, min }))}
              placeholder='Min JMD$'
              className={field}
            />
            <NumberField
              label='Highest price'
              value={draft.max}
              onCommit={(max) => setDraft((d) => ({ ...d, max }))}
              placeholder='Max JMD$'
              className={field}
            />
            <button
              type='button'
              onClick={submit}
              className='h-10 rounded px-6 font-bold text-white'
              style={{ background: GREEN }}
            >
              Search
            </button>
          </>
        )}
      </PlaceField>
    </div>
  );
}
function Front({
  market,
  navigate
}: {
  market: Market;
  navigate: SurfaceProps['navigate'];
}): React.JSX.Element {
  return (
    <div className='mx-auto max-w-[1140px] px-4'>
      <div className='rounded bg-[#eef6ef] p-4 @2xl:p-6'>
        <h1 className='mb-3 text-[21px] font-bold' style={{ color: NAVY }}>
          Commercial real estate in Jamaica
        </h1>
        <SearchForm
          query={market.query}
          go={(change) => navigate(`/search.asp${queryString({ ...market.query, ...change })}`)}
        />
      </div>
      <h2 className='mt-6 mb-3 text-[17px] font-bold'>Latest ads in {market.place?.city ?? 'Kingston'}</h2>
      <Grid market={market} listings={market.listings.slice(0, 8)} navigate={navigate} />
    </div>
  );
}
function Results({
  market,
  path,
  navigate
}: {
  market: Market;
  path: string;
  navigate: SurfaceProps['navigate'];
}): React.JSX.Element {
  const { listings, place, query, search } = market;
  const page = Math.max(1, Number(new URLSearchParams(path.split('?')[1]).get('page')) || 1);
  const pages = Math.max(1, Math.ceil(listings.length / PER_PAGE));
  const [chosen, setChosen] = useState<Id>();
  const step = (to: number): void => navigate(`/search.asp${queryString(readQuery(path)) || '?'}&page=${to}`);
  return (
    <div className='mx-auto max-w-[1140px] px-4'>
      <SearchForm key={path} query={query} go={search} />
      <div className='mt-5 mb-3 flex flex-wrap items-center justify-between gap-2'>
        <h1 className='text-[17px] font-bold'>
          Real estate for sale and rent in {place?.city ?? '\u2026'} Jamaica - {listings.length} found
        </h1>
        <button
          className='flex items-center gap-1.5 font-bold'
          style={{ color: GREEN }}
          onClick={() => search({ map: !query.map })}
        >
          <MapPin size={16} /> {query.map ? 'Show ads' : 'Show map'}
        </button>
      </div>
      {query.map && place ? (
        <>
          <PriceMap
            place={place}
            listings={listings}
            draw={mark}
            chosen={chosen}
            onChoose={setChosen}
            className='h-[420px] w-full border border-[#ddd]'
          />
          <div className='mt-3'>
            <Grid
              market={market}
              listings={listings.filter(({ id }) => id === chosen)}
              navigate={navigate}
              quiet
            />
          </div>
        </>
      ) : (
        <>
          <Grid
            market={market}
            listings={listings.slice((page - 1) * PER_PAGE, page * PER_PAGE)}
            navigate={navigate}
          />
          {pages > 1 && (
            <div className='mt-6 flex items-center justify-center gap-4'>
              <button
                disabled={page < 2}
                onClick={() => step(page - 1)}
                className='rounded px-5 py-2 font-bold text-white disabled:opacity-40'
                style={{ background: GREEN }}
              >
                Prev
              </button>
              {page} / {pages}
              <button
                disabled={page >= pages}
                onClick={() => step(page + 1)}
                className='rounded px-5 py-2 font-bold text-white disabled:opacity-40'
                style={{ background: GREEN }}
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
function Grid({
  market,
  listings,
  navigate,
  quiet
}: {
  market: Market;
  listings: Listing[];
  navigate: SurfaceProps['navigate'];
  quiet?: boolean;
}): React.JSX.Element | null {
  if (!listings.length) return quiet ? null : <Nothing market={market} />;
  return (
    <div className='grid grid-cols-1 gap-4 @sm:grid-cols-2 @3xl:grid-cols-3 @5xl:grid-cols-4'>
      {listings.map((one) => (
        <button
          key={one.id}
          onClick={() => navigate(`/${one.id}`)}
          className='flex flex-col items-stretch overflow-hidden rounded border border-[#ddd] text-left hover:border-[#2ba24c]'
        >
          <span className='relative block'>
            <Picture one={one} className='h-[195px] w-full' />
            {one.pictures.length > 0 && (
              <span className='absolute right-2 bottom-2 flex items-center gap-1 rounded bg-black/70 px-1.5 py-0.5 text-[12px] text-white'>
                <Camera size={13} /> {one.pictures.length}
              </span>
            )}
          </span>
          {one.history.length > 0 && (
            <span
              className='block py-1 text-center text-[12px] font-bold text-white'
              style={{ background: GREEN }}
            >
              RE-LISTED
            </span>
          )}
          <span className='block p-3'>
            <span className='block truncate text-[15px] font-bold' style={{ color: NAVY }}>
              {label(one)}
            </span>
            <span className='block truncate text-[12px] text-[#777]'>
              {one.address}, {one.area}
            </span>
            <span className='mt-1.5 flex items-baseline justify-between'>
              <b className='text-[17px]' style={{ color: GREEN }}>
                {priceTag(one)}
              </b>
              <span className='text-[12px] text-[#777]'>{sf(one)}</span>
            </span>
          </span>
        </button>
      ))}
    </div>
  );
}

function Item({
  id,
  market,
  navigate
}: {
  id: Id;
  market: Market;
  navigate: SurfaceProps['navigate'];
}): React.JSX.Element {
  const offer = useOffer(id);
  const [index, setIndex] = useState(0);
  const [saved, save] = useSaved(id);
  const age = useAge();
  if (!offer)
    return (
      <Nothing
        market={{ ...market, state: market.state === 'loading' ? 'loading' : 'ready', listings: [] }}
      />
    );
  const { one, broker, firm, pursuit } = offer;
  const heading = 'border-b-2 pb-1.5 mb-3 text-[15px] font-bold uppercase';
  const facts = [
    `Type: ${KIND[one.kind]}`,
    ...(one.floorM2
      ? [
          `Floor area: ${sf(one)}`,
          `Clear height: ${Math.round(one.clearM * 3.281)} ft`,
          `Loading docks: ${one.docks}, roller doors: ${one.gates}`,
          `Built: ${one.built}`
        ]
      : []),
    `Land: ${acres(one).replace('AC', 'acres')}`,
    `Electricity: ${one.powerKw.toLocaleString('en-US')} kVA supply`,
    `Zoning: ${one.zoning.code}`,
    `Posted: ${age(one.postedAt)}`
  ];
  return (
    <div className='bg-[#f1f1f1] py-4'>
      <div className='mx-auto max-w-[1140px] px-4'>
        <p className='mb-3 text-[12px] text-[#777]'>
          <button className='hover:underline' onClick={() => navigate('/')}>
            Home
          </button>{' '}
          &raquo;{' '}
          <button
            className='hover:underline'
            onClick={() => navigate(`/search.asp?q=${encodeURIComponent(one.place.city)}`)}
          >
            {one.place.city}
          </button>{' '}
          &raquo; {label(one)}
        </p>
        <div className='bg-white p-4 @2xl:p-6'>
          <div className='mb-4 flex flex-wrap items-start justify-between gap-2'>
            <h1 className='text-[19px] font-bold uppercase' style={{ color: NAVY }}>
              {label(one)}: {one.address}, {one.area}{' '}
              <SimMark provenance='simulated' className='normal-case' />
            </h1>
            <b className='text-[21px]' style={{ color: GREEN }}>
              {priceOf(one)}
              {one.deal === 'lease' && ' p.m.'}
            </b>
          </div>
          {one.goneAt && (
            <p className='mb-4 bg-[#4a4a4a] px-3 py-2 font-bold text-white'>
              {one.gone === 'player' ? 'UNDER CONTRACT TO YOU' : 'THIS AD HAS BEEN CLOSED'}
            </p>
          )}
          <div className='gap-6 @4xl:flex'>
            <div className='min-w-0 flex-1'>
              <Picture one={one} index={index} className='h-[260px] w-full @2xl:h-[430px]' credit />
              <div className='mt-2 flex gap-2 overflow-x-auto'>
                {one.pictures.map(({ url }, i) => (
                  <button
                    key={url}
                    aria-label={`Photo ${i + 1}`}
                    onClick={() => setIndex(i)}
                    className={cn(
                      'shrink-0 border-2',
                      i === index ? 'border-[#2ba24c]' : 'border-transparent'
                    )}
                  >
                    <Picture one={one} index={i} className='h-16 w-24' />
                  </button>
                ))}
              </div>
              <h2 className={cn(heading, 'mt-6')} style={{ borderColor: GREEN, color: NAVY }}>
                Property details
              </h2>
              <ul className='list-disc pl-5 leading-7 @2xl:columns-2'>
                {facts.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              <p className='mt-4 max-w-[75ch] rounded bg-[#f1f1f1] p-4 leading-6 whitespace-pre-line'>
                {one.body || `${factsOf(one)}.`}
              </p>
              <h2 className={cn(heading, 'mt-6')} style={{ borderColor: GREEN, color: NAVY }}>
                Location
              </h2>
              <PriceMap
                place={one.place}
                listings={[one]}
                draw={mark}
                onChoose={() => undefined}
                className='h-[240px] w-full'
              />
              <Invented className='mt-3 block text-[12px] leading-5 text-[#777]' />
            </div>
            <aside className='mt-6 shrink-0 @4xl:mt-0 @4xl:w-[330px]'>
              <h2 className={heading} style={{ borderColor: GREEN, color: NAVY }}>
                Contact details
              </h2>
              <p className='leading-6'>
                <b>{broker.name}</b>
                <br />
                {firm.name}
              </p>
              <button
                className='mt-1 flex items-center gap-2 font-bold'
                style={{ color: GREEN }}
                onClick={() =>
                  openApp('phone', `/dial?number=${encodeURIComponent(broker.handles.phone ?? '')}`)
                }
              >
                <Phone size={16} /> {broker.handles.phone}
              </button>
              <button className='mt-2 text-[13px] underline' aria-pressed={saved} onClick={save}>
                {saved ? 'Remove from my saved ads' : 'Save this ad'}
              </button>
              {pursuit && (
                <button
                  className='mt-3 block font-bold underline'
                  style={{ color: NAVY }}
                  onClick={() => openApp('datacenter', `/property/deal/${pursuit.id}`)}
                >
                  Follow this deal
                </button>
              )}
              {!one.goneAt && <Advertiser one={one} open={!pursuit || pursuit.stage === 'talking'} />}
            </aside>
          </div>
        </div>
      </div>
    </div>
  );
}
function Advertiser({ one, open }: { one: Listing; open: boolean }): React.JSX.Element {
  const player = getPlayer();
  const [text, setText] = useState('');
  const [see, setSee] = useState(false);
  const [amount, setAmount] = useState(0);
  const [months, setMonths] = useState(60);
  const [note, setNote] = useState<{ text: string; good: boolean }>();
  const lease = one.deal === 'lease';
  const field =
    'w-full rounded border border-[#ccc] bg-white px-2.5 py-2 outline-none focus:border-[#2ba24c]';
  const send = (): void => {
    const problem = amount
      ? sendOffer(one.id, amount, lease ? months : undefined, text)
      : (contact(one.id, text) ?? (see ? askToSee(one.id) : null));
    if (!problem) setText('');
    setNote(
      problem
        ? { text: problem, good: false }
        : { text: 'Your email was sent to the advertiser.', good: true }
    );
  };
  return (
    <>
      <h2
        className='mt-6 mb-3 border-b-2 pb-1.5 text-[15px] font-bold uppercase'
        style={{ borderColor: GREEN, color: NAVY }}
      >
        Email the advertiser
      </h2>
      <div className='space-y-2 text-[13px]'>
        <p className={cn(field, 'text-[#777]')}>{playerName()}</p>
        <p className={cn(field, 'truncate text-[#777]')}>{player?.phone}</p>
        <textarea
          aria-label='Message'
          rows={5}
          placeholder='Message'
          value={text}
          onChange={(event) => setText(event.target.value)}
          className={cn(field, 'resize-none')}
        />
        <label className='flex items-center gap-2'>
          <input type='checkbox' checked={see} onChange={(event) => setSee(event.target.checked)} /> I am
          seriously interested and want to see it
        </label>
        {open && (
          <div className='flex gap-2'>
            <NumberField
              label='Your offer'
              value={amount}
              onCommit={setAmount}
              placeholder={`Offer in JMD$${lease ? ' p.m.' : ''}`}
              className={field}
            />
            {lease && (
              <NumberField
                label='Months'
                value={months}
                onCommit={setMonths}
                placeholder='Months'
                className={cn(field, 'max-w-20')}
              />
            )}
          </div>
        )}
        {note && (
          <p role='alert' className={note.good ? 'text-[#1d7a36]' : 'text-[#b3261e]'}>
            {note.text}
          </p>
        )}
        <button
          onClick={send}
          className='flex w-full items-center justify-center gap-2 rounded py-2.5 text-[14px] font-bold text-white'
          style={{ background: GREEN }}
        >
          <Mail size={16} /> Send Email Now
        </button>
      </div>
    </>
  );
}
