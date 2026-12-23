import cn from 'clsx';
import { ArrowLeft, CalendarClock, ChevronRight, Plane, Plus } from 'lucide-react';
import { MINUTE, useNow } from '@/kernel/clock';
import { farVisits } from '../../engine/journey';
import { departure, journeys, nextWay } from '../../engine/journey/state';
import { dateTime } from '../../engine/localtime';
import { currentPlace, homePlace, outside, sameArea } from '../../engine/state';
import { FOCUS, LINE, Pill, Round, SOFT, SURFACE } from '../kit';
import { goPath, placeIn } from '../routes';
import { PlanTrip } from './plan';
import { TripPage } from './trip';
import type { SurfaceProps } from '@/contracts/module';
import type { Journey } from '../../engine/journey/state';

const stateOf = (journey: Journey): string => {
  if (journey.status === 'cancelled') return 'Called off';
  const way = nextWay(journey);
  if (!way) return journey.status === 'there' ? 'You are there' : 'Done';
  const ticket = journey[way]!;
  if (ticket.status === 'left') return 'On the way';
  if (ticket.status === 'missed') return 'Plane missed';
  const zone = way === 'out' ? journey.from.timezone : journey.to.timezone;
  return `${way === 'out' ? 'Leaves' : 'Back'} ${dateTime(departure(ticket), zone)}`;
};

/** Trips as one thing: what is planned, what somebody waits for, and a new one. */
export function Travel({
  url,
  navigate,
  back
}: {
  url: URL;
  navigate: SurfaceProps['navigate'];
  back: () => void;
}): React.JSX.Element {
  useNow(MINUTE);
  const items = journeys.use((s) => s.items);
  outside.use((s) => s.visits);
  outside.use((s) => s.place);
  const [, , part] = url.pathname.split('/');
  if (part === 'new')
    return (
      <PlanTrip
        key={url.search}
        visitId={url.searchParams.get('visit') ?? undefined}
        companyId={url.searchParams.get('company') ?? undefined}
        place={placeIn(url.searchParams) ?? undefined}
        onBack={back}
        onBooked={(id) => navigate(`/travel/${id}`, { replace: true })}
      />
    );
  if (part)
    return (
      <TripPage
        key={part}
        id={decodeURIComponent(part)}
        onBack={back}
        onGo={(place) => navigate(goPath(place))}
        onVisit={(id) => navigate(`/visit/${id}`)}
        onOutside={() => navigate('/')}
      />
    );
  const open = items.filter(({ status }) => status === 'open' || status === 'there');
  const past = items.filter((one) => !open.includes(one));
  const invited = farVisits();
  const here = currentPlace();
  const row = (journey: Journey): React.JSX.Element => (
    <button
      key={journey.id}
      type='button'
      onClick={() => navigate(`/travel/${journey.id}`)}
      className={cn(
        'flex w-full items-center gap-4 border-b px-5 py-4 text-left hover:bg-black/3 dark:hover:bg-white/4',
        LINE,
        FOCUS,
        'focus-visible:ring-inset'
      )}
    >
      <span className='grid size-11 shrink-0 place-items-center rounded-full bg-[#d2f7ff] text-[#00545f] dark:bg-[#004f59] dark:text-[#b5f1fd]'>
        <Plane size={20} />
      </span>
      <span className='min-w-0 flex-1'>
        <span className='block truncate text-[17px] font-medium'>{journey.to.city || journey.to.name}</span>
        <span className={cn('block truncate text-[14px]', SOFT)}>{stateOf(journey)}</span>
      </span>
      <ChevronRight size={20} className={SOFT} />
    </button>
  );
  return (
    <div className={cn('absolute inset-0 flex flex-col font-google', SURFACE)}>
      <header className='flex items-center gap-3 px-3 py-3'>
        <Round flat label='Back' onClick={back}>
          <ArrowLeft size={22} />
        </Round>
        <h1 className='text-[21px] font-medium'>Travel</h1>
      </header>
      <div className='min-h-0 flex-1 overflow-y-auto'>
        <div className='mx-auto max-w-[620px] pb-28'>
          {!sameArea(here, homePlace()) && (
            <p className={cn('px-5 pb-3 text-[15px]', SOFT)}>
              You are in {here.city || here.name}, {here.country}.
            </p>
          )}
          {invited.map((visit) => (
            <div key={visit.id} className='mx-4 mb-3 rounded-[20px] bg-[#e9fafd] p-4 dark:bg-[#0b343b]'>
              <div className='flex gap-3'>
                <CalendarClock size={22} className='mt-0.5 shrink-0' />
                <div className='min-w-0'>
                  <p className='text-[16px] font-medium'>{visit.title}</p>
                  <p className='mt-0.5 text-[14px]'>
                    {[
                      visit.place.city || visit.place.name,
                      visit.at !== undefined && `${dateTime(visit.at, visit.place.timezone)} there`
                    ]
                      .filter(Boolean)
                      .join(', ')}
                  </p>
                </div>
              </div>
              <Pill
                tone='primary'
                className='mt-3 h-12 w-full text-[15.5px]'
                onClick={() => navigate(`/travel/new?visit=${visit.id}`)}
              >
                Plan this trip
              </Pill>
            </div>
          ))}
          {open.map(row)}
          {!open.length && !invited.length && (
            <div className='px-6 py-14 text-center'>
              <Plane size={36} className={cn('mx-auto', SOFT)} strokeWidth={1.5} />
              <p className='mt-4 text-[18px] font-medium'>No trip planned</p>
              <p className={cn('mt-1 text-[15px]', SOFT)}>
                Say where to and when. Flights, hotel and what the border wants come together here.
              </p>
            </div>
          )}
          {past.length > 0 && <h2 className={cn('px-5 pt-6 pb-1 text-[14px] font-medium', SOFT)}>Earlier</h2>}
          {past.map(row)}
        </div>
      </div>
      <Pill
        tone='primary'
        icon={<Plus size={20} />}
        className='absolute! right-5 bottom-5 h-14 px-6 text-[16px] shadow-lg'
        onClick={() => navigate('/travel/new')}
      >
        New trip
      </Pill>
    </div>
  );
}
