import { useState } from 'react';
import cn from 'clsx';
import {
  ArrowLeft,
  ChevronRight,
  Heart,
  List,
  Mail,
  Map as MapIcon,
  Menu,
  Phone,
  Search,
  SlidersHorizontal,
  X
} from 'lucide-react';
import { openApp } from '@/os/api';
import { Avatar } from '@/ui/avatar';
import { SimMark } from '@/ui/sim-mark';
import { Spinner } from '@/ui/spinner';
import { tryService } from '@/kernel/services';
import { NumberField, PlaceField, Sheet } from './parts';
import { PriceMap } from './price-map';
import {
  askToSee,
  contact,
  filtersSet,
  Picture,
  where,
  sendOffer,
  useMarket,
  useOffer,
  useSaved
} from './shared';
import { factsOf } from '../../engine/market';
import type { SurfaceProps } from '@/contracts/module';
import type { Id } from '@/contracts/common';
import type { Listing } from '@/contracts/property';
import type { Kind, Market } from './shared';

const TURQUOISE = '#3bffd0';
const INK = '#333333';
const NAVY = '#00436b';
const KIND: Record<Kind, string> = {
  warehouse: 'Lagerhalle',
  industrial: 'Produktionshalle',
  land: 'Gewerbegrundstück',
  converted: 'Technikgebäude'
};
const linkOf = (one: Listing): string => `/expose/${one.id}`;
const money = (value: number, currency: string): string =>
  value.toLocaleString('de-DE', { style: 'currency', currency, maximumFractionDigits: 0 });
const priceOf = (one: Listing): string => money(one.ask, one.currency);
const m2 = (value: number): string => `${Math.round(value).toLocaleString('de-DE')} m²`;
const dot = (element: HTMLButtonElement, one: Listing, chosen: boolean): void => {
  element.innerHTML = `<span style="display:block;background:${chosen ? NAVY : '#fff'};color:${chosen ? '#fff' : INK};font:700 12px/24px var(--font-source);padding:0 9px;border-radius:13px;box-shadow:0 1px 5px rgba(0,0,0,.4)">${one.ask >= 1e6 ? `${(one.ask / 1e6).toLocaleString('de-DE', { maximumFractionDigits: 1 })} Mio. €` : `${Math.round(one.ask / 1000).toLocaleString('de-DE')} Tsd. €`}</span>`;
};
const Logo = ({ onClick }: { onClick: () => void }): React.JSX.Element => (
  <button
    onClick={onClick}
    aria-label='ImmoScout24 Startseite'
    className='flex items-center text-[19px] leading-none font-black tracking-tight'
  >
    <span className='mr-0.5 -rotate-3 rounded-[3px] px-1 py-0.5' style={{ background: TURQUOISE }}>
      Immo
    </span>
    Scout24
  </button>
);
const Made = (): React.JSX.Element => (
  <span>
    <SimMark provenance='simulated' className='mr-1.5' />
    Erfundenes Angebot für ein echtes Gebäude. Niemand dort hat erklärt, dass es zu haben ist. Umrisse: ©
    OpenStreetMap
  </span>
);

export default function ImmoScout({ path, navigate, back }: SurfaceProps): React.JSX.Element {
  const id = /^\/expose\/(prop_\w+)/.exec(path)?.[1];
  const market = useMarket('immoscout', { path, navigate }, '/Suche/de/gewerbe');
  const [menu, setMenu] = useState(false);
  return (
    <div
      className='@container relative flex h-full flex-col bg-white text-[15px]'
      style={{ fontFamily: 'var(--font-source)', color: INK }}
    >
      <header className='flex h-14 shrink-0 items-center gap-4 border-b border-[#e0e0e0] px-4'>
        <button
          className='flex items-center gap-2 font-semibold'
          onClick={() => setMenu(!menu)}
          aria-expanded={menu}
        >
          <Menu size={20} /> <span className='sr-only @2xl:not-sr-only'>Menü</span>
        </button>
        <Logo onClick={() => navigate('/gewerbe.html')} />
        <button className='ml-auto font-semibold' onClick={() => openApp('gmail')}>
          Nachrichten
        </button>
      </header>
      {menu && (
        <nav className='absolute top-14 left-0 z-20 w-64 bg-white py-2 shadow-xl'>
          {(
            [
              ['Gewerbe Startseite', '/gewerbe.html'],
              ['Hallen mieten', '/Suche/de/gewerbe?deal=lease'],
              ['Hallen kaufen', '/Suche/de/gewerbe?deal=sale'],
              ['Gewerbegrundstücke', '/Suche/de/gewerbe?kind=land']
            ] as const
          ).map(([label, to]) => (
            <button
              key={to}
              className='block w-full px-5 py-2.5 text-left hover:bg-[#f2f2f2]'
              onClick={() => (setMenu(false), navigate(to))}
            >
              {label}
            </button>
          ))}
        </nav>
      )}
      {id ? (
        <Expose id={id} market={market} back={back} />
      ) : path.startsWith('/Suche') ? (
        <Results market={market} navigate={navigate} />
      ) : (
        <Start market={market} navigate={navigate} />
      )}
    </div>
  );
}

const field =
  'h-11 w-full min-w-0 rounded-md border border-[#bebebe] bg-white px-3 text-[15px] outline-none focus:border-[#00436b]';
function Start({
  market,
  navigate
}: {
  market: Market;
  navigate: SurfaceProps['navigate'];
}): React.JSX.Element {
  const [town, setTown] = useState(market.query.q || 'Berlin');
  const [deal, setDeal] = useState<'lease' | 'sale'>('lease');
  const [max, setMax] = useState(0);
  const [size, setSize] = useState(0);
  const go = (): void =>
    navigate(
      `/Suche/de/gewerbe?${new URLSearchParams({ q: town, deal, ...(max && { max: String(max) }), ...(size && { minSize: String(size) }) })}`
    );
  const face = market.listings.find(({ pictures }) => pictures.length);
  return (
    <div className='min-h-0 flex-1 overflow-y-auto'>
      <div className='relative px-4 py-8 @3xl:py-16'>
        {face && (
          <div className='absolute inset-0'>
            <Picture one={face} className='h-full w-full' />
          </div>
        )}
        <div className='relative mx-auto max-w-[760px] rounded-xl bg-white p-5 shadow-lg'>
          <h1 className='mb-4 text-[24px] leading-7 font-bold'>Gewerbeimmobilien suchen</h1>
          <form
            className='grid gap-3 @2xl:grid-cols-[2fr_1fr_1fr_1fr_auto] @2xl:items-end'
            onSubmit={(event) => {
              event.preventDefault();
              go();
            }}
          >
            <label className='text-[13px] font-semibold'>
              Ort
              <input value={town} onChange={(event) => setTown(event.target.value)} className={field} />
            </label>
            <label className='text-[13px] font-semibold'>
              Angebot
              <select
                value={deal}
                onChange={(event) => setDeal(event.target.value as 'lease' | 'sale')}
                className={field}
              >
                <option value='lease'>Mieten</option>
                <option value='sale'>Kaufen</option>
              </select>
            </label>
            <label className='text-[13px] font-semibold'>
              Preis bis
              <NumberField
                label='Preis bis'
                value={max}
                onCommit={setMax}
                placeholder='€'
                className={field}
              />
            </label>
            <label className='text-[13px] font-semibold'>
              Fläche ab
              <NumberField
                label='Fläche ab'
                value={size}
                onCommit={setSize}
                placeholder='m²'
                className={field}
              />
            </label>
            <button
              className='flex h-11 items-center justify-center gap-2 rounded-md px-5 font-bold'
              style={{ background: TURQUOISE }}
            >
              <Search size={18} /> Suchen
            </button>
          </form>
        </div>
      </div>
      <div className='mx-auto max-w-[1000px] px-4 py-8'>
        <h2 className='mb-4 text-[22px] leading-7 font-bold'>Der Gewerbe-Immobilienmarkt ist vielfältig</h2>
        <div className='grid grid-cols-2 gap-3 @3xl:grid-cols-4'>
          {(Object.keys(KIND) as Kind[]).map((kind) => {
            const one = market.listings.find((entry) => entry.kind === kind);
            return (
              <button
                key={kind}
                onClick={() => navigate(`/Suche/de/gewerbe?kind=${kind}`)}
                className='overflow-hidden rounded-lg border border-[#e0e0e0] text-left'
              >
                {one ? (
                  <Picture one={one} className='h-28 w-full' />
                ) : (
                  <span className='block h-28 bg-[#eef1f3]' />
                )}
                <span className='flex items-center justify-between p-3 font-semibold'>
                  {KIND[kind]} <ChevronRight size={18} />
                </span>
              </button>
            );
          })}
        </div>
        <p className='mt-6 text-[12px] leading-5 text-[#757575]'>
          <Made />
        </p>
      </div>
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
  const { query, search, listings, place, state, reload } = market;
  const [filters, setFilters] = useState(false);
  const [chosen, setChosen] = useState<Id>();
  const picked = listings.find(({ id }) => id === chosen);
  return (
    <>
      <div className='flex shrink-0 items-center gap-2 border-b border-[#e0e0e0] px-3 py-2.5'>
        <div className='flex h-11 min-w-0 flex-1 items-center gap-2 rounded-md border border-[#bebebe] px-3 @3xl:max-w-[420px]'>
          <Search size={18} />
          <PlaceField
            value={query.q || place?.city || ''}
            onSearch={(q) => search({ q })}
            placeholder='Ort, Stadtteil, PLZ'
            className='min-w-0 flex-1 outline-none'
          />
        </div>
        <button
          className='flex h-11 items-center gap-2 rounded-md border border-[#bebebe] px-3 font-semibold'
          onClick={() => setFilters(true)}
        >
          <SlidersHorizontal size={18} /> <span className='sr-only @lg:not-sr-only'>Filter</span>
          {filtersSet(query) > 0 && (
            <span className='rounded-full px-1.5 text-[12px] text-white' style={{ background: NAVY }}>
              {filtersSet(query)}
            </span>
          )}
        </button>
        <button
          className='flex h-11 items-center gap-2 rounded-md border border-[#bebebe] px-3 font-semibold @4xl:hidden'
          onClick={() => search({ map: !query.map })}
        >
          {query.map ? <List size={18} /> : <MapIcon size={18} />}{' '}
          <span className='sr-only @lg:not-sr-only'>{query.map ? 'Liste' : 'Karte'}</span>
        </button>
      </div>
      <div className='flex min-h-0 flex-1'>
        <div
          className={cn(
            'min-h-0 overflow-y-auto bg-[#f2f2f2] px-3 py-4 @4xl:block @4xl:w-[620px] @4xl:shrink-0',
            query.map ? 'hidden' : 'w-full'
          )}
        >
          <div className='mb-3 flex items-end justify-between gap-3'>
            <h1 className='text-[17px] font-bold'>
              {listings.length} Hallen &amp; Flächen in {place?.city ?? '\u2026'}
            </h1>
            <select
              aria-label='Sortieren'
              value={query.sort}
              onChange={(event) => search({ sort: event.target.value as typeof query.sort })}
              className='bg-transparent font-semibold outline-none'
            >
              <option value='new'>Neueste zuerst</option>
              <option value='low'>Preis aufsteigend</option>
              <option value='high'>Preis absteigend</option>
              <option value='large'>Größte Fläche</option>
            </select>
          </div>
          {!listings.length && (
            <div className='py-14 text-center'>
              {state === 'loading' ? (
                <Spinner size={26} className='mx-auto' />
              ) : (
                <>
                  <p>
                    {state === 'nowhere'
                      ? `Kein Ort namens \u201e${query.q}\u201c in Deutschland gefunden.`
                      : state === 'offline'
                        ? 'Die Karte dieser Gegend konnte nicht geladen werden.'
                        : 'Keine Treffer für diese Suche.'}
                  </p>
                  <button
                    className='mt-3 rounded-md border border-[#333] px-4 py-2 font-semibold'
                    onClick={
                      state === 'ready'
                        ? () =>
                            search({
                              deal: '',
                              kind: '',
                              min: 0,
                              max: 0,
                              minSize: 0,
                              maxSize: 0,
                              minKw: 0,
                              text: ''
                            })
                        : reload
                    }
                  >
                    {state === 'ready' ? 'Filter zurücksetzen' : 'Noch einmal versuchen'}
                  </button>
                </>
              )}
            </div>
          )}
          <div className='space-y-4'>
            {listings.map((one) => (
              <Card key={one.id} one={one} onOpen={() => navigate(linkOf(one))} />
            ))}
          </div>
          <p className='mt-4 text-[12px] leading-5 text-[#757575]'>
            <Made />
          </p>
        </div>
        <div className={cn('relative min-w-0 flex-1 @4xl:block', !query.map && 'hidden')}>
          {place && (
            <PriceMap
              place={place}
              listings={listings}
              draw={dot}
              chosen={chosen}
              onChoose={setChosen}
              anchor='center'
              className='h-full w-full'
            />
          )}
          {picked && (
            <div className='absolute inset-x-3 bottom-3 z-10 @2xl:right-auto @2xl:w-[400px]'>
              <Card one={picked} small onOpen={() => navigate(linkOf(picked))} />
            </div>
          )}
        </div>
      </div>
      {filters && (
        <Sheet
          onClose={() => setFilters(false)}
          className='w-full max-w-[440px] space-y-3 rounded-xl bg-white p-5'
        >
          <div className='flex justify-between text-[19px] font-bold'>
            Filter
            <button aria-label='Schließen' onClick={() => setFilters(false)}>
              <X size={22} />
            </button>
          </div>
          <div className='grid grid-cols-2 overflow-hidden rounded-md border border-[#bebebe] font-semibold'>
            {(['lease', 'sale'] as const).map((deal) => (
              <button
                key={deal}
                aria-pressed={query.deal === deal}
                className='h-11'
                style={query.deal === deal ? { background: NAVY, color: '#fff' } : undefined}
                onClick={() => search({ deal: query.deal === deal ? '' : deal })}
              >
                {deal === 'lease' ? 'Mieten' : 'Kaufen'}
              </button>
            ))}
          </div>
          <select
            aria-label='Objektart'
            value={query.kind}
            onChange={(event) => search({ kind: event.target.value as Kind | '' })}
            className={field}
          >
            <option value=''>Alle Objektarten</option>
            {(Object.keys(KIND) as Kind[]).map((kind) => (
              <option key={kind} value={kind}>
                {KIND[kind]}
              </option>
            ))}
          </select>
          <div className='flex gap-2'>
            <NumberField
              label='Preis ab'
              value={query.min}
              onCommit={(min) => search({ min })}
              placeholder='Preis ab €'
              className={field}
            />
            <NumberField
              label='Preis bis'
              value={query.max}
              onCommit={(max) => search({ max })}
              placeholder='Preis bis €'
              className={field}
            />
          </div>
          <div className='flex gap-2'>
            <NumberField
              label='Fläche ab'
              value={query.minSize}
              onCommit={(minSize) => search({ minSize })}
              placeholder='Fläche ab m²'
              className={field}
            />
            <NumberField
              label='Fläche bis'
              value={query.maxSize}
              onCommit={(maxSize) => search({ maxSize })}
              placeholder='Fläche bis m²'
              className={field}
            />
          </div>
          <NumberField
            label='Anschluss ab kW'
            value={query.minKw}
            onCommit={(minKw) => search({ minKw })}
            placeholder='Stromanschluss ab kW'
            className={field}
          />
          <button
            className='h-12 w-full rounded-md font-bold'
            style={{ background: TURQUOISE }}
            onClick={() => setFilters(false)}
          >
            {listings.length} Treffer anzeigen
          </button>
        </Sheet>
      )}
    </>
  );
}
function Numbers({ one }: { one: Listing }): React.JSX.Element {
  return (
    <span className='flex gap-6'>
      {[
        [priceOf(one), one.deal === 'lease' ? 'Kaltmiete / Monat' : 'Kaufpreis'],
        [m2(one.floorM2 || one.lotM2), one.floorM2 ? 'Hallenfläche' : 'Grundstück'],
        [`${one.powerKw} kW`, 'Anschluss']
      ].map(([value, label]) => (
        <span key={label}>
          <b className='block text-[17px] leading-6'>{value}</b>
          <span className='text-[13px] text-[#757575]'>{label}</span>
        </span>
      ))}
    </span>
  );
}
function Card({
  one,
  onOpen,
  small
}: {
  one: Listing;
  onOpen: () => void;
  small?: boolean;
}): React.JSX.Element {
  const [saved, save] = useSaved(one.id);
  const offer = useOffer(one.id);
  return (
    <article className='relative overflow-hidden rounded-lg bg-white shadow-[0_1px_4px_rgba(0,0,0,.18)]'>
      <button onClick={onOpen} className='block w-full text-left' aria-label={`${one.address} öffnen`}>
        <Picture one={one} className={cn('w-full', small ? 'h-28' : 'h-[230px]')} />
        <span className='block p-4'>
          <b className='block text-[17px] leading-6'>{one.title}</b>
          <span className='mb-2 block text-[#757575]'>{where(one)}</span>
          <Numbers one={one} />
        </span>
      </button>
      <button
        aria-label={saved ? 'Von der Merkliste nehmen' : 'Merken'}
        aria-pressed={saved}
        onClick={save}
        className='absolute top-3 right-3 grid size-10 place-items-center rounded-full bg-white shadow'
      >
        <Heart size={20} fill={saved ? '#e5432e' : 'none'} color={saved ? '#e5432e' : INK} />
      </button>
      {!small && offer && (
        <p className='flex items-center gap-2 border-t border-[#e0e0e0] px-4 py-2.5 text-[13px]'>
          <Avatar name={offer.broker.name} src={offer.broker.avatarUrl} size={26} /> {offer.broker.name},{' '}
          {offer.firm.name}
        </p>
      )}
    </article>
  );
}

function Expose({ id, market, back }: { id: Id; market: Market; back: () => void }): React.JSX.Element {
  const offer = useOffer(id);
  const [index, setIndex] = useState(0);
  const [form, setForm] = useState<'message' | 'offer'>();
  const [saved, save] = useSaved(id);
  if (!offer)
    return (
      <div className='grid flex-1 place-items-center p-8 text-center'>
        {market.state === 'loading' ? <Spinner size={26} /> : <p>Dieses Exposé gibt es nicht mehr.</p>}
      </div>
    );
  const { one, broker, firm, pursuit } = offer;
  const costs = one.deal === 'sale' ? (tryService('property')?.closingCosts(one, one.ask) ?? []) : [];
  const local = tryService('locality');
  const facts: [string, string][] = [
    ['Objektart', KIND[one.kind]],
    ...(one.floorM2
      ? ([
          ['Gesamtfläche', m2(one.floorM2)],
          ['Lichte Höhe', `${one.clearM.toLocaleString('de-DE')} m`],
          ['Rampen / Tore', `${one.docks} / ${one.gates}`],
          ['Etagen', String(one.floors)],
          ['Baujahr', String(one.built)]
        ] as [string, string][])
      : []),
    ['Grundstück', m2(one.lotM2)],
    ['Stromanschluss', `${one.powerKw.toLocaleString('de-DE')} kW`],
    ['Gebietsart', one.zoning.code],
    ['Online seit', new Date(one.postedAt).toLocaleDateString('de-DE')]
  ];
  const actions = (
    <>
      <button
        disabled={!!one.goneAt}
        onClick={() => setForm('message')}
        className='flex h-12 flex-1 items-center justify-center gap-2 rounded-md font-bold disabled:opacity-40'
        style={{ background: TURQUOISE }}
      >
        <Mail size={18} /> Nachricht
      </button>
      <button
        onClick={() => openApp('phone', `/dial?number=${encodeURIComponent(broker.handles.phone ?? '')}`)}
        className='flex h-12 flex-1 items-center justify-center gap-2 rounded-md border border-[#333] font-bold'
      >
        <Phone size={17} /> Anrufen
      </button>
    </>
  );
  return (
    <div className='flex min-h-0 flex-1 flex-col'>
      <div className='min-h-0 flex-1 overflow-y-auto'>
        <div className='mx-auto max-w-[1080px] pb-10 @4xl:px-4'>
          <div className='flex items-center justify-between px-3 py-2 font-semibold @4xl:px-0'>
            <button className='flex items-center gap-1.5' onClick={back}>
              <ArrowLeft size={18} /> Zur Ergebnisliste
            </button>
            <button className='flex items-center gap-1.5' aria-pressed={saved} onClick={save}>
              <Heart size={18} fill={saved ? '#e5432e' : 'none'} /> {saved ? 'Gemerkt' : 'Merken'}
            </button>
          </div>
          <div className='relative'>
            <Picture one={one} index={index} className='h-[260px] w-full @3xl:h-[460px]' credit />
            {one.pictures.length > 1 && (
              <button
                onClick={() => setIndex((index + 1) % one.pictures.length)}
                className='absolute right-3 bottom-8 flex items-center gap-1 rounded bg-white/90 px-3 py-1.5 font-semibold'
              >
                {index + 1}/{one.pictures.length} <ChevronRight size={16} />
              </button>
            )}
          </div>
          <div className='gap-8 px-3 pt-5 @4xl:flex @4xl:px-0'>
            <div className='min-w-0 flex-1'>
              <h1 className='text-[24px] leading-7 font-bold'>
                {one.title} <SimMark provenance='simulated' />
              </h1>
              <p className='mt-1 mb-4 text-[#757575]'>{where(one)}</p>
              <Numbers one={one} />
              {one.goneAt && (
                <p className='mt-4 rounded-md bg-[#333] px-3 py-2 text-white'>
                  {one.gone === 'player' ? 'Für Sie reserviert' : 'Nicht mehr verfügbar'}
                </p>
              )}
              <dl className='mt-6 border-t border-[#e0e0e0]'>
                {facts.map(([label, value]) => (
                  <div key={label} className='flex border-b border-[#e0e0e0] py-2.5'>
                    <dt className='w-1/2 text-[#757575]'>{label}</dt>
                    <dd className='font-semibold'>{value}</dd>
                  </div>
                ))}
              </dl>
              {costs.length > 0 && local && (
                <>
                  <h2 className='mt-7 mb-2 text-[19px] font-bold'>Nebenkosten beim Kauf</h2>
                  {costs.map(({ label, amountCents }) => (
                    <p key={label} className='flex justify-between border-b border-[#e0e0e0] py-2'>
                      <span>{label}</span>
                      <b>{money((amountCents / 100) * local.perUsd(one.currency), one.currency)}</b>
                    </p>
                  ))}
                </>
              )}
              <h2 className='mt-7 mb-2 text-[19px] font-bold'>Objektbeschreibung</h2>
              <p className='max-w-[70ch] leading-6 whitespace-pre-line'>{one.body || `${factsOf(one)}.`}</p>
              {one.highlights.length > 0 && (
                <ul className='mt-3 list-disc space-y-1 pl-5'>
                  {one.highlights.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              )}
              <h2 className='mt-7 mb-2 text-[19px] font-bold'>Lage</h2>
              <PriceMap
                place={one.place}
                listings={[one]}
                draw={dot}
                onChoose={() => undefined}
                anchor='center'
                className='h-[260px] w-full rounded-lg'
              />
              <p className='mt-4 text-[12px] leading-5 text-[#757575]'>
                <Made />
              </p>
            </div>
            <aside className='mt-6 shrink-0 @4xl:mt-0 @4xl:w-[320px]'>
              <div className='rounded-lg border border-[#e0e0e0] p-5'>
                <div className='mb-4 flex items-center gap-3'>
                  <Avatar name={broker.name} src={broker.avatarUrl} size={52} />
                  <span>
                    <b className='block'>{broker.name}</b>
                    <span className='text-[#757575]'>{firm.name}</span>
                  </span>
                </div>
                <div className='hidden gap-2 @4xl:flex'>{actions}</div>
                <button
                  disabled={!!one.goneAt || (pursuit && pursuit.stage !== 'talking')}
                  onClick={() => setForm('offer')}
                  className='mt-2 h-12 w-full rounded-md border border-[#bebebe] font-bold disabled:opacity-40'
                >
                  Angebot abgeben
                </button>
                {pursuit && (
                  <button
                    className='mt-3 font-semibold underline'
                    onClick={() => openApp('datacenter', `/property/deal/${pursuit.id}`)}
                  >
                    Stand der Verhandlung
                  </button>
                )}
              </div>
            </aside>
          </div>
        </div>
      </div>
      <div className='flex shrink-0 gap-2 border-t border-[#e0e0e0] p-2.5 @4xl:hidden'>{actions}</div>
      {form && <Form id={id} kind={form} onClose={() => setForm(undefined)} />}
    </div>
  );
}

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
  const [text, setText] = useState('');
  const [amount, setAmount] = useState(0);
  const [months, setMonths] = useState(60);
  const [see, setSee] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (!offer) return null;
  const { one, broker } = offer;
  const lease = one.deal === 'lease';
  const send = (): void => {
    const result =
      kind === 'offer'
        ? sendOffer(id, amount, lease ? months : undefined, text)
        : (contact(id, text) ?? (see ? askToSee(id) : null));
    if (result) setProblem(result);
    else onClose();
  };
  return (
    <Sheet onClose={onClose} className='w-full max-w-[460px] space-y-3 rounded-xl bg-white p-5'>
      <div className='flex justify-between text-[19px] font-bold'>
        {kind === 'offer' ? 'Angebot abgeben' : `Nachricht an ${broker.name}`}
        <button aria-label='Schließen' onClick={onClose}>
          <X size={22} />
        </button>
      </div>
      <p className='text-[#757575]'>
        {one.address}, {priceOf(one)}
      </p>
      {kind === 'offer' && (
        <div className='flex gap-2 text-[13px] font-semibold'>
          <label className='flex-1'>
            {lease ? 'Miete pro Monat' : 'Kaufpreis'} in {one.currency}
            <NumberField
              label='Betrag'
              value={amount}
              onCommit={setAmount}
              placeholder={Math.round(one.ask * 0.93).toLocaleString('de-DE')}
              className={field}
            />
          </label>
          {lease && (
            <label className='w-28'>
              Monate
              <NumberField
                label='Monate'
                value={months}
                onCommit={setMonths}
                placeholder='60'
                className={field}
              />
            </label>
          )}
        </div>
      )}
      <textarea
        aria-label='Ihre Nachricht'
        rows={5}
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder={kind === 'offer' ? 'Bedingungen, Finanzierung, Zeitplan' : 'Ihre Nachricht'}
        className='w-full resize-none rounded-md border border-[#bebebe] p-3 outline-none focus:border-[#00436b]'
      />
      {kind === 'message' && (
        <label className='flex items-center gap-2'>
          <input
            type='checkbox'
            checked={see}
            onChange={(event) => setSee(event.target.checked)}
            className='size-5'
          />{' '}
          Ich möchte das Objekt besichtigen
        </label>
      )}
      {problem && (
        <p role='alert' className='text-[#c9281a]'>
          {problem}
        </p>
      )}
      <button onClick={send} className='h-12 w-full rounded-md font-bold' style={{ background: TURQUOISE }}>
        {kind === 'offer' ? 'Angebot senden' : 'Nachricht senden'}
      </button>
    </Sheet>
  );
}
