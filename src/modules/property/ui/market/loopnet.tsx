import { useState } from 'react';
import cn from 'clsx';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Heart,
  List,
  Mail,
  Map as MapIcon,
  Menu,
  Phone,
  SlidersHorizontal,
  X
} from 'lucide-react';
import { mainText } from './texts';
import { Avatar } from '@/ui/avatar';
import { SimMark } from '@/ui/sim-mark';
import { Spinner } from '@/ui/spinner';
import { rulesAt } from '../../engine/country';
import { NumberField, PlaceField, Sheet } from './parts';
import { PriceMap } from './price-map';
import {
  acres,
  askToSee,
  contact,
  filtersSet,
  Invented,
  Picture,
  priceOf,
  sf,
  tag,
  useAge,
  useMarket,
  useOffer,
  useSaved
} from './shared';
import type { SurfaceProps } from '@/contracts/module';
import type { Id } from '@/contracts/common';
import type { Listing } from '@/contracts/property';
import type { Kind, Market, Offer } from './shared';

const RED = '#c8102e';
export const TYPES: Record<Kind, [string, string]> = {
  warehouse: ['Industrial', 'Warehouse'],
  industrial: ['Industrial', 'Manufacturing'],
  land: ['Land', 'Industrial'],
  converted: ['Specialty', 'Data Center']
};
const linkOf = (one: Listing): string =>
  `/Listing/${`${one.address} ${one.place.city}`.replace(/[^A-Za-z0-9]+/g, '-')}/${one.id}/`;

/** The mark: a ring of six red blades around an empty middle. */
function Logo({ onClick }: { onClick: () => void }): React.JSX.Element {
  return (
    <button onClick={onClick} className='flex shrink-0 items-center gap-1.5' aria-label='LoopNet home'>
      <svg viewBox='-12 -12 24 24' width='25' height='25' aria-hidden>
        {Array.from({ length: 6 }, (_, i) => (
          <path key={i} transform={`rotate(${i * 60})`} d='M-3.6-11.2 4.6-10.2 2-5.2-4.8-6.4Z' fill={RED} />
        ))}
      </svg>
      <span
        className='text-[21px] leading-none tracking-[-0.03em] text-[#1c1c1c]'
        style={{ fontFamily: 'Georgia, "Times New Roman", serif' }}
      >
        LoopNet<sup className='text-[7px]'>™</sup>
      </span>
    </button>
  );
}

const diamond = (element: HTMLButtonElement, _: Listing, chosen: boolean): void => {
  element.innerHTML = `<svg width="18" height="25" viewBox="0 0 18 25"><path d="M9 1 17 11 9 24 1 11Z" fill="${chosen ? '#0091c8' : RED}" stroke="#fff" stroke-width="1.4"/></svg>`;
};

export default function LoopNet({ path, navigate, back }: SurfaceProps): React.JSX.Element {
  const id = /^\/Listing\/[^/]+\/(prop_\w+)/.exec(path)?.[1];
  const [filters, setFilters] = useState(false);
  const [menu, setMenu] = useState(false);
  const market = useMarket('loopnet', { path, navigate }, '/search/commercial-real-estate/');
  const { query, search } = market;
  return (
    <div
      className='@container relative flex h-full flex-col bg-white text-[14px] text-[#333]'
      style={{ fontFamily: 'var(--font-google)' }}
    >
      <header className='relative z-10 flex h-14 shrink-0 items-center gap-3 border-b border-[#ddd] px-3 @3xl:gap-5 @3xl:px-5'>
        {id ? (
          <button aria-label='Back' onClick={back} className='grid size-8 place-items-center'>
            <ChevronLeft size={24} strokeWidth={1.6} />
          </button>
        ) : (
          <button aria-label='Menu' onClick={() => setMenu(!menu)} className='grid size-8 place-items-center'>
            <Menu size={22} strokeWidth={1.6} />
          </button>
        )}
        <Logo onClick={() => navigate('/')} />
        <div className='flex h-9 min-w-0 flex-1 items-center border border-[#c4c4c4] px-2.5 focus-within:border-[#888] @3xl:mx-auto @3xl:max-w-[430px]'>
          <PlaceField
            value={query.q}
            onSearch={(q) => search({ q })}
            placeholder='Enter location'
            className='w-full min-w-0 bg-transparent text-[14px] outline-none placeholder:text-[#999]'
          />
        </div>
        <button
          onClick={() => setFilters(true)}
          className='flex shrink-0 items-center gap-2 py-2 text-[#555] hover:text-black'
        >
          <SlidersHorizontal size={18} className='rotate-90' strokeWidth={1.8} />
          <span className='sr-only @2xl:not-sr-only'>
            Filter{filtersSet(query) ? ` (${filtersSet(query)})` : ''}
          </span>
        </button>
      </header>
      {menu && (
        <nav className='absolute top-14 left-0 z-20 w-60 border border-[#ddd] bg-white py-2 shadow-lg'>
          {(
            [
              ['All listings', { deal: '', kind: '' }],
              ['For Sale', { deal: 'sale', kind: '' }],
              ['For Lease', { deal: 'lease', kind: '' }],
              ['Land', { deal: '', kind: 'land' }],
              ['Data centers', { deal: '', kind: 'converted' }]
            ] as const
          ).map(([label, change]) => (
            <button
              key={label}
              className='block w-full px-4 py-2.5 text-left hover:bg-[#f4f4f4]'
              onClick={() => (setMenu(false), search(change))}
            >
              {label}
            </button>
          ))}
        </nav>
      )}
      {id ? (
        <Detail id={id} market={market} navigate={navigate} />
      ) : (
        <Results market={market} navigate={navigate} />
      )}
      {filters && <Filters market={market} onClose={() => setFilters(false)} />}
    </div>
  );
}

function Results({
  market,
  navigate
}: {
  market: Market;
  navigate: SurfaceProps['navigate'];
}): React.JSX.Element {
  const { listings, place, state, query, search, reload } = market;
  const [chosen, setChosen] = useState<Id>();
  const [writing, setWriting] = useState<Id>();
  const pick = (id: Id): void => {
    setChosen(id);
    document.getElementById(`loopnet-${id}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  const heading =
    query.deal === 'sale' ? 'For Sale' : query.deal === 'lease' ? 'For Lease' : 'For Sale & Lease';
  return (
    <>
      <div className='flex min-h-0 flex-1'>
        <div
          className={cn(
            'min-h-0 w-full flex-col overflow-y-auto @3xl:flex @3xl:w-[330px] @3xl:shrink-0 @3xl:border-r @3xl:border-[#ddd]',
            query.map ? 'hidden' : 'flex'
          )}
        >
          <h1 className='border-b border-[#eee] px-3 py-2.5 text-[13px] text-[#666] @3xl:hidden'>
            {heading}: {listings.length} {listings.length === 1 ? 'Listing' : 'Listings'} in{' '}
            {place?.city ?? '…'}
          </h1>
          {!listings.length && <Nothing market={market} />}
          {listings.map((one, i) => (
            <Card
              key={one.id}
              one={one}
              large={i < 2 || one.id === chosen}
              chosen={one.id === chosen}
              onOpen={() => navigate(linkOf(one))}
              onContact={() => setWriting(one.id)}
            />
          ))}
          {!!listings.length && <Invented className='px-3 py-4 text-[11px] leading-4 text-[#777]' />}
        </div>
        <div className={cn('relative min-w-0 flex-1 @3xl:block', !query.map && 'hidden')}>
          {place && (
            <PriceMap
              place={place}
              listings={listings}
              chosen={chosen}
              onChoose={pick}
              draw={diamond}
              className='h-full w-full'
            />
          )}
          <div className='absolute top-3 left-3 z-10 flex gap-5 bg-white px-3 py-2 text-[13px] shadow'>
            <span>
              {heading}: {listings.length} {listings.length === 1 ? 'Listing' : 'Listings'}
            </span>
            <button
              style={{ color: RED }}
              onClick={() =>
                search({ deal: '', kind: '', min: 0, max: 0, minSize: 0, maxSize: 0, minKw: 0, text: '' })
              }
            >
              Show All
            </button>
          </div>
          {state === 'loading' && (
            <span className='absolute top-3 right-3 z-10 bg-white p-2 shadow'>
              <Spinner size={18} />
            </span>
          )}
          {chosen && query.map && (
            <div className='absolute inset-x-2 bottom-2 z-10 bg-white shadow-lg @3xl:hidden'>
              {listings
                .filter(({ id }) => id === chosen)
                .map((one) => (
                  <Card
                    key={one.id}
                    one={one}
                    chosen
                    onOpen={() => navigate(linkOf(one))}
                    onContact={() => setWriting(one.id)}
                  />
                ))}
            </div>
          )}
        </div>
      </div>
      <div className='flex h-12 shrink-0 border-t border-[#ddd] @3xl:hidden'>
        <button className='flex flex-1 items-center justify-center gap-2 text-[#555]' onClick={reload}>
          Search Again
        </button>
        <button
          className='flex flex-1 items-center justify-center gap-2 border-l border-[#ddd] text-[#555]'
          onClick={() => search({ map: !query.map })}
        >
          {query.map ? <List size={18} /> : <MapIcon size={18} />}
          {query.map ? 'List View' : 'Map View'}
        </button>
      </div>
      {writing && <ContactBroker id={writing} onClose={() => setWriting(undefined)} />}
    </>
  );
}

export function Nothing({
  market: { state, listings, query, reload, search }
}: {
  market: Market;
}): React.JSX.Element {
  const text =
    state === 'loading'
      ? null
      : state === 'nowhere'
        ? `No town called \u201c${query.q}\u201d was found.`
        : state === 'offline' && !listings.length
          ? 'The map of this area did not load, so there is nothing to show.'
          : filtersSet(query) || query.deal
            ? 'No properties match your search.'
            : 'Nothing is offered here at the moment.';
  return (
    <div
      className='flex flex-col items-center gap-3 px-6 py-14 text-center text-[14px] text-[#666]'
      aria-live='polite'
    >
      {text ?? <Spinner size={26} />}
      {text && (state !== 'ready' || filtersSet(query) > 0 || !!query.deal) && (
        <button
          className='border border-current px-4 py-2 font-medium'
          onClick={
            state === 'ready'
              ? () =>
                  search({ deal: '', kind: '', min: 0, max: 0, minSize: 0, maxSize: 0, minKw: 0, text: '' })
              : reload
          }
        >
          {state === 'ready' ? 'Clear filters' : 'Try again'}
        </button>
      )}
    </div>
  );
}

function Fact({ value, label }: { value: string; label: string }): React.JSX.Element {
  return (
    <span className='min-w-0 flex-1 px-1 text-center text-[12px] leading-4 text-[#777]'>
      <span className='block truncate text-[#555]'>{value}</span>
      <span className='block truncate text-[11px]'>{label}</span>
    </span>
  );
}
function Card({
  one,
  large,
  chosen,
  onOpen,
  onContact
}: {
  one: Listing;
  large?: boolean;
  chosen?: boolean;
  onOpen: () => void;
  onContact: () => void;
}): React.JSX.Element {
  const [saved, save] = useSaved(one.id);
  const offer = useOffer(one.id);
  const [type, sub] = TYPES[one.kind];
  const price = `${tag(one)}${one.deal === 'lease' ? '/MO' : ''}`;
  if (!large)
    return (
      <article
        id={`loopnet-${one.id}`}
        className={cn(
          'relative flex gap-3 border-b border-[#ddd] p-3',
          chosen && 'ring-2 ring-[#0091c8] ring-inset'
        )}
      >
        <button onClick={onOpen} className='shrink-0' aria-label={`Open ${one.address}`}>
          <Picture one={one} className='h-[92px] w-[132px]' />
        </button>
        <Save saved={saved} onClick={save} className='absolute top-4 left-4 text-white' />
        <div className='min-w-0 text-[13px] leading-[18px]'>
          <button onClick={onOpen} className='text-left font-medium text-[#0077b3]'>
            {one.address}
            <br />
            {one.area}
          </button>
          <p className='mt-0.5 font-medium'>
            {priceOf(one)}
            {one.deal === 'lease' ? '/mo' : ''}
          </p>
          <p className='text-[#777]'>
            {sf(one)} {sub}
          </p>
          <button className='text-[#555] underline-offset-2 hover:underline' onClick={onContact}>
            Contact
          </button>
        </div>
      </article>
    );
  return (
    <article
      id={`loopnet-${one.id}`}
      className={cn(
        'relative border-b border-[#ddd]',
        chosen && 'outline-2 -outline-offset-2 outline-[#0091c8]'
      )}
    >
      <button
        onClick={onOpen}
        className='relative block h-[190px] w-full text-left'
        aria-label={`Open ${one.address}`}
      >
        <Picture one={one} className='h-full w-full' />
        <span className='absolute inset-0 bg-linear-to-t from-black/70 via-transparent to-black/40' />
        <span className='absolute top-2.5 right-3 text-[15px] font-medium text-white'>{price}</span>
        <span className='absolute bottom-2.5 left-3 text-[14px] leading-[18px] font-medium text-white'>
          {one.address}
          <br />
          {one.area}
        </span>
      </button>
      <Save saved={saved} onClick={save} className='absolute top-2.5 left-3 text-white' />
      <div className='flex border-b border-[#eee] py-2'>
        <Fact value={type} label={sub} />
        <Fact value={sf(one).replace(' SF', '')} label={one.floorM2 ? 'SF Bldg' : 'SF Lot'} />
        <Fact value={String(one.docks || '-')} label='Docks' />
        <Fact value={`${one.powerKw.toLocaleString('en-US')}`} label='kW Power' />
      </div>
      <div className='flex items-center gap-2 px-3 py-2 text-[13px] text-[#666]'>
        {offer && <Avatar name={offer.broker.name} src={offer.broker.avatarUrl} size={24} />}
        <span className='truncate'>{offer?.broker.name}</span>
        <button className='ml-auto flex items-center gap-1.5 text-[#333]' onClick={onContact}>
          <Mail size={16} strokeWidth={1.6} /> Contact
        </button>
      </div>
    </article>
  );
}
const Save = ({
  saved,
  onClick,
  className
}: {
  saved: boolean;
  onClick: () => void;
  className?: string;
}): React.JSX.Element => (
  <button
    aria-label={saved ? 'Remove from favorites' : 'Add to favorites'}
    aria-pressed={saved}
    onClick={onClick}
    className={cn('drop-shadow', className)}
  >
    <Heart size={21} strokeWidth={1.7} fill={saved ? RED : 'rgba(0,0,0,.18)'} />
  </button>
);

function Detail({
  id,
  market,
  navigate
}: {
  id: Id;
  market: Market;
  navigate: SurfaceProps['navigate'];
}): React.JSX.Element {
  const offer = useOffer(id);
  const [shown, setShown] = useState(0);
  const [writing, setWriting] = useState(false);
  const [saved, save] = useSaved(id);
  const age = useAge();
  if (!offer)
    return (
      <Nothing
        market={{ ...market, state: market.state === 'loading' ? 'loading' : 'ready', listings: [] }}
      />
    );
  const { one, broker, firm, pursuit } = offer;
  const list = market.listings;
  const index = list.findIndex((entry) => entry.id === id);
  const go = (step: number): void => {
    const next = list[index + step];
    if (next) {
      setShown(0);
      navigate(linkOf(next));
    }
  };
  const [type, sub] = TYPES[one.kind];
  const yearly = one.deal === 'lease' ? (one.ask * 12) / (one.floorM2 * 10.7639) : 0;
  const facts: [string, string][] = [
    [
      one.deal === 'sale' ? 'Price' : 'Rental Rate',
      one.deal === 'sale' ? priceOf(one) : `${priceOf(one)}/MO`
    ],
    ...(one.deal === 'sale'
      ? ([
          ['Est. Tax Rate', `${(rulesAt(one.place).propertyTax(one.place).share * 100).toFixed(2)}% a year`]
        ] as [string, string][])
      : ([['Rate per SF', `${yearly.toFixed(2)}/SF/YR`]] as [string, string][])),
    ...(one.floorM2 ? ([['Building Size', sf(one)]] as [string, string][]) : []),
    ['Lot Size', acres(one)],
    ['Property Type', type],
    ['Property Sub-type', sub],
    ...(one.floorM2
      ? ([
          ['Clear Height', `${Math.round(one.clearM * 3.281)}\u2032`],
          ['Loading Docks', String(one.docks || 'None')],
          ['Drive-in Doors', String(one.gates)],
          ['Stories', String(one.floors)],
          ['Year Built', String(one.built ?? '')],
          ['Sprinklers', one.sprinklers ? 'Yes' : 'No']
        ] as [string, string][])
      : []),
    ['Power', `${one.powerKw.toLocaleString('en-US')} kW`],
    ['Zoning', one.zoning.code]
  ];
  return (
    <div className='min-h-0 flex-1 overflow-y-auto'>
      <div className='mx-auto max-w-[1120px] px-3 py-3 @3xl:px-5'>
        {index >= 0 && (
          <div className='mb-2 flex items-center justify-end gap-3 text-[13px]' style={{ color: RED }}>
            <button
              className='flex items-center disabled:opacity-30'
              disabled={index < 1}
              onClick={() => go(-1)}
            >
              <ChevronLeft size={18} /> Previous
            </button>
            <span className='text-[#666]'>
              {index + 1} of {list.length}
            </span>
            <button
              className='flex items-center disabled:opacity-30'
              disabled={index >= list.length - 1}
              onClick={() => go(1)}
            >
              Next <ChevronRight size={18} />
            </button>
          </div>
        )}
        <div className='gap-5 @4xl:flex'>
          <div className='min-w-0 flex-1'>
            <div className='flex flex-wrap items-baseline justify-between gap-x-4'>
              <h1 className='text-[22px] leading-7 text-[#222]'>
                {one.address} <SimMark provenance='simulated' />
              </h1>
              <p className='text-[20px] text-[#222]'>
                {priceOf(one)}
                {one.deal === 'lease' && <span className='text-[14px]'>/MO</span>}
              </p>
            </div>
            <p className='mb-3 text-[14px] text-[#666]'>
              {one.area} · {sf(one)} · {sub} {one.deal === 'sale' ? 'For Sale' : 'For Lease'}
            </p>
            {one.goneAt && (
              <p className='mb-3 bg-[#333] px-3 py-2 text-white'>
                {one.gone === 'player'
                  ? 'This property is yours.'
                  : 'This property is no longer on the market.'}
              </p>
            )}
            <div className='flex h-[250px] gap-1 @2xl:h-[400px]'>
              <div className='relative min-w-0 flex-1'>
                <Picture one={one} index={shown} className='h-full w-full' credit />
                <Save saved={saved} onClick={save} className='absolute top-3 left-3 text-white' />
                <span className='absolute right-3 bottom-6 text-[13px] text-white drop-shadow'>
                  {one.pictures.length ? shown + 1 : 0}/{one.pictures.length}
                </span>
                {one.pictures.length > 1 && (
                  <>
                    <button
                      aria-label='Previous photo'
                      className='absolute top-1/2 left-1 -translate-y-1/2 text-white drop-shadow'
                      onClick={() => setShown((shown - 1 + one.pictures.length) % one.pictures.length)}
                    >
                      <ChevronLeft size={34} strokeWidth={1.4} />
                    </button>
                    <button
                      aria-label='Next photo'
                      className='absolute top-1/2 right-1 -translate-y-1/2 text-white drop-shadow'
                      onClick={() => setShown((shown + 1) % one.pictures.length)}
                    >
                      <ChevronRight size={34} strokeWidth={1.4} />
                    </button>
                  </>
                )}
              </div>
              <div className='hidden w-[130px] flex-col gap-1 overflow-y-auto @2xl:flex'>
                {one.pictures.map((picture, i) => (
                  <button
                    key={picture.url}
                    onClick={() => setShown(i)}
                    className={cn('h-[79px] shrink-0', i !== shown && 'opacity-60')}
                    aria-label={`Photo ${i + 1}`}
                  >
                    <Picture one={one} index={i} className='h-full w-full' />
                  </button>
                ))}
              </div>
            </div>
            <h2 className='mt-5 mb-2 text-[19px] text-[#222]'>{one.title}</h2>
            <dl className='grid gap-x-8 @xl:grid-cols-2'>
              {facts.map(([label, value]) => (
                <div key={label} className='flex border-b border-[#eee] py-2'>
                  <dt className='w-[46%] text-[#777]'>{label}</dt>
                  <dd className='font-medium text-[#444]'>{value}</dd>
                </div>
              ))}
            </dl>
            {one.highlights.length > 0 && (
              <>
                <h2 className='mt-6 mb-2 text-[17px] text-[#222]'>Highlights</h2>
                <ul className='list-disc space-y-1 pl-5 @xl:columns-2'>
                  {one.highlights.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </>
            )}
            <h2 className='mt-6 mb-2 text-[17px] text-[#222]'>Executive Summary</h2>
            <p className='max-w-[70ch] leading-6 whitespace-pre-line text-[#444]'>
              {one.body || mainText(one)}
            </p>
            <p className='mt-5 text-[12px] text-[#777]'>
              Listing ID: {one.id.replace('prop_', '').toUpperCase()} · Date on market: {age(one.postedAt)}
              {one.history.length > 0 && ` · Price reduced ${age(one.history.at(-1)?.at ?? 0)}`}
            </p>
            <Invented className='mt-2 block pb-6 text-[12px] leading-5 text-[#777]' />
          </div>
          <aside className='shrink-0 space-y-4 pb-8 @4xl:w-[290px]'>
            <div className='border border-[#ddd] p-4 text-center'>
              <p className='text-[12px] text-[#888]'>Presented by</p>
              <SimMark provenance='fictional' className='float-right -mt-4' />
              <p className='text-[17px] font-semibold text-[#222]'>{firm.name}</p>
              <p className='mt-3 text-[15px]'>Contact Listing Broker</p>
              <div className='mt-2 mb-3 flex items-center justify-center gap-3 text-left'>
                <Avatar name={broker.name} src={broker.avatarUrl} size={42} />
                <span>
                  {broker.name}
                  <br />
                  <span style={{ color: RED }}>{broker.handles.phone}</span>
                </span>
              </div>
              <button
                disabled={!!one.goneAt}
                onClick={() => setWriting(true)}
                className='flex w-full items-center justify-center gap-2 py-3 font-medium text-white disabled:opacity-40'
                style={{ background: RED }}
              >
                <Mail size={17} strokeWidth={1.7} /> Send Message
              </button>
              {pursuit && (
                <p className='mt-3 text-[13px] text-[#555]'>
                  {pursuit.agreed
                    ? `Agreed on ${priceOf({ ...one, ask: pursuit.agreed })}. `
                    : pursuit.offers.length
                      ? `Last offer ${priceOf({ ...one, ask: pursuit.offers.at(-1)?.amount ?? 0 })}. `
                      : 'You are in touch. '}
                </p>
              )}
            </div>
            <PriceMap
              place={one.place}
              listings={[one]}
              draw={diamond}
              onChoose={() => undefined}
              className='h-[230px] w-full border border-[#ddd]'
            />
          </aside>
        </div>
      </div>
      {writing && <ContactBroker id={id} onClose={() => setWriting(false)} />}
    </div>
  );
}

function ContactBroker({ id, onClose }: { id: Id; onClose: () => void }): React.JSX.Element | null {
  const offer = useOffer(id);
  const [text, setText] = useState('Please send me additional information about this property.');
  const [problem, setProblem] = useState<string | null>(null);
  if (!offer) return null;
  const { one, broker, firm }: Offer = offer;
  const done = (result: string | null): void => (result ? setProblem(result) : onClose());
  return (
    <Sheet onClose={onClose} className='w-full max-w-[420px] bg-white shadow-xl'>
      <div className='flex h-11 items-center border-b border-[#ddd] px-3'>
        <button aria-label='Close' onClick={onClose}>
          <X size={20} strokeWidth={1.5} />
        </button>
        <span className='flex-1 text-center font-medium'>Contact Broker</span>
        <button style={{ color: RED }} className='font-medium' onClick={() => done(contact(id, text))}>
          Send
        </button>
      </div>
      <div className='p-4'>
        <div className='flex gap-3'>
          <Avatar name={broker.name} src={broker.avatarUrl} size={76} square />
          <div className='text-[14px] leading-5'>
            <p className='text-[17px] text-[#222]'>{broker.name}</p>
            <p className='font-semibold'>{firm.name}</p>
            <p>{one.place.city}</p>
            <p className='flex items-center gap-1' style={{ color: RED }}>
              <Phone size={13} /> {broker.handles.phone}
            </p>
          </div>
        </div>
        <p className='mt-3 text-[13px] leading-[18px] text-[#555]'>
          <i>Commercial Real Estate Properties</i>
          <br />
          {one.address}
          <br />
          {one.area}
        </p>
        <textarea
          aria-label='Message'
          value={text}
          onChange={(event) => setText(event.target.value)}
          rows={6}
          className='mt-3 w-full resize-none border border-[#ccc] p-2.5 outline-none focus:border-[#888]'
        />
        {problem && (
          <p role='alert' className='mt-1 text-[13px]' style={{ color: RED }}>
            {problem}
          </p>
        )}
        <button
          onClick={() => done(contact(id, text))}
          className='mt-3 flex w-full items-center justify-center gap-2 py-3 font-medium text-white'
          style={{ background: RED }}
        >
          <Mail size={17} strokeWidth={1.7} /> Send Message
        </button>
        <button
          onClick={() => done(askToSee(id))}
          className='mt-2 w-full border py-2.5 font-medium'
          style={{ color: RED, borderColor: RED }}
        >
          Request a Tour
        </button>
      </div>
    </Sheet>
  );
}

function Filters({
  market: { query, search, listings },
  onClose
}: {
  market: Market;
  onClose: () => void;
}): React.JSX.Element {
  const field =
    'h-10 w-full min-w-0 border border-[#ccc] px-3 text-[14px] outline-none placeholder:text-[#999] focus:border-[#888]';
  const heading = 'mt-3 mb-1 text-[13px] font-semibold text-[#444]';
  return (
    <Sheet onClose={onClose} className='flex max-h-full w-full max-w-[400px] flex-col bg-white shadow-xl'>
      <div className='flex h-11 shrink-0 items-center border-b border-[#ddd] px-3'>
        <button aria-label='Close' onClick={onClose}>
          <ArrowLeft size={20} strokeWidth={1.5} />
        </button>
        <span className='flex-1 text-center font-medium'>Filter</span>
        <button style={{ color: RED }} onClick={onClose}>
          Done
        </button>
      </div>
      <div className='min-h-0 flex-1 overflow-y-auto px-4 pb-4'>
        <div className='mt-4 flex border border-[#ccc]' role='group' aria-label='Kind of offer'>
          {(['sale', 'lease'] as const).map((deal) => (
            <button
              key={deal}
              aria-pressed={query.deal === deal}
              onClick={() => search({ deal: query.deal === deal ? '' : deal })}
              className={cn('h-10 flex-1', query.deal === deal ? 'bg-[#555] text-white' : 'text-[#777]')}
            >
              {deal === 'sale' ? 'For Sale' : 'For Lease'}
            </button>
          ))}
        </div>
        <p className={heading}>Property Type</p>
        <select
          aria-label='Property Type'
          value={query.kind}
          onChange={(event) => search({ kind: event.target.value as Kind | '' })}
          className={field}
        >
          <option value=''>All</option>
          {(Object.keys(TYPES) as Kind[]).map((kind) => (
            <option key={kind} value={kind}>
              {TYPES[kind].join(' / ')}
            </option>
          ))}
        </select>
        <p className={heading}>Price</p>
        <div className='flex gap-2'>
          <NumberField
            label='Lowest price'
            value={query.min}
            onCommit={(min) => search({ min })}
            placeholder='Min'
            className={field}
          />
          <NumberField
            label='Highest price'
            value={query.max}
            onCommit={(max) => search({ max })}
            placeholder='Max'
            className={field}
          />
        </div>
        <p className={heading}>Building Size</p>
        <div className='flex gap-2'>
          <NumberField
            label='Smallest size'
            value={Math.round(query.minSize * 10.7639)}
            onCommit={(v) => search({ minSize: Math.round(v / 10.7639) })}
            placeholder='Min SF'
            className={field}
          />
          <NumberField
            label='Largest size'
            value={Math.round(query.maxSize * 10.7639)}
            onCommit={(v) => search({ maxSize: Math.round(v / 10.7639) })}
            placeholder='Max SF'
            className={field}
          />
        </div>
        <p className={heading}>Power</p>
        <NumberField
          label='Least power'
          value={query.minKw}
          onCommit={(minKw) => search({ minKw })}
          placeholder='Min kW'
          className={field}
        />
        <p className={heading}>Keywords</p>
        <PlaceField
          value={query.text}
          onSearch={(text) => search({ text })}
          placeholder='Keywords'
          className={field}
        />
        <p className={heading}>Sort By</p>
        <select
          aria-label='Sort By'
          value={query.sort}
          onChange={(event) => search({ sort: event.target.value as typeof query.sort })}
          className={field}
        >
          <option value='new'>Date Listed</option>
          <option value='low'>Price: Low to High</option>
          <option value='high'>Price: High to Low</option>
          <option value='large'>Building Size</option>
        </select>
      </div>
      <div className='flex shrink-0 gap-2 border-t border-[#ddd] p-3'>
        <button
          className='h-11 flex-1 border font-medium'
          style={{ color: RED, borderColor: RED }}
          onClick={() =>
            search({
              deal: '',
              kind: '',
              min: 0,
              max: 0,
              minSize: 0,
              maxSize: 0,
              minKw: 0,
              text: '',
              sort: 'new'
            })
          }
        >
          Clear Filters
        </button>
        <button className='h-11 flex-1 font-medium text-white' style={{ background: RED }} onClick={onClose}>
          View {listings.length} Results
        </button>
      </div>
    </Sheet>
  );
}
