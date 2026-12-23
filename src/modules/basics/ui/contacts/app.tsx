import { useState } from 'react';
import cn from 'clsx';
import { clock, DAY } from '@/kernel/clock';
import { openApp, share } from '@/os/api';
import { SimMark } from '@/ui/sim-mark';
import { contactsState } from '../../engine/contacts-state';
import { findContacts, letterOf, ownCard, useContacts } from '../../engine/contacts';
import { addDays, dayAt, dayFrom, dayText, daysBetween, deviceZone, partsOfDay } from '../../engine/time';
import { Btn, Empty, Face, Fab, Icon, IconBtn, More, Nav, routeOf, SearchField, TAP } from '../kit';
import { Root } from '../root';
import { shortTime } from '../messages/list';
import { EditContact } from './edit';
import { ManageLabels, MergeAndFix, Organize, TrashPage } from './organize';
import { Person } from './person';
import type { Contact } from '../../engine/contacts';
import type { SurfaceProps } from '@/contracts/module';

const TABS = [
  { id: 'contacts', label: 'Contacts', icon: 'person', iconOn: 'person_fill' },
  { id: 'highlights', label: 'Highlights', icon: 'auto_awesome', iconOn: 'auto_awesome' },
  { id: 'organize', label: 'Organize', icon: 'bookmark', iconOn: 'bookmark_fill' }
] as const;

type Go = SurfaceProps['navigate'];

export default function Contacts({ path, navigate, back }: SurfaceProps): React.JSX.Element {
  const { parts, query } = routeOf(path);
  const [page = 'contacts', id] = parts;
  const contacts = useContacts();
  const [text, setText] = useState('');
  const [searching, setSearching] = useState(false);
  const me = ownCard();
  const tab = TABS.some((t) => t.id === page) ? page : 'contacts';
  const label = query.get('label');

  const detail =
    page === 'person' && id ? (
      <Person key={id} id={id} navigate={navigate} back={back} />
    ) : page === 'new' ? (
      <EditContact
        key={path}
        phone={query.get('phone') ?? ''}
        email={query.get('email') ?? ''}
        name={query.get('name') ?? ''}
        back={back}
        onSaved={(saved) => navigate(`/person/${saved}`, { replace: true })}
      />
    ) : page === 'edit' && id ? (
      <EditContact key={path} id={id} back={back} onSaved={back} />
    ) : page === 'merge' ? (
      <MergeAndFix back={back} />
    ) : page === 'trash' ? (
      <TrashPage back={back} />
    ) : page === 'labels' ? (
      <ManageLabels back={back} navigate={navigate} />
    ) : null;

  return (
    <Root className='bg-(--page)' palette='[--page:#F0F3F8]! dark:[--page:#131314]!'>
      <div
        className={cn(
          'flex h-full min-w-0 flex-1 flex-col @min-[44rem]:flex-row @min-[56rem]:max-w-[32rem]',
          detail && 'hidden @min-[56rem]:flex'
        )}
      >
        <div className='relative flex min-h-0 min-w-0 flex-1 flex-col'>
          {searching ? (
            <SearchField
              value={text}
              onChange={setText}
              onClose={() => {
                setSearching(false);
                setText('');
              }}
              placeholder='Search contacts'
              className='mx-2.5 mt-3 rounded-full bg-[#DCE3EB] dark:bg-(--high)'
            />
          ) : (
            <div className='mx-2.5 mt-3 flex h-14 shrink-0 items-center rounded-full bg-[#DCE3EB] dark:bg-(--high)'>
              <button
                type='button'
                onClick={() => setSearching(true)}
                className={cn(
                  'flex h-full min-w-0 flex-1 items-center gap-4 rounded-full pl-4 text-(--sub)',
                  TAP
                )}
              >
                <Icon name='search' /> Search contacts
              </button>
              <button
                type='button'
                aria-label='Your info'
                onClick={() => navigate('/person/me')}
                className={cn('mr-2 rounded-full p-1', TAP)}
              >
                <Face name={me?.name ?? 'You'} src={me?.photo} own size={32} />
              </button>
            </div>
          )}
          <div className='min-h-0 flex-1 overflow-y-auto pb-24'>
            {searching && text.trim() ? (
              <Results
                contacts={findContacts(contacts, text)}
                onOpen={(c) => navigate(`/person/${c}`)}
                text={text}
              />
            ) : tab === 'highlights' ? (
              <Highlights contacts={contacts} navigate={navigate} />
            ) : tab === 'organize' ? (
              <Organize contacts={contacts} navigate={navigate} />
            ) : (
              <List contacts={contacts} me={me} label={label} open={id} navigate={navigate} />
            )}
          </div>
          {tab === 'contacts' && (
            <Fab
              icon='add'
              label='Create contact'
              onClick={() => navigate('/new')}
              className='absolute right-4 bottom-4 @min-[44rem]:hidden'
            />
          )}
        </div>
        <Nav
          items={[...TABS]}
          active={tab}
          onSelect={(next) => navigate(`/${next}`, { replace: true })}
          className='bg-[#E9EDF6] dark:bg-(--surface) @min-[44rem]:bg-transparent!'
          top={<Fab icon='add' label='Create contact' onClick={() => navigate('/new')} />}
        />
      </div>
      <div className={cn('h-full min-w-0 flex-1', !detail && 'hidden @min-[56rem]:block')}>
        {detail ?? (
          <div className='grid h-full place-items-center'>
            <Empty
              icon='contacts'
              title='No contact selected'
              text='Choose somebody on the left to see how to reach them'
            />
          </div>
        )}
      </div>
    </Root>
  );
}

const Group = ({
  title,
  children,
  star
}: {
  title: string;
  children: React.ReactNode;
  star?: boolean;
}): React.JSX.Element => (
  <section>
    <h2 className='flex items-center gap-1.5 px-4 pt-4 pb-2 text-sm font-medium text-(--primary)'>
      {star && <Icon name='star_fill' size={16} />}
      {title}
    </h2>
    <div className='mx-2.5 space-y-0.5 overflow-hidden rounded-xl'>{children}</div>
  </section>
);

function Row({
  contact: c,
  open,
  onOpen,
  sub
}: {
  contact: Contact;
  open?: boolean;
  onOpen: () => void;
  sub?: string;
}): React.JSX.Element {
  return (
    <button
      type='button'
      aria-current={open ? 'true' : undefined}
      onClick={onOpen}
      className={cn(
        'flex min-h-16 w-full items-center gap-4 px-4 py-2 text-left',
        open ? 'bg-(--tint) text-(--on-tint)' : 'bg-(--surface)',
        TAP
      )}
    >
      <Face name={c.name} src={c.photo} business={c.business} />
      <span className='min-w-0 flex-1'>
        <span className='flex items-center gap-1.5 text-base'>
          <span className='truncate'>{c.name}</span>
          {c.real && <SimMark provenance='simulated' />}
        </span>
        {sub && <span className='block truncate text-sm text-(--sub)'>{sub}</span>}
      </span>
    </button>
  );
}

function List({
  contacts,
  me,
  label,
  open,
  navigate
}: {
  contacts: Contact[];
  me: Contact | null;
  label: string | null;
  open?: string;
  navigate: Go;
}): React.JSX.Element {
  const { sort, labels } = contactsState.use();
  const shown = label ? contacts.filter((c) => c.labels.includes(label)) : contacts;
  const stars = shown.filter(({ favourite }) => favourite);
  const names = [...new Set([...Object.keys(labels), ...contacts.flatMap((c) => c.labels)])].sort();
  const groups: [string, Contact[]][] = [];
  for (const contact of shown) {
    const letter = letterOf(contact);
    if (groups.at(-1)?.[0] === letter) groups.at(-1)?.[1].push(contact);
    else groups.push([letter, [contact]]);
  }
  const go = (c: Contact): void => navigate(`/person/${c.id}`);
  const pick = (name: string | null): void =>
    navigate(name ? `/contacts?label=${encodeURIComponent(name)}` : '/contacts', { replace: true });
  return (
    <>
      <div className='flex h-14 items-center pr-1 pl-4 text-sm'>
        <Icon name='people' size={20} className='mr-1 text-(--sub)' />
        <More
          align='start'
          label='Choose which contacts to show'
          trigger={
            <button
              type='button'
              className={cn('flex h-9 items-center gap-1 rounded-full px-2 font-medium', TAP)}
            >
              {label ?? 'All contacts'} <Icon name='expand_more' size={18} />
            </button>
          }
          items={[
            { label: 'All contacts', checked: !label, onSelect: () => pick(null) },
            ...names.map((name) => ({ label: name, checked: name === label, onSelect: () => pick(name) }))
          ]}
        />
        <span className='flex-1' />
        <IconBtn icon='label' label='Labels' onClick={() => navigate('/labels')} />
        <More
          icon='filter_list'
          label='Sort contacts'
          items={(['first', 'last'] as const).map((by) => ({
            label: by === 'first' ? 'Sort by first name' : 'Sort by last name',
            checked: sort === by,
            onSelect: () => contactsState.set((s) => void (s.sort = by))
          }))}
        />
      </div>
      {me && !label && (
        <div className='mx-2.5 flex items-center overflow-hidden rounded-xl bg-(--surface)'>
          <button
            type='button'
            onClick={() => navigate('/person/me')}
            className={cn('flex h-16 min-w-0 flex-1 items-center gap-4 px-4 text-left', TAP)}
          >
            <Face name={me.name} src={me.photo} own />
            <span className='min-w-0'>
              <span className='block text-xs text-(--sub)'>Your info</span>
              <span className='block truncate'>{me.name}</span>
            </span>
          </button>
          <IconBtn
            icon='share'
            label='Share your info'
            onClick={() => void share({ title: me.name, text: cardText(me) })}
            className='mr-1'
          />
        </div>
      )}
      {!!stars.length && (
        <Group title='Favorites' star>
          {stars.map((c) => (
            <Row key={c.id} contact={c} open={open === c.id} onOpen={() => go(c)} />
          ))}
        </Group>
      )}
      {groups.map(([letter, list]) => (
        <Group key={letter} title={letter}>
          {list.map((c) => (
            <Row key={c.id} contact={c} open={open === c.id} onOpen={() => go(c)} />
          ))}
        </Group>
      ))}
      {!shown.length && (
        <Empty
          icon={label ? 'label' : 'contacts'}
          title={label ? `Nobody has the label “${label}”` : 'No contacts yet'}
          text={
            label
              ? 'Open a contact and add the label there'
              : 'People you get to know show up here. You can also add your own.'
          }
        >
          {!label && <Btn onClick={() => navigate('/new')}>Create contact</Btn>}
        </Empty>
      )}
    </>
  );
}

/** What is sent when a contact is shared. */
export const cardText = (c: Contact): string =>
  [
    c.name,
    [c.title, c.company].filter(Boolean).join(', '),
    ...c.phones.map((p) => p.value),
    ...c.emails.map((e) => e.value),
    c.address,
    c.website
  ]
    .filter(Boolean)
    .join('\n');

function Results({
  contacts,
  onOpen,
  text
}: {
  contacts: Contact[];
  onOpen: (id: string) => void;
  text: string;
}): React.JSX.Element {
  if (!contacts.length)
    return (
      <Empty icon='person_search' title='No contacts found' text={`Nobody here matches “${text.trim()}”`} />
    );
  return (
    <Group title={contacts.length === 1 ? '1 contact' : `${contacts.length} contacts`}>
      {contacts.map((c) => (
        <Row key={c.id} contact={c} onOpen={() => onOpen(c.id)} sub={c.emails[0]?.value ?? c.company} />
      ))}
    </Group>
  );
}

/** The next birthday, counted from today. */
export function nextBirthday(birthday: string): { day: string; inDays: number; age?: number } {
  const today = dayAt(clock.now(), deviceZone());
  const [, year, month, date] = /^(?:(\d{4})|-)-(\d\d)-(\d\d)$/.exec(birthday) ?? [];
  const [now] = partsOfDay(today);
  const on = (y: number): string => dayFrom(y, Number(month), Number(date));
  const next = on(now) < today ? on(now + 1) : on(now);
  return {
    day: next,
    inDays: daysBetween(today, next),
    age: year ? partsOfDay(next)[0] - Number(year) : undefined
  };
}

function Highlights({ contacts, navigate }: { contacts: Contact[]; navigate: Go }): React.JSX.Element {
  const { viewed } = contactsState.use();
  const now = clock.now();
  const stars = contacts.filter(({ favourite }) => favourite);
  const birthdays = contacts
    .flatMap((c) => (c.birthday ? [{ c, next: nextBirthday(c.birthday) }] : []))
    .filter(({ next }) => next.inDays <= 14)
    .sort((a, b) => a.next.inDays - b.next.inDays);
  const recent = viewed
    .flatMap(({ id, at }) => {
      const c = contacts.find((x) => x.id === id);
      return c ? [{ c, at, what: 'Viewed' }] : [];
    })
    .concat(
      contacts.flatMap((c) =>
        c.lastContactAt && now - c.lastContactAt < 30 * DAY
          ? [{ c, at: c.lastContactAt, what: 'In touch' }]
          : []
      )
    )
    .sort((a, b) => b.at - a.at)
    .filter(({ c }, i, all) => all.findIndex((x) => x.c.id === c.id) === i)
    .slice(0, 8);
  const today = dayAt(now, deviceZone());
  return (
    <>
      <div className='flex h-12 items-center justify-between pr-2 pl-4 text-sm font-medium'>
        Favorites <Btn onClick={() => navigate('/contacts', { replace: true })}>Add</Btn>
      </div>
      {stars.length ? (
        <div className='grid grid-cols-4 gap-1 px-2.5'>
          {stars.map((c) => (
            <button
              key={c.id}
              type='button'
              onClick={() => navigate(`/person/${c.id}`)}
              className={cn('flex flex-col items-center gap-2 rounded-2xl p-2', TAP)}
            >
              <Face name={c.name} src={c.photo} size={72} business={c.business} />
              <span className='line-clamp-2 text-center text-xs leading-4 font-medium'>{c.name}</span>
            </button>
          ))}
        </div>
      ) : (
        <p className='mx-2.5 rounded-xl bg-(--surface) p-5 text-sm leading-5 text-(--sub)'>
          Tap the star on a contact to keep the people who matter most right here.
        </p>
      )}
      {!!birthdays.length && (
        <>
          <h2 className='px-4 pt-6 pb-3 text-sm font-medium'>For you</h2>
          <div className='space-y-2'>
            {birthdays.map(({ c, next }) => (
              <div key={c.id} className='mx-2.5 rounded-[20px] bg-(--green) p-4 text-(--on-green)'>
                <div className='flex items-start gap-3'>
                  <Face name={c.name} src={c.photo} />
                  <div className='min-w-0 flex-1'>
                    <p className='font-medium'>{c.name}’s birthday</p>
                    <p className='text-sm'>
                      {next.inDays === 0
                        ? 'Today'
                        : next.day === addDays(today, 1)
                          ? 'Tomorrow'
                          : dayText(next.day, { weekday: 'long', month: 'long', day: 'numeric' })}
                      {!!next.age && ` • turns ${next.age}`}
                    </p>
                  </div>
                  <Icon name='cake' size={40} />
                </div>
                {!!c.phones.length && (
                  <div className='mt-3 flex gap-2'>
                    {(
                      [
                        [
                          'call',
                          'Call',
                          () => openApp('phone', `/dial?number=${encodeURIComponent(c.phones[0].value)}`)
                        ],
                        [
                          'chat_bubble',
                          'Message',
                          () => openApp('messages', `/thread/${encodeURIComponent(c.phones[0].value)}`)
                        ]
                      ] as const
                    ).map(([icon, label, run]) => (
                      <button
                        key={label}
                        type='button'
                        onClick={run}
                        className={cn(
                          'flex h-9 items-center gap-2 rounded-full bg-[#146C2E] px-4 text-sm font-medium text-white',
                          TAP
                        )}
                      >
                        <Icon name={icon} size={18} /> {label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}
      {!!recent.length && (
        <>
          <h2 className='px-4 pt-6 pb-3 text-sm font-medium'>Recents</h2>
          <div className='mx-2.5 space-y-0.5 overflow-hidden rounded-xl'>
            {recent.map(({ c, at, what }) => (
              <Row
                key={c.id}
                contact={c}
                onOpen={() => navigate(`/person/${c.id}`)}
                sub={`${what} • ${shortTime(at, now)}`}
              />
            ))}
          </div>
        </>
      )}
    </>
  );
}
