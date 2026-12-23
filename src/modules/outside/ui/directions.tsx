import { useEffect, useMemo, useState } from 'react';
import cn from 'clsx';
import { Bus, CarTaxiFront, Hourglass, Plane, TrainFront } from 'lucide-react';
import { clock, MINUTE, useNow } from '@/kernel/clock';
import { toast } from '@/os/api';
import { PayWith } from '@/ui/pay-with';
import { Spinner } from '@/ui/spinner';
import { usd } from '@/world/money';
import { pathLength } from '../engine/geo';
import { borderTo } from '../engine/journey';
import { spanText, timeOf } from '../engine/localtime';
import { currentPlace, homePlace } from '../engine/state';
import { bestOption } from '../engine/travel';
import { optionsTo, setOff, zoneShift } from '../engine/trips';
import { deadlineOf, visits } from '../engine/visits';
import { distanceText, FOCUS, LINE, Pill, Sheet, SheetTitle, SOFT } from './kit';
import type { PaySource } from '@/contracts/money';
import type { Place } from '@/contracts/outside';
import type { MapRoute } from '@/ui/map';
import type { Leg, Mode, TravelOption } from '../engine/types';

interface FigureProps {
  size?: number;
  className?: string;
  strokeWidth?: number;
}
function Figure({ path, size = 24, className }: FigureProps & { path: string }): React.JSX.Element {
  return (
    <svg viewBox='0 0 24 24' width={size} height={size} fill='currentColor' className={className} aria-hidden>
      <path d={path} />
    </svg>
  );
}
/** `directions_walk` and `directions_run` of Material Icons (Apache 2.0). */
const Walking = (props: FigureProps): React.JSX.Element => (
  <Figure
    {...props}
    path='M13.5 5.5c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zM9.8 8.9 7 23h2.1l1.8-8 2.1 2v6h2v-7.5l-2.1-2 .6-3C14.8 12 16.8 13 19 13v-2c-1.9 0-3.5-1-4.3-2.4l-1-1.6c-.4-.6-1-1-1.7-1-.3 0-.5.1-.8.1L6 8.3V13h2V9.6l1.8-.7'
  />
);
const Running = (props: FigureProps): React.JSX.Element => (
  <Figure
    {...props}
    path='M13.49 5.48c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm-3.6 13.9 1-4.4 2.1 2v6h2v-7.5l-2.1-2 .6-3c1.3 1.5 3.3 2.5 5.5 2.5v-2c-1.9 0-3.5-1-4.3-2.4l-1-1.6c-.4-.6-1-1-1.7-1-.3 0-.5.1-.8.1l-5.2 2.2v4.7h2v-3.4l1.8-.7-1.6 8.1-4.9-1-.4 2 7 1.4z'
  />
);

export const MODE_ICON = {
  walk: Walking,
  run: Running,
  cab: CarTaxiFront,
  transit: Bus,
  train: TrainFront,
  flight: Plane,
  wait: Hourglass
} satisfies Record<Leg['kind'], unknown>;
export const MODE_NAME: Record<Mode, string> = {
  walk: 'Walk',
  run: 'Run',
  cab: 'Cab',
  transit: 'Public transport',
  train: 'Train',
  flight: 'Flight'
};

export const routesOfLegs = (legs: Leg[]): MapRoute[] =>
  legs.flatMap(({ kind, path }, i) =>
    path && path.length > 1
      ? [
          {
            id: `leg${i}`,
            path,
            look: kind === 'walk' || kind === 'run' ? 'walk' : kind === 'flight' ? 'air' : 'drive'
          }
        ]
      : []
  );
export const metresOf = (option: Pick<TravelOption, 'legs'>): number =>
  option.legs.reduce((sum, { path }) => sum + (path ? pathLength(path) : 0), 0);

/** The stretches of a journey, each with its time. */
export function Legs({
  legs,
  startAt,
  zone,
  done
}: {
  legs: Leg[];
  startAt: number;
  zone: string;
  done?: number;
}): React.JSX.Element {
  return (
    <ol className='px-5 pb-2'>
      {legs.map((leg, i) => {
        const Icon = MODE_ICON[leg.kind];
        const active = done !== undefined && done >= leg.from && done < leg.to;
        return (
          <li
            key={i}
            className={cn(
              'flex gap-4 py-2 text-[14px]',
              done !== undefined && done >= leg.to && 'opacity-50'
            )}
          >
            <span className={cn('w-16 shrink-0 pt-0.5 text-right text-[12.5px] tabular-nums', SOFT)}>
              {timeOf(startAt + leg.from, zone)}
            </span>
            <span
              className={cn(
                'grid size-6 shrink-0 place-items-center rounded-full',
                active ? 'bg-[#007b8b] text-white' : 'bg-[#eff1f3] dark:bg-[#2c343c]'
              )}
            >
              <Icon size={14} />
            </span>
            <span className='min-w-0 flex-1'>
              <span className={cn('block', active && 'font-medium')}>{leg.label}</span>
              <span className={cn('block text-[12.5px]', SOFT)}>
                {spanText(leg.to - leg.from)}
                {leg.path &&
                  leg.path.length > 1 &&
                  ` · ${distanceText(pathLength(leg.path), homePlace().countryCode)}`}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** '+1', when somebody arrives on another day than they left. */
export function arrivalText(from: Place, to: Place, departAt: number, arriveAt: number): string {
  const day = (at: number, zone: string): number =>
    Math.floor(
      Date.parse(new Intl.DateTimeFormat('en-CA', { timeZone: zone || 'UTC' }).format(at)) / 86_400_000
    );
  const days = day(arriveAt, to.timezone) - day(departAt, from.timezone);
  const shift = zoneShift(from, to, arriveAt);
  return `${timeOf(arriveAt, to.timezone)}${days ? ` (+${days} day${days > 1 ? 's' : ''})` : ''}${shift ? ' local time' : ''}`;
}

/** Ways to get to a place, what they take and what they cost. Leaving is real: it starts the clock and takes the fare. */
export function Directions({
  to,
  wide,
  onClose,
  onRoute,
  onHeight,
  onLeft,
  onPlan
}: {
  to: Place;
  wide: boolean;
  onClose: () => void;
  onRoute: (routes: MapRoute[]) => void;
  onHeight: (px: number) => void;
  onLeft: () => void;
  onPlan: () => void;
}): React.JSX.Element {
  const [options, setOptions] = useState<TravelOption[] | null>(null);
  const [mode, setMode] = useState<Mode | null>(null);
  const [source, setSource] = useState<PaySource | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const now = useNow(MINUTE / 2);
  const from = currentPlace();
  const crossing = !!to.countryCode && !!from.countryCode && to.countryCode !== from.countryCode;
  const minute = Math.floor(now / (5 * MINUTE));

  useEffect(() => {
    let gone = false;
    void optionsTo(to).then((found) => {
      if (gone) return;
      setOptions(found);
      setMode((known) =>
        found.some((option) => option.mode === known) ? known : (bestOption(found)?.mode ?? null)
      );
    });
    return () => void (gone = true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [to.id, from.id, minute]);
  useEffect(() => {
    if (!crossing) return;
    let gone = false;
    void borderTo(to.countryCode, clock.now()).then(({ why }) => gone || setRefused(why ?? null));
    return () => void (gone = true);
  }, [crossing, to.countryCode]);
  const option = options?.find((one) => one.mode === mode);
  const routes = useMemo(() => (option ? routesOfLegs(option.legs) : []), [option]);
  useEffect(() => {
    onRoute(routes);
    return () => onRoute([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routes]);

  const visit = visits().find(
    (one) => one.status === 'open' && one.place.id === to.id && one.at !== undefined
  );
  const late = visit?.at !== undefined && option ? now + option.durationMs - visit.at : 0;
  const tooLate = visit && option ? now + option.durationMs > (deadlineOf(visit) ?? Infinity) : false;

  const leave = (): void => {
    if (!option) return;
    const result = setOff(option, to, source ?? undefined);
    if (!result.ok) return setProblem(result.message);
    toast(`You will be there at ${arrivalText(from, to, now, now + option.durationMs)}`);
    onLeft();
  };

  return (
    <Sheet
      below={124}
      wide={wide}
      label={`Directions to ${to.name}`}
      onClose={onClose}
      onHeight={onHeight}
      peek={230}
      snap='half'
      footer={
        option && (
          <div className='flex flex-col gap-3'>
            {problem && (
              <p role='alert' className='text-[13.5px] text-[#c5221f] dark:text-[#f28b82]'>
                {problem}
              </p>
            )}
            {crossing && refused && <p className='text-[14px]'>{refused}</p>}
            {option.fareCents > 0 && !(crossing && refused) && (
              <PayWith
                variant='select'
                autoSelect
                value={source}
                onChange={(next) => {
                  setSource(next);
                  setProblem(null);
                }}
                label='Pay the fare with'
              />
            )}
            {crossing && refused ? (
              <Pill tone='primary' className='h-12 w-full text-[15px]' onClick={onPlan}>
                Plan this trip
              </Pill>
            ) : (
              <Pill
                tone='primary'
                className='h-12 w-full text-[15px]'
                onClick={leave}
                disabled={option.fareCents > 0 && !source}
              >
                {option.fareCents > 0
                  ? `Pay ${usd(option.fareCents)} and go`
                  : mode === 'run'
                    ? 'Start running'
                    : 'Start walking'}
              </Pill>
            )}
          </div>
        )
      }
    >
      <SheetTitle title={mode ? MODE_NAME[mode] : 'Directions'} onClose={onClose} />
      {!options ? (
        <p className={cn('flex items-center gap-3 px-5 py-8 text-sm', SOFT)}>
          <Spinner size={18} /> Looking for ways to get there
        </p>
      ) : !options.length ? (
        <p className={cn('px-5 py-8 text-sm', SOFT)}>
          There is no way to get to {to.name} from here. No road leads there and no airport is close enough.
        </p>
      ) : (
        <>
          <div
            role='tablist'
            aria-label='How to travel'
            className={cn('no-scrollbar mt-2 flex overflow-x-auto border-b px-3', LINE)}
          >
            {options.map((one) => {
              const Icon = MODE_ICON[one.mode];
              const active = one.mode === mode;
              return (
                <button
                  key={one.mode}
                  role='tab'
                  type='button'
                  aria-selected={active}
                  aria-label={`${MODE_NAME[one.mode]}, ${spanText(one.durationMs)}`}
                  onClick={() => {
                    setMode(one.mode);
                    setProblem(null);
                  }}
                  className={cn(
                    'relative flex shrink-0 items-center gap-1.5 px-3 pt-2 pb-3 text-[13.5px] font-medium whitespace-nowrap',
                    FOCUS,
                    active ? 'text-[#007b8b] dark:text-[#7fd6e3]' : SOFT
                  )}
                >
                  <Icon size={18} /> {spanText(one.durationMs)}
                  {active && (
                    <span className='absolute inset-x-3 bottom-0 h-[3px] rounded-t-full bg-current' />
                  )}
                </button>
              );
            })}
          </div>
          {option && (
            <>
              <div className='flex items-start justify-between gap-4 px-5 pt-4 pb-2'>
                <div>
                  <p className='text-[21px] font-medium text-[#188038] dark:text-[#81c995]'>
                    {spanText(option.durationMs)}
                    <span className={cn('ml-1.5 text-[15px] font-normal', SOFT)}>
                      ({distanceText(metresOf(option), homePlace().countryCode)})
                    </span>
                  </p>
                  <p className={cn('text-[14px]', SOFT)}>
                    {timeOf(now, from.timezone)}&ndash;{arrivalText(from, to, now, now + option.durationMs)}
                  </p>
                </div>
                <p className='pt-1 text-[16px] font-medium'>
                  {option.fareCents ? usd(option.fareCents) : 'Free'}
                </p>
              </div>
              {visit?.at !== undefined && (
                <p
                  className={cn(
                    'mx-5 mb-2 rounded-xl px-3 py-2 text-[13.5px]',
                    late > 0
                      ? 'bg-[#fce8e6] text-[#8c1d18] dark:bg-[#5c1f1b] dark:text-[#f9dedc]'
                      : 'bg-[#e6f4ea] text-[#0d652d] dark:bg-[#12381f] dark:text-[#a8dab5]'
                  )}
                >
                  {visit.title}, {timeOf(visit.at, to.timezone)}.{' '}
                  {tooLate
                    ? 'You will not make it this way.'
                    : late > 0
                      ? `You will be ${spanText(late)} late.`
                      : `You will be ${spanText(-late)} early.`}
                </p>
              )}
              <Legs legs={option.legs} startAt={now} zone={from.timezone} />
            </>
          )}
        </>
      )}
    </Sheet>
  );
}

/** The card above the map that says from where to where. */
export function RouteCard({
  from,
  to,
  onEdit
}: {
  from: string;
  to: string;
  onEdit: () => void;
}): React.JSX.Element {
  return (
    <div className='pointer-events-auto flex items-center gap-3 rounded-2xl bg-white py-1 pr-2 pl-4 font-google text-[15px] text-[#1f1f1f] shadow-[0_1px_4px_rgba(0,0,0,.35)] dark:bg-[#1b2127] dark:text-[#e3e6ea]'>
      <span className='flex flex-col items-center gap-1' aria-hidden>
        <span className='size-3 rounded-full border-[3px] border-[#aecbfa] bg-[#1a73e8]' />
        <span className='flex flex-col gap-1 text-[#9aa0a6]'>
          {[0, 1, 2].map((i) => (
            <span key={i} className='size-0.5 rounded-full bg-current' />
          ))}
        </span>
        <span className='size-3 rounded-full border-[3px] border-[#ea4335]' />
      </span>
      <div className='min-w-0 flex-1'>
        <p className={cn('truncate border-b py-2.5 text-[#1a73e8] dark:text-[#8ab4f8]', LINE)}>{from}</p>
        <button
          type='button'
          onClick={onEdit}
          className={cn('block w-full truncate py-2.5 text-left', FOCUS)}
        >
          {to}
        </button>
      </div>
    </div>
  );
}
