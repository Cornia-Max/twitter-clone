import cn from 'clsx';
import { openApp, openUrl, share } from '@/os/api';
import { useAccount } from '@/world/accounts';
import {
  between,
  calendar,
  firstDay,
  occurrenceOn,
  respond,
  toggleDone
} from '../../engine/calendar/calendar';
import { describeRule } from '../../engine/calendar/recurrence';
import { useContacts } from '../../engine/contacts';
import { cityOf, daysBetween, deviceZone } from '../../engine/time';
import { Btn, Face, Icon, IconBtn, More, TAP } from '../kit';
import { remove } from './actions';
import { reminderText } from './form';
import { rangeText, sceneOf, today, whenText } from './look';
import type { Guest, Occurrence, Response } from '../../engine/calendar/calendar';
import type { ReactNode } from 'react';
import type { IconName } from '../kit';

const ANSWERS: [Response, string][] = [
  ['yes', 'Yes'],
  ['no', 'No'],
  ['maybe', 'Maybe']
];

/** Text of others, with links to open. */
const Linked = ({ text }: { text: string }): React.JSX.Element => (
  <>
    {text.split(/(https?:\/\/[^\s<>"')]+)/).map((part, i) =>
      i % 2 ? (
        <button
          key={i}
          type='button'
          onClick={() => openUrl(part)}
          className='text-left break-all text-(--primary) underline'
        >
          {part}
        </button>
      ) : (
        part
      )
    )}
  </>
);

/** Everything about one time an event happens; a page on phones, a card on wide windows. */
export function EventView({
  o,
  card,
  onClose,
  onEdit,
  onCopy
}: {
  o: Occurrence;
  card?: boolean;
  onClose: () => void;
  onEdit: () => void;
  onCopy: () => void;
}): React.JSX.Element {
  const contacts = useContacts();
  const google = useAccount('google');
  const zone = deviceZone();
  const { event, kind } = o;
  const own = kind === 'event' || kind === 'task';
  const scene = card ? null : sceneOf(o);
  const guests = event.guests ?? [];
  const count = (r: Response): number => guests.filter((g) => g.response === r).length;
  const summary = (
    [
      ['yes', 'yes'],
      ['no', 'no'],
      ['maybe', 'maybe'],
      ['pending', 'awaiting']
    ] as const
  )
    .filter(([r]) => count(r))
    .map(([r, word]) => `${count(r)} ${word}`)
    .join(', ');
  const meet = event.link && /meet\.google|zoom\.us|teams\.microsoft|webex/.test(event.link);
  const text = `${o.title}\n${whenText(o)}${event.location ? `\n${event.location}` : ''}${event.link ? `\n${event.link}` : ''}`;
  const row = (
    icon: IconName | null,
    body: ReactNode,
    sub?: ReactNode,
    run?: () => void
  ): React.JSX.Element => {
    const Tag = run ? 'button' : 'div';
    return (
      <Tag
        type={run ? 'button' : undefined}
        onClick={run}
        className={cn('flex w-full items-start gap-6 px-6 py-3 text-left', run && TAP)}
      >
        <span className='w-6 shrink-0 text-(--sub)'>{icon && <Icon name={icon} />}</span>
        <span className='min-w-0 flex-1'>
          <span className='block leading-6 whitespace-pre-wrap [overflow-wrap:anywhere]'>{body}</span>
          {sub && <span className='mt-0.5 block text-sm text-(--sub)'>{sub}</span>}
        </span>
      </Tag>
    );
  };
  const over = scene ? 'bg-black/40 text-white' : '';
  const birthday = kind === 'birthday' ? contacts.find((c) => `birthday:${c.id}` === event.id) : undefined;
  const until = daysBetween(today(), o.day);
  return (
    <article
      aria-label={o.title}
      className={cn('relative flex h-full flex-col bg-(--grid)', card && 'max-h-[34rem] bg-transparent')}
    >
      {scene && (
        <div
          aria-hidden
          className='relative h-52 shrink-0 overflow-hidden text-white'
          style={{
            background: `linear-gradient(100deg, color-mix(in srgb, ${scene.tint} 60%, #3b3b52), ${scene.tint} 55%, color-mix(in srgb, ${scene.tint} 75%, white))`
          }}
        >
          <span className='absolute -right-10 -bottom-24 size-64 rounded-full bg-white/15' />
          <Icon name={scene.icon} size={132} className='absolute right-8 bottom-5 -rotate-8 opacity-90' />
        </div>
      )}
      <header
        className={cn(
          'flex h-16 shrink-0 items-center gap-2 px-3',
          card && 'h-14 justify-end gap-0',
          scene && 'absolute inset-x-0 top-0 z-10'
        )}
      >
        {!card && <IconBtn icon='close' label='Close' size={40} className={over} onClick={onClose} />}
        <span className={cn('flex-1', card && 'hidden')} />
        {own && event.source === 'player' && (
          <IconBtn
            icon='edit'
            label='Edit'
            size={40}
            iconSize={card ? 20 : 24}
            className={over}
            onClick={onEdit}
          />
        )}
        {own && card && (
          <IconBtn
            icon='delete'
            label='Delete'
            size={40}
            iconSize={20}
            onClick={() => void remove(o).then((gone) => gone && onClose())}
          />
        )}
        {own && (
          <More
            size={40}
            className={over}
            items={[
              !card && { label: 'Delete', onSelect: () => void remove(o).then((gone) => gone && onClose()) },
              { label: 'Duplicate', onSelect: onCopy },
              { label: 'Share', onSelect: () => void share({ title: o.title, text }) },
              !!guests.length && {
                label: 'Email guests',
                onSelect: () =>
                  openApp(
                    'gmail',
                    `/compose?to=${encodeURIComponent(guests.map((g) => g.email).join(','))}&subject=${encodeURIComponent(o.title)}`
                  )
              }
            ]}
          />
        )}
        {card && <IconBtn icon='close' label='Close' size={40} iconSize={20} onClick={onClose} />}
      </header>
      <div
        className={cn(
          'min-h-0 flex-1 overflow-y-auto pb-4',
          scene && 'relative -mt-5 rounded-t-3xl bg-(--grid) pt-3'
        )}
      >
        <div className='flex gap-6 px-6 pt-1 pb-3'>
          <span className='grid h-8 w-6 shrink-0 place-items-center'>
            <span
              className={cn(
                'size-4.5 rounded-[5px]',
                event.response === 'pending' && 'border-2 border-(--c) bg-transparent!'
              )}
              style={{ backgroundColor: o.color, '--c': o.color } as React.CSSProperties}
            />
          </span>
          <div className='min-w-0'>
            <h1 className={cn('text-[22px] leading-8 [overflow-wrap:anywhere]', o.done && 'line-through')}>
              {o.title}
            </h1>
            <p className='text-sm leading-5'>{whenText(o)}</p>
            {!o.allDay && event.zone !== zone && (
              <p className='text-sm leading-5 text-(--sub)'>
                {rangeText(o.startsAt, o.endsAt, event.zone)} {cityOf(event.zone)} time
              </p>
            )}
            {event.rule && <p className='text-sm leading-5'>{describeRule(event.rule, o.ruleDay)}</p>}
            {kind === 'birthday' && until > 0 && until < 60 && (
              <p className='text-sm leading-5 text-(--sub)'>In {until === 1 ? 'one day' : `${until} days`}</p>
            )}
          </div>
        </div>
        {event.link &&
          (meet ? (
            <div className='flex items-start gap-6 px-6 py-3'>
              <Icon name='videocam' className='text-(--sub)' />
              <div className='min-w-0'>
                <Btn look='filled' onClick={() => openUrl(event.link ?? '')}>
                  Join with{' '}
                  {/zoom/.test(event.link)
                    ? 'Zoom'
                    : /teams/.test(event.link)
                      ? 'Microsoft Teams'
                      : /webex/.test(event.link)
                        ? 'Webex'
                        : 'Google Meet'}
                </Btn>
                <p className='mt-2 truncate text-sm text-(--sub)'>{event.link.replace(/^https?:\/\//, '')}</p>
              </div>
            </div>
          ) : (
            row('link', event.link.replace(/^https?:\/\//, ''), undefined, () => openUrl(event.link ?? ''))
          ))}
        {event.location &&
          row('location_on', event.location, undefined, () =>
            openUrl(`https://www.google.com/maps/search/${encodeURIComponent(event.location ?? '')}`)
          )}
        {guests.length > 0 && (
          <>
            {row('group', `${guests.length} ${guests.length === 1 ? 'guest' : 'guests'}`, summary)}
            {event.source === 'player' && (
              <Person
                name={google?.displayName ?? 'You'}
                photo={google?.avatarUrl}
                own
                note='Organizer'
                response='yes'
              />
            )}
            {guests.map((guest) => {
              const c = contacts.find(
                (x) =>
                  (x.actorId && x.actorId === guest.actorId) ||
                  x.emails.some(({ value }) => value.toLowerCase() === guest.email.toLowerCase())
              );
              return (
                <Person
                  key={guest.email}
                  name={guest.name ?? guest.email}
                  photo={c?.photo}
                  note={guest.note ?? (guest.actorId ? undefined : 'No answer possible from this address')}
                  response={guest.response}
                  onClick={c && (() => openApp('contacts', `/person/${c.id}`))}
                />
              );
            })}
          </>
        )}
        {event.reminders.length > 0 &&
          row('notifications', event.reminders.map((r) => reminderText(r, o.allDay)).join('\n'))}
        {birthday &&
          row('person', birthday.name, 'Open contact', () =>
            openApp('contacts', `/person/${birthday.id === 'me' ? 'me' : birthday.id}`)
          )}
        {event.notes && row(kind === 'holiday' ? 'info' : 'notes', <Linked text={event.notes} />)}
        {own && row('calendar_today', kind === 'task' ? 'My Tasks' : 'Events', google?.email)}
        {event.source === 'invite' &&
          row(null, <span className='text-sm text-(--sub)'>You were invited to this event.</span>)}
      </div>
      {event.source === 'invite' && (
        <footer
          className={cn(
            'flex h-18 shrink-0 items-center gap-2 border-t border-(--rule) px-6',
            !card && 'bg-(--page)'
          )}
        >
          <span className='flex-1 font-medium'>Going?</span>
          {ANSWERS.map(([value, label]) => (
            <button
              key={value}
              type='button'
              aria-pressed={event.response === value}
              onClick={() => respond(event.id, value)}
              className={cn(
                'h-10 rounded-full border px-4.5 text-sm font-medium',
                event.response === value
                  ? 'border-transparent bg-(--active) text-(--on-active)'
                  : 'border-[#747775] dark:border-[#8E918F]',
                TAP
              )}
            >
              {label}
            </button>
          ))}
        </footer>
      )}
      {kind === 'task' && (
        <footer
          className={cn(
            'flex h-18 shrink-0 items-center justify-end border-t border-(--rule) px-4',
            !card && 'bg-(--page)'
          )}
        >
          <Btn onClick={() => toggleDone(event.id, o.ruleDay)}>
            {o.done ? 'Mark uncompleted' : 'Mark completed'}
          </Btn>
        </footer>
      )}
    </article>
  );
}

function Person({
  name,
  photo,
  own,
  note,
  response,
  onClick
}: {
  name: string;
  photo?: string;
  own?: boolean;
  note?: string;
  response: Guest['response'];
  onClick?: () => void;
}): React.JSX.Element {
  const Tag = onClick ? 'button' : 'div';
  const badge = {
    yes: ['check', 'bg-[#188038]'],
    no: ['close', 'bg-[#D93025]'],
    maybe: ['help', 'bg-[#5F6368]'],
    pending: null
  }[response] as [IconName, string] | null;
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={cn('flex min-h-14 w-full items-center gap-4 py-1.5 pr-6 pl-18 text-left', onClick && TAP)}
    >
      <span className='relative'>
        <Face name={name} src={photo} own={own} size={32} />
        {badge && (
          <span
            aria-label={response}
            className={cn(
              'absolute -right-1 -bottom-1 grid size-4 place-items-center rounded-full text-white ring-2 ring-(--grid)',
              badge[1]
            )}
          >
            <Icon name={badge[0]} size={12} />
          </span>
        )}
      </span>
      <span className='min-w-0'>
        <span className='block truncate text-sm'>{name}</span>
        {note && <span className='block text-[13px] leading-4 text-(--sub)'>{note}</span>}
      </span>
    </Tag>
  );
}

/** The event at an address like `/event/<id>/<day>`. */
export function lookUp(id: string, day?: string): Occurrence | undefined {
  const zone = deviceZone();
  const stored = calendar.get().events[id];
  if (stored) return occurrenceOn(stored, stored.rule && day ? day : firstDay(stored), zone);
  return day ? between(day, day, zone).find((o) => o.event.id === id) : undefined;
}
