import { useContext, useState } from 'react';
import cn from 'clsx';
import { BellPlus, Check, ChevronRight, Expand, Info, Plus, Shrink } from 'lucide-react';
import { clock, MINUTE, SECOND, useNow } from '@/kernel/clock';
import { mirror, useMirror } from '@/mirror';
import { compact } from '@/ui/format';
import { usd } from '@/world/money';
import { pulse, shortName, useQuote } from '../../engine/book';
import { broker, setAlert, toggleWatch } from '../../engine/broker';
import { inNewYork, newYorkTime } from '../../engine/calendar';
import { jumpsOf, useJumps } from '../../engine/jumps';
import {
  change,
  Choice,
  day,
  Input,
  Labelled,
  Line,
  Pill,
  price,
  RANGES,
  rate,
  Screen,
  shares,
  Sheet,
  signedCents,
  Title,
  Tone,
  useAccent,
  useHistories,
  useNav,
  LookContext
} from './kit';
import { PriceChart, Ranges } from './chart';
import { OrderRow } from './history';
import { NewsList } from './news';
import { OrderPanel, OrderScreen, Panel } from './ticket';
import { SESSION } from './home';
import { asLastSession, shifted } from '../../engine/session';
import { todayOf, useDays } from './portfolio';
import type { Quote } from '../../engine/book';
import type { Brokerage } from '../../engine/broker';
import type { QuoteRange } from '@/contracts/mirror';
import type { Spot } from './chart';

/** The digits of the price turn like a counter when it moves. */
function Rolling({ value }: { value: string }): React.JSX.Element {
  return (
    <span className='flex' aria-label={value}>
      {[...value].map((c, i) => {
        const place = value.length - i;
        return /\d/.test(c) ? (
          <span key={place} aria-hidden className='relative inline-block h-10 overflow-hidden'>
            <span className='invisible'>{c}</span>
            <span
              className='absolute inset-x-0 top-0 transition-transform duration-500'
              style={{ transform: `translateY(${-Number(c) * 40}px)` }}
            >
              {Array.from({ length: 10 }, (_, n) => (
                <span key={n} className='block h-10 text-center'>
                  {n}
                </span>
              ))}
            </span>
          </span>
        ) : (
          <span key={`${place}${c}`} aria-hidden>
            {c}
          </span>
        );
      })}
    </span>
  );
}

export function StockPage({
  symbol,
  own,
  trade
}: {
  symbol: string;
  own: Brokerage | null;
  trade?: 'buy' | 'sell';
}): React.JSX.Element {
  const quote = useQuote(symbol);
  const { back, navigate } = useNav();
  if (!quote) return <Waiting symbol={symbol} back={back} />;
  if (trade && own?.status === 'active')
    return (
      <Tone up={quote.price >= quote.previousClose} className='h-full'>
        <OrderScreen quote={quote} own={own} side={trade} />
      </Tone>
    );
  return <Loaded quote={quote} own={own} navigate={navigate} />;
}

function Waiting({ symbol, back }: { symbol: string; back: () => void }): React.JSX.Element {
  const now = useNow(SECOND);
  const [since, setSince] = useState(() => clock.now());
  return (
    <Screen title={symbol}>
      <div className='pt-24 text-center'>
        {now - since < 12 * SECOND ? (
          <div className='mx-auto h-px w-40 animate-pulse bg-(--rh-text)' />
        ) : (
          <>
            <p className='text-[20px]'>We can’t load {symbol} right now</p>
            <p className='mt-2 mb-6 px-6 text-[13px] text-(--rh-muted)'>
              The symbol may be wrong, or the price source does not answer.
            </p>
            <div className='flex justify-center gap-3'>
              <Pill
                onClick={() => {
                  setSince(clock.now());
                  pulse([symbol], true);
                }}
              >
                Try again
              </Pill>
              <Pill tone='plain' onClick={back}>
                Go back
              </Pill>
            </div>
          </>
        )}
      </div>
    </Screen>
  );
}

function Loaded({
  quote,
  own,
  navigate
}: {
  quote: Quote;
  own: Brokerage | null;
  navigate: (to: string) => void;
}): React.JSX.Element {
  const { symbol } = quote;
  const { app } = useContext(LookContext);
  const { back } = useNav();
  const now = useNow(20 * SECOND);
  const [range, setRange] = useState<QuoteRange>('1D');
  const [spot, setSpot] = useState<Spot | null>(null);
  const [big, setBig] = useState(false);
  const [sheet, setSheet] = useState<'real' | 'alert' | 'trade' | 'lists' | null>(null);
  const history = useHistories([symbol], range)[symbol];
  const lists = broker.use((s) => s.lists);
  const watched = lists.some((l) => l.symbols.includes(symbol));
  const bars =
    range !== '1D' ? (history?.bars ?? []) : history ? asLastSession(history.bars, now, shifted) : quote.day;
  const day = useDays(range === '1D' ? { [symbol]: bars } : {}, now)[symbol];
  const points: Spot[] = (day ?? bars).map(({ at, price }) => ({ at, price }));
  if (range === '1D' && points.length && quote.fetchedAt > points[points.length - 1].at)
    points.push({
      at: Math.min(clock.now(), Math.max(quote.fetchedAt, points[points.length - 1].at)),
      price: quote.price
    });
  const base = range === '1D' ? quote.previousClose : (points[0]?.price ?? quote.previousClose);
  const current = spot?.price ?? quote.price;
  const delta = current - base;
  const up = quote.price - base >= 0;
  const date = inNewYork(points[0]?.at ?? clock.now());
  const late = !spot && range === '1D' && quote.session !== 'regular' && Math.abs(quote.since) > 0.004;
  const words = spot
    ? ''
    : range === '1D'
      ? late || quote.session !== 'regular'
        ? 'Last session'
        : 'Today'
      : RANGES.find((r) => r.id === range)!.words;

  return (
    <Tone
      up={up}
      className={cn(
        '@3xl:flex @3xl:gap-6 @3xl:px-6',
        own ? '@3xl:mx-auto @3xl:max-w-[1080px] @3xl:pt-6' : '@3xl:pb-6'
      )}
    >
      <div className='min-w-0 flex-1'>
        <header className='sticky top-0 z-10 flex h-14 items-center justify-between bg-(--rh-bg) px-3 @3xl:hidden'>
          <button
            type='button'
            aria-label='Back'
            onClick={back}
            className='grid size-10 place-items-center rounded-full bg-(--rh-soft)'
          >
            <ChevronRight size={21} className='rotate-180' />
          </button>
          <span className='flex rounded-full bg-(--rh-soft)'>
            <button
              type='button'
              aria-label='Set price alert'
              onClick={() => setSheet('alert')}
              className='grid size-10 place-items-center'
            >
              <BellPlus size={19} />
            </button>
            <button
              type='button'
              aria-label={watched ? 'In your lists' : 'Add to lists'}
              onClick={() => setSheet('lists')}
              className='grid size-10 place-items-center'
            >
              {watched ? <Check size={20} className='text-(--rh-accent)' /> : <Plus size={20} />}
            </button>
          </span>
        </header>
        <div className='flex items-end justify-between px-6 pt-2 @3xl:px-0'>
          <div>
            {app && <p className='text-[13px] leading-5 @3xl:hidden'>{symbol}</p>}
            <h1 className='text-[28px] leading-10 font-normal tracking-[-0.33px] @3xl:text-[32px] @3xl:font-medium'>
              {shortName(quote.name)}
            </h1>
            <p className='flex items-center gap-2 text-[28px] leading-10 font-normal tracking-[-0.33px] tabular-nums @3xl:text-[32px] @3xl:font-medium'>
              <Rolling value={price(current)} />
              <button
                type='button'
                aria-label='Price in this world and in reality'
                onClick={() => setSheet('real')}
                className='text-(--rh-muted)'
              >
                <Info size={17} />
              </button>
            </p>
            <Change
              dollars={late ? quote.regular - quote.previousClose : delta}
              base={late ? quote.previousClose : base}
              words={words}
            />
            {late && <Change dollars={quote.since} base={quote.regular} words={SESSION[quote.session]} />}
          </div>
          <div className={cn('hidden gap-3 pb-1', own && '@3xl:flex')}>
            <button
              type='button'
              aria-label='Set price alert'
              onClick={() => setSheet('alert')}
              className='grid h-[38px] w-[52px] place-items-center rounded-full border border-(--rh-edge)'
            >
              <BellPlus size={16} />
            </button>
            <button
              type='button'
              aria-label={big ? 'Smaller chart' : 'Larger chart'}
              onClick={() => setBig(!big)}
              className='grid h-[38px] w-[52px] place-items-center rounded-full border border-(--rh-edge)'
            >
              {big ? <Shrink size={16} /> : <Expand size={16} />}
            </button>
          </div>
        </div>
        <div className='mt-5'>
          <PriceChart
            label={`Price of ${symbol}`}
            points={points}
            base={range === '1D' ? base : undefined}
            up={up}
            range={range}
            height={big ? 460 : 300}
            loading={history === undefined && !points.length}
            until={range === '1D' ? newYorkTime(date.year, date.month, date.day, 20 * 60) : undefined}
            onScrub={setSpot}
          />
        </div>
        <div className='mt-5'>
          <Ranges value={range} onChange={setRange} />
        </div>
        {own && <Yours quote={quote} navigate={navigate} />}
        <About quote={quote} />
        <section className='pt-10 pb-24'>
          <div className='px-6 @3xl:px-0'>
            <Title>{app ? 'News' : `${symbol} News`}</Title>
          </div>
          <NewsList
            query={quote.kind === 'etf' ? shortName(quote.name) : `${shortName(quote.name)} stock`}
            limit={6}
          />
        </section>
      </div>

      <aside className='hidden w-[330px] shrink-0 @3xl:block'>
        <div className='sticky top-6 space-y-3 pb-8'>
          {own?.status === 'active' ? (
            <OrderPanel key={symbol} quote={quote} own={own} />
          ) : (
            <GuestPanel quote={quote} pending={!!own} />
          )}
          <div className='px-6 pt-3'>
            <Pill
              tone='line'
              className='w-full'
              onClick={() => (own ? setSheet('lists') : navigate('/signup'))}
            >
              {own && (watched ? <Check size={16} /> : <Plus size={16} />)}{' '}
              {!own ? `Watch ${symbol}` : watched ? 'In your Lists' : 'Add to Lists'}
            </Pill>
          </div>
        </div>
      </aside>

      {own?.status === 'active' && (
        <div className='sticky bottom-0 z-10 flex items-center justify-between gap-4 bg-linear-to-t from-(--rh-bg) from-70% to-transparent px-6 pt-8 pb-5 @3xl:hidden'>
          <span className='text-[13px] leading-5'>
            <span className='block text-(--rh-muted)'>Volume today</span>
            {quote.volume ? compact(quote.volume) : 'Not reported'}
          </span>
          <Pill className='h-12 min-w-40 text-[15px]' onClick={() => setSheet('trade')}>
            Trade
          </Pill>
        </div>
      )}
      <Dialogs quote={quote} sheet={sheet} close={() => setSheet(null)} navigate={navigate} />
    </Tone>
  );
}

function Change({
  dollars,
  base,
  words
}: {
  dollars: number;
  base: number;
  words: string;
}): React.JSX.Element {
  return (
    <p className='text-[13px] leading-6'>
      <b style={{ color: useAccent(dollars >= 0).line }}>{change(dollars, base)}</b> {words}
    </p>
  );
}

/** What a visitor sees: the order is worked out, buying it takes an account. */
function GuestPanel({ quote, pending }: { quote: Quote; pending: boolean }): React.JSX.Element {
  const { navigate } = useNav();
  const [unit, setUnit] = useState<'shares' | 'dollars'>('shares');
  const [amount, setAmount] = useState('');
  const value = Number(amount.replace(/[$,]/g, '')) || 0;
  return (
    <Panel>
      <p className='border-b border-(--rh-edge) px-5 py-3.5 text-[15px] leading-6 font-bold'>
        Buy {quote.symbol}
      </p>
      <div className='space-y-2.5 px-5 pt-3 pb-5'>
        <div className='flex items-center justify-between text-[13px]'>
          Invest In
          <Choice
            label='Invest in'
            className='w-36'
            value={unit}
            onChange={(next) => {
              setUnit(next);
              setAmount('');
            }}
            options={[
              { id: 'shares', label: 'Shares' },
              { id: 'dollars', label: 'Dollars' }
            ]}
          />
        </div>
        <div className='flex items-center justify-between text-[13px]'>
          {unit === 'shares' ? 'Shares' : 'Amount'}
          <span className='w-36'>
            <Input
              aria-label={unit === 'shares' ? 'Shares' : 'Amount'}
              inputMode='decimal'
              className='text-right'
              placeholder={unit === 'shares' ? '0' : '$0.00'}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </span>
        </div>
        <Line label='Market Price' value={<b>{price(quote.price)}</b>} />
        <Line label='Commissions' value='$0.00' className='pb-1.5' />
        <div className='border-t border-(--rh-edge) pt-2.5'>
          <Line
            strong
            label={unit === 'shares' ? 'Estimated Cost' : 'Estimated Shares'}
            value={
              unit === 'shares'
                ? price(value * quote.price)
                : shares(Math.round((value / quote.price) * 1e6) / 1e6)
            }
          />
        </div>
        <p className='py-3 text-[13px] leading-6'>
          {pending
            ? 'You can trade as soon as your application is approved.'
            : `Sign up for a Robinhood brokerage account to buy or sell ${shortName(quote.name)} commission-free.`}
        </p>
        {!pending && (
          <Pill className='w-full' onClick={() => navigate('/signup')}>
            Sign Up to Buy
          </Pill>
        )}
      </div>
    </Panel>
  );
}

function Dialogs({
  quote,
  sheet,
  close,
  navigate
}: {
  quote: Quote;
  sheet: 'real' | 'alert' | 'trade' | 'lists' | null;
  close: () => void;
  navigate: (to: string) => void;
}): React.JSX.Element {
  const { symbol } = quote;
  const [target, setTarget] = useState('');
  const { lists, held, alerts } = broker.use((s) => ({
    lists: s.lists,
    held: s.lots.some((l) => l.symbol === symbol),
    alerts: s.alerts
  }));
  useJumps(symbol);
  const moved = jumpsOf(symbol);
  const waiting = alerts.filter((a) => a.symbol === symbol && !a.firedAt);
  const wanted = Number(target.replace(/[$,]/g, ''));
  return (
    <>
      <Sheet open={sheet === 'trade'} onClose={close} label='Trade'>
        <h2 className='pb-5 text-[20px]'>Trade {symbol}</h2>
        <div className='space-y-3'>
          <Pill className='h-12 w-full' onClick={() => navigate(`/stocks/${symbol}/buy`)}>
            Buy
          </Pill>
          {held && (
            <Pill tone='line' className='h-12 w-full' onClick={() => navigate(`/stocks/${symbol}/sell`)}>
              Sell
            </Pill>
          )}
        </div>
      </Sheet>
      <Sheet open={sheet === 'lists'} onClose={close} label='Add to lists'>
        <h2 className='pb-2 text-[20px]'>Add {symbol} to your lists</h2>
        {lists.map((list) => {
          const inside = list.symbols.includes(symbol);
          return (
            <button
              key={list.id}
              type='button'
              role='checkbox'
              aria-checked={inside}
              onClick={() => toggleWatch(symbol, list.id)}
              className='flex w-full items-center justify-between border-b border-(--rh-line) py-4 text-left text-[15px]'
            >
              <span>
                {list.name}
                <span className='block text-[12px] text-(--rh-muted)'>
                  {list.symbols.length} {list.symbols.length === 1 ? 'item' : 'items'}
                </span>
              </span>
              <span
                className={`grid size-5 place-items-center rounded-[4px] border ${inside ? 'border-(--rh-fill) bg-(--rh-fill) text-(--rh-on)' : 'border-(--rh-edge)'}`}
              >
                {inside && <Check size={14} strokeWidth={3} />}
              </span>
            </button>
          );
        })}
        <button
          type='button'
          onClick={() => navigate('/lists/new')}
          className='flex items-center gap-2 pt-5 pb-1 font-bold text-(--rh-accent)'
        >
          <Plus size={16} /> Create new list
        </button>
      </Sheet>
      <Sheet open={sheet === 'alert'} onClose={close} label='Price alert'>
        <h2 className='pb-5 text-[20px]'>Price alert</h2>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!(wanted > 0)) return;
            setAlert(symbol, wanted);
            setTarget('');
          }}
        >
          <Labelled
            label={`Tell me when ${symbol} reaches`}
            hint={wanted > 0 ? `${rate(wanted / quote.price - 1)} from here` : `Now ${price(quote.price)}`}
          >
            <Input
              name='alert'
              inputMode='decimal'
              placeholder={price(quote.price)}
              value={target}
              onChange={(e) => setTarget(e.target.value)}
            />
          </Labelled>
          <Pill type='submit' disabled={!(wanted > 0)} className='mt-5 w-full'>
            Set alert
          </Pill>
        </form>
        {waiting.map((a) => (
          <div key={a.id} className='mt-4 flex items-center justify-between border-t border-(--rh-line) pt-4'>
            {a.above ? 'Above' : 'Below'} {price(a.price)}
            <button
              type='button'
              className='font-bold text-(--rh-accent)'
              onClick={() => broker.set((s) => void (s.alerts = s.alerts.filter((x) => x.id !== a.id)))}
            >
              Remove
            </button>
          </div>
        ))}
      </Sheet>
      <Sheet open={sheet === 'real'} onClose={close} label='Price in this world and in reality'>
        <h2 className='pb-4 text-[20px]'>Where this price comes from</h2>
        <div className='space-y-3 border-y border-(--rh-line) py-4'>
          <Line label='Price in this world' value={price(quote.price)} strong />
          <Line label={`Real quote, ${quote.exchange}`} value={price(quote.realPrice)} />
          <Line label='Difference' value={rate(quote.factor - 1)} />
          <Line
            label='Quote from'
            value={new Date(quote.fetchedAt).toLocaleTimeString('en-US', {
              hour: 'numeric',
              minute: '2-digit'
            })}
          />
        </div>
        {moved.length ? (
          <>
            <b className='block pt-4 pb-1'>What moved it here</b>
            {moved
              .slice(-6)
              .reverse()
              .map((j) => (
                <p key={j.id} className='flex justify-between gap-6 py-1.5 leading-5'>
                  <span>
                    {j.why}
                    <span className='block text-(--rh-muted)'>{day(j.at)}</span>
                  </span>
                  <span>{rate(j.move)}</span>
                </p>
              ))}
          </>
        ) : (
          <p className='pt-4 leading-5 text-(--rh-muted)'>
            Nothing that happened in this world has moved {symbol} so far, so it trades exactly like the real
            one. Quotes can be up to 15 minutes late.
          </p>
        )}
      </Sheet>
    </>
  );
}

function Yours({
  quote,
  navigate
}: {
  quote: Quote;
  navigate: (to: string) => void;
}): React.JSX.Element | null {
  const { symbol } = quote;
  const state = broker.use((s) => ({ lots: s.lots, trades: s.trades, orders: s.orders }));
  const now = useNow(MINUTE);
  const lots = state.lots.filter((l) => l.symbol === symbol);
  const held = lots.reduce((sum, l) => sum + l.shares, 0);
  const cost = lots.reduce((sum, l) => sum + l.costCents, 0);
  const orders = state.orders
    .filter((o) => o.symbol === symbol)
    .slice(-5)
    .reverse();
  const value = Math.round(held * quote.price * 100);
  const today = todayOf({ symbol, shares: held, quote }, state.trades, now);
  return (
    <>
      {held > 1e-6 && (
        <section className='grid gap-3 px-6 pt-8 @3xl:grid-cols-2 @3xl:px-0 @3xl:pt-6'>
          <div className='rounded-[4px] border border-(--rh-edge) p-6'>
            <p className='text-[13px]'>Your market value</p>
            <p className='mb-4 text-[21px] leading-8 font-medium'>{usd(value)}</p>
            <div className='space-y-3'>
              <Line
                label='Today’s return'
                value={`${signedCents(today.cents)} (${rate(today.from > 0 ? today.cents / today.from : 0)})`}
              />
              <Line
                label='Total return'
                value={`${signedCents(value - cost)} (${rate(cost ? value / cost - 1 : 0)})`}
              />
            </div>
          </div>
          <div className='rounded-[4px] border border-(--rh-edge) p-6'>
            <p className='text-[13px]'>Your average cost</p>
            <p className='mb-4 text-[21px] leading-8 font-medium'>{price(cost / 100 / held)}</p>
            <div className='space-y-3'>
              <Line label='Shares' value={shares(held)} />
              <Line label='Total cost' value={usd(cost)} />
            </div>
          </div>
        </section>
      )}
      {orders.length > 0 && (
        <section className='pt-10'>
          <div className='px-6 @3xl:px-0'>
            <Title
              aside={
                <button
                  type='button'
                  onClick={() => navigate('/history')}
                  className='pb-1 text-[13px] font-bold text-(--rh-accent)'
                >
                  Show more
                </button>
              }
            >
              History
            </Title>
          </div>
          {orders.map((o) => (
            <OrderRow key={o.id} order={o} onOpen={() => navigate(`/order/${o.id}`)} />
          ))}
        </section>
      )}
    </>
  );
}

function About({ quote }: { quote: Quote }): React.JSX.Element {
  const { symbol } = quote;
  const { app } = useContext(LookContext);
  const { data } = useMirror(
    () => (quote.kind === 'etf' ? null : mirror.listedCompany(symbol, quote.name)),
    [symbol]
  );
  const [open, setOpen] = useState(false);
  const cap = data?.sharesOutstanding ? data.sharesOutstanding * quote.price : undefined;
  const perShare =
    data?.netIncome && data.sharesOutstanding ? data.netIncome / data.sharesOutstanding : undefined;
  const people = [
    ['CEO', data?.ceo],
    ['Employees', data?.employees],
    ['Headquarters', data?.headquarters],
    ['Founded', data?.founded]
  ].filter((x): x is [string, string] => !!x[1]);
  const stats = (
    [
      ['Market cap', cap && compact(cap)],
      ['Price-Earnings ratio', perShare && perShare > 0 ? (quote.price / perShare).toFixed(2) : undefined],
      ['Volume', quote.volume && compact(quote.volume)],
      ['High today', quote.dayHigh && price(quote.dayHigh)],
      ['Low today', quote.dayLow && price(quote.dayLow)],
      ['52 Week high', quote.yearHigh && price(quote.yearHigh)],
      ['52 Week low', quote.yearLow && price(quote.yearLow)],
      ['Exchange', quote.exchange]
    ] as [string, string | undefined][]
  ).filter((x): x is [string, string] => !!x[1]);
  return (
    <>
      {data?.about && (
        <section className='px-6 pt-10 @3xl:px-0'>
          <Title>{app ? 'About' : `About ${symbol}`}</Title>
          <p
            className={`pt-4 text-[13px] leading-5 @3xl:text-[15px] @3xl:leading-6 ${open ? '' : 'line-clamp-3'}`}
          >
            {data.about}
          </p>
          <button
            type='button'
            onClick={() => setOpen(!open)}
            className='text-[13px] leading-6 font-bold text-(--rh-accent) @3xl:text-[15px]'
          >
            {open ? 'Show less' : 'Show more'}
          </button>
          <Grid items={people} />
        </section>
      )}
      <section className='px-6 pt-10 @3xl:px-0'>
        <Title>{app ? 'Key statistics' : `${symbol} Key Statistics`}</Title>
        <Grid items={stats} />
        {data?.asOf && perShare !== undefined && (
          <p className='pt-4 text-[12px] text-(--rh-muted)'>
            Earnings of the twelve months to {monthYear(data.asOf)}.
          </p>
        )}
      </section>
    </>
  );
}

const monthYear = (iso: string): string =>
  new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

const Grid = ({ items }: { items: [string, string][] }): React.JSX.Element => (
  <dl className='grid grid-cols-2 gap-x-6 gap-y-6 pt-6 @3xl:grid-cols-4'>
    {items.map(([label, value]) => (
      <div key={label} className='text-[13px] leading-5'>
        <dt className='font-bold'>{label}</dt>
        <dd>{value}</dd>
      </div>
    ))}
  </dl>
);
