import { useMemo, useState } from 'react';
import cn from 'clsx';
import { LocateFixed, MessageCircle, OctagonX, Undo2, X } from 'lucide-react';
import { useNow } from '@/kernel/clock';
import { toast } from '@/os/api';
import { Dialog } from '@/ui/dialog';
import { MapView } from '@/ui/map';
import { PayWith } from '@/ui/pay-with';
import { usd } from '@/world/money';
import { pathLength } from '../engine/geo';
import { placeOnTheWay } from '../engine/encounters';
import { spanText, timeOf } from '../engine/localtime';
import { lookAround } from '../engine/scene';
import { homePlace, looks } from '../engine/state';
import { canStopHere, positionAt } from '../engine/travel';
import { goBack, stopHere, wayBack } from '../engine/trips';
import { arrivalText, Legs, MODE_ICON, MODE_NAME, routesOfLegs } from './directions';
import { distanceText, FLOAT, Pill, Round, Sheet, SOFT, SURFACE } from './kit';
import { SkipAhead } from './skip-ahead';
import type { PaySource } from '@/contracts/money';
import type { Trip } from '../engine/types';

const ZOOM = { walk: 17.2, run: 16.6, cab: 15.6, transit: 15.4, train: 11, flight: 4.6 };

/** On the way. The map follows the real position; everything else on the phone can be used meanwhile. */
export function Travelling({ trip, wide }: { trip: Trip; wide: boolean }): React.JSX.Element {
  const now = useNow(1000);
  const textOnly = looks.use((s) => s.textOnly);
  const [asking, setAsking] = useState(false);
  const [follow, setFollow] = useState(true);
  const [covered, setCovered] = useState(0);
  const here = positionAt(trip, now);
  const { leg } = here;
  const Icon = MODE_ICON[leg.kind];
  const left = Math.max(0, trip.arriveAt - now);
  const country = homePlace().countryCode;
  const routes = useMemo(() => routesOfLegs(trip.legs), [trip]);
  const legLength = leg.path ? pathLength(leg.path) : 0;
  const metres =
    legLength * (1 - here.share) +
    trip.legs.slice(here.legIndex + 1).reduce((sum, { path }) => sum + (path ? pathLength(path) : 0), 0);
  const around = placeOnTheWay(now);
  const stop = canStopHere(trip, now);

  return (
    <div className='absolute inset-0 overflow-hidden font-google'>
      {!textOnly && (
        <MapView
          className='absolute! inset-0'
          center={here.at}
          zoom={leg.kind === 'wait' ? (trip.mode === 'flight' ? 13.6 : 16) : ZOOM[leg.kind]}
          pitch={trip.mode === 'flight' || trip.mode === 'train' ? 0 : 50}
          bearing={leg.path && trip.mode !== 'flight' && trip.mode !== 'train' ? here.heading : 0}
          fit={follow ? null : [trip.from, trip.to]}
          padding={{ bottom: wide ? 0 : covered, left: wide ? 420 : 0, top: wide ? 0 : 60 }}
          route={routes}
          markers={[
            { ...trip.to, id: 'to', look: 'pin', label: trip.to.name },
            { id: 'me', ...here.at, look: 'dot', heading: here.heading }
          ]}
          onDrag={() => setFollow(false)}
          label={`Map, on the way to ${trip.to.name}`}
          fallback={() => null}
        />
      )}
      <div
        className={cn(
          'absolute top-3 z-10 flex items-center gap-4 rounded-2xl bg-[#0a5a50] px-4 py-3.5 text-white',
          FLOAT,
          wide ? 'left-4 w-[392px]' : 'inset-x-3'
        )}
      >
        <Icon size={32} strokeWidth={2} className='shrink-0' />
        <div className='min-w-0'>
          <p className='trim-lines text-[19px] leading-6 font-medium'>{leg.label}</p>
          <p className='text-[14px] text-white/80'>
            {spanText(Math.max(0, trip.departAt + leg.to - now))}
            {legLength > 1 && ` · ${distanceText(legLength * (1 - here.share), country)}`}
          </p>
        </div>
      </div>
      {!follow && !textOnly && (
        <Pill
          tone='tonal'
          icon={<LocateFixed size={17} />}
          className={cn('absolute z-10', SURFACE, FLOAT, wide ? 'right-5 bottom-5' : 'left-3')}
          style={wide ? undefined : { bottom: covered + 14 }}
          onClick={() => setFollow(true)}
        >
          Re-center
        </Pill>
      )}
      <Sheet
        below={94}
        wide={wide}
        label='Your journey'
        snap={textOnly ? 'full' : 'peek'}
        peek={228}
        onHeight={setCovered}
      >
        <div className='flex items-center gap-3 px-4'>
          <Round flat label='Turn back or get out' size={46} onClick={() => setAsking(true)}>
            <X size={24} />
          </Round>
          <div className='min-w-0 flex-1 text-center' aria-live='off'>
            <p className='text-[23px] leading-7 font-medium text-[#188038] tabular-nums dark:text-[#81c995]'>
              {left < 60_000 ? 'Under a minute' : spanText(left)}
            </p>
            <p className={cn('truncate text-[14px]', SOFT)}>
              {distanceText(metres, country)} ·{' '}
              {arrivalText(trip.from, trip.to, trip.departAt, trip.arriveAt)}
            </p>
          </div>
          <Round
            flat
            label='Speak to somebody near you'
            size={46}
            disabled={!around || trip.mode === 'run'}
            onClick={() => {
              if (!around) return;
              const problem = lookAround(around.place, around.situation);
              if (problem) toast(problem);
            }}
          >
            <MessageCircle size={21} />
          </Round>
        </div>
        <p className={cn('px-6 pt-3 pb-3 text-center text-[13px]', SOFT)}>
          {trip.takenBy
            ? `In the ${trip.takenBy.toLowerCase()}`
            : trip.turnedBack
              ? 'On the way back'
              : MODE_NAME[trip.mode]}{' '}
          to {trip.to.name}. Your phone tells you when you are there.
        </p>
        {left > 20_000 && (
          <div className='flex justify-center px-6 pb-4'>
            <SkipAhead to={trip.arriveAt} label='Skip to your arrival' />
          </div>
        )}
        <Legs legs={trip.legs} startAt={trip.departAt} zone={trip.from.timezone} done={now - trip.departAt} />
        <p className={cn('px-6 pb-5 text-[13px]', SOFT)}>
          Left {trip.from.name} at {timeOf(trip.departAt, trip.from.timezone)}
          {trip.fareCents > 0 && `, ${usd(trip.fareCents)} paid`}
        </p>
      </Sheet>
      <TurnBack open={asking} trip={trip} stop={stop} onClose={() => setAsking(false)} />
    </div>
  );
}

function TurnBack({
  open,
  trip,
  stop,
  onClose
}: {
  open: boolean;
  trip: Trip;
  stop: boolean;
  onClose: () => void;
}): React.JSX.Element {
  const [source, setSource] = useState<PaySource | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const back = open ? wayBack() : null;
  const done = (result: { ok: true } | { ok: false; message: string }): void => {
    if (!result.ok) return setProblem(result.message);
    setProblem(null);
    onClose();
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      label='Change of plan'
      className={cn('w-full max-w-[360px] rounded-[28px] p-6 font-google', SURFACE)}
    >
      <h2 className='text-[22px] font-medium'>Change of plan?</h2>
      {typeof back === 'string' ? (
        <p className={cn('mt-2 text-[14.5px]', SOFT)}>{back}</p>
      ) : (
        back && (
          <p className={cn('mt-2 text-[14.5px]', SOFT)}>
            Going back to {trip.from.name} takes {spanText(Math.max(back.durationMs, 60_000))}
            {back.fareCents ? ` and costs ${usd(back.fareCents)}` : ''}.{' '}
            {trip.fareCents > 0 && 'What you paid so far is gone.'}
          </p>
        )
      )}
      {back && typeof back !== 'string' && back.fareCents > 0 && (
        <PayWith
          variant='select'
          autoSelect
          value={source}
          onChange={setSource}
          label='Pay the way back with'
          className='mt-4'
        />
      )}
      {problem && (
        <p role='alert' className='mt-3 text-[13.5px] text-[#c5221f] dark:text-[#f28b82]'>
          {problem}
        </p>
      )}
      <div className='mt-6 flex flex-col gap-2'>
        {back && typeof back !== 'string' && (
          <Pill tone='primary' icon={<Undo2 size={18} />} onClick={() => done(goBack(source ?? undefined))}>
            Turn back
          </Pill>
        )}
        {stop && (
          <Pill icon={<OctagonX size={18} />} onClick={() => done(stopHere())}>
            {trip.mode === 'cab' ? 'Get out here' : 'Stop here'}
          </Pill>
        )}
        <Pill tone='outline' onClick={onClose}>
          Keep going
        </Pill>
      </div>
    </Dialog>
  );
}
