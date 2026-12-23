import { useState } from 'react';
import cn from 'clsx';
import { toast } from '@/os/api';
import { decide } from '../../engine/account';
import { namespaces } from '../../engine/me';
import { deleteRepo, moveRepo, setDiscussionsOff, setGated, setVisibility } from '../../engine/repos';
import { grantOf, hub, pathOf } from '../../engine/state';
import {
  btn,
  btnDark,
  Face,
  Icon,
  input,
  line,
  link,
  mono,
  A,
  Notice,
  TextInput,
  Time,
  useNav,
  wrap
} from '../kit';
import { GoPublic } from './licence';
import type { ReactNode } from 'react';
import type { RepoView } from './view';

/** What the real page fills in for whoever applies. */
const APPLICATION = new URLSearchParams({
  new: 'discussion',
  title: 'Apply for community grant: Personal project (gpu)',
  description: 'Tell us about your project: what the Space does, who it is for and why it needs a GPU.\n\n'
}).toString();

const Section = ({
  title,
  children,
  danger
}: {
  title: string;
  children: ReactNode;
  danger?: boolean;
}): React.JSX.Element => (
  <section
    className={cn(
      'mb-6 rounded-xl border p-4 @3xl:p-6',
      danger ? 'border-red-200 dark:border-red-900/60' : line
    )}
  >
    <h2 className='mb-3 text-lg font-semibold'>{title}</h2>
    {children}
  </section>
);

export function RepoSettings({ repo }: { repo: RepoView }): React.JSX.Element {
  const { navigate } = useNav();
  const [owner, setOwner] = useState(repo.owner);
  const [name, setName] = useState(repo.name);
  const [error, setError] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const gates = hub
    .use((s) => ({ list: s.gates }))
    .list.filter((gate) => gate.key === repo.key && gate.actorId);
  const grant = grantOf(repo.key);
  const noun = repo.type === 'space' ? 'Space' : repo.type;
  const next = `${owner}/${name.trim()}`;
  const flip = (): void => {
    const done = setVisibility(repo.key, !repo.private);
    setError(done.ok ? null : done.error);
    if (done.ok) toast(`${repo.id} is now ${repo.private ? 'public' : 'private'}`);
  };
  return (
    <div className={cn(wrap, 'max-w-4xl! flex-1 pt-8 pb-16')}>
      <Section title={`Change ${noun} visibility`}>
        <p className='text-gray-600 dark:text-gray-400'>
          This {noun} is currently <b>{repo.private ? 'private' : 'public'}</b>.{' '}
          {repo.private
            ? 'Only you (personal) or members of your organization can see and commit to it.'
            : 'Anyone on the internet can see it. Only you or members of your organization can commit.'}
        </p>
        {repo.type === 'model' && repo.private ? (
          <GoPublic repo={repo} onPublic={flip} onError={setError} />
        ) : (
          <button type='button' className={cn(btn, 'mt-3')} onClick={flip}>
            <Icon name='lock' className='mr-1.5' />
            Make {repo.private ? 'public' : 'private'}
          </button>
        )}
        {error && (
          <p role='alert' className='mt-2 text-sm text-red-600 dark:text-red-400'>
            {error}
          </p>
        )}
      </Section>

      <Section title={`Rename or transfer this ${noun}`}>
        <Rename repo={repo} owner={owner} name={name} onOwner={setOwner} onName={setName} />
        <p className='mt-2 text-sm text-gray-500'>Links to the old name are redirected to the new one.</p>
        <button
          type='button'
          className={cn(btn, 'mt-3')}
          disabled={next === repo.id || !name.trim()}
          onClick={() => {
            const done = moveRepo(repo.key, next);
            if (!done.ok) return toast(done.error);
            navigate(`${pathOf(repo.type, next)}/settings`, { replace: true });
          }}
        >
          I understand, move this {noun}
        </button>
      </Section>

      {repo.type !== 'space' && (
        <Section title='Gated access'>
          <p className='text-gray-600 dark:text-gray-400'>
            Everybody can see the page, but has to share their contact details before they can read the files.
          </p>
          <div className='mt-3 space-y-2'>
            {(
              [
                [false, 'Disabled', 'Anyone can download the files.'],
                ['auto', 'Automatic approval', 'Access is granted as soon as somebody agrees.'],
                ['manual', 'Manual approval', 'You decide about every request.']
              ] as const
            ).map(([value, label, hint]) => (
              <label key={label} className='flex cursor-pointer items-start gap-2'>
                <input
                  type='radio'
                  name='gated'
                  className='mt-1.5'
                  checked={repo.gated === value}
                  onChange={() => setGated(repo.key, value)}
                />
                <span>
                  {label}
                  <span className='block text-sm text-gray-500'>{hint}</span>
                </span>
              </label>
            ))}
          </div>
          {repo.gated && (
            <p className='mt-3 text-sm text-gray-500'>
              Conditions and questions come from the metadata of your card (
              <code className={mono}>extra_gated_prompt</code>,{' '}
              <code className={mono}>extra_gated_fields</code>).{' '}
              <A to={`${repo.path}/edit/main/README.md`} className={link}>
                Edit the card
              </A>
            </p>
          )}
          {gates.length > 0 && (
            <ul className={cn('mt-4 rounded-lg border', line)}>
              {gates.map((gate) => (
                <li
                  key={`${gate.actorId}${gate.at}`}
                  className={cn(
                    'flex flex-wrap items-center gap-3 border-t px-3 py-2 first:border-t-0',
                    line
                  )}
                >
                  <Face src={gate.avatarUrl} name={gate.who} size={24} />
                  <span className='min-w-0 flex-[1_1_16rem]'>
                    <span className='font-semibold'>{gate.who}</span>{' '}
                    <Time at={gate.at} className='text-sm text-gray-400' />
                    <span className='block truncate text-sm text-gray-400'>{gate.email}</span>
                    <span className='block text-sm break-words text-gray-500'>{gate.reason}</span>
                  </span>
                  {gate.status === 'pending' ? (
                    <span className='flex gap-2'>
                      <button
                        type='button'
                        className={cn(btn, 'text-sm')}
                        onClick={() => decide(repo.key, gate.actorId ?? null, 'accepted')}
                      >
                        Accept
                      </button>
                      <button
                        type='button'
                        className={cn(btn, 'text-sm')}
                        onClick={() => decide(repo.key, gate.actorId ?? null, 'rejected')}
                      >
                        Reject
                      </button>
                    </span>
                  ) : (
                    <button
                      type='button'
                      className='cursor-pointer text-sm text-gray-500 hover:underline'
                      onClick={() =>
                        decide(
                          repo.key,
                          gate.actorId ?? null,
                          gate.status === 'accepted' ? 'rejected' : 'accepted'
                        )
                      }
                    >
                      {gate.status === 'accepted' ? 'Accepted · revoke' : 'Rejected · accept'}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}

      {repo.type === 'space' && (
        <Section title='Space hardware'>
          {grant && (
            <p className='mb-3'>
              <b>T4 small</b>, a community grant from Hugging Face until{' '}
              {new Date(grant.until).toLocaleDateString('en-US', { dateStyle: 'long' })}.
            </p>
          )}
          <Notice>
            {repo.meta.sdk === 'static'
              ? 'Static Spaces need no hardware: visitors run them in their own browser.'
              : repo.meta.sdk === 'docker'
                ? 'Docker Spaces are not started in this world, so there is no hardware to choose and nothing to pay for.'
                : 'This Space runs on the device that opens it, so there is no hardware to choose and nothing to pay for. It falls asleep a while after the last visitor has left.'}
          </Notice>
          {repo.meta.sdk === 'gradio' && !repo.private && !grant && (
            <p className='mt-3 text-sm text-gray-500'>
              Does your app need a GPU? The Hugging Face team lends one to a few Spaces that others profit
              from.{' '}
              <A to={`${repo.path}/discussions?${APPLICATION}`} className={link}>
                Apply for a community GPU grant
              </A>
            </p>
          )}
        </Section>
      )}

      <Section title='Pull requests and discussions'>
        <label className='flex cursor-pointer items-start gap-2'>
          <input
            type='checkbox'
            className='mt-1.5'
            checked={!repo.discussionsOff}
            onChange={(event) => setDiscussionsOff(repo.key, !event.target.checked)}
          />
          <span>
            Enabled
            <span className='block text-sm text-gray-500'>
              Anyone can open discussions and pull requests in the Community tab.
            </span>
          </span>
        </label>
      </Section>

      <Section title={`Delete this ${noun}`} danger>
        <p className='text-gray-600 dark:text-gray-400'>
          This action <b>cannot</b> be undone. This will permanently delete the <b>{repo.id}</b> repository
          and all its files.{!repo.record && ' The original on the real Hub stays as it is.'}
        </p>
        <label className='mt-3 block text-sm'>
          Please type <b>{repo.id}</b> to confirm.
          <TextInput
            className='mt-1.5 block max-w-md'
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            autoComplete='off'
          />
        </label>
        <button
          type='button'
          disabled={typed !== repo.id}
          className={cn(btnDark, 'mt-3 border-red-700! from-red-600! to-red-700!')}
          onClick={() => {
            deleteRepo(repo.key);
            toast(`${repo.id} has been deleted`);
            navigate(`/${repo.owner}`, { replace: true });
          }}
        >
          I understand, delete this {noun}
        </button>
      </Section>
    </div>
  );
}

function Rename({
  repo,
  owner,
  name,
  onOwner,
  onName
}: {
  repo: RepoView;
  owner: string;
  name: string;
  onOwner: (owner: string) => void;
  onName: (name: string) => void;
}): React.JSX.Element {
  const owners = [...new Set([repo.owner, ...namespaces()])];
  return (
    <div className='flex items-center gap-2'>
      <select
        aria-label='Owner'
        className={cn(input, 'w-auto max-w-44')}
        value={owner}
        onChange={(event) => onOwner(event.target.value)}
      >
        {owners.map((value) => (
          <option key={value}>{value}</option>
        ))}
      </select>
      <span className='text-gray-400'>/</span>
      <TextInput
        aria-label='New name'
        value={name}
        onChange={(event) => onName(event.target.value)}
        className='max-w-sm'
      />
    </div>
  );
}
