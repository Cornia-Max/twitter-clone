import { useState } from 'react';
import cn from 'clsx';
import { setDefaultBranch } from '../../engine/commits';
import {
  deleteRepo,
  renameRepo,
  repoNameProblem,
  repoSlug,
  setArchived,
  setVisibility
} from '../../engine/repos';
import { guardsPushes, scans, setProtection, shielding } from '../../engine/protection';
import { fullNameOf, patchRepo } from '../../engine/state';
import { A, usePage } from '../context';
import { Icon } from '../icon';
import { Button, Check, Field, Flash, inputClass, Modal } from '../kit';
import { NotFound } from '../not-found';
import { Collaborators } from './collaborators';
import { useRepo } from './context';
import { useChosenInView } from '../use';
import { useRefs } from './ref';
import { RealSettings } from './real-settings';
import type { RepoRecord } from '../../engine/types';
import type { IconName } from '../icon';

const SECTIONS: { id: string; icon: IconName; label: string }[] = [
  { id: 'general', icon: 'gear', label: 'General' },
  { id: 'collaborators', icon: 'people', label: 'Collaborators' },
  { id: 'branches', icon: 'git-branch', label: 'Branches' },
  { id: 'security', icon: 'shield-lock', label: 'Advanced Security' }
];

export function SettingsPage({ section }: { section: string }): React.JSX.Element {
  const { repo, mine, base } = useRepo();
  const row = useChosenInView<HTMLElement>(section);
  if (!mine) return <NotFound />;
  if (!repo.own) return <RealSettings key={repo.fullName} />;
  return (
    <div className='mx-auto flex w-full max-w-[1280px] flex-col gap-6 px-4 py-6 @3xl:flex-row @3xl:px-8'>
      <nav
        ref={row}
        aria-label='Settings'
        className='no-scrollbar relative flex shrink-0 gap-1 overflow-x-auto @3xl:w-64 @3xl:flex-col'
      >
        {SECTIONS.map(({ id, icon, label }) => (
          <A
            key={id}
            to={`${base}/settings${id === 'general' ? '' : `/${id}`}`}
            aria-current={id === section ? 'page' : undefined}
            className={cn(
              'flex h-8 shrink-0 items-center gap-2 rounded-md px-3 text-sm hover:bg-(--c-hover)',
              id === section && 'bg-(--c-hover) font-semibold'
            )}
          >
            <Icon name={icon} className='text-(--c-fg2)' /> {label}
          </A>
        ))}
        <A
          to='/settings/tokens'
          className='flex h-8 shrink-0 items-center gap-2 rounded-md px-3 text-sm hover:bg-(--c-hover)'
        >
          <Icon name='key' className='text-(--c-fg2)' /> Access tokens
        </A>
      </nav>
      <div className='min-w-0 flex-1'>
        {section === 'branches' ? (
          <DefaultBranch own={repo.own} />
        ) : section === 'collaborators' ? (
          <Collaborators own={repo.own} />
        ) : section === 'security' ? (
          <Protection own={repo.own} />
        ) : (
          <General own={repo.own} />
        )}
      </div>
    </div>
  );
}

const Heading = ({ children }: { children: string }): React.JSX.Element => (
  <h2 className='mb-4 border-b border-(--c-line-soft) pb-2 text-2xl'>{children}</h2>
);

function Protection({ own }: { own: RepoRecord }): React.JSX.Element {
  shielding.use((s) => ({ off: s.off[own.volume] }));
  const [scan, push] = [scans(own), guardsPushes(own)];
  const row = 'flex flex-wrap items-center gap-3 border-t border-(--c-line-soft) p-4 first:border-t-0';
  return (
    <section>
      <Heading>Advanced Security</Heading>
      {own.private && (
        <Flash icon='info' className='mb-4'>
          Secret Protection is free for public repositories. For this one it starts when you make it public.
        </Flash>
      )}
      <div className='rounded-md border border-(--c-line) text-sm'>
        <div className={row}>
          <div className='min-w-0 flex-1 basis-60'>
            <b className='font-semibold'>Secret Protection</b>
            <p className='text-(--c-fg2)'>
              Get alerts when secrets are detected in this repository, and manage alerts.
            </p>
          </div>
          <Button
            look={scan ? 'danger' : 'default'}
            disabled={own.private}
            onClick={() => setProtection(own, { scan: !scan })}
          >
            {scan ? 'Disable' : 'Enable'}
          </Button>
        </div>
        <div className={row}>
          <div className='min-w-0 flex-1 basis-60'>
            <b className='font-semibold'>Push protection</b>
            <p className='text-(--c-fg2)'>Block commits that contain supported secrets.</p>
          </div>
          <Button
            look={push ? 'danger' : 'default'}
            disabled={!scan}
            onClick={() => setProtection(own, { push: !push })}
          >
            {push ? 'Disable' : 'Enable'}
          </Button>
        </div>
      </div>
    </section>
  );
}

function DefaultBranch({ own }: { own: RepoRecord }): React.JSX.Element {
  const { reload } = useRepo();
  const refs = useRefs();
  const [name, setName] = useState(own.defaultBranch);
  const [error, setError] = useState('');
  const [asking, setAsking] = useState(false);
  const save = async (): Promise<void> => {
    setAsking(false);
    const done = await setDefaultBranch(own.key, name);
    if (!done.ok) return setError(done.error);
    reload();
  };
  return (
    <section>
      <Heading>Default branch</Heading>
      <p className='mb-3 text-sm text-(--c-fg2)'>
        The default branch is the “base” of your repository: what people see first, and what pull requests and
        code commits are made against unless you choose another one.
      </p>
      {error && (
        <Flash tone='danger' icon='alert' className='mb-3'>
          {error}
        </Flash>
      )}
      <div className='flex gap-2'>
        <select
          aria-label='Default branch'
          value={name}
          onChange={(e) => setName(e.target.value)}
          className={cn(inputClass, 'max-w-60')}
        >
          {(refs?.branches.length ? refs.branches.map((branch) => branch.name) : [own.defaultBranch]).map(
            (branch) => (
              <option key={branch}>{branch}</option>
            )
          )}
        </select>
        <Button disabled={name === own.defaultBranch} onClick={() => setAsking(true)}>
          Update
        </Button>
      </div>
      <Modal
        open={asking}
        onClose={() => setAsking(false)}
        title='Update default branch'
        footer={
          <Button look='danger' onClick={() => void save()}>
            I understand, update the default branch.
          </Button>
        }
      >
        Changing your default branch can have unintended consequences: new pull requests and clones start from{' '}
        {name}.
      </Modal>
    </section>
  );
}

function General({ own }: { own: RepoRecord }): React.JSX.Element {
  const { reload } = useRepo();
  const { navigate } = usePage();
  const [name, setName] = useState(own.name);
  const [error, setError] = useState('');
  const [asking, setAsking] = useState<'visibility' | 'archive' | 'delete' | null>(null);
  const slug = repoSlug(name);
  const problem = name !== own.name && slug ? repoNameProblem(own.owner, slug) : '';
  const rename = async (): Promise<void> => {
    const done = await renameRepo(own.key, name);
    if (!done.ok) return setError(done.error);
    navigate(`/${fullNameOf(done.repo)}/settings`, { replace: true });
  };
  const flip = (change: (repo: RepoRecord) => void): void => patchRepo(own.key, change);
  const danger = 'flex flex-wrap items-center gap-3 border-t border-[#ff818266] p-4 first:border-t-0';
  return (
    <div className='grid gap-10'>
      <section>
        <Heading>General</Heading>
        <div className='flex flex-wrap items-end gap-2'>
          <div className='w-72'>
            <Field
              label='Repository name'
              value={name}
              error={error || problem}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <Button
            disabled={!slug || slug === own.name || !!problem || own.archived}
            onClick={() => void rename()}
          >
            Rename
          </Button>
        </div>
        <p className='mt-2 text-xs text-(--c-fg2)'>Links and git remotes with the old name keep working.</p>
      </section>
      <section>
        <Heading>Features</Heading>
        <Check
          checked={own.hasIssues}
          disabled={own.archived}
          onChange={(on) => flip((r) => void (r.hasIssues = on))}
          label='Issues'
          hint='Issues integrate lightweight task tracking into your repository.'
        />
      </section>
      <section>
        <Heading>Pull requests</Heading>
        <div className='grid gap-4'>
          {(
            [
              [
                'merge',
                'Allow merge commits',
                'Add all commits from the head branch to the base branch with a merge commit.'
              ],
              [
                'squash',
                'Allow squash merging',
                'Combine all commits from the head branch into a single commit in the base branch.'
              ],
              [
                'rebase',
                'Allow rebase merging',
                'Add all commits from the head branch onto the base branch individually.'
              ]
            ] as const
          ).map(([id, label, hint]) => {
            const last =
              own.merges[id] &&
              [own.merges.merge, own.merges.squash, own.merges.rebase].filter(Boolean).length === 1;
            return (
              <Check
                key={id}
                checked={own.merges[id]}
                disabled={own.archived || last}
                onChange={(on) => flip((r) => void (r.merges[id] = on))}
                label={label}
                hint={last ? 'At least one way to merge has to stay.' : hint}
              />
            );
          })}
          <Check
            checked={own.merges.deleteBranch}
            disabled={own.archived}
            onChange={(on) => flip((r) => void (r.merges.deleteBranch = on))}
            label='Automatically delete head branches'
            hint='Deleted branches can still be restored.'
          />
        </div>
      </section>
      <section>
        <Heading>Danger Zone</Heading>
        <div className='rounded-md border border-[#ff818266] text-sm'>
          {(
            [
              [
                'visibility',
                'Change repository visibility',
                `This repository is currently ${own.private ? 'private' : 'public'}.`,
                'Change visibility'
              ],
              [
                'archive',
                own.archived ? 'Unarchive this repository' : 'Archive this repository',
                own.archived
                  ? 'Mark this repository as unarchived and return to normal.'
                  : 'Mark this repository as archived and read-only.',
                own.archived ? 'Unarchive this repository' : 'Archive this repository'
              ],
              [
                'delete',
                'Delete this repository',
                'Once you delete a repository, there is no going back. Please be certain.',
                'Delete this repository'
              ]
            ] as const
          ).map(([id, title, text, button]) => (
            <div key={id} className={danger}>
              <div className='min-w-0 flex-1 basis-60'>
                <b className='font-semibold'>{title}</b>
                <p>{text}</p>
              </div>
              <Button look='danger' onClick={() => setAsking(id)}>
                {button}
              </Button>
            </div>
          ))}
        </div>
      </section>
      <Modal
        open={asking === 'visibility'}
        onClose={() => setAsking(null)}
        title={`Make ${own.name} ${own.private ? 'public' : 'private'}`}
      >
        <Flash tone='warning' icon='alert'>
          {own.private
            ? 'The code will be visible to everyone in this world. Anyone can fork it, open issues and star it.'
            : `You will lose all ${own.stargazers.length ? 'current ' : ''}stars and watchers of this repository, and nobody else can see it.`}
        </Flash>
        <Button
          look='danger'
          className='mt-4 w-full'
          onClick={() => {
            setVisibility(own.key, !own.private);
            setAsking(null);
            reload();
          }}
        >
          Make this repository {own.private ? 'public' : 'private'}
        </Button>
      </Modal>
      <Modal
        open={asking === 'archive'}
        onClose={() => setAsking(null)}
        title={own.archived ? 'Unarchive repository' : 'Archive repository'}
      >
        <p>
          {own.archived
            ? 'Issues, pull requests and code can be changed again.'
            : 'Issues, pull requests, code, labels and releases become read-only. People can still star and fork it.'}
        </p>
        <Button
          look='danger'
          className='mt-4 w-full'
          onClick={() => {
            setArchived(own.key, !own.archived);
            setAsking(null);
            reload();
          }}
        >
          I understand the consequences, {own.archived ? 'unarchive' : 'archive'} this repository
        </Button>
      </Modal>
      <Delete open={asking === 'delete'} own={own} onClose={() => setAsking(null)} />
    </div>
  );
}

function Delete({
  open,
  own,
  onClose
}: {
  open: boolean;
  own: RepoRecord;
  onClose: () => void;
}): React.JSX.Element {
  const { navigate } = usePage();
  const [text, setText] = useState('');
  const full = fullNameOf(own);
  return (
    <Modal open={open} onClose={onClose} title={`Delete ${full}`}>
      <div className='text-center'>
        <Icon name='repo' size={24} className='mx-auto text-(--c-fg2)' />
        <p className='mt-2 text-lg font-semibold break-all'>{full}</p>
      </div>
      <Flash tone='warning' icon='alert' className='my-4'>
        This will permanently delete the {full} repository, its issues, releases and pull requests.
      </Flash>
      <Field
        label={`To confirm, type "${full}" in the box below`}
        value={text}
        autoComplete='off'
        onChange={(e) => setText(e.target.value)}
      />
      <Button
        look='danger'
        className='mt-4 w-full'
        disabled={text !== full}
        onClick={() => {
          navigate(`/${own.owner}?tab=repositories`, { replace: true });
          void deleteRepo(own.key);
        }}
      >
        Delete this repository
      </Button>
    </Modal>
  );
}
