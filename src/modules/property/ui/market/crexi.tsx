import { useState } from 'react';
import cn from 'clsx';
import {
  Bell,
  ChevronLeft,
  FileText,
  GalleryHorizontalEnd,
  List,
  Map as MapIcon,
  Search,
  Share,
  SlidersHorizontal,
  Star,
  X
} from 'lucide-react';
import { openApp, share } from '@/os/api';
import { Avatar } from '@/ui/avatar';
import { SimMark } from '@/ui/sim-mark';
import { Nothing, TYPES } from './loopnet';
import { NumberField, PlaceField, Sheet } from './parts';
import { PriceMap } from './price-map';
import {
  askToSee,
  contact,
  filtersSet,
  Invented,
  Picture,
  priceOf,
  sendOffer,
  sf,
  tag,
  useAge,
  useMarket,
  useOffer,
  useSaved,
  where
} from './shared';
import { mainText } from './texts';
import type { SurfaceProps } from '@/contracts/module';
import type { Id } from '@/contracts/common';
import type { Listing } from '@/contracts/property';
import type { Kind, Market } from './shared';

const BLUE = '#0a78d6';
const PURPLE = '#5a12d6';
const NAVY = '#0b2239';
const linkOf = (one: Listing): string =>
  `/${one.deal === 'lease' ? 'lease/' : ''}properties/${one.id}/${one.address.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
const flag = (element: HTMLButtonElement, one: Listing, chosen: boolean): void => {
  const colour = chosen ? NAVY : one.deal === 'lease' ? PURPLE : BLUE;
  element.innerHTML = `<span style="display:block;background:${colour};color:#fff;font:600 11px/18px var(--font-google);padding:0 7px;border-radius:3px;box-shadow:0 1px 3px rgba(0,0,0,.35)">${tag(one)}</span><span style="display:block;margin:0 auto;width:0;border:4px solid transparent;border-top-color:${colour};border-bottom:0"></span>`;
};
const chip =
  'flex h-8 shrink-0 items-center gap-2 rounded border border-[#cfd6dc] bg-white px-3 text-[12.5px] text-[#0b2239]';

export default function Crexi({ path, navigate, back }: SurfaceProps): React.JSX.Element {
  const id = /^\/(?:lease\/)?properties\/(prop_\w+)/.exec(path)?.[1];
  const lease = path.startsWith('/lease');
  const market = useMarket('crexi', { path, navigate }, lease ? '/lease/properties' : '/properties');
  const shown = {
    ...market,
    listings: market.listings.filter(({ deal }) => deal === (lease ? 'lease' : 'sale'))
  };
  return (
    <div
      className='@container relative flex h-full flex-col bg-white text-[14px]'
      style={{ fontFamily: 'var(--font-google)', color: NAVY }}
    >
      <header className='flex h-14 shrink-0 items-center gap-6 border-b border-[#e4e8eb] px-4'>
        <button
          onClick={() => navigate('/properties')}
          aria-label='Crexi home'
          className='text-[23px] leading-none font-extrabold tracking-[-0.04em]'
          style={{ color: BLUE }}
        >
          CREXi
        </button>
        <nav className='flex gap-5 text-[13.5px] font-medium'>
          <button onClick={() => navigate('/properties')} className={cn(!lease && 'text-[#0a78d6]')}>
            For Sale
          </button>
          <button onClick={() => navigate('/lease/properties')} className={cn(lease && 'text-[#5a12d6]')}>
            For Lease
          </button>
          <button className='hidden @2xl:block' onClick={() => navigate(`/properties?kind=land`)}>
            Land
          </button>
          <button className='hidden @2xl:block' onClick={() => navigate(`/properties?kind=converted`)}>
            Data centers
          </button>
        </nav>
      </header>
      {id ? (
        <Detail id={id} market={market} back={back} />
      ) : (
        <Results market={shown} lease={lease} navigate={navigate} />
      )}
    </div>
  );
}

function Results({
  market,
  lease,
  navigate
}: {
  market: Market;
  lease: boolean;
  navigate: SurfaceProps['navigate'];
}): React.JSX.Element {
  const { query, search, listings, place } = market;
  const [filters, setFilters] = useState(false);
  const [swipe, setSwipe] = useState(false);
  const [chosen, setChosen] = useState<Id>();
  const [at, setAt] = useState(0);
  const count = filtersSet(query);
  const list = !query.map;
  const card = listings.find(({ id }) => id === chosen);
  return (
    <>
      <div className='shrink-0 px-4 pt-2 pb-2.5 shadow-[0_1px_4px_rgba(11,34,57,.14)]'>
        <div className='flex items-center gap-2 border-b border-[#e4e8eb] pb-1.5'>
          <Search size={17} color={BLUE} />
          <PlaceField
            value={query.q}
            onSearch={(q) => search({ q })}
            placeholder={lease ? 'Search For Lease' : 'Search For Sale'}
            className='h-8 min-w-0 flex-1 text-[15px] outline-none placeholder:text-[#a5afb8]'
          />
          <button
            onClick={() => setFilters(true)}
            className='flex items-center gap-1.5 text-[12px] font-semibold tracking-wide'
            style={{ color: BLUE }}
          >
            FILTERS
            {count > 0 && (
              <span
                className='grid size-[18px] place-items-center rounded-full text-[11px] text-white'
                style={{ background: BLUE }}
              >
                {count}
              </span>
            )}
          </button>
        </div>
        <div className='mt-2 flex items-center gap-1.5 overflow-x-auto'>
          <button
            className={cn(chip, '@4xl:hidden')}
            onClick={() => (setSwipe(false), search({ map: list }))}
          >
            {list ? <MapIcon size={14} /> : <List size={14} />} {list ? 'Map' : 'List'}
          </button>
          <button
            className={chip}
            onClick={() =>
              search({
                sort: ({ new: 'low', low: 'high', high: 'large', large: 'new' } as const)[query.sort]
              })
            }
          >
            <SlidersHorizontal size={14} />{' '}
            {{ new: 'Newest', low: 'Price: low', high: 'Price: high', large: 'Size' }[query.sort]}
          </button>
          <button
            className={cn(chip, swipe && 'border-[#0a78d6] text-[#0a78d6]')}
            aria-pressed={swipe}
            onClick={() => setSwipe(!swipe)}
          >
            <GalleryHorizontalEnd size={14} /> Swipe
          </button>
          <span className='ml-auto shrink-0 pl-3 text-[12.5px] text-[#5d6b78]'>
            {listings.length} {listings.length === 1 ? 'result' : 'results'}
            {place ? ` in ${place.city}` : ''}
          </span>
        </div>
      </div>
      <div className='flex min-h-0 flex-1'>
        <div
          className={cn(
            'min-h-0 overflow-y-auto @4xl:block @4xl:w-[440px] @4xl:shrink-0',
            list ? 'block w-full' : 'hidden'
          )}
        >
          {!listings.length && <Nothing market={market} />}
          {swipe && listings.length ? (
            <Swipe
              one={listings[at % listings.length]}
              place={at % listings.length}
              count={listings.length}
              onNext={() => setAt(at + 1)}
              onOpen={(one) => navigate(linkOf(one))}
            />
          ) : (
            listings.map((one) => <Row key={one.id} one={one} onOpen={() => navigate(linkOf(one))} />)
          )}
          {!!listings.length && (
            <Invented className='block px-4 py-4 text-[11.5px] leading-4 text-[#6b7884]' />
          )}
        </div>
        <div className={cn('relative min-w-0 flex-1 @4xl:block', list && 'hidden')}>
          {place && (
            <PriceMap
              place={place}
              listings={listings}
              chosen={chosen}
              onChoose={setChosen}
              draw={flag}
              className='h-full w-full'
            />
          )}
          {card && (
            <button
              onClick={() => navigate(linkOf(card))}
              className='absolute inset-x-3 bottom-3 z-10 flex gap-3 rounded bg-white p-3 text-left shadow-lg @2xl:right-auto @2xl:w-[380px]'
            >
              <Picture one={card} className='h-20 w-28 shrink-0 rounded' />
              <Words one={card} />
            </button>
          )}
        </div>
      </div>
      {filters && <Filters market={market} onClose={() => setFilters(false)} />}
    </>
  );
}
const Words = ({ one }: { one: Listing }): React.JSX.Element => (
  <span className='min-w-0'>
    <span className='block text-[16px] font-bold'>
      {priceOf(one)}
      {one.deal === 'lease' && <span className='text-[13px]'>/mo</span>}
    </span>
    <span className='block truncate text-[13px]'>
      {TYPES[one.kind][0]} | {one.powerKw.toLocaleString('en-US')} kW | {sf(one)}
    </span>
    <span className='block truncate text-[13px] text-[#5d6b78]'>{one.title}</span>
    <span className='block truncate text-[12px] text-[#5d6b78]'>{where(one)}</span>
  </span>
);
function Row({ one, onOpen }: { one: Listing; onOpen: () => void }): React.JSX.Element {
  const [saved, save] = useSaved(one.id);
  const offer = useOffer(one.id);
  return (
    <article className='relative border-b-[6px] border-[#f0f3f5] pb-3'>
      <button onClick={onOpen} className='block w-full text-left' aria-label={`Open ${one.address}`}>
        <Picture one={one} className='h-[196px] w-full' />
        <span className='block px-4 pt-3'>
          <Words one={one} />
        </span>
      </button>
      <button
        aria-label={saved ? 'Unsave' : 'Save'}
        aria-pressed={saved}
        onClick={save}
        className='absolute top-3 right-3 grid size-9 place-items-center rounded-full bg-white shadow'
      >
        <Star size={18} fill={saved ? BLUE : 'none'} color={BLUE} />
      </button>
      {offer && (
        <p className='mt-2 flex items-center gap-2 px-4 text-[12.5px]'>
          <Avatar name={offer.broker.name} src={offer.broker.avatarUrl} size={22} /> {offer.broker.name}
        </p>
      )}
    </article>
  );
}
function Swipe({
  one,
  place,
  count,
  onNext,
  onOpen
}: {
  one: Listing;
  place: number;
  count: number;
  onNext: () => void;
  onOpen: (one: Listing) => void;
}): React.JSX.Element {
  const [saved, save] = useSaved(one.id);
  return (
    <div className='p-4'>
      <button
        onClick={() => onOpen(one)}
        className='block w-full overflow-hidden rounded-lg text-left shadow-[0_2px_14px_rgba(11,34,57,.2)]'
      >
        <Picture one={one} className='h-[340px] w-full' />
        <span className='block p-4'>
          <Words one={one} />
        </span>
      </button>
      <div className='mt-4 flex items-center justify-center gap-6'>
        <button
          aria-label='Pass'
          onClick={onNext}
          className='grid size-14 place-items-center rounded-full border border-[#cfd6dc]'
        >
          <X size={24} />
        </button>
        <span className='text-[13px] text-[#5d6b78]'>
          {place + 1} / {count}
        </span>
        <button
          aria-label='Save and next'
          onClick={() => (!saved && save(), onNext())}
          className='grid size-14 place-items-center rounded-full text-white'
          style={{ background: BLUE }}
        >
          <Star size={24} />
        </button>
      </div>
    </div>
  );
}

function Detail({ id, market, back }: { id: Id; market: Market; back: () => void }): React.JSX.Element {
  const offer = useOffer(id);
  const [index, setIndex] = useState(0);
  const [form, setForm] = useState<'message' | 'offer'>();
  const [saved, save] = useSaved(id);
  const age = useAge();
  if (!offer)
    return (
      <Nothing
        market={{ ...market, state: market.state === 'loading' ? 'loading' : 'ready', listings: [] }}
      />
    );
  const { one, broker, firm, pursuit } = offer;
  const colour = one.deal === 'lease' ? PURPLE : BLUE;
  const rows: [string, string][] = [
    [
      'Asking ' + (one.deal === 'sale' ? 'Price' : 'Rent'),
      `${priceOf(one)}${one.deal === 'lease' ? '/mo' : ''}`
    ],
    ['Property Type', TYPES[one.kind][0]],
    ['Sub Type', TYPES[one.kind][1]],
    ...(one.floorM2
      ? ([
          ['Square Footage', sf(one).replace(' SF', '')],
          ['Year Built', String(one.built)],
          ['Ceiling Height', `${Math.round(one.clearM * 3.281)} ft`],
          ['Loading Docks', String(one.docks)],
          ['Stories', String(one.floors)]
        ] as [string, string][])
      : []),
    ['Lot Size (acres)', (one.lotM2 / 4046.86).toFixed(2)],
    ['Permitted Zoning', one.zoning.code],
    ['Electrical Service', `${one.powerKw.toLocaleString('en-US')} kW`],
    ['Days on Market', age(one.postedAt)],
    ['Listing ID', one.id.replace('prop_', '').toUpperCase()]
  ];
  return (
    <div className='relative min-h-0 flex-1 overflow-y-auto bg-[#f0f3f5]'>
      <div className='mx-auto max-w-[1080px] @5xl:py-5'>
        <div className='relative'>
          <Picture one={one} index={index} className='h-[250px] w-full @3xl:h-[430px]' credit />
          <div className='absolute inset-x-3 top-3 flex justify-between'>
            <Round label='Back' onClick={back}>
              <ChevronLeft size={19} />
            </Round>
            <span className='flex gap-2'>
              <Round
                label='Share'
                onClick={() => share({ title: one.address, url: `https://www.crexi.com${linkOf(one)}` })}
              >
                <Share size={17} />
              </Round>
              <Round label={saved ? 'Unsave' : 'Save'} onClick={save}>
                <Star size={18} fill={saved ? BLUE : 'none'} color={BLUE} />
              </Round>
            </span>
          </div>
          {one.pictures.length > 1 && (
            <button
              onClick={() => setIndex((index + 1) % one.pictures.length)}
              className='absolute right-3 bottom-7 rounded bg-black/60 px-2.5 py-1 text-[12px] text-white'
            >
              {index + 1} / {one.pictures.length} photos
            </button>
          )}
        </div>
        <div className='gap-4 @4xl:mt-4 @4xl:flex @4xl:items-start'>
          <div className='min-w-0 flex-1 space-y-1.5 @4xl:space-y-4'>
            <Block>
              <p className='text-[24px] font-bold'>
                {priceOf(one)}
                {one.deal === 'lease' && <span className='text-[15px]'>/mo</span>}
              </p>
              <p>
                {TYPES[one.kind][0]} | {sf(one)} | {one.powerKw.toLocaleString('en-US')} kW
              </p>
              <h1 className='mt-1 text-[16px] font-semibold'>
                {one.title} <SimMark provenance='simulated' />
              </h1>
              <p className='text-[#5d6b78]'>{where(one)}</p>
              {one.goneAt && (
                <p className='mt-2 rounded bg-[#0b2239] px-3 py-2 text-white'>
                  {one.gone === 'player' ? 'You have this one under contract.' : 'Off market'}
                </p>
              )}
            </Block>
            <Block title='Details'>
              <dl className='grid gap-x-10 @2xl:grid-cols-2'>
                {rows.map(([label, value]) => (
                  <div key={label} className='flex justify-between border-b border-[#eef1f3] py-2'>
                    <dt className='text-[#5d6b78]'>{label}</dt>
                    <dd className='font-semibold'>{value}</dd>
                  </div>
                ))}
              </dl>
            </Block>
            <Block title='Marketing Description'>
              <p className='max-w-[72ch] leading-6 whitespace-pre-line'>{one.body || mainText(one)}</p>
              {one.highlights.length > 0 && (
                <ul className='mt-3 list-disc space-y-1 pl-5'>
                  {one.highlights.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              )}
            </Block>
            <Block title='Location'>
              <PriceMap
                place={one.place}
                listings={[one]}
                draw={flag}
                onChoose={() => undefined}
                className='h-[260px] w-full rounded'
              />
              <Invented className='mt-3 block text-[11.5px] leading-4 text-[#6b7884]' />
            </Block>
          </div>
          <aside className='mt-1.5 shrink-0 @4xl:sticky @4xl:top-4 @4xl:mt-0 @4xl:w-[310px]'>
            <Block>
              <div className='flex items-center gap-3'>
                <Avatar name={broker.name} src={broker.avatarUrl} size={48} />
                <span className='min-w-0'>
                  <b className='block'>{broker.name}</b>
                  <span className='block truncate text-[13px] text-[#5d6b78]'>{firm.name}</span>
                  <span className='text-[13px]' style={{ color: colour }}>
                    {broker.handles.phone}
                  </span>
                </span>
              </div>
              <div className='mt-4 space-y-2'>
                <button
                  disabled={!!one.goneAt}
                  onClick={() => setForm('message')}
                  className='h-11 w-full rounded font-semibold text-white disabled:opacity-40'
                  style={{ background: colour }}
                >
                  Contact Broker
                </button>
                <button
                  disabled={!!one.goneAt || (pursuit && pursuit.stage !== 'talking')}
                  onClick={() => setForm('offer')}
                  className='h-11 w-full rounded border font-semibold disabled:opacity-40'
                  style={{ color: colour, borderColor: colour }}
                >
                  Submit LOI
                </button>
              </div>
              {pursuit && (
                <div className='mt-4 border-t border-[#eef1f3] pt-3 text-[13px]'>
                  <p className='mb-1 text-[11px] font-semibold tracking-wide text-[#5d6b78]'>YOUR ACTIVITY</p>
                  {pursuit.offers.map((o) => (
                    <p key={o.at} className='flex justify-between py-0.5'>
                      <span>{o.by === 'player' ? 'Your offer' : 'Their figure'}</span>
                      <b>{priceOf({ ...one, ask: o.amount })}</b>
                    </p>
                  ))}
                  {pursuit.agreed && (
                    <p className='py-0.5 font-semibold text-[#157347]'>
                      Agreed on {priceOf({ ...one, ask: pursuit.agreed })}
                    </p>
                  )}
                  {!pursuit.offers.length && <p>You are in touch with {broker.name}.</p>}
                  <button
                    className='mt-2 flex items-center gap-1.5'
                    style={{ color: colour }}
                    onClick={() => openApp('datacenter', `/property/deal/${pursuit.id}`)}
                  >
                    <FileText size={15} /> Open the deal
                  </button>
                </div>
              )}
            </Block>
          </aside>
        </div>
      </div>
      {form && <Form id={id} kind={form} onClose={() => setForm(undefined)} />}
    </div>
  );
}
const Round = ({
  label,
  onClick,
  children
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}): React.JSX.Element => (
  <button
    aria-label={label}
    onClick={onClick}
    className='grid size-9 place-items-center rounded-full bg-white text-[#0b2239] shadow'
  >
    {children}
  </button>
);
const Block = ({ title, children }: { title?: string; children: React.ReactNode }): React.JSX.Element => (
  <section className='bg-white p-4 @4xl:rounded @4xl:p-5 @4xl:shadow-[0_1px_3px_rgba(11,34,57,.12)]'>
    {title && <h2 className='mb-2 text-[17px] font-bold'>{title}</h2>}
    {children}
  </section>
);

function Form({
  id,
  kind,
  onClose
}: {
  id: Id;
  kind: 'message' | 'offer';
  onClose: () => void;
}): React.JSX.Element | null {
  const offer = useOffer(id);
  const [text, setText] = useState(
    kind === 'message'
      ? 'Hi, I am interested in this property and would like more information. Can I see it?'
      : ''
  );
  const [amount, setAmount] = useState(0);
  const [months, setMonths] = useState(60);
  const [problem, setProblem] = useState<string | null>(null);
  if (!offer) return null;
  const { one, broker } = offer;
  const lease = one.deal === 'lease';
  const colour = lease ? PURPLE : BLUE;
  const input = 'h-11 w-full rounded border border-[#cfd6dc] px-3 outline-none focus:border-[#0a78d6]';
  const send = (): void => {
    const result =
      kind === 'message' ? contact(id, text) : sendOffer(id, amount, lease ? months : undefined, text);
    if (result) setProblem(result);
    else onClose();
  };
  return (
    <Sheet onClose={onClose} className='w-full max-w-[440px] rounded-lg bg-white p-5 shadow-xl'>
      <div className='flex items-start justify-between'>
        <h2 className='text-[19px] font-bold'>
          {kind === 'message' ? `Contact ${broker.name}` : 'Submit a letter of intent'}
        </h2>
        <button aria-label='Close' onClick={onClose}>
          <X size={20} />
        </button>
      </div>
      <p className='mb-3 text-[13px] text-[#5d6b78]'>
        {one.address}, asking {priceOf(one)}
        {lease ? '/mo' : ''}
      </p>
      {kind === 'offer' && (
        <div className='mb-3 flex gap-2'>
          <label className='flex-1 text-[12px] font-semibold'>
            {lease ? 'Rent a month' : 'Offer price'} ({one.currency})
            <NumberField
              label='Offer'
              value={amount}
              onCommit={setAmount}
              placeholder={Math.round(one.ask * 0.93).toLocaleString('en-US')}
              className={cn(input, 'mt-1 text-[16px] font-normal')}
            />
          </label>
          {lease && (
            <label className='w-32 text-[12px] font-semibold'>
              Months
              <NumberField
                label='Months'
                value={months}
                onCommit={setMonths}
                placeholder='60'
                className={cn(input, 'mt-1 text-[16px] font-normal')}
              />
            </label>
          )}
        </div>
      )}
      <label className='text-[12px] font-semibold'>
        {kind === 'message' ? 'Message' : 'Terms and who you are'}
        <textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          rows={5}
          placeholder={kind === 'offer' ? 'Closing, financing, what you want to do there' : undefined}
          className='mt-1 w-full resize-none rounded border border-[#cfd6dc] p-3 text-[14px] font-normal outline-none focus:border-[#0a78d6]'
        />
      </label>
      {kind === 'offer' && (
        <p className='mt-1 text-[12px] text-[#5d6b78]'>
          Not binding. You have time for inspections once the seller agrees.
        </p>
      )}
      {problem && (
        <p role='alert' className='mt-2 text-[13px] text-[#c02626]'>
          {problem}
        </p>
      )}
      <button
        onClick={send}
        className='mt-4 h-11 w-full rounded font-semibold text-white'
        style={{ background: colour }}
      >
        {kind === 'message' ? 'Send Message' : 'Submit LOI'}
      </button>
      {kind === 'message' && (
        <button
          onClick={() => ((result) => (result ? setProblem(result) : onClose()))(askToSee(id))}
          className='mt-2 flex h-11 w-full items-center justify-center gap-2 rounded border font-semibold'
          style={{ color: colour, borderColor: colour }}
        >
          <Bell size={16} /> Schedule a tour
        </button>
      )}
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
  const input =
    'h-10 w-full min-w-0 rounded border border-[#cfd6dc] px-3 outline-none focus:border-[#0a78d6]';
  return (
    <Sheet
      onClose={onClose}
      className='max-h-full w-full max-w-[460px] overflow-y-auto rounded-lg bg-white p-5 shadow-xl'
    >
      <div className='mb-3 flex justify-between'>
        <h2 className='text-[19px] font-bold'>Filters</h2>
        <button aria-label='Close' onClick={onClose}>
          <X size={20} />
        </button>
      </div>
      <p className='mb-1.5 text-[13px] font-semibold'>Property type</p>
      <div className='flex flex-wrap gap-2'>
        {(Object.keys(TYPES) as Kind[]).map((kind) => (
          <button
            key={kind}
            aria-pressed={query.kind === kind}
            onClick={() => search({ kind: query.kind === kind ? '' : kind })}
            className={cn(
              'h-9 rounded-full border px-4 text-[13px]',
              query.kind === kind ? 'border-[#0a78d6] bg-[#e8f3fd] text-[#0a78d6]' : 'border-[#cfd6dc]'
            )}
          >
            {TYPES[kind][1]}
          </button>
        ))}
      </div>
      {(
        [
          ['Price', 'min', 'max', 1],
          ['Square footage', 'minSize', 'maxSize', 10.7639]
        ] as const
      ).map(([label, low, high, unit]) => (
        <div key={label} className='mt-4'>
          <p className='mb-1.5 text-[13px] font-semibold'>{label}</p>
          <div className='flex gap-2'>
            <NumberField
              label={`${label} from`}
              value={Math.round(query[low] * unit)}
              onCommit={(v) => search({ [low]: Math.round(v / unit) })}
              placeholder='No min'
              className={input}
            />
            <NumberField
              label={`${label} to`}
              value={Math.round(query[high] * unit)}
              onCommit={(v) => search({ [high]: Math.round(v / unit) })}
              placeholder='No max'
              className={input}
            />
          </div>
        </div>
      ))}
      <p className='mt-4 mb-1.5 text-[13px] font-semibold'>Electrical service, at least kW</p>
      <NumberField
        label='Power'
        value={query.minKw}
        onCommit={(minKw) => search({ minKw })}
        placeholder='Any'
        className={input}
      />
      <p className='mt-4 mb-1.5 text-[13px] font-semibold'>Keywords</p>
      <PlaceField
        value={query.text}
        onSearch={(text) => search({ text })}
        placeholder='Keywords'
        className={input}
      />
      <div className='mt-5 flex gap-2'>
        <button
          className='h-11 flex-1 rounded border border-[#cfd6dc] font-semibold'
          onClick={() => search({ kind: '', min: 0, max: 0, minSize: 0, maxSize: 0, minKw: 0, text: '' })}
        >
          Clear all
        </button>
        <button
          className='h-11 flex-1 rounded font-semibold text-white'
          style={{ background: BLUE }}
          onClick={onClose}
        >
          Show {listings.length} results
        </button>
      </div>
    </Sheet>
  );
}
