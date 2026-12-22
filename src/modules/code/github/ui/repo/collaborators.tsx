import { useState } from 'react';
import cn from 'clsx';
import { toast } from '@/os/api';
import {
  acquaintances,
  findPerson,
  invite,
  removeCollaborator,
  ROLES,
  setRole,
  withdraw
} from '../../engine/collaborators';
import { personOf } from '../../engine/people';
import { Icon } from '../icon';
import { Button, Face, Field, inputClass, Modal } from '../kit';
import type { Collaborator, RepoRecord, RepoRole } from '../../engine/types';

const ROLE_IDS = Object.keys(ROLES) as RepoRole[];

function RoleSelect({
  id,
  label,
  value,
  onChange
}: {
  id?: string;
  label?: string;
  value: RepoRole;
  onChange: (role: RepoRole) => void;
}): React.JSX.Element {
  return (
    <select
      id={id}
      aria-label={label}
      className={cn(inputClass, 'w-auto min-w-28')}
      value={value}
      onChange={(event) => onChange(event.target.value as RepoRole)}
    >
      {ROLE_IDS.map((role) => (
        <option key={role} value={role}>
          {ROLES[role].label}
        </option>
      ))}
    </select>
  );
}

/** Who else works on a repository of the player, who was asked to, and what each of them may do. */
export function Collaborators({ own }: { own: RepoRecord }): React.JSX.Element {
  const [adding, setAdding] = useState(false);
  const [leaving, setLeaving] = useState<Collaborator | null>(null);
  const { collaborators = [], invites = [] } = own;
  const row = (person: Collaborator, detail: string, end: React.ReactNode): React.JSX.Element => (
    <li
      key={person.actorId}
      className='flex flex-wrap items-center gap-3 border-t border-(--c-line-soft) p-4 first:border-t-0'
    >
      <Face person={person} size={32} />
      <span className='min-w-0 flex-1 basis-40'>
        <b className='block truncate font-semibold'>{person.name}</b>
        <span className='block text-xs text-(--c-fg2)'>
          {person.login} · {detail}
        </span>
      </span>
      <span className='flex items-center gap-2'>{end}</span>
    </li>
  );
  return (
    <section>
      <div className='mb-4 flex flex-wrap items-center gap-3 border-b border-(--c-line-soft) pb-2'>
        <h2 className='min-w-0 flex-1 text-2xl'>Collaborators</h2>
        <Button look='primary' onClick={() => setAdding(true)}>
          Add people
        </Button>
      </div>
      <p className='mb-4 text-sm text-(--c-fg2)'>
        {own.private
          ? 'Only you and your collaborators see this repository.'
          : 'Everybody can read this repository.'}{' '}
        People you add get an invitation and decide themselves. They work with their own account.
      </p>
      {collaborators.length + invites.length ? (
        <ul className='rounded-md border border-(--c-line) text-sm'>
          {collaborators.map((person) =>
            row(
              person,
              `collaborator, ${ROLES[person.role].label.toLowerCase()}`,
              <>
                <RoleSelect
                  label={`Role of ${person.name}`}
                  value={person.role}
                  onChange={(role) => setRole(own.key, person.actorId, role)}
                />
                <Button look='danger' onClick={() => setLeaving(person)}>
                  Remove
                </Button>
              </>
            )
          )}
          {invites.map((person) =>
            row(
              person,
              `invited, ${ROLES[person.role].label.toLowerCase()}`,
              <Button onClick={() => withdraw(own.key, person.actorId)}>Cancel invite</Button>
            )
          )}
        </ul>
      ) : (
        <div className='rounded-md border border-(--c-line) p-8 text-center'>
          <Icon name='people' size={24} className='mx-auto text-(--c-fg2)' />
          <p className='mt-2 text-lg font-semibold'>You haven’t invited any collaborators yet</p>
        </div>
      )}
      <Add own={own} open={adding} onClose={() => setAdding(false)} />
      <Modal open={!!leaving} onClose={() => setLeaving(null)} title={`Remove ${leaving?.login ?? ''}`}>
        <p className='text-sm'>
          They lose their access at once{own.private ? ' and do not see this repository any more' : ''}. What
          they have changed stays.
        </p>
        <Button
          look='danger'
          className='mt-4 w-full'
          onClick={() => {
            if (leaving) removeCollaborator(own.key, leaving.actorId);
            setLeaving(null);
          }}
        >
          Remove {leaving?.login} from this repository
        </Button>
      </Modal>
    </section>
  );
}

function Add({
  own,
  open,
  onClose
}: {
  own: RepoRecord;
  open: boolean;
  onClose: () => void;
}): React.JSX.Element {
  const [who, setWho] = useState('');
  const [role, setNewRole] = useState<RepoRole>('write');
  const [error, setError] = useState('');
  const taken = [...(own.collaborators ?? []), ...(own.invites ?? [])].map(({ actorId }) => actorId);
  const chosen = open ? findPerson(who) : undefined;
  const wanted = who.trim().toLowerCase();
  const suggestions =
    open && !chosen
      ? acquaintances()
          .filter(
            (actor) =>
              !taken.includes(actor.id) &&
              `${actor.name} ${personOf(actor).login} ${actor.handles.email ?? ''}`
                .toLowerCase()
                .includes(wanted)
          )
          .slice(0, 6)
      : [];
  const send = (): void => {
    const problem = invite(own.key, who, role);
    setError(problem ?? '');
    if (problem) return;
    toast(`Invitation sent to ${chosen?.name ?? who}`);
    setWho('');
    onClose();
  };
  return (
    <Modal open={open} onClose={onClose} title={`Add people to ${own.name}`}>
      <Field
        label='Search by username, full name, or email'
        value={who}
        error={error}
        autoComplete='off'
        autoCapitalize='none'
        onChange={(event) => (setWho(event.target.value), setError(''))}
      />
      {suggestions.length > 0 && (
        <ul className='mt-2 rounded-md border border-(--c-line)'>
          {suggestions.map((actor) => {
            const person = personOf(actor);
            return (
              <li key={actor.id} className='border-t border-(--c-line-soft) first:border-t-0'>
                <button
                  type='button'
                  className='flex min-h-11 w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-(--c-hover)'
                  onClick={() => (setWho(person.login), setError(''))}
                >
                  <Face person={person} size={24} />
                  <span className='min-w-0 flex-1 truncate'>
                    <b className='font-semibold'>{person.login}</b> {actor.name}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <div className='mt-4'>
        <Field label='Role' hint={`Whoever has it ${ROLES[role].can}.`}>
          {(id) => <RoleSelect id={id} value={role} onChange={setNewRole} />}
        </Field>
      </div>
      <Button look='primary' className='mt-5 w-full' disabled={!who.trim()} onClick={send}>
        {chosen ? `Add ${chosen.name} to this repository` : 'Select a collaborator above'}
      </Button>
    </Modal>
  );
}
