import { useState } from 'react';
import cn from 'clsx';
import { asPerson, useMe } from '../engine/account';
import { createRepo, forkRepo, repoNameProblem, repoSlug } from '../engine/repos';
import { fullNameOf } from '../engine/state';
import { GITIGNORE, LICENSES } from '../data/templates';
import { loadRepo } from '../data/source';
import { A, usePage } from './context';
import { Icon } from './icon';
import { Button, Face, Field, Flash, inputClass, Loading, Segments } from './kit';
import { NotFound } from './not-found';
import { useAsync } from './use';
import type { ReactNode } from 'react';

const Step = ({
  number,
  title,
  children,
  last
}: {
  number: number;
  title: string;
  children: ReactNode;
  last?: boolean;
}): React.JSX.Element => (
  <section
    className={cn(
      'relative pb-8 pl-10 before:absolute before:top-9 before:bottom-1 before:left-3.5 before:w-0.5 before:bg-(--c-line-soft)',
      last && 'before:hidden'
    )}
  >
    <span className='absolute top-0 left-0 grid size-7 place-items-center rounded-full bg-(--c-pill) text-xs text-(--c-fg2)'>
      {number}
    </span>
    <h2 className='mb-4 pt-0.5 text-base font-semibold'>{title}</h2>
    {children}
  </section>
);

const Owner = (): React.JSX.Element => {
  const account = useMe();
  return (
    <div className='shrink-0'>
      <p className='mb-1.5 text-sm font-semibold'>
        Owner <span className='text-(--c-danger)'>*</span>
      </p>
      <span className='flex h-8 items-center gap-2 rounded-md border border-(--c-line) bg-(--c-btn) px-3 text-sm'>
        <Face person={asPerson(account)} size={16} /> {account?.username}
      </span>
    </div>
  );
};

function NameField({
  name,
  onChange,
  error
}: {
  name: string;
  onChange: (name: string) => void;
  error: string;
}): React.JSX.Element {
  const account = useMe();
  const slug = repoSlug(name);
  const problem = name.trim() && account ? repoNameProblem(account.username, slug) : null;
  return (
    <div className='flex flex-wrap items-start gap-2'>
      <Owner />
      <span className='hidden pt-8 text-xl text-(--c-fg2) @lg:block'>/</span>
      <div className='min-w-0 flex-1 basis-56'>
        <Field
          label='Repository name'
          required
          autoFocus
          autoComplete='off'
          autoCapitalize='none'
          value={name}
          error={error || problem}
          onChange={(e) => onChange(e.target.value)}
          hint={
            name.trim() && !problem && !error ? (
              <span className='text-(--c-open)'>
                <Icon name='check-circle-fill' size={12} className='mr-1 inline' />
                {slug === name ? `${slug} is available.` : `Your new repository will be created as ${slug}.`}
              </span>
            ) : undefined
          }
        />
      </div>
    </div>
  );
}

export function NewRepo({ suggested }: { suggested: string }): React.JSX.Element {
  const { navigate } = usePage();
  const [name, setName] = useState(suggested);
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<'public' | 'private'>('public');
  const [readme, setReadme] = useState(false);
  const [gitignore, setGitignore] = useState('');
  const [license, setLicense] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const row =
    'flex flex-wrap items-center justify-between gap-3 border-t border-(--c-line-soft) p-4 first:border-t-0';
  const make = async (): Promise<void> => {
    setBusy(true);
    const done = await createRepo({
      name,
      description,
      private: visibility === 'private',
      readme,
      gitignore,
      license
    });
    setBusy(false);
    if (!done.ok) return setError(done.error);
    navigate(`/${fullNameOf(done.repo)}`, { replace: true });
  };
  return (
    <form
      className='mx-auto w-full max-w-3xl px-4 py-8'
      onSubmit={(e) => {
        e.preventDefault();
        void make();
      }}
    >
      <h1 className='text-2xl font-semibold'>Create a new repository</h1>
      <p className='mt-1 mb-6 text-sm text-(--c-fg2)'>
        Repositories contain a project’s files and version history. Required fields are marked with an
        asterisk (*).
      </p>
      <Step number={1} title='General'>
        <NameField
          name={name}
          error={error}
          onChange={(next) => {
            setName(next);
            setError('');
          }}
        />
        <div className='mt-4'>
          <Field
            label='Description'
            value={description}
            maxLength={350}
            hint={`${description.length} / 350 characters`}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
      </Step>
      <Step number={2} title='Configuration' last>
        <div className='rounded-md border border-(--c-line) text-sm'>
          <div className={row}>
            <div>
              <b className='font-semibold'>Choose visibility *</b>
              <p className='text-xs text-(--c-fg2)'>
                {visibility === 'public'
                  ? 'Everyone can see this repository. You choose who can commit.'
                  : 'Only you can see this repository.'}
              </p>
            </div>
            <Segments
              label='Visibility'
              value={visibility}
              onChange={setVisibility}
              options={[
                { id: 'public', label: 'Public' },
                { id: 'private', label: 'Private' }
              ]}
            />
          </div>
          <div className={row}>
            <div>
              <b className='font-semibold'>Add README</b>
              <p className='text-xs text-(--c-fg2)'>READMEs can be used as longer descriptions.</p>
            </div>
            <button
              type='button'
              role='switch'
              aria-checked={readme}
              aria-label='Add README'
              onClick={() => setReadme(!readme)}
              className={cn(
                'relative h-6 w-12 cursor-pointer rounded-md border transition-colors',
                readme ? 'border-transparent bg-[#0969da]' : 'border-(--c-line) bg-(--c-pill)'
              )}
            >
              <span
                className={cn(
                  'absolute top-0 h-[22px] w-6 rounded-md border border-(--c-line) bg-white transition-all',
                  readme ? 'left-[22px]' : 'left-0'
                )}
              />
            </button>
          </div>
          <div className={row}>
            <div>
              <b className='font-semibold'>Add .gitignore</b>
              <p className='text-xs text-(--c-fg2)'>.gitignore tells git which files not to track.</p>
            </div>
            <select
              aria-label='Add .gitignore'
              value={gitignore}
              onChange={(e) => setGitignore(e.target.value)}
              className={cn(inputClass, 'w-44!')}
            >
              <option value=''>No .gitignore</option>
              {Object.keys(GITIGNORE).map((one) => (
                <option key={one}>{one}</option>
              ))}
            </select>
          </div>
          <div className={row}>
            <div>
              <b className='font-semibold'>Add license</b>
              <p className='text-xs text-(--c-fg2)'>Licenses explain how others can use your code.</p>
            </div>
            <select
              aria-label='Add license'
              value={license}
              onChange={(e) => setLicense(e.target.value)}
              className={cn(inputClass, 'w-44!')}
            >
              <option value=''>No license</option>
              {LICENSES.map(({ id, name: label }) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </Step>
      <div className='flex justify-end border-t border-(--c-line-soft) pt-4'>
        <Button type='submit' look='primary' busy={busy} disabled={!repoSlug(name)}>
          Create repository
        </Button>
      </div>
    </form>
  );
}

export function ForkPage({ fullName }: { fullName: string }): React.JSX.Element {
  const { navigate } = usePage();
  const source = useAsync(() => loadRepo(fullName), [fullName], fullName).data;
  const [name, setName] = useState(fullName.split('/')[1]);
  const [description, setDescription] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (!source) return <Loading />;
  if (source.state === 'missing') return <NotFound />;
  const known = source.state === 'ok' ? source.data : undefined;
  const make = async (): Promise<void> => {
    setBusy(true);
    const done = await forkRepo(fullName, { name, description: description ?? known?.description });
    setBusy(false);
    if (!done.ok) return setError(done.error);
    navigate(`/${fullNameOf(done.repo)}`, { replace: true });
  };
  return (
    <form
      className='mx-auto grid w-full max-w-3xl gap-5 px-4 py-8'
      onSubmit={(e) => {
        e.preventDefault();
        void make();
      }}
    >
      <div>
        <h1 className='text-2xl font-semibold'>Create a new fork</h1>
        <p className='mt-1 text-sm text-(--c-fg2)'>
          A fork is a copy of a repository. Forking{' '}
          <A to={`/${fullName}`} className='text-(--c-link) hover:underline'>
            {fullName}
          </A>{' '}
          lets you change it freely without touching the original project.
        </p>
      </div>
      <NameField
        name={name}
        error={error}
        onChange={(next) => {
          setName(next);
          setError('');
        }}
      />
      <Field
        label='Description'
        value={description ?? known?.description ?? ''}
        onChange={(e) => setDescription(e.target.value)}
      />
      {!known?.own && (
        <Flash icon='info'>
          The fork gets the text files of {known?.defaultBranch ?? 'the default branch'} as they are now, in
          one commit. Large projects are copied in part.
        </Flash>
      )}
      <div className='flex justify-end gap-2 border-t border-(--c-line-soft) pt-4'>
        <Button onClick={() => navigate(`/${fullName}`)}>Cancel</Button>
        <Button type='submit' look='primary' busy={busy}>
          {busy ? 'Forking…' : 'Create fork'}
        </Button>
      </div>
    </form>
  );
}
