import { useState } from 'react';
import cn from 'clsx';
import { toast } from '@/os/api';
import { personOf } from '../../engine/community';
import { useMe } from '../../engine/me';
import {
  acquaintances,
  findPerson,
  invite,
  removeMember,
  RIGHTS,
  setRole,
  withdraw
} from '../../engine/members';
import { hub } from '../../engine/state';
import { A, btn, btnBlack, Face, Field, input, line, TextInput, Time, wrap } from '../kit';
import { NotFound } from '../frame';
import type { OrgMember, OrgRole } from '../../engine/types';

const ROLES = Object.keys(RIGHTS) as OrgRole[];

/** Who is in an organisation of the player, who was asked, and what each of them may do. */
export function OrgMembers({ name }: { name: string }): React.JSX.Element {
  const me = useMe();
  const org = hub.use((s) => ({ org: s.orgs[name.toLowerCase()] })).org;
  const [who, setWho] = useState('');
  const [role, setNewRole] = useState<OrgRole>('write');
  const [error, setError] = useState<string | null>(null);
  if (!org || !me || org.ownerId !== me.id) return <NotFound />;
  const taken = [...(org.members ?? []), ...(org.invites ?? [])].map(({ actorId }) => actorId);
  const wanted = who.trim().toLowerCase();
  const chosen = findPerson(who);
  const suggestions = acquaintances()
    .filter(
      (actor) =>
        !taken.includes(actor.id) &&
        actor.id !== chosen?.id &&
        (!wanted ||
          `${actor.name} ${personOf(actor).name} ${actor.handles.email ?? ''}`.toLowerCase().includes(wanted))
    )
    .slice(0, 6);
  const row = (person: Pick<OrgMember, 'name' | 'avatarUrl'>, detail: string, end: React.ReactNode) => (
    <li
      key={person.name}
      className={cn('flex flex-wrap items-center gap-3 border-t px-4 py-3 first:border-t-0', line)}
    >
      <Face src={person.avatarUrl} name={person.name} size={36} />
      <span className='min-w-0 flex-1'>
        <A to={`/${person.name}`} className='block truncate font-semibold hover:underline'>
          {person.name}
        </A>
        <span className='block text-sm text-gray-500'>{detail}</span>
      </span>
      {end}
    </li>
  );
  return (
    <main className={cn(wrap, 'max-w-3xl flex-1 pt-8 pb-16')}>
      <p className='mb-2 text-sm'>
        <A to={`/${org.name}`} className='text-gray-500 hover:underline'>
          {org.fullName}
        </A>
      </p>
      <h1 className='mb-6 text-2xl font-semibold'>Members</h1>
      <form
        className={cn('mb-8 rounded-lg border p-4', line)}
        onSubmit={(event) => {
          event.preventDefault();
          const problem = invite(org.name, who, role);
          setError(problem);
          if (problem) return;
          toast(`Invitation sent to ${findPerson(who)?.name ?? who}`);
          setWho('');
        }}
      >
        <Field label='Invite a member' hint='Name, username or email address' error={error}>
          <TextInput
            value={who}
            autoComplete='off'
            onChange={(event) => (setWho(event.target.value), setError(null))}
          />
        </Field>
        {!chosen && suggestions.length > 0 && (
          <ul className='-mt-2 mb-5 flex flex-wrap gap-2'>
            {suggestions.map((actor) => (
              <li key={actor.id}>
                <button
                  type='button'
                  className={cn(btn, 'h-10 max-w-full gap-2 text-sm')}
                  onClick={() => (setWho(personOf(actor).name), setError(null))}
                >
                  <Face src={actor.avatarUrl} name={actor.name} size={20} />
                  <span className='truncate'>{actor.name}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <Field label='Role' hint={`Whoever has it ${RIGHTS[role]}.`}>
          <select
            className={input}
            value={role}
            onChange={(event) => setNewRole(event.target.value as OrgRole)}
          >
            {ROLES.map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </Field>
        <button type='submit' className={btnBlack} disabled={!who.trim()}>
          Send invitation
        </button>
      </form>
      {!!org.invites?.length && (
        <>
          <h2 className='mb-3 text-lg font-semibold'>Pending invitations</h2>
          <ul className={cn('mb-8 rounded-lg border', line)}>
            {org.invites.map((entry) =>
              row(
                entry,
                `Invited as ${entry.role}`,
                <button
                  type='button'
                  className={cn(btn, 'h-10 text-sm')}
                  onClick={() => withdraw(org.name, entry.actorId)}
                >
                  Cancel
                </button>
              )
            )}
          </ul>
        </>
      )}
      <h2 className='mb-3 text-lg font-semibold'>
        Members <span className='font-normal text-gray-400'>{1 + (org.members?.length ?? 0)}</span>
      </h2>
      <ul className={cn('rounded-lg border', line)}>
        {row({ name: me.username, avatarUrl: me.avatarUrl }, 'admin, owner', null)}
        {org.members?.map((entry) =>
          row(
            entry,
            RIGHTS[entry.role],
            <span className='flex items-center gap-2'>
              <select
                aria-label={`Role of ${entry.name}`}
                className={cn(input, 'w-auto')}
                value={entry.role}
                onChange={(event) => setRole(org.name, entry.actorId, event.target.value as OrgRole)}
              >
                {ROLES.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
              <button
                type='button'
                className={cn(btn, 'h-10 text-sm')}
                onClick={() => removeMember(org.name, entry.actorId)}
              >
                Remove
              </button>
            </span>
          )
        )}
      </ul>
      {!!org.members?.length && (
        <p className='mt-3 text-sm text-gray-500'>
          The last one joined <Time at={Math.max(...org.members.map(({ at }) => at))} />.
        </p>
      )}
    </main>
  );
}
