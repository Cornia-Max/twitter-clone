import { useMemo, useState } from 'react';
import cn from 'clsx';
import { mirror, useMirror } from '@/mirror';
import { useLive } from '../use-live';
import { SkyIcon, SKY_LABEL, skyOf } from '@/os/shell/weather';
import { player } from '@/world/player';
import { settings } from '@/world/settings';
import { LineChart } from '@/ui/charts';
import { useNow } from '@/kernel/clock';
import { calculate, convert, CURRENCY_NAMES, MEASURES, showNumber, unitsOf } from '../../search/answers';
import { Icon } from '../icon';
import { INK, LINE, SOFT } from './result-item';
import type { ReactNode } from 'react';
import type { GeoPlace } from '@/contracts/common';
import type { QuoteRange } from '@/contracts/mirror';
import type { Answer, Measure } from '../../search/answers';

const Card = ({ children, label }: { children: ReactNode; label: string }): React.JSX.Element => (
  <section
    aria-label={label}
    className={cn(
      'mb-1.5 border-y bg-white p-4 font-google @3xl:mb-7 @3xl:rounded-2xl @3xl:border @3xl:p-5 dark:bg-[#1f1f1f]',
      LINE,
      INK
    )}
  >
    {children}
  </section>
);

const PAD = [
  '(',
  ')',
  '%',
  'AC',
  '7',
  '8',
  '9',
  '÷',
  '4',
  '5',
  '6',
  '×',
  '1',
  '2',
  '3',
  '-',
  '0',
  '.',
  '=',
  '+'
];

function Calculator({ expression }: { expression: string }): React.JSX.Element {
  const [text, setText] = useState(expression);
  const [done, setDone] = useState<string | null>(expression);
  const value = calculate(text);
  const press = (key: string): void => {
    if (key === 'AC') return void (setText(''), setDone(null));
    if (key === '=') {
      if (value === null) return;
      setDone(text);
      setText(showNumber(value));
      return;
    }
    if (key === 'back') return setText((s) => s.slice(0, -1));
    // After a result a digit starts anew, an operator goes on with it.
    const fresh = done !== null && /[\d.(]/.test(key);
    setText((s) => (fresh ? key : s + key));
    setDone(null);
  };
  const shown = done === expression && text === expression;
  return (
    <Card label='Calculator'>
      <div className={cn('rounded-xl border px-4 py-3 text-right', LINE)}>
        <p className={cn('h-5 text-sm', SOFT)}>
          {shown
            ? `${expression} =`
            : done
              ? `${done} =`
              : value !== null && text
                ? `= ${showNumber(value)}`
                : ''}
        </p>
        <input
          aria-label='Calculation'
          value={shown ? showNumber(value ?? 0) : text}
          placeholder='0'
          onChange={(event) => {
            setDone(null);
            setText(event.target.value);
          }}
          onKeyDown={(event) => event.key === 'Enter' && press('=')}
          className='w-full bg-transparent text-right text-[32px] leading-10 outline-none'
        />
      </div>
      <div className='mt-3 grid grid-cols-4 gap-2'>
        {PAD.map((key) => (
          <button
            key={key}
            onClick={() => press(key === 'AC' && text && !done ? 'back' : key)}
            className={cn(
              'h-10 rounded-full text-[15px] active:scale-95',
              key === '='
                ? 'bg-[#4285f4] text-white'
                : /[\d.]/.test(key)
                  ? 'bg-[#f1f3f4] dark:bg-[#3c4043]'
                  : 'bg-[#dadce0] dark:bg-[#5f6368]'
            )}
          >
            {key === 'AC' && text && !done ? 'CE' : key}
          </button>
        ))}
      </div>
    </Card>
  );
}

const SELECT = 'h-11 w-full rounded-lg border bg-transparent px-3 text-[15px] outline-none';

function Units({ answer }: { answer: Extract<Answer, { kind: 'unit' }> }): React.JSX.Element {
  const [measure, setMeasure] = useState<Measure>(answer.from.measure);
  const [amount, setAmount] = useState(String(answer.amount));
  const [ids, setIds] = useState([answer.from.id, answer.to.id]);
  const units = unitsOf(measure);
  const [from, to] = ids.map((id, i) => units.find((unit) => unit.id === id) ?? units[i]);
  const value = convert(Number(amount) || 0, from, to);
  const side = (i: number, unit: string): React.JSX.Element => (
    <select
      aria-label={i ? 'To' : 'From'}
      className={cn(SELECT, LINE, 'mt-2')}
      value={unit}
      onChange={(event) => setIds((old) => (i ? [old[0], event.target.value] : [event.target.value, old[1]]))}
    >
      {units.map(({ id, name }) => (
        <option key={id} value={id} className='text-black'>
          {name}
        </option>
      ))}
    </select>
  );
  return (
    <Card label='Unit converter'>
      <select
        aria-label='Kind of unit'
        className={cn(SELECT, LINE, 'bg-[#f1f3f4] @2xl:w-64 dark:bg-[#303134]')}
        value={measure}
        onChange={(event) => {
          const next = event.target.value as Measure;
          setMeasure(next);
          setIds(
            unitsOf(next)
              .slice(0, 2)
              .map(({ id }) => id)
          );
        }}
      >
        {MEASURES.map((name) => (
          <option key={name} className='text-black'>
            {name}
          </option>
        ))}
      </select>
      <div className='mt-4 grid grid-cols-[1fr_24px_1fr] items-start gap-3'>
        <div>
          <input
            aria-label='Amount'
            inputMode='decimal'
            value={amount}
            onChange={(event) => setAmount(event.target.value.replace(',', '.'))}
            className={cn('w-full border-b bg-transparent text-[26px] leading-10 outline-none', LINE)}
          />
          {side(0, from.id)}
        </div>
        <span className='pt-1 text-center text-2xl'>=</span>
        <div>
          <output className={cn('block w-full truncate border-b text-[26px] leading-10', LINE)}>
            {showNumber(Number(value.toPrecision(7)))}
          </output>
          {side(1, to.id)}
        </div>
      </div>
    </Card>
  );
}

const RANGES: QuoteRange[] = ['1D', '1M', '1Y', '5Y'];

function Curve({ symbol, up, digits }: { symbol: string; up: boolean; digits: number }): React.JSX.Element {
  const [range, setRange] = useState<QuoteRange>('1D');
  const { data, loading } = useLive(() => mirror.priceHistory(symbol, range), `${symbol} ${range}`);
  const points = (data?.bars ?? []).map((bar) => ({ x: bar.at, y: bar.price }));
  return (
    <>
      <div role='tablist' className={cn('mt-3 flex border-b text-sm', LINE)}>
        {RANGES.map((one) => (
          <button
            key={one}
            role='tab'
            aria-selected={one === range}
            onClick={() => setRange(one)}
            className={cn(
              'h-10 min-w-12 border-b-2 px-3',
              one === range
                ? 'border-[#1a73e8] font-medium text-[#1a73e8] dark:border-[#8ab4f8] dark:text-[#8ab4f8]'
                : 'border-transparent'
            )}
          >
            {one}
          </button>
        ))}
      </div>
      <div className='mt-3 h-[180px]'>
        {points.length ? (
          <LineChart
            height={180}
            area
            yZero={false}
            strokeWidth={2}
            series={[{ name: symbol, points, color: up ? '#137333' : '#c5221f' }]}
            formatY={(y) => y.toFixed(digits)}
          />
        ) : (
          <p className={cn('pt-16 text-center text-sm', SOFT)}>
            {loading ? 'Loading the chart...' : 'No chart available right now.'}
          </p>
        )}
      </div>
    </>
  );
}

function Currency({ answer }: { answer: Extract<Answer, { kind: 'currency' }> }): React.JSX.Element | null {
  const [from, setFrom] = useState(answer.from);
  const [to, setTo] = useState(answer.to);
  const [amount, setAmount] = useState(String(answer.amount));
  const crypto = from === 'BTC' || from === 'ETH';
  const symbol = crypto ? `${from}-${to}` : `${from}${to}=X`;
  const { data, loading } = useLive(() => mirror.quotes([symbol]), symbol);
  const quote = data?.[0];
  const choose = (value: string, onChange: (code: string) => void, label: string): React.JSX.Element => (
    <select
      aria-label={label}
      className={cn(SELECT, LINE)}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {Object.entries(CURRENCY_NAMES).map(([code, name]) => (
        <option key={code} value={code} className='text-black'>
          {name}
        </option>
      ))}
    </select>
  );
  if (!quote && !loading && symbol === `${answer.from}${answer.to}=X`) return null;
  const sum = quote ? (Number(amount) || 0) * quote.price : null;
  return (
    <Card label='Currency converter'>
      <p className={cn('text-base', SOFT)}>
        {amount || 0} {CURRENCY_NAMES[from]} equals
      </p>
      <p className='text-[32px] leading-10'>
        {sum === null ? '...' : sum.toLocaleString('en-US', { maximumFractionDigits: sum < 10 ? 4 : 2 })}{' '}
        {CURRENCY_NAMES[to]}
      </p>
      <div className='mt-4 grid gap-2 @lg:grid-cols-2'>
        <div className='flex gap-2'>
          <input
            aria-label='Amount'
            inputMode='decimal'
            value={amount}
            onChange={(event) => setAmount(event.target.value.replace(',', '.'))}
            className={cn(SELECT, LINE, 'w-28')}
          />
          {choose(from, setFrom, 'From')}
        </div>
        {choose(to, setTo, 'To')}
      </div>
      {quote && <Curve symbol={symbol} up={quote.price >= quote.previousClose} digits={4} />}
      <p className={cn('mt-2 text-xs', SOFT)}>Market rate, delayed. Your bank uses its own.</p>
    </Card>
  );
}

const home = (): GeoPlace | undefined => player.get().me?.home;

function usePlace(name: string): { place: GeoPlace | undefined; loading: boolean } {
  const { data, loading } = useMirror(() => (name ? mirror.searchPlace(name) : null), [name]);
  return name ? { place: data?.[0], loading } : { place: home(), loading: false };
}
const nameOf = (place: GeoPlace): string =>
  [place.city || place.region, place.countryCode === 'US' ? place.region : place.country]
    .filter(Boolean)
    .join(', ');

function Time({ name }: { name: string }): React.JSX.Element | null {
  const now = useNow(1000);
  const { place } = usePlace(name);
  if (!place?.timezone) return null;
  const show = (options: Intl.DateTimeFormatOptions): string =>
    new Intl.DateTimeFormat('en-US', { timeZone: place.timezone, ...options }).format(now);
  const zone = new Intl.DateTimeFormat('en-US', { timeZone: place.timezone, timeZoneName: 'shortOffset' })
    .formatToParts(now)
    .find(({ type }) => type === 'timeZoneName')?.value;
  return (
    <Card label='Time'>
      <p className='text-[44px] leading-[52px]'>{show({ hour: 'numeric', minute: '2-digit' })}</p>
      <p className={cn('text-base', SOFT)}>
        {show({ weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })} ({zone})
      </p>
      <p className={cn('text-base', SOFT)}>Time in {nameOf(place)}</p>
    </Card>
  );
}

function Weather({ name }: { name: string }): React.JSX.Element | null {
  const { place, loading: placing } = usePlace(name);
  const { data, loading } = useMirror(
    () => (place ? mirror.weather(place.lat, place.lon) : null),
    [place?.lat, place?.lon]
  );
  const { units } = settings.use((s) => ({ units: s.units }));
  const [imperial, setImperial] = useState(
    units === 'imperial' || (units === 'auto' && home()?.countryCode === 'US')
  );
  const [day, setDay] = useState(0);
  const now = useNow(60_000);
  const [view, setView] = useState<'Temperature' | 'Precipitation'>('Temperature');
  const degrees = (c: number): number => Math.round(imperial ? c * 1.8 + 32 : c);
  const chosen = data?.daily[day];
  const hours = useMemo(
    () =>
      chosen ? (data?.hourly ?? []).filter(({ at }) => at >= chosen.at && at < chosen.at + 86_400_000) : [],
    [data, chosen]
  );
  if (!place && !placing) return null;
  if (!data || !place || !chosen)
    return loading || placing ? (
      <Card label='Weather'>
        <div className='h-64 animate-pulse rounded-xl bg-[#f1f3f4] dark:bg-[#303134]' />
      </Card>
    ) : null;
  const zone = place.timezone || undefined;
  const local = (at: number, options: Intl.DateTimeFormatOptions): string =>
    new Intl.DateTimeFormat('en-US', { timeZone: zone, ...options }).format(at);
  const code = day ? chosen.code : data.code;
  return (
    <Card label='Weather'>
      <p className={cn('text-sm', SOFT)}>
        Results for <span className={cn('font-medium', INK)}>{nameOf(place)}</span>
      </p>
      <div className='mt-3 flex items-center gap-4'>
        <SkyIcon code={code} isDay={day > 0 || data.isDay} size={64} />
        <p className='text-[52px] leading-none font-light'>{degrees(day ? chosen.maxC : data.tempC)}</p>
        <p className='-ml-2 self-start pt-1 text-base'>
          <button
            aria-pressed={!imperial}
            className={cn(imperial && SOFT)}
            onClick={() => setImperial(false)}
          >
            °C
          </button>{' '}
          |{' '}
          <button aria-pressed={imperial} className={cn(!imperial && SOFT)} onClick={() => setImperial(true)}>
            °F
          </button>
        </p>
        <div className={cn('hidden text-[13px] leading-5 @lg:block', SOFT)}>
          <p>Precipitation: {chosen.precipProb}%</p>
          <p>Humidity: {data.humidity}%</p>
          <p>
            Wind: {Math.round(imperial ? data.windKph * 0.621 : data.windKph)} {imperial ? 'mph' : 'km/h'}
          </p>
        </div>
        <div className='ml-auto text-right'>
          <p className='text-xl @3xl:text-2xl'>Weather</p>
          <p className={cn('text-sm', SOFT)}>
            {day
              ? local(chosen.at + 43_200_000, { weekday: 'long' })
              : local(now, { weekday: 'long', hour: 'numeric', minute: '2-digit' })}
          </p>
          <p className={cn('text-sm', SOFT)}>{SKY_LABEL[skyOf(code)]}</p>
        </div>
      </div>
      <div className='mt-3 flex gap-4 text-sm'>
        {(['Temperature', 'Precipitation'] as const).map((one) => (
          <button
            key={one}
            aria-pressed={one === view}
            onClick={() => setView(one)}
            className={cn(
              'h-9 border-b-[3px]',
              one === view ? 'border-[#fbbc04]' : cn('border-transparent', SOFT)
            )}
          >
            {one}
          </button>
        ))}
      </div>
      <LineChart
        height={120}
        area
        yZero={view === 'Precipitation'}
        yDomain={view === 'Precipitation' ? [0, 100] : undefined}
        series={[
          {
            name: view,
            color: view === 'Temperature' ? '#fbbc04' : '#1a73e8',
            points: hours.map((hour) => ({
              x: hour.at,
              y: view === 'Temperature' ? degrees(hour.tempC) : hour.precipProb
            }))
          }
        ]}
        formatX={(x) => local(x, { hour: 'numeric' })}
        formatY={(y) => `${Math.round(y)}${view === 'Temperature' ? '°' : '%'}`}
        empty={<p className={cn('py-10 text-center text-sm', SOFT)}>No hourly forecast for this day.</p>}
      />
      <div className='mt-3 flex gap-1 overflow-x-auto'>
        {data.daily.slice(0, 8).map((one, i) => (
          <button
            key={one.at}
            aria-pressed={i === day}
            onClick={() => setDay(i)}
            className={cn(
              'flex min-w-16 flex-1 flex-col items-center gap-1 rounded-lg py-2 text-[13px]',
              i === day && 'bg-[#f1f3f4] dark:bg-[#303134]'
            )}
          >
            {local(one.at + 43_200_000, { weekday: 'short' })}
            <SkyIcon code={one.code} isDay size={34} />
            <span>
              {degrees(one.maxC)}° <span className={SOFT}>{degrees(one.minC)}°</span>
            </span>
          </button>
        ))}
      </div>
    </Card>
  );
}

function Stock({ name }: { name: string }): React.JSX.Element | null {
  const { data: found } = useMirror(() => mirror.tickers(name), [name]);
  const symbol = found?.[0]?.symbol;
  const { data } = useLive(() => (symbol ? mirror.quotes([symbol]) : null), symbol ?? '');
  const quote = data?.[0];
  if (!quote) return null;
  const change = quote.price - quote.previousClose;
  const up = change >= 0;
  return (
    <Card label='Share price'>
      <p className={cn('text-sm', SOFT)}>Market summary &gt; {quote.name}</p>
      <p className='mt-1 text-[32px] leading-10'>
        {quote.price.toFixed(2)} <span className={cn('text-base', SOFT)}>{quote.currency}</span>
      </p>
      <p
        className={cn(
          'flex items-center gap-1 text-base',
          up ? 'text-[#137333] dark:text-[#81c995]' : 'text-[#c5221f] dark:text-[#f28b82]'
        )}
      >
        {up ? '+' : ''}
        {change.toFixed(2)} ({((change / quote.previousClose) * 100).toFixed(2)}%)
        <Icon name={up ? 'arrow_upward' : 'keyboard_arrow_down'} size={18} />
      </p>
      <p className={cn('mt-1 text-xs', SOFT)}>
        {quote.exchange}: {quote.symbol}. Delayed.
      </p>
      <Curve symbol={quote.symbol} up={up} digits={2} />
    </Card>
  );
}

/** What Google answers by itself. Renders nothing when the facts cannot be had. */
export function AnswerCard({ answer }: { answer: Answer }): React.JSX.Element | null {
  switch (answer.kind) {
    case 'calc':
      return <Calculator key={answer.expression} expression={answer.expression} />;
    case 'unit':
      return <Units key={`${answer.amount}${answer.from.id}${answer.to.id}`} answer={answer} />;
    case 'currency':
      return <Currency key={`${answer.amount}${answer.from}${answer.to}`} answer={answer} />;
    case 'time':
      return <Time name={answer.place} />;
    case 'weather':
      return <Weather key={answer.place} name={answer.place} />;
    case 'stock':
      return <Stock name={answer.name} />;
  }
}
