import { useMemo, useState } from 'react';
import cn from 'clsx';
import {
  CalendarClock,
  ChevronDown,
  Clock,
  CornerUpRight,
  DoorOpen,
  Footprints,
  History,
  MapPin,
  ShieldX
} from 'lucide-react';
import { MINUTE, useNow } from '@/kernel/clock';
import { toast } from '@/os/api';
import { metresBetween } from '../engine/geo';
import { hoursText, weekText } from '../engine/hours';
import { KIND_LABEL } from '../engine/kinds';
import { dateTime, spanText } from '../engine/localtime';
import { doorOf, enterPlace } from '../engine/scene';
import { banOf, currentSpot, homePlace, outside, pastAt } from '../engine/state';
import { currentTrip, quickOption } from '../engine/trips';
import { goIndoors } from '../engine/walking';
import { visits } from '../engine/visits';
import { distanceText, FOCUS, iconOf, LINK, PlaceIcon, Pill, Row, Sheet, SheetTitle, SOFT } from './kit';
import type { Place } from '@/contracts/outside';

export const OpenLine = ({ place, now }: { place: Place; now: number }): React.JSX.Element | null => {
  if (place.kind === 'home' || place.kind === 'street') return null;
  const { open, label, detail } = hoursText(place, now);
  return (
    <span>
      <span
        className={
          open
            ? label === 'Closes soon'
              ? 'text-[#b06000] dark:text-[#fdc26b]'
              : 'text-[#188038] dark:text-[#81c995]'
            : 'text-[#c5221f] dark:text-[#f28b82]'
        }
      >
        {label}
      </span>
      {detail && <span className={SOFT}> · {detail}</span>}
    </span>
  );
};

/** Is the player standing at this door? */
export const isHere = (place: Place): boolean => !currentTrip() && metresBetween(currentSpot(), place) < 80;

/** Everything a map app says about a place, and the ways to get there or in. */
export function PlaceSheet({
  place,
  wide,
  onClose,
  onDirections,
  onWalk,
  onVisit,
  onHeight
}: {
  place: Place;
  wide: boolean;
  onClose: () => void;
  onDirections: () => void;
  /** On foot through the streets, for places around the corner. */
  onWalk?: () => void;
  onVisit: (id: string) => void;
  onHeight: (px: number) => void;
}): React.JSX.Element {
  const now = useNow(MINUTE);
  const [week, setWeek] = useState(false);
  outside.use((s) => s.spot);
  const trip = outside.use((s) => s.trip);
  const here = isHere(place);
  const atHome = place.kind === 'home';
  const metres = metresBetween(currentSpot(), place);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const quick = useMemo(() => (here ? undefined : quickOption(place)), [place.id, here, trip?.id]);
  const ban = banOf(place.id, now);
  const past = pastAt(place.id);
  const door = doorOf(place, now);
  const expected = visits().filter(
    (visit) =>
      visit.status === 'open' && (visit.place.id === place.id || metresBetween(visit.place, place) < 25)
  );
  const indoors = outside.use((s) => s.indoors);
  const go = (): void => {
    if (atHome) return goIndoors(!indoors);
    const problem = enterPlace(place);
    if (problem) toast(problem);
  };
  const zone = place.timezone && place.timezone !== homePlace().timezone;

  return (
    <Sheet wide={wide} label={place.name} onClose={onClose} onHeight={onHeight} peek={176} key={place.id}>
      <SheetTitle title={place.name} onClose={onClose} actions={<PlaceIcon name={iconOf(place)} size={36} />}>
        <p className={cn('mt-1 text-[14px]', SOFT)}>
          {[
            place.category ?? KIND_LABEL[place.kind],
            here ? 'You are here' : distanceText(metres, homePlace().countryCode)
          ].join(' · ')}
          {quick && !here && ` · ${spanText(quick.durationMs)}`}
        </p>
        <p className='mt-0.5 text-[14px]'>
          <OpenLine place={place} now={now} />
        </p>
      </SheetTitle>
      <div className='no-scrollbar flex gap-2 overflow-x-auto px-5 py-4'>
        {here && (atHome || !ban) && (
          <Pill tone='primary' icon={<DoorOpen size={18} />} onClick={go} disabled={!atHome && !door.open}>
            {atHome
              ? indoors
                ? 'Go outside'
                : 'Go inside'
              : place.kind === 'street'
                ? 'Look around'
                : 'Enter'}
          </Pill>
        )}
        {!here && (
          <Pill tone='primary' icon={<CornerUpRight size={18} />} onClick={onDirections} disabled={!!trip}>
            Directions
          </Pill>
        )}
        {!here && onWalk && (
          <Pill icon={<Footprints size={18} />} onClick={onWalk}>
            Walk there
          </Pill>
        )}
      </div>
      {trip && !here && (
        <p className={cn('px-5 pb-3 text-[13.5px]', SOFT)}>You are on your way to {trip.to.name}.</p>
      )}
      {here && !atHome && !door.open && !ban && <p className='px-5 pb-3 text-[14px]'>{door.why}</p>}
      {ban && (
        <Row icon={<ShieldX size={20} />}>
          <p className='font-medium'>
            You are not welcome here{ban.until ? ` until ${dateTime(ban.until, place.timezone)}` : ''}
          </p>
          <p className={SOFT}>{ban.reason}</p>
        </Row>
      )}
      {expected.map((visit) => (
        <Row key={visit.id} icon={<CalendarClock size={20} />}>
          <button type='button' className={cn('text-left', FOCUS)} onClick={() => onVisit(visit.id)}>
            <span className={cn('block font-medium', LINK)}>{visit.title}</span>
            <span className={SOFT}>
              {visit.at === undefined ? 'Whenever it is open' : dateTime(visit.at, place.timezone)}
            </span>
          </button>
        </Row>
      ))}
      <Row icon={<MapPin size={20} />}>
        {place.address ||
          [place.city, place.region, place.country].filter(Boolean).join(', ') ||
          `${place.lat.toFixed(5)}, ${place.lon.toFixed(5)}`}
      </Row>
      {place.kind !== 'home' && place.kind !== 'street' && (
        <Row icon={<Clock size={20} />}>
          <button
            type='button'
            aria-expanded={week}
            onClick={() => setWeek(!week)}
            className={cn('flex w-full items-center justify-between text-left', FOCUS)}
          >
            <OpenLine place={place} now={now} />
            <ChevronDown size={18} className={cn('transition-transform', week && 'rotate-180')} />
          </button>
          {week && (
            <dl className='mt-2 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5'>
              {weekText(place).map(({ day, hours }) => (
                <div key={day} className='contents'>
                  <dt>{day}</dt>
                  <dd className={SOFT}>{hours}</dd>
                </div>
              ))}
            </dl>
          )}
        </Row>
      )}
      {zone && (
        <Row icon={<Clock size={20} />}>
          Local time{' '}
          {new Intl.DateTimeFormat('en-US', {
            hour: 'numeric',
            minute: '2-digit',
            timeZone: place.timezone
          }).format(now)}
        </Row>
      )}
      {past.length > 0 && (
        <Row icon={<History size={20} />}>
          <p className='mb-1 font-medium'>You were here</p>
          {past.slice(0, 5).map((scene) => (
            <p key={scene.id} className='mb-2'>
              <span className={cn('block text-[12.5px]', SOFT)}>{dateTime(scene.at, place.timezone)}</span>
              {scene.summary}
            </p>
          ))}
        </Row>
      )}
    </Sheet>
  );
}
