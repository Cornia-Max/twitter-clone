import { useState } from 'react';
import cn from 'clsx';
import { mayPost } from '../../engine/account';
import { awaitAnswer } from '../../engine/community';
import { asPerson, useMe } from '../../engine/me';
import { openThread, threadPath } from '../../engine/threads';
import { A, btn, Field, link, Notice, TextInput, useNav, wrap } from '../kit';
import { Composer, Confirm } from './thread';
import { encodePath } from './text';
import type { RepoView } from './view';

/** A discussion is written here; a pull request starts with changing a file. */
export function NewThread({
  repo,
  pull,
  after
}: {
  repo: RepoView;
  pull: boolean;
  after: number;
}): React.JSX.Element {
  const me = useMe();
  const { navigate, query } = useNav();
  const [title, setTitle] = useState(query.get('title') ?? '');
  const [error, setError] = useState<string | null>(null);
  const files = repo.record
    ? repo.record.files.filter(({ lfs }) => !lfs).map(({ path }) => path)
    : (repo.info?.siblings ?? []).map(({ rfilename }) => rfilename);
  const editable = files.filter((path) => /\.(md|json|ya?ml|txt|py|js|html|css|toml|jinja)$/i.test(path));
  if (!me)
    return (
      <section className={cn(wrap, 'flex-1 py-10')}>
        <Notice>
          You need to{' '}
          <A to={`/login?next=${repo.path}/discussions`} className={link}>
            log in
          </A>{' '}
          to take part.
        </Notice>
      </section>
    );
  return (
    <section className={cn(wrap, 'max-w-4xl! flex-1 pt-8 pb-16')}>
      <h1 className='mb-6 text-2xl font-semibold'>{pull ? 'New Pull Request' : 'New Discussion'}</h1>
      {!mayPost(me) ? (
        <Confirm />
      ) : pull ? (
        <>
          <p className='mb-4 text-gray-600 dark:text-gray-400'>
            Choose the file you want to improve. Your change is not saved to <b>{repo.id}</b>: its maintainers
            get it as a pull request and decide.
          </p>
          <ul className='divide-y divide-gray-100 rounded-lg border border-gray-200 dark:divide-gray-800 dark:border-gray-800'>
            {editable.slice(0, 60).map((path) => (
              <li key={path}>
                <A
                  to={`${repo.path}/edit/main/${encodePath(path)}`}
                  className='flex items-center px-4 py-2 hover:bg-gray-50 dark:hover:bg-gray-900'
                >
                  {path}
                  <span className='ml-auto text-sm text-gray-400'>Edit</span>
                </A>
              </li>
            ))}
          </ul>
          <A to={`${repo.path}/new/main`} className={cn(btn, 'mt-4')}>
            Propose a new file
          </A>
        </>
      ) : (
        <>
          <Field label='Title' error={error}>
            <TextInput
              autoFocus
              value={title}
              maxLength={200}
              onChange={(event) => (setTitle(event.target.value), setError(null))}
            />
          </Field>
          <Composer
            action='Start discussion'
            placeholder='Describe the issue or question'
            start={query.get('description') ?? undefined}
            onSend={(text) => {
              if (title.trim().length < 3) {
                setError('Give the discussion a title of at least 3 characters');
                return false;
              }
              const thread = openThread({ key: repo.key, title, text, author: asPerson(me), after });
              awaitAnswer(thread.id);
              navigate(threadPath({ ...thread, repoId: repo.id }), { replace: true });
            }}
          />
          <p className='mt-4 text-sm text-gray-500'>
            Be kind and stick to the{' '}
            <A to='/code-of-conduct' className={link}>
              Code of Conduct
            </A>
            .
          </p>
        </>
      )}
    </section>
  );
}
