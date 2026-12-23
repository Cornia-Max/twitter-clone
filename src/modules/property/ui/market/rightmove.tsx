import { useState } from 'react';
import cn from 'clsx';
import {
  ArrowDownWideNarrow,
  Building2,
  CalendarClock,
  Camera,
  Check,
  ChevronDown,
  ChevronLeft,
  FileText,
  Info,
  LayoutPanelLeft,
  List,
  Mail,
  MapPin,
  Maximize2,
  Phone,
  Search,
  SlidersHorizontal,
  X,
  Zap
} from 'lucide-react';
import { openApp } from '@/os/api';
import { Avatar } from '@/ui/avatar';
import { SimMark } from '@/ui/sim-mark';
import { tryService } from '@/kernel/services';
import { Nothing } from './loopnet';
import { NumberField, PlaceField, Sheet } from './parts';
import { PriceMap } from './price-map';
import {
  askToSee,
  contact,
  Invented,
  Picture,
  priceOf,
  sendOffer,
  useAge,
  useMarket,
  useOffer,
  useSaved
} from './shared';
import { sqft } from '../../engine/state';
import { mainText } from './texts';
import type { ReactNode } from 'react';
import type { Actor } from '@/contracts/actors';
import type { SurfaceProps } from '@/contracts/module';
import type { Id } from '@/contracts/common';
import type { Listing } from '@/contracts/property';
import type { Kind, Market } from './shared';

const NAVY = '#000032';
const TEAL = '#00deb6';
const DEEP = '#007a71';
const SECTOR: Record<Kind, string> = {
  warehouse: 'Warehouse',
  industrial: 'Light industrial',
  land: 'Industrial land',
  converted: 'Data centre'
};
const linkOf = (one: Listing): string =>
  `/properties/${one.id}#/?channel=${one.deal === 'lease' ? 'COM_LET' : 'COM_BUY'}`;
const size = (one: Listing): string => `${sqft(one.floorM2 || one.lotM2).toLocaleString('en-GB')} sq ft`;
const pin = (element: HTMLButtonElement, one: Listing, chosen: boolean): void => {
  element.innerHTML = `<svg width="${chosen ? 38 : 32}" viewBox="0 0 32 40"><path d="M16 39c-2 0-3-2-3-3s1-3 3-3 3 2 3 3-1 3-3 3z" fill="${NAVY}"/><circle cx="16" cy="16" r="15" fill="${chosen ? DEEP : NAVY}" stroke="#fff" stroke-width="1.5"/><path d="M10 23V9h12v14zM13 12h2m2 0h2m-6 4h2m2 0h2m-6 4h6" fill="none" stroke="#fff" stroke-width="1.6"/></svg>`;
  element.title = priceOf(one);
};

export default function Rightmove({ path, navigate, back }: SurfaceProps): React.JSX.Element {
  const id = /^\/properties\/(prop_\w+)/.exec(path)?.[1];
  const sale = path.startsWith('/commercial-property-for-sale');
  const market = useMarket(
    'rightmove',
    { path, navigate },
    sale ? '/commercial-property-for-sale/find.html' : '/commercial-property-to-let/find.html'
  );
  const real = (page: string): void => navigate(page);
  return (
    <div
      className='@container relative flex h-full flex-col bg-white text-[15px]'
      style={{ fontFamily: 'var(--font-google)', color: NAVY }}
    >
      <header className='flex h-[50px] shrink-0 items-center px-4 @4xl:px-16'>
        <button
          aria-label='Rightmove commercial home'
          onClick={() => navigate('/commercial-property-to-let/find.html')}
          className='relative pr-5 text-left text-[21px] leading-[18px] font-bold tracking-[-0.02em]'
        >
          rightmove
          <svg viewBox='0 0 20 20' width='17' className='absolute -top-0.5 right-0' aria-hidden>
            <path
              d='M2 8 10 2l8 6v10h-5l-3 0H2z'
              fill='none'
              stroke={TEAL}
              strokeWidth='2'
              strokeLinejoin='round'
            />
          </svg>
          <span className='block pl-6 text-[14px] leading-3 font-medium' style={{ color: TEAL }}>
            commercial
          </span>
        </button>
        <nav className='ml-auto flex items-center gap-6 text-[15px] font-medium'>
          <button
            className='hidden @3xl:block'
            onClick={() => real('/commercial-property-for-sale/find.html')}
          >
            Buy
          </button>
          <button className='hidden @3xl:block' onClick={() => real('/commercial-property-to-let/find.html')}>
            Rent
          </button>
          <button
            className='hidden @3xl:block'
            onClick={() => real('/commercial-property-for-sale/find.html?kind=land')}
          >
            Land
          </button>
          <button
            onClick={() => openApp('gmail')}
            className='rounded-lg border-2 px-3 py-1'
            style={{ borderColor: TEAL }}
          >
            Messages
          </button>
        </nav>
      </header>
      {id ? (
        <Detail id={id} market={market} back={back} />
      ) : (
        <Results
          market={{
            ...market,
            listings: market.listings.filter(({ deal }) => deal === (sale ? 'sale' : 'lease'))
          }}
          sale={sale}
          navigate={navigate}
        />
      )}
    </div>
  );
}

function Results({
  market,
  sale,
  navigate
}: {
  market: Market;
  sale: boolean;
  navigate: SurfaceProps['navigate'];
}): React.JSX.Element {
  const { query, search, listings, place } = market;
  const [open, setOpen] = useState<string>();
  const [chosen, setChosen] = useState<Id>();
  const [writing, setWriting] = useState<Id>();
  const drop = (name: string, node: ReactNode): React.JSX.Element => (
    <div className='relative hidden @4xl:block'>
      <button
        className='flex items-center gap-2 px-4 font-medium text-white'
        aria-expanded={open === name}
        onClick={() => setOpen(open === name ? undefined : name)}
      >
        {name} <ChevronDown size={18} />
      </button>
      {open === name && (
        <div
          className='absolute top-9 right-0 z-20 w-64 rounded-lg bg-white p-4 text-[14px] shadow-xl'
          style={{ color: NAVY }}
        >
          {node}
        </div>
      )}
    </div>
  );
  const input =
    'h-10 w-full min-w-0 rounded border border-[#9ea0b2] px-3 outline-none focus:border-[#007a71]';
  const sector = (
    <div className='space-y-1'>
      {(['', ...Object.keys(SECTOR)] as (Kind | '')[]).map((kind) => (
        <button
          key={kind}
          onClick={() => (setOpen(undefined), search({ kind }))}
          className='flex w-full items-center justify-between rounded px-2 py-2 text-left hover:bg-[#f1f1f5]'
        >
          {kind ? SECTOR[kind] : 'All sectors'} {query.kind === kind && <Check size={16} color={DEEP} />}
        </button>
      ))}
    </div>
  );
  const range = (low: 'min' | 'minSize', high: 'max' | 'maxSize', unit: number, what: string): ReactNode => (
    <div className='flex gap-2'>
      <NumberField
        label={`${what} from`}
        value={Math.round(query[low] * unit)}
        onCommit={(v) => search({ [low]: Math.round(v / unit) })}
        placeholder='No min'
        className={input}
      />
      <NumberField
        label={`${what} to`}
        value={Math.round(query[high] * unit)}
        onCommit={(v) => search({ [high]: Math.round(v / unit) })}
        placeholder='No max'
        className={input}
      />
    </div>
  );
  return (
    <div className='flex min-h-0 flex-1 flex-col'>
      <div
        className='relative z-10 flex shrink-0 items-center gap-2 px-3 py-[11px] @4xl:px-6'
        style={{ background: NAVY }}
      >
        <div className='flex h-12 min-w-0 flex-1 items-center gap-3 rounded-lg bg-white px-3.5 @4xl:max-w-[538px]'>
          <Search size={21} color='#53566e' />
          <PlaceField
            value={query.q || place?.city || ''}
            onSearch={(q) => search({ q })}
            placeholder='Town, postcode or street'
            className='min-w-0 flex-1 text-[16px] outline-none'
          />
          {query.q && (
            <button aria-label='Clear' onClick={() => search({ q: '' })}>
              <X size={20} />
            </button>
          )}
        </div>
        <button
          className='flex h-12 items-center gap-2 px-2 font-medium text-white @4xl:hidden'
          onClick={() => setOpen('Filters')}
        >
          <SlidersHorizontal size={20} /> Filters
        </button>
        <span className='ml-auto' />
        {drop('Sector', sector)}
        {drop('Price', range('min', 'max', 1, 'Price'))}
        {drop('Size', range('minSize', 'maxSize', 10.7639, 'Size'))}
        {drop(
          'Power',
          <NumberField
            label='Least power'
            value={query.minKw}
            onCommit={(minKw) => search({ minKw })}
            placeholder='At least kVA'
            className={input}
          />
        )}
      </div>
      <div className={cn('min-h-0 flex-1', query.map ? 'relative' : 'overflow-y-auto')}>
        {query.map && place ? (
          <>
            <PriceMap
              place={place}
              listings={listings}
              draw={pin}
              chosen={chosen}
              onChoose={setChosen}
              className='h-full w-full'
            />
            <button
              onClick={() => search({ map: false })}
              className='absolute top-3 right-3 z-10 flex h-11 items-center gap-2 rounded-lg bg-white px-4 font-semibold shadow-lg'
            >
              <List size={18} /> List View
            </button>
            {listings
              .filter(({ id }) => id === chosen)
              .map((one) => (
                <button
                  key={one.id}
                  onClick={() => navigate(linkOf(one))}
                  className='absolute inset-x-3 bottom-3 z-10 flex gap-3 overflow-hidden rounded-xl bg-white text-left shadow-xl @2xl:right-auto @2xl:w-[400px]'
                >
                  <Picture one={one} className='h-28 w-36 shrink-0' />
                  <span className='py-3 pr-3'>
                    <b className='block text-[17px]'>
                      {priceOf(one)}{' '}
                      {one.deal === 'lease' && <span className='text-[13px] font-normal'>pcm</span>}
                    </b>
                    <span className='block text-[14px]'>{size(one)}</span>
                    <span className='block text-[13px] text-[#6d6f85]'>{one.address}</span>
                  </span>
                </button>
              ))}
          </>
        ) : (
          <div className='mx-auto flex max-w-[1240px] gap-6 px-3 py-5 @4xl:px-6'>
            <div className='min-w-0 flex-1'>
              <div className='mb-4 flex justify-between gap-3 text-[13px] text-[#6d6f85]'>
                <h1 className='font-semibold'>
                  Commercial properties {sale ? 'for sale' : 'to let'} in {place?.city ?? 'your area'}
                </h1>
                <span className='hidden items-center gap-1 @2xl:flex'>
                  <Info size={16} /> Invented offers on real buildings
                </span>
              </div>
              <div className='mb-4 flex h-16 items-center justify-between rounded-2xl bg-[#ededed] px-5'>
                <span className='text-[#6d6f85]'>{listings.length} results</span>
                <span className='flex items-center gap-4 font-semibold'>
                  <button
                    className='flex items-center gap-2'
                    onClick={() =>
                      search({
                        sort: ({ new: 'low', low: 'high', high: 'large', large: 'new' } as const)[query.sort]
                      })
                    }
                  >
                    <span className='hidden font-normal @md:inline'>Sort:</span>{' '}
                    {
                      { new: 'Newest', low: 'Lowest price', high: 'Highest price', large: 'Largest' }[
                        query.sort
                      ]
                    }{' '}
                    <ArrowDownWideNarrow size={20} />
                  </button>
                  <button
                    className='flex items-center gap-1.5 border-l border-[#d0d0d6] pl-4'
                    onClick={() => search({ map: true })}
                  >
                    <MapPin size={20} /> <span className='sr-only @md:not-sr-only'>Map View</span>
                  </button>
                </span>
              </div>
              {!listings.length && <Nothing market={market} />}
              <div className='space-y-4'>
                {listings.map((one) => (
                  <Card
                    key={one.id}
                    one={one}
                    onOpen={() => navigate(linkOf(one))}
                    onMail={() => setWriting(one.id)}
                  />
                ))}
              </div>
              {!!listings.length && (
                <Invented className='mt-5 block pb-4 text-[12px] leading-5 text-[#6d6f85]' />
              )}
            </div>
            <aside className='hidden w-[304px] shrink-0 @4xl:block'>
              <div className='rounded-2xl bg-[#f2f2f7] p-4 text-[#6d6f85]'>
                Check commercial properties {sale ? 'to let' : 'for sale'} in {place?.city}
                <div
                  className='mt-2 inline-flex rounded-full p-1 font-semibold text-white'
                  style={{ background: '#262744' }}
                >
                  {(['Rent', 'Buy'] as const).map((label) => (
                    <button
                      key={label}
                      aria-pressed={(label === 'Buy') === sale}
                      onClick={() =>
                        navigate(
                          `/commercial-property-${label === 'Buy' ? 'for-sale' : 'to-let'}/find.html${query.q ? `?q=${encodeURIComponent(query.q)}` : ''}`
                        )
                      }
                      className={cn(
                        'rounded-full px-4 py-1',
                        (label === 'Buy') === sale && 'bg-white text-[#000032]'
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </aside>
          </div>
        )}
      </div>
      {open === 'Filters' && (
        <Sheet
          onClose={() => setOpen(undefined)}
          className='w-full max-w-[420px] space-y-4 rounded-2xl bg-white p-5'
        >
          <h2 className='text-[19px] font-bold'>Filters</h2>
          <div
            className='inline-flex rounded-full p-1 font-semibold text-white'
            style={{ background: '#262744' }}
          >
            {(['Rent', 'Buy'] as const).map((label) => (
              <button
                key={label}
                onClick={() =>
                  navigate(`/commercial-property-${label === 'Buy' ? 'for-sale' : 'to-let'}/find.html`)
                }
                className={cn(
                  'rounded-full px-4 py-1',
                  (label === 'Buy') === sale && 'bg-white text-[#000032]'
                )}
              >
                {label}
              </button>
            ))}
          </div>
          {sector}
          <div>
            <p className='mb-1 font-semibold'>Price</p>
            {range('min', 'max', 1, 'Price')}
          </div>
          <div>
            <p className='mb-1 font-semibold'>Size, sq ft</p>
            {range('minSize', 'maxSize', 10.7639, 'Size')}
          </div>
          <button
            className='h-12 w-full rounded-lg font-semibold'
            style={{ background: TEAL }}
            onClick={() => setOpen(undefined)}
          >
            Show {listings.length} properties
          </button>
        </Sheet>
      )}
      {writing && <Enquiry id={writing} onClose={() => setWriting(undefined)} />}
    </div>
  );
}
const ring = (broker: Actor): void =>
  openApp('phone', `/dial?number=${encodeURIComponent(broker.handles.phone ?? '')}`);
const outline = 'flex h-10 items-center gap-2.5 rounded-lg border-2 border-[#000032] px-3.5 font-semibold';
function Card({
  one,
  onOpen,
  onMail
}: {
  one: Listing;
  onOpen: () => void;
  onMail: () => void;
}): React.JSX.Element {
  const offer = useOffer(one.id);
  return (
    <article className='overflow-hidden rounded-2xl border border-[#d8d8e0] @2xl:flex'>
      <button
        onClick={onOpen}
        aria-label={`Open ${one.address}`}
        className='flex w-full shrink-0 flex-col text-left @2xl:w-[50%]'
      >
        <span
          className={cn(
            'grid h-[230px] w-full gap-0.5 @2xl:h-[250px]',
            one.pictures.length > 1 && 'grid-cols-2'
          )}
        >
          <Picture one={one} className='h-[230px] w-full @2xl:h-[250px]' />
          {one.pictures.length > 1 && (
            <Picture one={one} index={1} className='h-[230px] w-full @2xl:h-[250px]' />
          )}
        </span>
        <span className='flex h-16 w-full flex-1 items-center gap-1 bg-[#ededed] px-4 text-[19px] font-bold'>
          {priceOf(one)} {one.deal === 'lease' && <span className='text-[15px] font-normal'>pcm</span>}
        </span>
      </button>
      <div className='flex min-w-0 flex-1 flex-col p-3'>
        <button onClick={onOpen} className='text-left text-[16px] leading-6 font-semibold'>
          {one.address}, {one.area}
        </button>
        <p className='my-1.5 flex items-center gap-3'>
          <LayoutPanelLeft size={19} className='text-[#53566e]' /> {size(one)}
        </p>
        <p className='flex flex-wrap gap-1.5 text-[13px]'>
          {[SECTOR[one.kind], `${one.powerKw} kVA`].map((label) => (
            <span key={label} className='rounded-full border border-[#d8d8e0] px-2.5 py-0.5'>
              {label}
            </span>
          ))}
        </p>
        <p className='mt-2.5 line-clamp-3 text-[14px] leading-5 text-[#6d6f85]'>
          {one.body || mainText(one)}
        </p>
        <p className='mt-3 text-[13px] font-semibold text-[#6d6f85]'>Marketed by {offer?.firm.name}</p>
        <div className='mt-auto flex justify-end gap-3 pt-3'>
          <button className={outline} onClick={onMail}>
            <Mail size={19} /> Email
          </button>
          {offer && (
            <button className={outline} onClick={() => ring(offer.broker)}>
              <Phone size={18} /> Call
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

function Detail({ id, market, back }: { id: Id; market: Market; back: () => void }): React.JSX.Element {
  const offer = useOffer(id);
  const [form, setForm] = useState<'details' | 'offer'>();
  const [photos, setPhotos] = useState<number>();
  const [unfolded, unfold] = useState(false);
  const [extra, setExtra] = useState(false);
  const [saved, save] = useSaved(id);
  const age = useAge();
  if (!offer)
    return (
      <Nothing
        market={{ ...market, state: market.state === 'loading' ? 'loading' : 'ready', listings: [] }}
      />
    );
  const { one, broker, firm, pursuit } = offer;
  const boxes: [ReactNode, string, string][] = [
    [<Maximize2 key='s' size={20} />, 'Size sq ft', size(one).replace(' sq ft', '')],
    [
      <CalendarClock key='l' size={20} />,
      one.deal === 'lease' ? 'Lease length' : 'Tenure',
      one.deal === 'lease' ? 'Negotiable' : 'Freehold'
    ],
    [<Zap key='p' size={20} />, 'Power', `${one.powerKw.toLocaleString('en-GB')} kVA`],
    [<Building2 key='c' size={20} />, 'Eaves height', one.clearM ? `${one.clearM} m` : 'Land']
  ];
  const yearly =
    one.deal === 'lease'
      ? (one.ask * 12) / (one.floorM2 * 10.7639)
      : one.ask / ((one.floorM2 || one.lotM2) * 10.7639);
  const buttons = (
    <>
      <button
        onClick={() => ring(broker)}
        className='flex h-12 w-full items-center justify-center gap-2.5 rounded-lg font-semibold text-[#000032]'
        style={{ background: TEAL }}
      >
        <Phone size={19} /> Call agent
      </button>
      <button
        disabled={!!one.goneAt}
        onClick={() => setForm('details')}
        className='flex h-12 w-full items-center justify-center gap-2.5 rounded-lg font-semibold text-[#000032] disabled:opacity-50'
        style={{ background: TEAL }}
      >
        <Mail size={19} /> Request details
      </button>
    </>
  );
  return (
    <div className='relative flex min-h-0 flex-1 flex-col'>
      <div className='min-h-0 flex-1 overflow-y-auto'>
        <div className='mx-auto max-w-[1240px] pb-10 @4xl:px-3 @4xl:pt-4'>
          <button
            onClick={back}
            className='flex items-center gap-1 px-3 py-2 text-[14px] font-medium @4xl:hidden'
          >
            <ChevronLeft size={19} /> Back
          </button>
          <div className={cn('grid gap-2', one.pictures.length > 2 && '@3xl:grid-cols-[1fr_30%]')}>
            <button
              disabled={!one.pictures.length}
              onClick={() => setPhotos(0)}
              aria-label='Show photos'
              className='relative'
            >
              <Picture one={one} className='h-[260px] w-full @3xl:h-[436px] @3xl:rounded-2xl' />
              {one.pictures.length > 0 && (
                <span className='absolute right-3 bottom-3 flex items-center gap-1.5 rounded-lg bg-white px-3 py-2 text-[14px] font-semibold shadow @3xl:hidden'>
                  <Camera size={17} /> 1/{one.pictures.length}
                </span>
              )}
            </button>
            <span className={cn('hidden grid-rows-2 gap-2', one.pictures.length > 2 && '@3xl:grid')}>
              {[1, 2].map((i) => (
                <button key={i} onClick={() => setPhotos(i)} aria-label='Show photos' className='relative'>
                  <Picture one={one} index={i} className='h-[214px] w-full rounded-2xl' />
                  {i === 2 && (
                    <span className='absolute right-4 bottom-4 flex items-center gap-1.5 rounded-lg bg-white px-3 py-2 text-[14px] font-semibold'>
                      <Camera size={17} /> 1/{one.pictures.length}
                    </span>
                  )}
                </button>
              ))}
            </span>
          </div>
          <div className='gap-8 px-3 pt-5 @4xl:flex @4xl:px-0'>
            <div className='min-w-0 flex-1'>
              <div className='flex items-start justify-between gap-3'>
                <h1 className='text-[16px] font-semibold'>
                  {one.address}, {one.area} <SimMark provenance='simulated' />
                </h1>
                <button
                  className='text-[15px] font-semibold'
                  style={{ color: DEEP }}
                  aria-pressed={saved}
                  onClick={save}
                >
                  {saved ? 'Saved' : 'Save'}
                </button>
              </div>
              <p className='mt-2 text-[30px] leading-9 font-bold'>
                {priceOf(one)}{' '}
                {one.deal === 'lease' && (
                  <span className='text-[16px] font-semibold underline' style={{ color: DEEP }}>
                    pcm
                  </span>
                )}
              </p>
              {one.goneAt && (
                <p className='mt-2 rounded-lg px-3 py-2 text-white' style={{ background: NAVY }}>
                  {one.gone === 'player' ? 'Under offer to you' : one.deal === 'sale' ? 'Sold' : 'Let agreed'}
                </p>
              )}
              <div className='mt-5 grid grid-cols-2 gap-2 @2xl:grid-cols-4'>
                {boxes.map(([icon, label, value]) => (
                  <div key={label} className='rounded-2xl border border-[#d8d8e0] p-3'>
                    <p className='flex items-center gap-2 text-[13px] font-medium text-[#6d6f85]'>
                      <span style={{ color: NAVY }}>{icon}</span> {label}
                    </p>
                    <p className='mt-1.5 font-semibold'>{value}</p>
                  </div>
                ))}
              </div>
              <dl className='mt-6 grid max-w-[520px] grid-cols-[45%_1fr] gap-y-2.5'>
                {(
                  [
                    [
                      'Price per sq ft',
                      `${tryService('locality')?.cash(Math.round(yearly * 100) / 100, one.currency) ?? yearly.toFixed(2)}${one.deal === 'lease' ? ' pa' : ''}`
                    ],
                    ['Primary use', SECTOR[one.kind]],
                    ['Planning class', one.zoning.code],
                    ['Site area', `${(one.lotM2 / 4046.86).toFixed(2)} acres`],
                    ...(one.floorM2
                      ? [
                          ['Loading doors', String(one.docks + one.gates)],
                          ['Built', String(one.built)]
                        ]
                      : []),
                    ['Added', age(one.postedAt)]
                  ] as [string, string][]
                ).map(([label, value]) => (
                  <div key={label} className='contents'>
                    <dt className='text-[#6d6f85]'>{label}</dt>
                    <dd className='font-semibold'>{value}</dd>
                  </div>
                ))}
              </dl>
              {one.highlights.length > 0 && (
                <>
                  <h2 className='mt-8 mb-4 text-[19px] font-semibold'>Key features</h2>
                  <ul className='grid list-disc gap-x-8 gap-y-2.5 pl-4 @2xl:grid-cols-2'>
                    {one.highlights.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </>
              )}
              <h2 className='mt-8 mb-4 text-[19px] font-semibold'>Description</h2>
              <p className={cn('leading-6 whitespace-pre-line', !unfolded && 'line-clamp-4')}>
                {one.body || mainText(one)}
              </p>
              <button
                className='mt-3 font-semibold'
                style={{ color: DEEP }}
                onClick={() => unfold(!unfolded)}
              >
                {unfolded ? 'Show less' : 'Read full description'}
              </button>
              <div
                className='mt-6 flex flex-wrap items-center gap-3 rounded-2xl border p-4'
                style={{ borderColor: NAVY }}
              >
                <Avatar name={broker.name} src={broker.avatarUrl} size={44} />
                <p className='min-w-0 flex-1 font-semibold'>
                  Ask for more details or arrange a viewing today
                </p>
                <button
                  disabled={!!one.goneAt}
                  onClick={() => setForm('details')}
                  className='flex h-10 items-center gap-2 rounded-lg px-4 font-semibold text-white disabled:opacity-50'
                  style={{ background: NAVY }}
                >
                  <Mail size={19} /> Contact Agent
                </button>
              </div>
              <div className='mt-4 rounded-2xl border border-[#d8d8e0]'>
                <button
                  className='flex w-full items-center gap-4 p-4 text-left font-semibold'
                  aria-expanded={extra}
                  onClick={() => setExtra(!extra)}
                >
                  <FileText size={20} />{' '}
                  <span className='flex-1'>Costs of {one.deal === 'sale' ? 'buying' : 'renting'}</span>
                  <ChevronDown size={20} className={cn('transition-transform', extra && 'rotate-180')} />
                </button>
                {extra && <Costs one={one} />}
              </div>
              <h2 className='mt-8 mb-4 text-[19px] font-semibold'>
                {one.address}, {one.area}
              </h2>
              <PriceMap
                place={one.place}
                listings={[one]}
                draw={pin}
                onChoose={() => undefined}
                className='h-[280px] w-full overflow-hidden rounded-2xl border border-[#d8d8e0]'
              />
              <Invented className='mt-4 block text-[12px] leading-5 text-[#6d6f85]' />
            </div>
            <aside className='mt-6 shrink-0 @4xl:mt-0 @4xl:w-[360px]'>
              <div className='overflow-hidden rounded-2xl border border-[#d8d8e0]'>
                <p
                  className='flex h-12 items-center justify-center font-semibold text-white'
                  style={{ background: '#12302d' }}
                >
                  {firm.name}
                </p>
                <div className='p-6'>
                  <p className='text-[13px] font-semibold text-[#6d6f85]'>Marketed By</p>
                  <p className='mt-2 rounded-lg bg-[#f2f2f7] px-4 py-2 font-semibold'>
                    {broker.name}, {one.place.city}
                  </p>
                  <p className='mt-2 px-1 text-[14px] text-[#6d6f85]'>{broker.handles.phone}</p>
                  <div
                    className='mt-5 hidden space-y-4 rounded-2xl p-4 @4xl:block'
                    style={{ background: NAVY }}
                  >
                    {buttons}
                  </div>
                  <button
                    disabled={!!one.goneAt || (pursuit && pursuit.stage !== 'talking')}
                    onClick={() => setForm('offer')}
                    className='mt-4 h-12 w-full rounded-lg border-2 font-semibold disabled:opacity-40'
                    style={{ borderColor: NAVY }}
                  >
                    Make an offer
                  </button>
                  {pursuit && (
                    <button
                      className='mt-4 font-semibold'
                      style={{ color: DEEP }}
                      onClick={() => openApp('datacenter', `/property/deal/${pursuit.id}`)}
                    >
                      Where you stand with this property
                    </button>
                  )}
                </div>
              </div>
            </aside>
          </div>
        </div>
      </div>
      <div className='flex shrink-0 gap-2 p-2.5 @4xl:hidden' style={{ background: NAVY }}>
        {buttons}
      </div>
      {form && <Enquiry id={id} offerFirst={form === 'offer'} onClose={() => setForm(undefined)} />}
      {photos !== undefined && (
        <div className='absolute inset-0 z-30 flex flex-col bg-black' role='dialog' aria-label='Photos'>
          <button
            className='self-end p-4 text-white'
            aria-label='Close photos'
            onClick={() => setPhotos(undefined)}
          >
            <X size={24} />
          </button>
          <button
            className='min-h-0 flex-1'
            aria-label='Next photo'
            onClick={() => setPhotos((photos + 1) % Math.max(1, one.pictures.length))}
          >
            <Picture one={one} index={photos} className='h-full w-full [&_img]:object-contain' credit />
          </button>
          <p className='py-3 text-center text-white'>
            {photos + 1} / {one.pictures.length}
          </p>
        </div>
      )}
    </div>
  );
}
function Costs({ one }: { one: Listing }): React.JSX.Element {
  const costs = tryService('property')?.closingCosts(one, one.ask) ?? [];
  const cash = tryService('locality');
  const line = (label: string, cents: number, note?: string): React.JSX.Element => (
    <p key={label} className='flex justify-between gap-4 border-t border-[#ececf1] py-2'>
      <span>
        {label}
        {note && <span className='block text-[12px] text-[#6d6f85]'>{note}</span>}
      </span>
      <b>{cash?.cash((cents / 100) * cash.perUsd(one.currency), one.currency) ?? ''}</b>
    </p>
  );
  return (
    <div className='px-4 pb-4 text-[14px]'>
      {one.deal === 'sale' ? (
        costs.map(({ label, amountCents, source }) => line(label, amountCents, source))
      ) : (
        <p className='border-t border-[#ececf1] pt-3'>
          Deposit of three to twelve months&rsquo; rent, depending on what your accounts show. Business rates,
          insurance and repairs are yours.
        </p>
      )}
    </div>
  );
}

export function Enquiry({
  id,
  onClose,
  offerFirst
}: {
  id: Id;
  onClose: () => void;
  offerFirst?: boolean;
}): React.JSX.Element | null {
  const offer = useOffer(id);
  const [mode, setMode] = useState<'details' | 'offer'>(offerFirst ? 'offer' : 'details');
  const [text, setText] = useState('');
  const [see, setSee] = useState(false);
  const [amount, setAmount] = useState(0);
  const [months, setMonths] = useState(60);
  const [problem, setProblem] = useState<string | null>(null);
  if (!offer) return null;
  const { one, firm } = offer;
  const input =
    'mt-1 w-full rounded-lg border border-[#9ea0b2] px-3 py-2.5 text-[15px] font-normal outline-none focus:border-[#007a71]';
  const send = (): void => {
    const result =
      mode === 'offer'
        ? sendOffer(id, amount, one.deal === 'lease' ? months : undefined, text)
        : (contact(id, text) ?? (see ? askToSee(id) : null));
    if (result) setProblem(result);
    else onClose();
  };
  return (
    <Sheet onClose={onClose} className='w-full max-w-[460px] rounded-2xl bg-white p-5'>
      <div className='flex justify-between'>
        <h2 className='text-[19px] font-bold'>{mode === 'offer' ? 'Make an offer' : `Email ${firm.name}`}</h2>
        <button aria-label='Close' onClick={onClose}>
          <X size={22} />
        </button>
      </div>
      <p className='mt-1 mb-4 text-[14px] text-[#6d6f85]'>
        {one.address}, {priceOf(one)}
        {one.deal === 'lease' ? ' pcm' : ''}
      </p>
      {mode === 'offer' && (
        <div className='mb-3 flex gap-3 text-[14px] font-semibold'>
          <label className='flex-1'>
            Your offer ({one.currency}
            {one.deal === 'lease' ? ' pcm' : ''})
            <NumberField
              label='Your offer'
              value={amount}
              onCommit={setAmount}
              placeholder={Math.round(one.ask * 0.93).toLocaleString('en-GB')}
              className={input}
            />
          </label>
          {one.deal === 'lease' && (
            <label className='w-28'>
              Months
              <NumberField
                label='Months'
                value={months}
                onCommit={setMonths}
                placeholder='60'
                className={input}
              />
            </label>
          )}
        </div>
      )}
      <label className='text-[14px] font-semibold'>
        Message
        <textarea
          rows={5}
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={mode === 'offer' ? 'Conditions, financing, timing' : 'What would you like to know?'}
          className={cn(input, 'resize-none')}
        />
      </label>
      {mode === 'details' && (
        <label className='mt-2 flex items-center gap-2.5'>
          <input
            type='checkbox'
            checked={see}
            onChange={(event) => setSee(event.target.checked)}
            className='size-5 accent-[#007a71]'
          />{' '}
          I would like to view this property
        </label>
      )}
      {problem && (
        <p role='alert' className='mt-2 text-[14px] text-[#c5281c]'>
          {problem}
        </p>
      )}
      <button
        onClick={send}
        className='mt-4 h-12 w-full rounded-lg font-semibold'
        style={{ background: TEAL }}
      >
        {mode === 'offer' ? 'Send offer' : 'Send email'}
      </button>
      <button
        onClick={() => (setProblem(null), setMode(mode === 'offer' ? 'details' : 'offer'))}
        className='mt-3 w-full text-center font-semibold'
        style={{ color: DEEP }}
      >
        {mode === 'offer' ? 'Ask a question instead' : 'Make an offer instead'}
      </button>
    </Sheet>
  );
}
