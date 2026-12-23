import { useEffect, useId, useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import { ArrowLeft, Check, ChevronDown, Pencil, PlaneTakeoff } from 'lucide-react';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { openUrl, toast } from '@/os/api';
import { PayWith } from '@/ui/pay-with';
import { Spinner } from '@/ui/spinner';
import { usd } from '@/world/money';
import { book, charterFor, entryRule, planesFor, roomsNear, wholePrice } from '../../engine/journey';
import { procedureFor, SOURCE, theCountry } from '../../engine/journey/entry';
import { CABIN } from '../../engine/journey/flights';
import { journeys, passport, permitFor, setPassport } from '../../engine/journey/state';
import { dateTime, localIso, parseLocal, spanText, timeOf } from '../../engine/localtime';
import { currentPlace, homePlace } from '../../engine/state';
import { visitOf } from '../../engine/visits';
import { FOCUS, LINE, LINK, Pill, Round, SOFT, SURFACE } from '../kit';
import { INPUT, TownField } from './field';
import { PASSPORTS } from './passports';
import type { Id, Ms } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';
import type { Place } from '@/contracts/outside';
import type { Room } from '../../engine/journey';
import type { EntryRule } from '../../engine/journey/entry';
import type { Cabin, Flight } from '../../engine/journey/flights';
import type { Payer, Permit } from '../../engine/journey/state';

const CABINS: Cabin[] = ['economy', 'premium', 'business', 'first', 'charter'];
const dayOf = (at: Ms, zone: string): string => localIso(at, zone).slice(0, 10);

export function Block({
  title,
  aside,
  children
}: {
  title: string;
  aside?: React.ReactNode;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <section className={cn('border-b px-5 py-5', LINE)}>
      <div className='mb-3 flex items-baseline justify-between gap-3'>
        <h2 className='text-[17px] font-medium'>{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** '(+1)', when it lands on another day than it left. */
export const dayShift = (from: Ms, fromZone: string, to: Ms, toZone: string): string => {
  const days = Math.round((Date.parse(dayOf(to, toZone)) - Date.parse(dayOf(from, fromZone))) / DAY);
  return days ? ` (${days > 0 ? '+' : ''}${days})` : '';
};

function FlightRow({
  flight,
  cabin,
  from,
  to,
  chosen,
  day,
  late,
  onPick
}: {
  flight: Flight;
  cabin: Cabin;
  from: string;
  to: string;
  chosen: boolean;
  /** The day that was asked for: another one is said. */
  day: string;
  late?: boolean;
  onPick: () => void;
}): React.JSX.Element {
  const price = flight.fares[cabin] ?? flight.fares.economy;
  const change = flight.segments.length > 1 ? flight.segments[0].toCity : null;
  return (
    <button
      type='button'
      role='radio'
      aria-checked={chosen}
      onClick={onPick}
      className={cn(
        'flex w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left',
        FOCUS,
        chosen ? 'border-[#007b8b] bg-[#e9fafd] dark:border-[#7fd6e3] dark:bg-[#0b343b]' : LINE
      )}
    >
      <span className='min-w-0 flex-1'>
        <span className='block text-[16px] font-medium tabular-nums'>
          {dayOf(flight.departAt, from) !== day &&
            `${dateTime(flight.departAt, from).replace(/,[^,]*$/, '')}, `}
          {timeOf(flight.departAt, from)} to {timeOf(flight.arriveAt, to)}
          {dayShift(flight.departAt, from, flight.arriveAt, to)}
        </span>
        <span className={cn('block truncate text-[13px]', SOFT)}>
          {flight.segments[0].carrier === 'Charter'
            ? 'Leaves when you like'
            : flight.segments.map(({ number }) => number).join(', ')}{' '}
          · {spanText(flight.arriveAt - flight.departAt)} · {change ? `1 change, ${change}` : 'direct'}
        </span>
        {late && (
          <span className='block text-[13px] text-[#b3261e] dark:text-[#f28b82]'>
            Too late for your appointment
          </span>
        )}
      </span>
      <span className='shrink-0 text-[15px] font-medium tabular-nums'>{price ? usd(price) : ''}</span>
    </button>
  );
}

const Field = ({ label, children }: { label: string; children: React.ReactNode }): React.JSX.Element => (
  <label className='block min-w-0 flex-1'>
    <span className={cn('mb-1.5 block text-[13px] font-medium', SOFT)}>{label}</span>
    {children}
  </label>
);

const grantedFor = (country: string, holder: string): Permit | undefined => {
  const permit = permitFor(country, clock.now(), holder);
  return permit?.status === 'granted' ? permit : undefined;
};

/** What the border wants, for this passport. */
function Entry({ country, rule }: { country: string; rule: EntryRule | null }): React.JSX.Element {
  const holder = journeys.use((s) => s.passport) ?? passport();
  const procedure = rule && procedureFor(rule.need, country);
  const name = theCountry(country);
  const granted = grantedFor(country, holder);
  const text = !rule
    ? 'Looking it up'
    : rule.need === 'none'
      ? holder === country
        ? 'Your own country: you just walk in.'
        : `No visa needed${rule.days ? ` for up to ${rule.days} days` : ''}.`
      : rule.need === 'on_arrival'
        ? 'You get a visa on arrival.'
        : rule.need === 'barred'
          ? `${name.replace(/^the/, 'The')} does not let in holders of this passport.`
          : rule.need === 'unknown'
            ? `Not sure what ${name} wants. Ask its embassy before you go.`
            : granted
              ? `You have a ${granted.name}${granted.validUntil ? `, good until ${new Date(granted.validUntil).toLocaleDateString('en-US', { dateStyle: 'medium' })}` : ''}.`
              : `You need this first: ${procedure?.name}. ${usd(procedure?.feeCents ?? 0)}, usually ${spanText(procedure?.takes[0] ?? 0)} to ${spanText(procedure?.takes[1] ?? 0)}. You can apply as soon as the trip is booked.`;
  return (
    <Block
      title={`Getting into ${theCountry(country)}`}
      aside={
        rule && (
          <button type='button' className={cn('text-[13px]', LINK)} onClick={() => openUrl(SOURCE.url)}>
            Source
          </button>
        )
      }
    >
      <p className='text-[15px]'>{text}</p>
      <div className='mt-3'>
        <Field label='Your passport'>
          <span className='relative block'>
            <ChevronDown size={18} className={cn('pointer-events-none absolute top-[15px] right-4', SOFT)} />
            <select
              value={holder}
              className={cn(INPUT, 'appearance-none pr-10')}
              onChange={(event) => setPassport(event.target.value)}
            >
              {PASSPORTS.map(({ code, name: label }) => (
                <option key={code} value={code} className='text-black'>
                  {label}
                </option>
              ))}
            </select>
          </span>
        </Field>
      </div>
      {rule && (
        <p className={cn('mt-2 text-[12.5px]', SOFT)}>
          {SOURCE.name}. Rules change; the embassy has the last word.
        </p>
      )}
    </Block>
  );
}

export function PlanTrip({
  visitId,
  companyId,
  place,
  onBack,
  onBooked
}: {
  visitId?: Id;
  companyId?: Id;
  place?: Place;
  onBack: () => void;
  onBooked: (id: Id) => void;
}): React.JSX.Element {
  const visit = visitOf(visitId);
  const [from] = useState(currentPlace);
  const [to, setTo] = useState<Place | null>(visit?.place ?? place ?? null);
  // Whoever has an appointment flies the day before it.
  const [leave, setLeave] = useState(() =>
    dayOf(
      Math.max(clock.now() + 2 * HOUR, visit?.at ? visit.at - 1.6 * DAY : clock.now() + DAY),
      from.timezone
    )
  );
  const [home, setHome] = useState(() =>
    dayOf(visit?.at ? visit.at + DAY : clock.now() + 4 * DAY, from.timezone)
  );
  const dated = useRef(false);
  const chooseDay = (day: string, set: (day: string) => void): void => {
    if (!day) return;
    dated.current = true;
    set(day);
  };
  const [oneWay, setOneWay] = useState(false);
  const [cabin, setCabin] = useState<Cabin>('economy');
  const [picked, setPicked] = useState<{ out?: string; back?: string }>({});
  const [rooms, setRooms] = useState<{ for: Id; rooms: Room[] } | null>(null);
  const [room, setRoom] = useState<Id | 'none' | null>(null);
  const [rule, setRule] = useState<{ for: string; rule: EntryRule } | null>(null);
  const [purpose, setPurpose] = useState(visit ? visit.title : '');
  const firms = tryService('hq')?.firms() ?? [];
  const [who, setWho] = useState<Id | 'me'>(companyId ?? (visit && firms[0] ? firms[0].id : 'me'));
  const [source, setSource] = useState<PaySource | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const form = useId();
  const holder = journeys.use((s) => s.passport) ?? passport();

  const today = dayOf(clock.now(), from.timezone);
  const outFlights = useMemo(() => {
    const day = to && parseLocal(`${leave}T05:00`, from.timezone);
    if (!to || !day) return [];
    if (cabin === 'charter') {
      const jet = charterFor(from, to, day + 4 * HOUR, clock.now());
      return jet ? [jet] : [];
    }
    return planesFor(from, to, day);
  }, [to, leave, from, cabin]);
  const out = outFlights.find(({ id }) => id === picked.out) ?? bestOut(outFlights, visit?.at);
  const backFlights = useMemo(() => {
    const day = to && !oneWay && parseLocal(`${home}T06:00`, to.timezone);
    if (!to || !day) return [];
    if (cabin === 'charter') {
      const jet = charterFor(to, from, day + 5 * HOUR, clock.now());
      return jet ? [jet] : [];
    }
    return planesFor(to, from, day);
  }, [to, home, oneWay, from, cabin]);
  const back = oneWay
    ? undefined
    : (backFlights.find(({ id }) => id === picked.back) ?? backFlights[Math.min(1, backFlights.length - 1)]);
  const wrongWay = !!out && !!back && back.departAt < out.arriveAt;

  useEffect(() => {
    if (!to) return;
    let gone = false;
    void roomsNear(to)
      .catch(() => [])
      .then((found) => gone || setRooms({ for: to.id, rooms: found }));
    return () => void (gone = true);
  }, [to]);
  // Nobody asks somebody for a visa who lives there.
  const abroad = !!to && ![from.countryCode, homePlace().countryCode].includes(to.countryCode);
  const crossing = `${holder}:${to?.countryCode ?? ''}`;
  useEffect(() => {
    if (!to?.countryCode || !abroad) return;
    let gone = false;
    void entryRule(holder, to.countryCode).then((found) => {
      if (gone) return;
      setRule({ for: crossing, rule: found });
      const answer = procedureFor(found.need, to.countryCode)?.takes[1];
      // A day nobody chose yet is one by which the permit has usually come.
      if (!answer || visitId || dated.current || grantedFor(to.countryCode, holder)) return;
      setLeave(dayOf(clock.now() + answer + 2 * DAY, from.timezone));
      setHome(dayOf(clock.now() + answer + 5 * DAY, from.timezone));
    });
    return () => void (gone = true);
  }, [to, holder, abroad, crossing, visitId, from.timezone]);

  const entry: EntryRule | null = abroad ? (rule?.for === crossing ? rule.rule : null) : { need: 'none' };
  const near = rooms && rooms.for === to?.id ? rooms.rooms : null;
  const bed =
    room === 'none'
      ? undefined
      : (near?.find(({ place }) => place.id === room) ?? near?.[Math.floor((near.length - 1) / 2)]);
  const nights = out
    ? Math.max(
        1,
        back
          ? Math.round(
              (Date.parse(dayOf(back.departAt, to!.timezone)) -
                Date.parse(dayOf(out.arriveAt, to!.timezone))) /
                DAY
            )
          : 2
      )
    : 1;
  const stay = bed &&
    out && { place: bed.place, from: out.arriveAt + HOUR, nights, nightCents: bed.nightCents };
  const total = out
    ? wholePrice({ out, outCabin: seatIn(out, cabin), back, backCabin: back && seatIn(back, cabin), stay })
    : 0;
  const firm = firms.find(({ id }) => id === who);
  const needsSource = !firm || firm.own;

  const buy = (): void => {
    if (!to || !out) return;
    if (needsSource && !source) return setProblem('Choose how to pay.');
    const payer: Payer = firm
      ? { kind: 'firm', companyId: firm.id, name: firm.name, ...(firm.own && source && { source }) }
      : { kind: 'own', source: source! };
    const done = book({
      to,
      purpose,
      ...(visitId && { visitId }),
      out,
      outCabin: seatIn(out, cabin),
      ...(back && { back, backCabin: seatIn(back, cabin) }),
      ...(stay && { stay }),
      payer,
      entry: entry ?? { need: 'unknown' }
    });
    if (!done.ok) return setProblem(done.message);
    toast('Trip booked');
    onBooked(done.journey.id);
  };

  return (
    <div className={cn('absolute inset-0 flex flex-col font-google', SURFACE)}>
      <header className='flex items-center gap-3 px-3 py-3'>
        <Round flat label='Back' onClick={onBack}>
          <ArrowLeft size={22} />
        </Round>
        <h1 className='text-[21px] font-medium'>Plan a trip</h1>
      </header>
      <div className='min-h-0 flex-1 overflow-y-auto'>
        <div className='mx-auto max-w-[620px] pb-6'>
          <Block title='Where to'>
            {to ? (
              <div className='flex items-center gap-3'>
                <div className='min-w-0 flex-1'>
                  <p className='truncate text-[19px] font-medium'>{to.name}</p>
                  <p className={cn('truncate text-[14px]', SOFT)}>
                    {[...new Set([to.address, to.city, to.country])]
                      .filter((one) => one && one !== to.name)
                      .join(', ')}
                  </p>
                  {visit?.at && (
                    <p className='mt-1 text-[14px]'>
                      {visit.title}, {dateTime(visit.at, visit.place.timezone)} there
                    </p>
                  )}
                </div>
                {!visit && (
                  <Round flat label='Change where to' onClick={() => setTo(null)}>
                    <Pencil size={18} />
                  </Round>
                )}
              </div>
            ) : (
              <TownField label='Where to' placeholder='Town or company' autoFocus onPick={setTo} />
            )}
          </Block>
          {to && (
            <>
              <Block title='When'>
                <div className='flex gap-3'>
                  <Field label='Leave'>
                    <input
                      type='date'
                      value={leave}
                      min={today}
                      className={INPUT}
                      onChange={(event) => chooseDay(event.target.value, setLeave)}
                    />
                  </Field>
                  {!oneWay && (
                    <Field label='Come back'>
                      <input
                        type='date'
                        value={home}
                        min={leave}
                        className={INPUT}
                        onChange={(event) => chooseDay(event.target.value, setHome)}
                      />
                    </Field>
                  )}
                </div>
                <label className='mt-3 flex h-11 items-center gap-3 text-[15px]'>
                  <input
                    type='checkbox'
                    checked={oneWay}
                    className='size-5 accent-[#007b8b]'
                    onChange={(event) => setOneWay(event.target.checked)}
                  />
                  One way only
                </label>
              </Block>
              {abroad && <Entry country={to.countryCode} rule={entry} />}
              <Block title='Flights'>
                <div
                  className='no-scrollbar -mx-5 mb-3 flex gap-2 overflow-x-auto px-5'
                  role='radiogroup'
                  aria-label='Class'
                >
                  {CABINS.filter(
                    (one) => one === 'charter' || !out || cabin === 'charter' || out.fares[one]
                  ).map((one) => (
                    <button
                      key={one}
                      type='button'
                      role='radio'
                      aria-checked={cabin === one}
                      onClick={() => setCabin(one)}
                      className={cn(
                        'flex h-10 shrink-0 items-center gap-1.5 rounded-full px-4 text-[14px] font-medium',
                        FOCUS,
                        cabin === one
                          ? 'bg-[#d2f7ff] text-[#00545f] dark:bg-[#004f59] dark:text-[#b5f1fd]'
                          : cn('border', LINE)
                      )}
                    >
                      {cabin === one && <Check size={15} />}
                      {CABIN[one]}
                    </button>
                  ))}
                </div>
                {outFlights.length ? (
                  <div className='space-y-2' role='radiogroup' aria-label='Flight there'>
                    {outFlights.map((flight) => (
                      <FlightRow
                        key={flight.id}
                        flight={flight}
                        cabin={cabin}
                        from={from.timezone}
                        to={to.timezone}
                        chosen={flight.id === out?.id}
                        day={leave}
                        late={!!visit?.at && flight.arriveAt > visit.at - 1.5 * HOUR}
                        onPick={() => setPicked((s) => ({ ...s, out: flight.id }))}
                      />
                    ))}
                  </div>
                ) : (
                  <p className={cn('text-[15px]', SOFT)}>
                    No plane goes from {from.city || from.name} to {to.city || to.name}. It is close enough
                    for a train or a cab: open it on the map and tap Directions.
                  </p>
                )}
                {!oneWay && backFlights.length > 0 && (
                  <>
                    <h3 className='mt-5 mb-2 text-[15px] font-medium'>Back</h3>
                    <div className='space-y-2' role='radiogroup' aria-label='Flight back'>
                      {backFlights.map((flight) => (
                        <FlightRow
                          key={flight.id}
                          flight={flight}
                          cabin={cabin}
                          from={to.timezone}
                          to={from.timezone}
                          chosen={flight.id === back?.id}
                          day={home}
                          onPick={() => setPicked((s) => ({ ...s, back: flight.id }))}
                        />
                      ))}
                    </div>
                  </>
                )}
              </Block>
              {out && (
                <Block
                  title='Hotel'
                  aside={
                    <span className={cn('text-[13px]', SOFT)}>
                      {nights} {nights === 1 ? 'night' : 'nights'}
                    </span>
                  }
                >
                  {!near ? (
                    <Spinner className='size-5' />
                  ) : (
                    <div className='space-y-2' role='radiogroup' aria-label='Hotel'>
                      {near.map(({ place, nightCents }) => (
                        <button
                          key={place.id}
                          type='button'
                          role='radio'
                          aria-checked={bed?.place.id === place.id}
                          onClick={() => setRoom(place.id)}
                          className={cn(
                            'flex w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left',
                            FOCUS,
                            bed?.place.id === place.id
                              ? 'border-[#007b8b] bg-[#e9fafd] dark:border-[#7fd6e3] dark:bg-[#0b343b]'
                              : LINE
                          )}
                        >
                          <span className='min-w-0 flex-1'>
                            <span className='block truncate text-[15px] font-medium'>{place.name}</span>
                            <span className={cn('block truncate text-[13px]', SOFT)}>
                              {place.address ?? place.city}
                            </span>
                          </span>
                          <span className='shrink-0 text-right text-[15px] tabular-nums'>
                            {usd(nightCents)}
                            <span className={cn('block text-[12px]', SOFT)}>a night</span>
                          </span>
                        </button>
                      ))}
                      <button
                        type='button'
                        role='radio'
                        aria-checked={room === 'none' || !near.length}
                        onClick={() => setRoom('none')}
                        className={cn(
                          'w-full rounded-2xl border px-4 py-3 text-left text-[15px]',
                          FOCUS,
                          room === 'none' || !near.length
                            ? 'border-[#007b8b] bg-[#e9fafd] dark:border-[#7fd6e3] dark:bg-[#0b343b]'
                            : LINE
                        )}
                      >
                        No hotel
                      </button>
                    </div>
                  )}
                </Block>
              )}
              {out && (
                <Block title='Who pays'>
                  {firms.length > 0 && (
                    <div className='mb-3 flex flex-wrap gap-2' role='radiogroup' aria-label='Who pays'>
                      {[{ id: 'me', name: 'I do' }, ...firms].map(({ id, name }) => (
                        <button
                          key={id}
                          type='button'
                          role='radio'
                          aria-checked={who === id}
                          onClick={() => {
                            setWho(id);
                            setProblem(null);
                          }}
                          className={cn(
                            'flex h-11 items-center gap-1.5 rounded-full px-4 text-[14.5px] font-medium',
                            FOCUS,
                            who === id
                              ? 'bg-[#d2f7ff] text-[#00545f] dark:bg-[#004f59] dark:text-[#b5f1fd]'
                              : cn('border', LINE)
                          )}
                        >
                          {who === id && <Check size={15} />}
                          {name}
                        </button>
                      ))}
                    </div>
                  )}
                  {needsSource && (
                    <PayWith
                      variant='select'
                      autoSelect
                      value={source}
                      onChange={setSource}
                      label={firm ? `Account ${firm.name} pays with` : 'Pay with'}
                    />
                  )}
                  <div className='mt-3'>
                    <Field label={firm ? 'What the company pays for' : 'What for (if you like)'}>
                      <input
                        id={`${form}-purpose`}
                        value={purpose}
                        maxLength={200}
                        placeholder={firm ? 'Signing with a customer' : 'A few days off'}
                        className={INPUT}
                        onChange={(event) => setPurpose(event.target.value)}
                      />
                    </Field>
                  </div>
                  {firm && !firm.own && (
                    <p className={cn('mt-2 text-[13px]', SOFT)}>
                      It goes into the books of {firm.name}. The board can read it.
                    </p>
                  )}
                </Block>
              )}
            </>
          )}
        </div>
      </div>
      {to && out && (
        <footer className={cn('border-t px-5 pt-3 pb-4', LINE)}>
          <div className='mx-auto max-w-[620px]'>
            {(problem || wrongWay) && (
              <p role='alert' className='mb-2 text-[14px] text-[#b3261e] dark:text-[#f28b82]'>
                {wrongWay ? 'You would fly back before you are there. Choose a later day.' : problem}
              </p>
            )}
            <div className='flex items-center gap-4'>
              <p className='min-w-0 flex-1'>
                <span className='block text-[21px] font-medium tabular-nums'>{usd(total)}</span>
                <span className={cn('block text-[12.5px]', SOFT)}>
                  {back ? 'there and back' : 'one way'}
                  {stay ? ', with hotel' : ''}
                </span>
              </p>
              <Pill
                tone='primary'
                className='h-12 px-6 text-[15.5px]'
                icon={<PlaneTakeoff size={19} />}
                disabled={wrongWay || (abroad && !entry) || entry?.need === 'barred' || !near}
                onClick={buy}
              >
                Book
              </Pill>
            </div>
          </div>
        </footer>
      )}
    </div>
  );
}

/** Not every plane has every cabin. */
const seatIn = (flight: Flight, cabin: Cabin): Cabin =>
  flight.fares[cabin] ? cabin : flight.fares.charter ? 'charter' : 'economy';

/** A night's sleep before an appointment if one can have it, else the last one that is in time. Without one the second of the day: nobody likes the first. */
function bestOut(flights: Flight[], due?: Ms): Flight | undefined {
  if (due === undefined) return flights[Math.min(1, flights.length - 1)];
  const before = (ms: Ms): Flight | undefined => flights.filter(({ arriveAt }) => arriveAt < due - ms).at(-1);
  return before(14 * HOUR) ?? before(3 * HOUR) ?? flights[0];
}
