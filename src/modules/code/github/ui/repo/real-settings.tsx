import { useState } from 'react';
import { clock } from '@/kernel/clock';
import { changeRepo, deleteReal, renameReal } from '../../engine/real';
import { usePage } from '../context';
import { Button, Check, Field, inputClass } from '../kit';
import { useRepo } from './context';
import type { RepoRole } from '../../engine/types';

const Section = ({ title, children }: { title: string; children: React.ReactNode }): React.JSX.Element => (
  <section>
    <h2 className='mb-4 border-b border-(--c-line-soft) pb-2 text-2xl'>{title}</h2>
    {children}
  </section>
);

/** The settings of a real repository of a company the player runs. What changes, changes in this world only. */
export function RealSettings(): React.JSX.Element {
  const { repo } = useRepo();
  const { navigate } = usePage();
  const full = repo.fullName;
  const [name, setName] = useState(repo.name);
  const [error, setError] = useState('');
  const [sure, setSure] = useState('');
  const [login, setLogin] = useState('');
  const [role, setRole] = useState<RepoRole>('read');
  const access = repo.change?.access ?? [];
  const danger = [
    {
      id: 'visibility',
      title: 'Change repository visibility',
      text: `This repository is currently ${repo.private ? 'private: only people who work there can open it' : 'public'}.`,
      button: repo.private ? 'Make public' : 'Make private',
      run: () => void changeRepo(full, (r) => void (r.private = !repo.private))
    },
    {
      id: 'archive',
      title: repo.archived ? 'Unarchive this repository' : 'Archive this repository',
      text: repo.archived
        ? 'Return to normal: issues, pull requests and code can be changed again.'
        : 'Mark this repository as archived and read-only.',
      button: repo.archived ? 'Unarchive' : 'Archive',
      run: () => void changeRepo(full, (r) => void (r.archived = !repo.archived))
    },
    {
      id: 'delete',
      title: 'Delete this repository',
      text: 'It is gone for everybody in this world. The original on the real GitHub stays as it is.',
      button: 'Delete',
      run: () => {
        deleteReal(full);
        navigate(`/${repo.owner}`, { replace: true });
      }
    }
  ];
  return (
    <div className='mx-auto grid w-full max-w-3xl gap-10 px-4 py-6'>
      <Section title='General'>
        <div className='flex flex-wrap items-end gap-2'>
          <div className='w-72'>
            <Field
              label='Repository name'
              value={name}
              error={error}
              onChange={(e) => {
                setName(e.target.value);
                setError('');
              }}
            />
          </div>
          <Button
            disabled={!name.trim() || name === repo.name || repo.archived}
            onClick={() => {
              const done = renameReal(full, name);
              if (!done.ok) return setError(done.error);
              navigate(`/${done.full}/settings`, { replace: true });
            }}
          >
            Rename
          </Button>
        </div>
        <p className='mt-2 text-xs text-(--c-fg2)'>Links and git remotes with the old name keep working.</p>
      </Section>
      <Section title='Features'>
        <Check
          checked={repo.hasIssues}
          disabled={repo.archived}
          onChange={(on) => void changeRepo(full, (r) => void (r.issuesOff = !on))}
          label='Issues'
          hint='Issues integrate lightweight task tracking into your repository.'
        />
      </Section>
      <Section title='Access'>
        <ul className='mb-3 grid gap-2 text-sm'>
          {access.map((one) => (
            <li key={one.login} className='flex items-center gap-2'>
              <b className='min-w-0 flex-1 truncate font-semibold'>{one.login}</b> {one.role}
              <Button
                size='sm'
                onClick={() =>
                  void changeRepo(
                    full,
                    (r) => void (r.access = r.access?.filter((other) => other.login !== one.login))
                  )
                }
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
        <form
          className='flex flex-wrap gap-2'
          onSubmit={(e) => {
            e.preventDefault();
            const who = login.trim().replace(/^@/, '');
            if (!who) return;
            changeRepo(full, (r) => {
              r.access = [
                ...(r.access ?? []).filter((other) => other.login !== who),
                { login: who, role, at: clock.now() }
              ];
            });
            setLogin('');
          }}
        >
          <input
            aria-label='Username'
            placeholder='Username'
            value={login}
            onChange={(e) => setLogin(e.target.value)}
            className={`${inputClass} max-w-52`}
          />
          <select
            aria-label='Role'
            value={role}
            onChange={(e) => setRole(e.target.value as RepoRole)}
            className={`${inputClass} max-w-28`}
          >
            <option value='read'>Read</option>
            <option value='write'>Write</option>
            <option value='admin'>Admin</option>
          </select>
          <Button type='submit' disabled={!login.trim()}>
            Add
          </Button>
        </form>
      </Section>
      <Section title='Danger Zone'>
        <div className='rounded-md border border-[#ff818266] text-sm'>
          {danger.map(({ id, title, text, button, run }) => (
            <div
              key={id}
              className='flex flex-wrap items-center gap-3 border-t border-[#ff818266] p-4 first:border-t-0'
            >
              <div className='min-w-0 flex-1 basis-60'>
                <b className='font-semibold'>{title}</b>
                <p>{text}</p>
              </div>
              <Button
                look='danger'
                onClick={() => {
                  if (sure !== id) return setSure(id);
                  setSure('');
                  run();
                }}
              >
                {sure === id ? 'Yes, I am sure' : button}
              </Button>
            </div>
          ))}
        </div>
      </Section>
    </div>
  );
}
