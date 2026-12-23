import { useState } from 'react';
import { Bell, CalendarDays, Check, MapPin, Users } from 'lucide-react';
import { clock, HOUR, MINUTE, useNow } from '@/kernel/clock';
import { atThere, isoThere } from '@/world/governments/seats';
import { getPlayer } from '@/world/player';
import { plural } from '@/ui/format';
import {
  announceGathering,
  callOffGathering,
  changeGathering,
  toggleInterest,
  useGatherings,
  whenOf,
  whereOf
} from '../engine/gatherings';
import { nameIn } from '../engine/people';
import { permissionsIn } from '../engine/permissions';
import { channelsOf } from '../engine/servers';
import { myId, useServer } from '../engine/state';
import { SpeakerIcon } from './icons';
import { Area, Button, Empty, Field, Modal, ModalFooter, ModalHeader, SCROLL, Select } from './kit';
import { Markup } from './markup';
import { UserAvatar } from './user-bits';
import type { Gathering } from '../engine/gatherings';
import type { Id } from '@/contracts/common';

const zone = (): string => getPlayer()?.home.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
const ELSEWHERE = '';

/** What stands above the channels: "2 Events". */
export function EventsRow({
  serverId,
  manage,
  onOpen
}: {
  serverId: Id;
  manage: boolean;
  onOpen: () => void;
}): React.JSX.Element | null {
  const now = useNow(MINUTE);
  const all = useGatherings(serverId);
  const live = all.find(({ startAt }) => startAt <= now);
  if (!all.length && !manage) return null;
  return (
    <button
      type='button'
      className='mx-2 mb-0.5 flex h-8 w-[calc(100%-16px)] items-center gap-1.5 rounded-lg px-2 text-left text-[16px] font-medium text-(--d-channel) hover:bg-(--d-hover) hover:text-(--d-strong) @max-[44rem]:h-10'
      onClick={onOpen}
    >
      <CalendarDays size={20} className='shrink-0' />
      <span className='truncate'>{all.length ? plural(all.length, 'Event') : 'Events'}</span>
      {live && (
        <span className='ml-auto shrink-0 text-[12px] font-semibold text-(--d-positive)'>Live now</span>
      )}
    </button>
  );
}

export function EventsModal({
  serverId,
  onClose
}: {
  serverId: Id;
  onClose: () => void;
}): React.JSX.Element | null {
  const server = useServer(serverId);
  const all = useGatherings(serverId);
  const [form, setForm] = useState<Gathering | 'new' | null>(null);
  if (!server) return null;
  const manage = permissionsIn(server, myId()).has('manage_server');
  if (form)
    return (
      <EventForm
        serverId={serverId}
        event={form === 'new' ? undefined : form}
        onBack={() => setForm(null)}
        onClose={onClose}
      />
    );
  return (
    <Modal open onClose={onClose} label='Events' className='w-[520px]' fullScreenOnNarrow>
      <ModalHeader title={all.length ? plural(all.length, 'Event') : 'Events'} onClose={onClose} />
      <div className={`flex-1 space-y-3 px-4 pb-4 ${SCROLL}`}>
        {all.map((one) => (
          <EventCard key={one.id} event={one} manage={manage} onEdit={() => setForm(one)} />
        ))}
        {!all.length && (
          <Empty
            title='There are no upcoming events.'
            text='Schedule an event for any planned activity in your server.'
          />
        )}
      </div>
      {manage && (
        <ModalFooter>
          <Button onClick={() => setForm('new')}>Create Event</Button>
        </ModalFooter>
      )}
    </Modal>
  );
}

function EventCard({
  event,
  manage,
  onEdit
}: {
  event: Gathering;
  manage: boolean;
  onEdit: () => void;
}): React.JSX.Element {
  const now = useNow(MINUTE);
  const server = useServer(event.serverId);
  const live = event.startAt <= now;
  const going = event.interested.some(({ id }) => id === myId());
  const interested = event.interested.filter(({ at }) => at <= now).length;
  return (
    <article className='rounded-lg border border-(--d-line) bg-(--d-lowest)/40 p-4'>
      <div className='flex items-center gap-2 text-[14px] leading-5 font-semibold'>
        <CalendarDays size={18} className={live ? 'text-(--d-positive)' : 'text-(--d-link)'} />
        <span className={live ? 'text-(--d-positive)' : 'text-(--d-link)'}>
          {live ? 'Happening now' : whenOf(event.startAt)}
        </span>
        <span className='flex-1' />
        <span title={`Created by ${nameIn(server, event.byId)}`}>
          <UserAvatar id={event.byId} size={20} />
        </span>
        <span
          className='flex items-center gap-1 rounded-full bg-(--d-active) px-2 text-[12px] text-(--d-subtle)'
          aria-label={`${interested} interested`}
        >
          <Users size={13} /> {interested}
        </span>
      </div>
      <h3 className='mt-2 text-[18px] leading-6 font-bold break-words text-(--d-strong)'>{event.name}</h3>
      {event.about && (
        <div className='mt-1 text-[14px] leading-5 wrap-anywhere text-(--d-subtle)'>
          <Markup text={event.about} server={server} />
        </div>
      )}
      <div className='mt-3 flex flex-wrap items-center gap-2 border-t border-(--d-line-muted) pt-3'>
        <span className='flex min-w-0 flex-1 items-center gap-1.5 text-[14px] text-(--d-subtle)'>
          {event.channelId ? <SpeakerIcon size={18} /> : <MapPin size={18} className='shrink-0' />}
          <span className='truncate'>{whereOf(event)}</span>
        </span>
        {manage && (
          <>
            <Button look='plain' size='sm' onClick={() => callOffGathering(event.id)}>
              Cancel Event
            </Button>
            <Button look='plain' className='bg-(--d-active)' size='sm' onClick={onEdit}>
              Edit
            </Button>
          </>
        )}
        <Button
          look='plain'
          className='bg-(--d-active)'
          size='sm'
          aria-pressed={going}
          onClick={() => toggleInterest(event.id)}
        >
          <span className='flex items-center gap-1.5'>
            {going ? <Check size={16} /> : <Bell size={16} />} Interested
          </span>
        </Button>
      </div>
    </article>
  );
}

function EventForm({
  serverId,
  event,
  onBack,
  onClose
}: {
  serverId: Id;
  event?: Gathering;
  onBack: () => void;
  onClose: () => void;
}): React.JSX.Element {
  const rooms = channelsOf(serverId).filter(({ kind }) => kind === 'voice');
  const [name, setName] = useState(event?.name ?? '');
  const [about, setAbout] = useState(event?.about ?? '');
  const [room, setRoom] = useState(event ? (event.channelId ?? ELSEWHERE) : (rooms[0]?.id ?? ELSEWHERE));
  const [place, setPlace] = useState(event?.place ?? '');
  const [from, setFrom] = useState(
    isoThere(event?.startAt ?? Math.ceil((clock.now() + HOUR) / HOUR) * HOUR, zone())
  );
  const [to, setTo] = useState(event ? isoThere(event.endAt, zone()) : '');
  const [error, setError] = useState('');
  const ready = !!name.trim() && (!!room || !!place.trim());
  return (
    <Modal open onClose={onClose} label='Create Event' className='w-[480px]' fullScreenOnNarrow>
      <ModalHeader title={event ? 'Edit Event' : 'Create Event'} onClose={onClose} />
      <form
        id='event-form'
        className={`flex-1 space-y-4 px-6 pb-2 ${SCROLL}`}
        onSubmit={(submitted) => {
          submitted.preventDefault();
          const startAt = atThere(from, zone());
          const endAt = to ? atThere(to, zone()) : null;
          if (!startAt || (!event && startAt <= clock.now()))
            return setError('Pick a start time that is still to come.');
          if (endAt && endAt <= startAt) return setError('The end has to be after the start.');
          const wished = {
            name: name.trim(),
            about: about.trim(),
            startAt,
            ...(endAt && { endAt }),
            ...(room ? { channelId: room } : { place: place.trim() })
          };
          if (event) changeGathering(event.id, wished);
          else announceGathering(serverId, myId(), wished);
          onBack();
        }}
      >
        <Field
          label='Event Topic'
          required
          maxLength={100}
          placeholder="What's your event?"
          value={name}
          onChange={(typed) => setName(typed.target.value)}
        />
        <Select
          label='Where is your event?'
          value={room}
          onChange={setRoom}
          options={[
            ...rooms.map((one) => ({ value: one.id, label: one.name })),
            { value: ELSEWHERE, label: 'Somewhere else' }
          ]}
        />
        {!room && (
          <Field
            label='Enter a location'
            required
            maxLength={100}
            placeholder='Add a location, link, or something.'
            value={place}
            onChange={(typed) => setPlace(typed.target.value)}
          />
        )}
        <Field
          label='Start'
          required
          type='datetime-local'
          value={from}
          error={error}
          onChange={(typed) => {
            setError('');
            setFrom(typed.target.value);
          }}
        />
        <Field label='End' type='datetime-local' value={to} onChange={(typed) => setTo(typed.target.value)} />
        <Area
          label='Description'
          maxLength={1000}
          rows={4}
          placeholder='Tell people a little more about your event.'
          value={about}
          onChange={(typed) => setAbout(typed.target.value)}
        />
      </form>
      <ModalFooter>
        <Button look='plain' onClick={onBack}>
          Back
        </Button>
        <Button type='submit' form='event-form' disabled={!ready}>
          {event ? 'Save Changes' : 'Create Event'}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
