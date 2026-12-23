import { useState } from 'react';
import cn from 'clsx';
import {
  ArrowLeft,
  Bed,
  Building2,
  CalendarClock,
  CornerUpRight,
  FileCheck,
  Plane,
  PlaneTakeoff,
  Wallet
} from 'lucide-react';
import { DAY, HOUR, MINUTE, useNow } from '@/kernel/clock';
import { openApp, toast } from '@/os/api';
import { Dialog } from '@/ui/dialog';
import { SimMark } from '@/ui/sim-mark';
import { usd } from '@/world/money';
import {
  applyFor,
  callOffTrip,
  checkIn,
  leaveAt,
  papers,
  planesFor,
  rebook,
  setOffFor,
  worthNow
} from '../../engine/journey';
import { procedureFor, theCountry } from '../../engine/journey/entry';
import { CABIN } from '../../engine/journey/flights';
import { hostsIn, officePlace } from '../../engine/journey/hosts';
import { departure, journeys, nextWay, segmentsOf } from '../../engine/journey/state';
import { capital, dateTime, spanText, timeOf } from '../../engine/localtime';
import { currentPlace, outside, sameArea } from '../../engine/state';
import { isThere, visitOf } from '../../engine/visits';
import { LINE, Pill, Round, SOFT, SURFACE } from '../kit';
import { SkipAhead } from '../skip-ahead';
import { Block, dayShift } from './plan';
import { INPUT } from './field';
import type { Id, Ms } from '@/contracts/common';
import type { Place } from '@/contracts/outside';
import type { Journey, Way } from '../../engine/journey/state';

const BAD = 'text-[#b3261e] dark:text-[#f28b82]';
const GOOD = 'text-[#188038] dark:text-[#81c995]';

function TicketCard({
  journey,
  way,
  now
}: {
  journey: Journey;
  way: Way;
  now: Ms;
}): React.JSX.Element | null {
  const ticket = journey[way];
  if (!ticket) return null;
  const [from, to] = way === 'out' ? [journey.from, journey.to] : [journey.to, journey.from];
  const state = {
    booked: ticket.checkedInAt ? 'Checked in' : now > departure(ticket) - DAY ? 'Check-in is open' : 'Booked',
    left: 'On the way',
    flown: 'Done',
    missed: 'Missed',
    cancelled: 'Cancelled'
  }[ticket.status];
  const segments = segmentsOf(ticket);
  return (
    <div
      className={cn(
        'rounded-[20px] border',
        LINE,
        (ticket.status === 'flown' || ticket.status === 'cancelled') && 'opacity-60'
      )}
    >
      <div className='flex items-center justify-between gap-3 px-4 pt-3.5'>
        <p className='truncate text-[14px] font-medium'>
          {segments[0].carrier === 'Charter' ? 'Private jet' : segments[0].carrier}
        </p>
        <p
          className={cn(
            'text-[13px] font-medium',
            ticket.status === 'missed' ? BAD : ticket.checkedInAt ? GOOD : SOFT
          )}
        >
          {state}
        </p>
      </div>
      {segments.map((one, i) => {
        const [here, there] = [i ? null : from.timezone, i === segments.length - 1 ? to.timezone : null];
        return (
          <div key={one.number} className='flex items-center gap-3 px-4 py-3'>
            <div className='w-[92px]'>
              <p className='text-[25px] leading-7 font-medium tracking-tight'>{one.from}</p>
              <p className={cn('text-[13px] tabular-nums', SOFT)}>
                {here ? timeOf(one.departAt, here) : one.fromCity}
              </p>
            </div>
            <div className='min-w-0 flex-1 text-center'>
              <Plane size={18} className={cn('mx-auto rotate-45', SOFT)} aria-hidden />
              <p className={cn('mt-1 truncate text-[12.5px]', SOFT)}>
                {one.number} · {spanText(one.arriveAt - one.departAt)}
              </p>
            </div>
            <div className='w-[92px] text-right'>
              <p className='text-[25px] leading-7 font-medium tracking-tight'>{one.to}</p>
              <p className={cn('text-[13px] tabular-nums', SOFT)}>
                {there
                  ? `${timeOf(one.arriveAt, there)}${dayShift(departure(ticket), from.timezone, one.arriveAt, there)}`
                  : one.toCity}
              </p>
            </div>
          </div>
        );
      })}
      <div className={cn('mx-4 border-t border-dashed', LINE)} />
      <p className={cn('px-4 py-3 text-[13.5px]', SOFT)}>
        {dateTime(departure(ticket), from.timezone)} · {CABIN[ticket.cabin]}, seat {ticket.seat} · gate{' '}
        {ticket.gate}
      </p>
      {ticket.delayMs > 0 && ticket.status !== 'cancelled' && (
        <p className={cn('px-4 pb-3 text-[14px]', BAD)}>
          {spanText(ticket.delayMs)} late: {ticket.delayWhy}.
        </p>
      )}
    </div>
  );
}

/** Everything about one trip, and the one thing to do next on top. */
export function TripPage({
  id,
  onBack,
  onGo,
  onVisit,
  onOutside
}: {
  id: Id;
  onBack: () => void;
  onGo: (place: Place) => void;
  onVisit: (id: Id) => void;
  onOutside: () => void;
}): React.JSX.Element {
  const now = useNow(1000);
  const journey = journeys.use((s) => s.items.find((one) => one.id === id));
  journeys.use((s) => s.permits);
  const trip = outside.use((s) => s.trip);
  const [reason, setReason] = useState('');
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [looking, setLooking] = useState(false);
  if (!journey)
    return (
      <div className={cn('absolute inset-0 grid place-items-center font-google', SURFACE)}>
        <div className='px-6 text-center'>
          <p className='text-[17px]'>This trip is not there any more.</p>
          <Pill className='mt-4' onClick={onBack}>
            All trips
          </Pill>
        </div>
      </div>
    );
  const way = nextWay(journey);
  const ticket = way && journey[way];
  const here = currentPlace();
  const run = (result: { ok: true } | { ok: false; message: string }): boolean => {
    setProblem(result.ok ? null : result.message);
    return result.ok;
  };
  const allowed = way ? papers(journey, way) : { ok: true };
  const procedure = procedureFor(journey.entry.need, journey.entry.country);
  const visit = visitOf(journey.visitId);
  const thereNow = !trip && journey.out.status === 'flown' && sameArea(here, journey.to);
  const go = ticket ? leaveAt(ticket, here) : 0;
  const hosts = thereNow ? hostsIn(journey.to) : [];
  const total =
    journey.out.fareCents +
    (journey.back?.fareCents ?? 0) +
    (journey.stay ? journey.stay.nightCents * journey.stay.nights : 0);

  return (
    <div className={cn('absolute inset-0 flex flex-col font-google', SURFACE)}>
      <header className='flex items-center gap-3 px-3 py-3'>
        <Round flat label='Back' onClick={onBack}>
          <ArrowLeft size={22} />
        </Round>
        <div className='min-w-0'>
          <h1 className='truncate text-[21px] leading-6 font-medium'>{journey.to.city || journey.to.name}</h1>
          <p className={cn('truncate text-[13px]', SOFT)}>
            Booking {journey.code}
            {journey.purpose && ` · ${journey.purpose}`}
          </p>
        </div>
      </header>
      <div className='min-h-0 flex-1 overflow-y-auto'>
        <div className='mx-auto max-w-[620px] pb-8'>
          <section className={cn('border-b px-5 pb-5', LINE)}>
            {journey.status === 'cancelled' ? (
              <p className='text-[17px]'>You called this trip off.</p>
            ) : trip?.journey?.id === id ? (
              <>
                <p className='text-[17px]'>You are on your way.</p>
                <Pill
                  tone='primary'
                  className='mt-3 h-12 w-full text-[15.5px]'
                  icon={<Plane size={18} />}
                  onClick={onOutside}
                >
                  See where you are
                </Pill>
              </>
            ) : ticket?.status === 'missed' ? (
              <>
                <p className='text-[17px]'>{ticket.segments[0].number} left without you.</p>
                <Pill
                  tone='primary'
                  className='mt-3 h-12 w-full text-[15.5px]'
                  onClick={() => setLooking(true)}
                >
                  Take another plane
                </Pill>
              </>
            ) : ticket && !allowed.ok ? (
              <Permission
                journey={journey}
                why={allowed.why!}
                now={now}
                reason={reason}
                onReason={setReason}
                onApply={() => run(applyFor(id, reason)) && toast('Application sent')}
              />
            ) : ticket ? (
              <>
                <p className='text-[17px]'>
                  {now >= go - HOUR
                    ? `Leave now. ${ticket.segments[0].number} goes at ${timeOf(departure(ticket), here.timezone)}.`
                    : `Leave ${here.kind === 'home' ? 'home' : here.name} ${dateTime(go, here.timezone)}.`}
                </p>
                <p className={cn('mt-0.5 text-[14px]', SOFT)}>
                  {now < go - HOUR
                    ? `That is in ${spanText(go - now)}. The plane goes ${dateTime(departure(ticket), here.timezone)}.`
                    : 'Cab, airport, plane and the way in follow by themselves.'}
                </p>
                <div className='mt-3 flex flex-col gap-2'>
                  {now >= go - 3 * HOUR ? (
                    <Pill
                      tone='primary'
                      className='h-12 w-full text-[15.5px]'
                      icon={<PlaneTakeoff size={18} />}
                      disabled={!!trip}
                      onClick={() => run(setOffFor(id, way)) && onOutside()}
                    >
                      Go to the airport
                    </Pill>
                  ) : (
                    <SkipAhead
                      to={go}
                      label='Skip to when you have to leave'
                      className='h-12 w-full text-[15.5px]'
                    />
                  )}
                  {!ticket.checkedInAt ? (
                    <Pill
                      tone='outline'
                      className='h-12 w-full text-[15.5px]'
                      icon={<FileCheck size={18} />}
                      disabled={now < departure(ticket) - DAY}
                      onClick={() => run(checkIn(id, way)) && toast('Your boarding pass is in the Wallet')}
                    >
                      {now < departure(ticket) - DAY
                        ? `Check-in opens ${dateTime(departure(ticket) - DAY, here.timezone)}`
                        : 'Check in'}
                    </Pill>
                  ) : (
                    <Pill
                      tone='outline'
                      className='h-12 w-full text-[15.5px]'
                      icon={<Wallet size={18} />}
                      onClick={() =>
                        openApp('wallet', `/pass/${encodeURIComponent(`boarding:${id}:${way}`)}`)
                      }
                    >
                      Boarding pass
                    </Pill>
                  )}
                </div>
              </>
            ) : (
              <p className='text-[17px]'>
                {journey.status === 'done'
                  ? 'You are back from this trip.'
                  : `You are in ${here.city || here.name}.`}
              </p>
            )}
            {problem && (
              <p role='alert' className={cn('mt-3 text-[14px]', BAD)}>
                {problem}
              </p>
            )}
          </section>
          {(thereNow || visit) && (
            <Block
              title={
                thereNow
                  ? `In ${journey.to.city || journey.to.name}, ${timeOf(now, journey.to.timezone)}`
                  : 'What it is for'
              }
            >
              <div className='space-y-2'>
                {visit && (
                  <Line
                    icon={<CalendarClock size={20} />}
                    title={visit.title}
                    sub={[
                      visit.at !== undefined && `${dateTime(visit.at, visit.place.timezone)} there`,
                      visit.place.address ?? visit.place.name
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                    onOpen={() => onVisit(visit.id)}
                  />
                )}
                {thereNow && journey.stay && !isThere(journey.stay.place) && (
                  <Line
                    icon={<Bed size={20} />}
                    title={journey.stay.place.name}
                    sub='Your hotel'
                    onOpen={() => onGo(journey.stay!.place)}
                  />
                )}
                {hosts.map((host) => (
                  <Line
                    key={host.id}
                    icon={<Building2 size={20} />}
                    title={host.name}
                    sub='Has its head office here. You can walk in.'
                    onOpen={() =>
                      void officePlace(host.id).then((place) =>
                        place ? onGo(place) : toast('Nobody knows the street')
                      )
                    }
                  />
                ))}
              </div>
            </Block>
          )}
          <Block title='Flights'>
            <div className='space-y-3'>
              <TicketCard journey={journey} way='out' now={now} />
              <TicketCard journey={journey} way='back' now={now} />
            </div>
          </Block>
          {journey.stay && (
            <Block title='Hotel'>
              <p className='text-[15.5px] font-medium'>{journey.stay.place.name}</p>
              <p className={cn('text-[14px]', SOFT)}>
                {journey.stay.nights} {journey.stay.nights === 1 ? 'night' : 'nights'} from{' '}
                {dateTime(journey.stay.from, journey.to.timezone)}, {usd(journey.stay.nightCents)} a night
              </p>
            </Block>
          )}
          <Block title='Paid'>
            <p className='text-[15.5px]'>
              {usd(total)} {journey.payer.kind === 'firm' ? `by ${journey.payer.name}` : 'by you'}
            </p>
            {procedure && (
              <p className={cn('mt-1 text-[14px]', SOFT)}>
                {theCountry(journey.entry.country).replace(/^the/, 'The')} wants: {procedure.name}
              </p>
            )}
            {way && trip?.journey?.id !== id && (
              <div className='mt-4 flex flex-wrap gap-2'>
                {ticket?.status === 'booked' && (
                  <Pill tone='outline' onClick={() => setLooking(true)}>
                    Change the flight
                  </Pill>
                )}
                <Pill tone='outline' onClick={() => setAsking(true)}>
                  Call off the trip
                </Pill>
              </div>
            )}
          </Block>
          <p className={cn('flex items-center gap-1.5 px-5 pt-4 text-[12.5px]', SOFT)}>
            <SimMark provenance='simulated' /> Flights and prices are invented for this world. Nothing is
            really booked.
          </p>
        </div>
      </div>
      <Dialog
        open={asking}
        onClose={() => setAsking(false)}
        label='Call off the trip'
        className={cn('w-full max-w-[360px] rounded-[28px] p-6 font-google', SURFACE)}
      >
        <h2 className='text-[22px] font-medium'>Call off the trip?</h2>
        <p className={cn('mt-2 text-[14.5px]', SOFT)}>
          {usd(worthNow(journey, now))} of {usd(total)} comes back.
          {visit?.status === 'open' && ' The appointment stays until you call it off there.'}
        </p>
        <div className='mt-6 flex flex-col gap-2'>
          <Pill tone='danger' onClick={() => (run(callOffTrip(id)), setAsking(false))}>
            Call it off
          </Pill>
          <Pill tone='outline' onClick={() => setAsking(false)}>
            Keep it
          </Pill>
        </div>
      </Dialog>
      {way && <OtherPlanes open={looking} journey={journey} way={way} onClose={() => setLooking(false)} />}
    </div>
  );
}

function Line({
  icon,
  title,
  sub,
  onOpen
}: {
  icon: React.ReactNode;
  title: string;
  sub: string;
  onOpen: () => void;
}): React.JSX.Element {
  return (
    <button
      type='button'
      onClick={onOpen}
      className={cn(
        'flex w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left hover:bg-black/3 dark:hover:bg-white/4',
        LINE
      )}
    >
      <span className='shrink-0'>{icon}</span>
      <span className='min-w-0 flex-1'>
        <span className='block truncate text-[15px] font-medium'>{title}</span>
        <span className={cn('block truncate text-[13px]', SOFT)}>{sub}</span>
      </span>
      <CornerUpRight size={18} className={SOFT} />
    </button>
  );
}

function Permission({
  journey,
  why,
  now,
  reason,
  onReason,
  onApply
}: {
  journey: Journey;
  why: string;
  now: Ms;
  reason: string;
  onReason: (text: string) => void;
  onApply: () => void;
}): React.JSX.Element {
  const { permit } = papers(journey, 'out');
  const procedure = procedureFor(journey.entry.need, journey.entry.country);
  const country = theCountry(journey.entry.country);
  return (
    <>
      <p className='text-[17px]'>{why}</p>
      {permit?.status === 'refused' && permit.reason && (
        <p className={cn('mt-2 border-l-2 pl-3 text-[14.5px]', LINE)}>{permit.reason}</p>
      )}
      {permit?.status === 'applied' ? (
        <>
          <p className={cn('mt-1 text-[14px]', SOFT)}>
            Sent {dateTime(permit.appliedAt)}. {capital(permit.office)} usually needs{' '}
            {spanText(procedure?.takes[0] ?? 0)} to {spanText(procedure?.takes[1] ?? 0)}.
            {permit.answerAt > departure(journey.out) && ' It may come too late for your flight.'}
          </p>
          <SkipAhead
            to={Math.max(permit.answerAt, now + MINUTE)}
            label='Skip to the answer'
            className='mt-3 h-12 w-full text-[15.5px]'
          />
        </>
      ) : (
        procedure && (
          <>
            <p className={cn('mt-1 text-[14px]', SOFT)}>
              {capital(procedure.office)}, {usd(procedure.feeCents)}, usually {spanText(procedure.takes[0])}{' '}
              to {spanText(procedure.takes[1])}. Without it nobody lets you on the plane.
            </p>
            <textarea
              value={reason}
              rows={3}
              maxLength={400}
              aria-label={`Why you want to go to ${country}`}
              placeholder={`Why you want to go to ${country}, and what you do at home`}
              className={cn(INPUT, 'mt-3 h-auto py-3')}
              onChange={(event) => onReason(event.target.value)}
            />
            <Pill
              tone='primary'
              className='mt-3 h-12 w-full text-[15.5px]'
              icon={<FileCheck size={18} />}
              disabled={procedure.judged && reason.trim().length < 8}
              onClick={onApply}
            >
              Apply, {usd(procedure.feeCents)}
            </Pill>
          </>
        )
      )}
    </>
  );
}

function OtherPlanes({
  open,
  journey,
  way,
  onClose
}: {
  open: boolean;
  journey: Journey;
  way: Way;
  onClose: () => void;
}): React.JSX.Element {
  const [problem, setProblem] = useState<string | null>(null);
  const old = journey[way]!;
  const [from, to] = way === 'out' ? [journey.from, journey.to] : [journey.to, journey.from];
  const flights = open ? planesFor(from, to, 0).filter(({ departAt }) => departAt !== old.departAt) : [];
  const cabin = old.cabin === 'charter' ? 'business' : old.cabin;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      label='Other flights'
      className={cn(
        'max-h-[80vh] w-full max-w-[400px] overflow-y-auto rounded-[28px] p-5 font-google',
        SURFACE
      )}
    >
      <h2 className='text-[22px] font-medium'>Next planes</h2>
      <p className={cn('mt-1 text-[14px]', SOFT)}>
        {old.status === 'missed'
          ? 'The old ticket is gone.'
          : 'Part of what you paid counts towards the new ticket.'}
      </p>
      <div className='mt-4 space-y-2'>
        {flights.map((flight) => (
          <button
            key={flight.id}
            type='button'
            className={cn(
              'w-full rounded-2xl border px-4 py-3 text-left hover:bg-black/3 dark:hover:bg-white/4',
              LINE
            )}
            onClick={() => {
              const done = rebook(journey.id, way, flight, flight.fares[cabin] ? cabin : 'economy');
              if (!done.ok) return setProblem(done.message);
              toast('Flight changed');
              onClose();
            }}
          >
            <span className='flex justify-between gap-3 text-[15.5px] font-medium tabular-nums'>
              {dateTime(flight.departAt, from.timezone)}
              <span>{usd(flight.fares[cabin] ?? flight.fares.economy ?? 0)}</span>
            </span>
            <span className={cn('block text-[13px]', SOFT)}>
              {flight.segments.map(({ number }) => number).join(', ')}, lands{' '}
              {dateTime(flight.arriveAt, to.timezone)}
            </span>
          </button>
        ))}
        {!flights.length && <p className={cn('text-[14.5px]', SOFT)}>Nothing leaves today or tomorrow.</p>}
      </div>
      {problem && (
        <p role='alert' className={cn('mt-3 text-[14px]', BAD)}>
          {problem}
        </p>
      )}
      <Pill tone='outline' className='mt-4 w-full' onClick={onClose}>
        Close
      </Pill>
    </Dialog>
  );
}
