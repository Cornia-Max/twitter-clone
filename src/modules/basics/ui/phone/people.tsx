import cn from 'clsx';
import { isInstalled, openApp } from '@/os/api';
import { findContacts, letterOf, useContacts } from '../../engine/contacts';
import { calls } from '../../engine/calls/state';
import { prettyNumber } from '../../engine/numbers';
import { SimMark } from '@/ui/sim-mark';
import { Btn, Empty, Face, Icon, TAP } from '../kit';
import type { Contact } from '../../engine/contacts';

export function Favourites({ onCall }: { onCall: (number: string) => void }): React.JSX.Element {
  const contacts = useContacts();
  const { log } = calls.use();
  const callable = contacts.filter(({ phones }) => phones.length);
  const starred = callable.filter(({ favourite }) => favourite);
  // Whoever is called most often, as the phone knows it.
  const often = callable
    .filter((c) => !c.favourite)
    .map((c) => ({
      c,
      n: log.filter(
        (e) =>
          e.outcome === 'answered' && (e.actorId === c.actorId || c.phones.some((p) => p.value === e.number))
      ).length
    }))
    .filter(({ n }) => n > 1)
    .sort((a, b) => b.n - a.n)
    .slice(0, 6)
    .map(({ c }) => c);
  if (!starred.length && !often.length)
    return (
      <Empty
        icon='star'
        title='No one is on your speed dial yet'
        text='Mark people with a star in Contacts, and they are one tap away here'
      >
        <Btn onClick={() => openApp('contacts', '/')}>Add a favorite</Btn>
      </Empty>
    );
  const tile = (c: Contact): React.JSX.Element => (
    <button
      key={c.id}
      type='button'
      onClick={() => onCall(c.phones[0].value)}
      className={cn('flex flex-col items-center gap-2 rounded-3xl px-1 py-3', TAP)}
    >
      <Face name={c.name} src={c.photo} size={88} business={c.business} />
      <span className='max-w-full truncate text-sm'>{c.first || c.name}</span>
      <span className='-mt-1.5 text-xs text-(--sub)'>{c.phones[0].label}</span>
    </button>
  );
  return (
    <div className='px-3'>
      {!!starred.length && (
        <>
          <h2 className='flex items-center justify-between px-3 pt-4 pb-1 text-sm font-medium text-(--sub)'>
            Favorites <Btn onClick={() => openApp('contacts', '/')}>Add</Btn>
          </h2>
          <div className='grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))]'>{starred.map(tile)}</div>
        </>
      )}
      {!!often.length && (
        <>
          <h2 className='px-3 pt-5 pb-2 text-sm font-medium text-(--sub)'>Frequents</h2>
          <div className='grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))]'>{often.map(tile)}</div>
        </>
      )}
    </div>
  );
}

const Row = ({
  contact: c,
  onClick,
  children
}: {
  contact: Contact;
  onClick: () => void;
  children?: React.ReactNode;
}): React.JSX.Element => (
  <div className='flex items-center'>
    <button
      type='button'
      onClick={onClick}
      className={cn('flex h-16 min-w-0 flex-1 items-center gap-4 rounded-2xl px-3 text-left', TAP)}
    >
      <Face name={c.name} src={c.photo} business={c.business} />
      <span className='min-w-0'>
        <span className='flex items-center gap-1.5'>
          <span className='truncate'>{c.name}</span>
          {c.real && <SimMark provenance='simulated' />}
        </span>
        {children}
      </span>
    </button>
  </div>
);

export function ContactsTab(): React.JSX.Element {
  const contacts = useContacts();
  return (
    <div className='px-3 pt-2'>
      <button
        type='button'
        onClick={() => openApp('contacts', '/new')}
        className={cn('flex h-16 w-full items-center gap-4 rounded-2xl px-3 text-(--primary)', TAP)}
      >
        <span className='grid size-10 place-items-center'>
          <Icon name='person_add' />
        </span>
        Create new contact
      </button>
      {contacts.map((c, i) => {
        const letter = letterOf(c);
        return (
          <div key={c.id} className='relative pl-9'>
            {(!i || letterOf(contacts[i - 1]) !== letter) && (
              <span className='absolute top-5 left-3 font-medium text-(--primary)'>{letter}</span>
            )}
            <Row contact={c} onClick={() => openApp('contacts', `/person/${c.id}`)} />
          </div>
        );
      })}
    </div>
  );
}

export function SearchPeople({
  query,
  onCall
}: {
  query: string;
  onCall: (number: string) => void;
}): React.JSX.Element {
  const contacts = useContacts();
  const found = query.trim() ? findContacts(contacts, query).filter(({ phones }) => phones.length) : [];
  const digits = query.replace(/\D/g, '');
  const maps = isInstalled('maps');
  return (
    <div className='min-h-0 flex-1 overflow-y-auto px-3 pb-8'>
      {found.flatMap((c) =>
        c.phones.map((phone) => (
          <Row key={c.id + phone.value} contact={c} onClick={() => onCall(phone.value)}>
            <span className='block text-sm text-(--sub)'>
              {phone.label} • {prettyNumber(phone.value)}
            </span>
          </Row>
        ))
      )}
      {digits.length > 2 && /^[\d\s()+\-.*#]+$/.test(query) && (
        <button
          type='button'
          onClick={() => onCall(query)}
          className={cn('flex h-16 w-full items-center gap-4 rounded-2xl px-3 text-left', TAP)}
        >
          <span className='grid size-10 place-items-center rounded-full bg-(--tint) text-(--on-tint)'>
            <Icon name='call' />
          </span>
          Call {prettyNumber(query)}
        </button>
      )}
      {!!query.trim() && maps && (
        <button
          type='button'
          onClick={() => openApp('maps', `/search/${encodeURIComponent(query.trim())}`)}
          className={cn('flex h-16 w-full items-center gap-4 rounded-2xl px-3 text-left', TAP)}
        >
          <span className='grid size-10 place-items-center rounded-full bg-(--green) text-(--on-green)'>
            <Icon name='place' />
          </span>
          Search nearby places for “{query.trim()}”
        </button>
      )}
      {!!query.trim() && !found.length && (
        <p className='px-3 py-8 text-center text-sm text-(--sub)'>No contacts found</p>
      )}
    </div>
  );
}
