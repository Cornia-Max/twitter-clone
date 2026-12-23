import { useState } from 'react';
import cn from 'clsx';
import {
  ArrowLeft,
  CornerUpRight,
  DoorOpen,
  MapPin,
  MessageSquare,
  Plane,
  Receipt,
  Send,
  Users,
  Video,
  XCircle
} from 'lucide-react';
import { HOUR, MINUTE, useNow } from '@/kernel/clock';
import { openApp, toast } from '@/os/api';
import { Avatar } from '@/ui/avatar';
import { Dialog } from '@/ui/dialog';
import { SimMark } from '@/ui/sim-mark';
import { getActor } from '@/world/actors';
import { sms } from '@/world/comms';
import { usd } from '@/world/money';
import { numberOf, textAbout } from '../engine/contact';
import { metresBetween } from '../engine/geo';
import { dateTime, spanText, timeOf } from '../engine/localtime';
import { enterVisit } from '../engine/scene';
import { currentPlace, homePlace, outside } from '../engine/state';
import { receipts } from '../engine/trips';
import { cancel, deadlineOf, isThere, leaveBy, readiness, visitOf, visits } from '../engine/visits';
import { MODE_ICON } from './directions';
import { FOCUS, LINE, LINK, Pill, Round, Row, Sheet, SheetTitle, SOFT, SURFACE, provenanceOf } from './kit';
import type { Id } from '@/contracts/common';
import type { Appointment } from '../engine/types';

const STATUS: Record<Appointment['status'], string> = {
  open: '',
  here: 'Going on now',
  done: 'Kept',
  missed: 'Missed',
  cancelled: 'Called off'
};

function VisitLine({ visit, onOpen }: { visit: Appointment; onOpen: () => void }): React.JSX.Element {
  const now = useNow(MINUTE);
  const soon = visit.status === 'open' ? leaveBy(visit, now) : null;
  const when = visit.at ?? visit.endedAt;
  const waited = deadlineOf(visit);
  return (
    <button
      type='button'
      onClick={onOpen}
      className={cn(
        'flex w-full items-start gap-4 border-b px-5 py-4 text-left hover:bg-black/3 dark:hover:bg-white/4',
        LINE,
        FOCUS,
        'focus-visible:ring-inset'
      )}
    >
      <span className='w-11 shrink-0 text-center leading-tight'>
        {when ? (
          <>
            <span className='block text-[11.5px] font-medium text-[#c5221f] uppercase dark:text-[#f28b82]'>
              {new Intl.DateTimeFormat('en-US', {
                month: 'short',
                timeZone: visit.place.timezone || 'UTC'
              }).format(when)}
            </span>
            <span className='block text-[22px]'>
              {new Intl.DateTimeFormat('en-US', {
                day: 'numeric',
                timeZone: visit.place.timezone || 'UTC'
              }).format(when)}
            </span>
          </>
        ) : (
          <span className={cn('block pt-1 text-[12px]', SOFT)}>Any day</span>
        )}
      </span>
      <span className='min-w-0 flex-1'>
        <span className='block text-[15.5px] font-medium'>{visit.title}</span>
        <span className={cn('block truncate text-[13.5px]', SOFT)}>
          {visit.at !== undefined && `${timeOf(visit.at, visit.place.timezone)} · `}
          {visit.byVideo ? 'Video call' : visit.place.name}
        </span>
        {visit.status !== 'open' ? (
          <span
            className={cn(
              'mt-1 block text-[13px]',
              visit.status === 'missed' ? 'text-[#c5221f] dark:text-[#f28b82]' : SOFT
            )}
          >
            {STATUS[visit.status]}
            {visit.status === 'missed'
              ? waited && `, they waited until ${timeOf(waited, visit.place.timezone)}`
              : visit.summary && `: ${visit.summary}`}
          </span>
        ) : (
          soon &&
          soon.at - now < 6 * HOUR && (
            <span
              className={cn(
                'mt-1 block text-[13px]',
                soon.at < now ? 'text-[#c5221f] dark:text-[#f28b82]' : 'text-[#188038] dark:text-[#81c995]'
              )}
            >
              {soon.at < now
                ? 'You should be on your way'
                : `Leave by ${timeOf(soon.at, currentPlace().timezone)}`}{' '}
              ({spanText(soon.span)})
            </span>
          )
        )}
      </span>
    </button>
  );
}

/** Appointments and journeys on one page. */
export function Plans({
  tab,
  onTab,
  onOpen,
  onBack
}: {
  tab: 'upcoming' | 'past' | 'trips';
  onTab: (tab: 'upcoming' | 'past' | 'trips') => void;
  onOpen: (id: Id) => void;
  onBack: () => void;
}): React.JSX.Element {
  outside.use((s) => s.visits);
  const past = outside.use((s) => s.past);
  const rides = receipts.use((s) => s.items);
  const all = visits().filter(({ arrival, status }) => !arrival || status === 'done' || status === 'missed');
  const open = all
    .filter(({ status }) => status === 'open' || status === 'here')
    .sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity));
  const over = all
    .filter(({ status }) => status !== 'open' && status !== 'here')
    .sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0));
  const empty = (text: string): React.JSX.Element => (
    <p className={cn('mx-auto max-w-xs px-6 py-16 text-center text-[14.5px]', SOFT)}>{text}</p>
  );
  return (
    <div className={cn('absolute inset-0 z-30 flex flex-col font-google', SURFACE)}>
      <header className={cn('shrink-0 border-b', LINE)}>
        <div className='mx-auto flex h-16 max-w-3xl items-center gap-2 px-2'>
          <Round flat label='Back' onClick={onBack} className='bg-transparent! dark:bg-transparent!'>
            <ArrowLeft size={22} />
          </Round>
          <h1 className='text-[21px]'>Your plans</h1>
        </div>
        <div role='tablist' aria-label='Plans' className='mx-auto flex max-w-3xl px-3'>
          {(['upcoming', 'past', 'trips'] as const).map((name) => (
            <button
              key={name}
              type='button'
              role='tab'
              aria-selected={tab === name}
              onClick={() => onTab(name)}
              className={cn(
                'relative flex-1 px-3 pt-1 pb-3 text-[14.5px] font-medium',
                FOCUS,
                tab === name ? LINK : SOFT
              )}
            >
              {{ upcoming: 'Upcoming', past: 'Past', trips: 'Trips' }[name]}
              {tab === name && (
                <span className='absolute bottom-0 left-1/2 h-[3px] w-16 -translate-x-1/2 rounded-t-full bg-current' />
              )}
            </button>
          ))}
        </div>
      </header>
      <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto'>
        <div className='mx-auto max-w-3xl'>
          {tab === 'upcoming' &&
            (open.length
              ? open.map((visit) => (
                  <VisitLine key={visit.id} visit={visit} onOpen={() => onOpen(visit.id)} />
                ))
              : empty(
                  'Nobody is waiting for you. Appointments you agree on in mails, texts or in person show up here.'
                ))}
          {tab === 'past' &&
            (over.length || past.length ? (
              <>
                {over.map((visit) => (
                  <VisitLine key={visit.id} visit={visit} onOpen={() => onOpen(visit.id)} />
                ))}
                {past
                  .filter(
                    ({ at, placeName }) =>
                      !over.some(
                        (visit) =>
                          visit.place.name === placeName && Math.abs((visit.endedAt ?? 0) - at) < MINUTE
                      )
                  )
                  .map((scene) => (
                    <div key={scene.id} className={cn('border-b px-5 py-4', LINE)}>
                      <p className='text-[15.5px] font-medium'>{scene.placeName}</p>
                      <p className={cn('text-[13px]', SOFT)}>{dateTime(scene.at, currentPlace().timezone)}</p>
                      <p className='mt-1 text-[14px]'>{scene.summary}</p>
                    </div>
                  ))}
              </>
            ) : (
              empty('You have not met anybody yet.')
            ))}
          {tab === 'trips' &&
            (rides.length
              ? rides.map((ride) => {
                  const Icon = MODE_ICON[ride.mode];
                  return (
                    <div key={ride.id} className={cn('flex items-center gap-4 border-b px-5 py-4', LINE)}>
                      <span className='grid size-10 shrink-0 place-items-center rounded-full bg-[#eff1f3] dark:bg-[#2c343c]'>
                        <Icon size={19} />
                      </span>
                      <div className='min-w-0 flex-1'>
                        <p className='truncate text-[15px] font-medium'>
                          {ride.from} to {ride.to}
                        </p>
                        <p className={cn('truncate text-[13px]', SOFT)}>
                          {dateTime(ride.at, currentPlace().timezone)}
                          {ride.arrivedAt
                            ? ` · ${spanText(Math.max(MINUTE, ride.arrivedAt - ride.at))}`
                            : ' · on the way'}
                          {ride.fareCents > 0 && ` · ${ride.merchant}`}
                        </p>
                      </div>
                      <p className='shrink-0 text-[15px] tabular-nums'>
                        {ride.fareCents ? usd(ride.fareCents) : 'Free'}
                      </p>
                    </div>
                  );
                })
              : empty('Your journeys and what they cost will be listed here.'))}
          {tab === 'trips' && rides.some(({ fareCents }) => fareCents) && (
            <p className={cn('flex items-center justify-center gap-2 px-5 py-5 text-[13px]', SOFT)}>
              <Receipt size={15} /> Fares are also on your card statement.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

/** Messages that say the usual things are for the player to write; the other side decides. */
function Message({
  visit,
  actorId,
  onClose
}: {
  visit: Appointment;
  actorId: Id;
  onClose: () => void;
}): React.JSX.Element {
  const [text, setText] = useState('');
  const actor = getActor(actorId);
  const phone = numberOf(actorId);
  const thread = sms.use((s) => s.messages).filter((message) => message.thread === phone);
  const send = (): void => {
    if (textAbout(visit.id, actorId, text)) setText('');
    else toast('The message was not sent');
  };
  return (
    <Dialog
      open
      onClose={onClose}
      placement='sheet'
      label={`Message ${actor?.name ?? ''}`}
      className={cn('flex max-h-[80%] w-full max-w-lg flex-col rounded-t-[28px] font-google', SURFACE)}
    >
      <div className={cn('flex items-center gap-3 border-b px-5 py-3.5', LINE)}>
        <Avatar name={actor?.name ?? '?'} src={actor?.avatarUrl} size={34} />
        <div className='min-w-0 flex-1'>
          <p className='truncate text-[15.5px] font-medium'>
            {actor?.name} {actor && <SimMark provenance={provenanceOf(actor)} />}
          </p>
          <p className={cn('text-[12.5px]', SOFT)}>{phone}</p>
        </div>
        <button
          type='button'
          className={cn('text-[14px] font-medium', LINK, FOCUS)}
          onClick={() => phone && openApp('messages', `/thread/${encodeURIComponent(phone)}`)}
        >
          Open Messages
        </button>
      </div>
      <div className='thin-scrollbar flex min-h-24 flex-1 flex-col gap-1.5 overflow-y-auto px-4 py-4'>
        {thread.length ? (
          thread.slice(-30).map((message) => (
            <p
              key={message.id}
              className={cn(
                'max-w-[78%] rounded-[20px] px-3.5 py-2 text-[14.5px] whitespace-pre-wrap',
                message.direction === 'out'
                  ? 'self-end bg-[#007b8b] text-white'
                  : 'self-start bg-[#eff1f3] dark:bg-[#2c343c]'
              )}
            >
              {message.body}
            </p>
          ))
        ) : (
          <p className={cn('m-auto max-w-64 text-center text-[13.5px]', SOFT)}>
            Ask for another time, say that you are late, or suggest a video call. {actor?.name.split(' ')[0]}{' '}
            decides.
          </p>
        )}
      </div>
      <form
        className='flex items-end gap-2 px-4 pt-1 pb-5'
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        <input
          autoFocus
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder='Text message'
          aria-label='Text message'
          maxLength={600}
          className='h-12 min-w-0 flex-1 rounded-full bg-[#eff1f3] px-5 text-[15px] outline-none focus-visible:ring-2 focus-visible:ring-[#007b8b] dark:bg-[#2c343c]'
        />
        <Round
          flat
          label='Send'
          size={48}
          type='submit'
          disabled={!text.trim()}
          className='bg-[#007b8b]! text-white'
        >
          <Send size={19} />
        </Round>
      </form>
    </Dialog>
  );
}

/** Somebody has come to the player. Who it is and what they want is heard at the door, not read here. */
function CallerSheet({
  visit,
  wide,
  onClose,
  onHeight
}: {
  visit: Appointment;
  wide: boolean;
  onClose: () => void;
  onHeight: (px: number) => void;
}): React.JSX.Element {
  const indoors = outside.use((s) => s.indoors);
  outside.use((s) => s.trip);
  const atHome = visit.place.kind === 'home' && indoors;
  const there = isThere(visit.place);
  const title = atHome ? 'Someone is at the door' : visit.title;
  const deadline = deadlineOf(visit);
  return (
    <Sheet wide={wide} label={title} onClose={onClose} onHeight={onHeight} peek={210}>
      <SheetTitle title={title} onClose={onClose}>
        <p className={cn('mt-1 text-[14.5px]', SOFT)}>{visit.arrival?.sign}</p>
        {deadline !== undefined && (
          <p className='mt-1 text-[14px]'>They wait until {timeOf(deadline, visit.place.timezone)}.</p>
        )}
      </SheetTitle>
      <div className='px-5 py-4'>
        <Pill
          tone='primary'
          disabled={!there}
          icon={<DoorOpen size={18} />}
          onClick={() => {
            const problem = enterVisit(visit.id);
            if (problem) toast(problem);
          }}
        >
          {atHome ? 'Go to the door' : 'Turn to them'}
        </Pill>
        {!there && <p className={cn('mt-2 text-[14px]', SOFT)}>You are not there.</p>}
      </div>
      <Row icon={<MapPin size={20} />}>
        <p>{visit.place.name}</p>
        <p className={SOFT}>{visit.place.address ?? visit.place.city}</p>
      </Row>
    </Sheet>
  );
}

export function VisitSheet({
  id,
  wide,
  onClose,
  onDirections,
  onHeight
}: {
  id: Id;
  wide: boolean;
  onClose: () => void;
  onDirections: (visit: Appointment) => void;
  onHeight: (px: number) => void;
}): React.JSX.Element {
  const now = useNow(15_000);
  outside.use((s) => s.visits[id]);
  const trip = outside.use((s) => s.trip);
  const [writingTo, setWritingTo] = useState<Id | null>(null);
  const [callingOff, setCallingOff] = useState(false);
  const [reason, setReason] = useState('');
  const visit = visitOf(id);
  if (!visit)
    return (
      <Sheet wide={wide} label='Appointment' snap='peek' onClose={onClose} onHeight={onHeight}>
        <SheetTitle title='This appointment does not exist any more' onClose={onClose} />
      </Sheet>
    );
  if (visit.arrival && visit.status === 'open')
    return <CallerSheet visit={visit} wide={wide} onClose={onClose} onHeight={onHeight} />;
  const ready = readiness(visit, now);
  const deadline = deadlineOf(visit);
  const leave = visit.status === 'open' ? leaveBy(visit, now) : null;
  const zone = visit.place.timezone;
  const reachable = visit.withIds.filter((actorId) => numberOf(actorId));
  const go = (): void => {
    const problem = enterVisit(id);
    if (problem) toast(problem);
  };
  return (
    <Sheet wide={wide} label={visit.title} onClose={onClose} onHeight={onHeight} peek={190}>
      <SheetTitle title={visit.title} onClose={onClose}>
        <p className={cn('mt-1 text-[14.5px]', SOFT)}>
          {visit.arrival
            ? dateTime(visit.cameAt ?? visit.endedAt ?? now, zone)
            : visit.at === undefined
              ? 'Whenever the place is open'
              : dateTime(visit.at, zone)}
          {visit.at !== undefined && zone !== homePlace().timezone && ' local time'}
        </p>
        {visit.status !== 'open' ? (
          <p className='mt-1 text-[14.5px] font-medium'>{STATUS[visit.status]}</p>
        ) : ready.state === 'early' ? (
          <p className='mt-1 text-[14px]'>
            {visit.byVideo ? 'The call opens' : 'They expect you from'} {timeOf(ready.from, zone)}
          </p>
        ) : visit.at !== undefined && now > visit.at ? (
          <p className='mt-1 text-[14px] text-[#c5221f] dark:text-[#f28b82]'>
            You are {spanText(now - visit.at)} late.
            {deadline && deadline > now ? ` They wait until ${timeOf(deadline, zone)}.` : ''}
          </p>
        ) : (
          leave && (
            <p
              className={cn(
                'mt-1 text-[14px]',
                leave.at < now ? 'text-[#c5221f] dark:text-[#f28b82]' : 'text-[#188038] dark:text-[#81c995]'
              )}
            >
              {leave.at < now
                ? 'You should be on your way.'
                : `Leave by ${timeOf(leave.at, currentPlace().timezone)}.`}{' '}
              It takes {spanText(leave.span)}.
            </p>
          )
        )}
      </SheetTitle>
      {(visit.status === 'open' || visit.status === 'here') && (
        <div className='no-scrollbar flex gap-2 overflow-x-auto px-5 py-4'>
          {(ready.state === 'ready' || visit.byVideo) && (
            <Pill
              tone='primary'
              disabled={ready.state !== 'ready'}
              icon={visit.byVideo ? <Video size={18} /> : <DoorOpen size={18} />}
              onClick={go}
            >
              {visit.byVideo ? 'Join by video' : 'Go in'}
            </Pill>
          )}
          {!visit.byVideo && ready.state !== 'ready' && (
            <Pill
              tone={ready.state === 'away' || leave ? 'primary' : 'tonal'}
              icon={<CornerUpRight size={18} />}
              disabled={!!trip}
              onClick={() => onDirections(visit)}
            >
              Directions
            </Pill>
          )}
          {ready.state !== 'ready' &&
            !visit.byVideo &&
            visit.status === 'open' &&
            metresBetween(visit.place, currentPlace()) > 200_000 && (
              <Pill
                icon={<Plane size={17} />}
                onClick={() => openApp('outside', `/travel/new?visit=${visit.id}`)}
              >
                Plan the trip
              </Pill>
            )}
          {reachable.slice(0, 1).map((actorId) => (
            <Pill key={actorId} icon={<MessageSquare size={17} />} onClick={() => setWritingTo(actorId)}>
              Message
            </Pill>
          ))}
          {!visit.binding && (
            <Pill tone='outline' icon={<XCircle size={17} />} onClick={() => setCallingOff(true)}>
              Call off
            </Pill>
          )}
        </div>
      )}
      {visit.summary && <p className='px-5 py-3 text-[14.5px]'>{visit.summary}</p>}
      <Row icon={visit.byVideo ? <Video size={20} /> : <MapPin size={20} />}>
        <p>{visit.byVideo ? 'Video call' : visit.place.name}</p>
        {!visit.byVideo && <p className={SOFT}>{visit.place.address ?? visit.place.city}</p>}
      </Row>
      {visit.withIds.length > 0 && (
        <Row icon={<Users size={20} />}>
          <ul className='flex flex-col gap-3'>
            {visit.withIds.map((actorId) => {
              const actor = getActor(actorId);
              return (
                actor && (
                  <li key={actorId} className='flex items-center gap-3'>
                    <Avatar name={actor.name} src={actor.avatarUrl} size={34} square={actor.kind === 'org'} />
                    <span className='min-w-0 flex-1'>
                      <span className='flex items-center gap-1.5'>
                        <span className='truncate'>{actor.name}</span>{' '}
                        <SimMark provenance={provenanceOf(actor)} />
                      </span>
                      <span className={cn('block truncate text-[13px]', SOFT)}>
                        {actor.occupation ?? actor.headline}
                      </span>
                    </span>
                    {numberOf(actorId) && visit.status === 'open' && (
                      <Round
                        flat
                        size={36}
                        label={`Message ${actor.name}`}
                        onClick={() => setWritingTo(actorId)}
                      >
                        <MessageSquare size={16} />
                      </Round>
                    )}
                  </li>
                )
              );
            })}
          </ul>
        </Row>
      )}
      {/* What those who came were told and found is theirs. */}
      {!visit.arrival && (
        <Row icon={<MessageSquare size={20} />}>
          <p className='whitespace-pre-wrap'>{visit.note ?? visit.situation}</p>
        </Row>
      )}
      {writingTo && <Message visit={visit} actorId={writingTo} onClose={() => setWritingTo(null)} />}
      <Dialog
        open={callingOff}
        onClose={() => setCallingOff(false)}
        label='Call off?'
        className={cn('w-full max-w-[340px] rounded-[28px] p-6 font-google', SURFACE)}
      >
        <h2 className='text-[22px] font-medium'>Call it off?</h2>
        <p className={cn('mt-2 text-[14.5px]', SOFT)}>
          Everybody involved is told, and they will remember it.
        </p>
        <textarea
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder='Reason (optional)'
          aria-label='Reason'
          maxLength={300}
          rows={2}
          className={cn(
            'mt-4 w-full resize-none rounded-xl border bg-transparent px-3 py-2 text-[14.5px] outline-none focus-visible:border-[#007b8b]',
            LINE
          )}
        />
        <div className='mt-4 flex justify-end gap-2'>
          <Pill tone='outline' onClick={() => setCallingOff(false)}>
            Keep it
          </Pill>
          <Pill
            tone='danger'
            onClick={() => {
              cancel(id, reason.trim(), 'player');
              setCallingOff(false);
            }}
          >
            Call off
          </Pill>
        </div>
      </Dialog>
    </Sheet>
  );
}
