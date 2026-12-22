import { useState } from 'react';
import { toast } from '@/os/api';
import { aheadBehind, createBranch, deleteBranch, renameBranch } from '../../engine/commits';
import { threadsOf } from '../../engine/state';
import { viewCommit } from '../../data/source';
import { gitStore } from '../../../git/store';
import { A, usePage } from '../context';
import { Icon } from '../icon';
import {
  Blank,
  Button,
  Dropdown,
  Face,
  Field,
  Flash,
  IconButton,
  inputClass,
  Loading,
  Modal,
  Pill,
  When
} from '../kit';
import { useAsync } from '../use';
import { at, useRepo } from './context';
import { downloadZip } from './download';
import { loadTree } from '../../data/source';
import { useRefs } from './ref';
import type { CommitView } from '../../data/source';

interface Row {
  name: string;
  tip?: CommitView;
  ahead?: number;
  behind?: number;
}

function NewBranch({ onClose, branches }: { onClose: () => void; branches: string[] }): React.JSX.Element {
  const { repo, base, reload } = useRepo();
  const { navigate } = usePage();
  const [name, setName] = useState('');
  const [from, setFrom] = useState(repo.defaultBranch);
  const [error, setError] = useState('');
  const make = async (): Promise<void> => {
    if (!repo.own) return;
    const done = await createBranch(repo.own.key, name.trim(), from);
    if (!done.ok) return setError(done.error);
    reload();
    onClose();
    navigate(at(base, 'tree', name.trim()));
  };
  return (
    <Modal
      open
      onClose={onClose}
      title='Create a branch'
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button look='primary' disabled={!name.trim()} onClick={() => void make()}>
            Create new branch
          </Button>
        </>
      }
    >
      <div className='grid gap-4'>
        <Field
          label='New branch name'
          autoFocus
          value={name}
          error={error}
          onChange={(e) => setName(e.target.value)}
        />
        <Field label='Source'>
          {(id) => (
            <select id={id} value={from} onChange={(e) => setFrom(e.target.value)} className={inputClass}>
              {branches.map((branch) => (
                <option key={branch}>{branch}</option>
              ))}
            </select>
          )}
        </Field>
      </div>
    </Modal>
  );
}

function Rename({ name, onClose }: { name: string; onClose: () => void }): React.JSX.Element {
  const { repo, reload } = useRepo();
  const [next, setNext] = useState(name);
  const [error, setError] = useState('');
  const save = async (): Promise<void> => {
    if (!repo.own) return;
    const done = await renameBranch(repo.own.key, name, next.trim());
    if (!done.ok) return setError(done.error);
    reload();
    onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title='Rename this branch'
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button look='primary' disabled={!next.trim() || next === name} onClick={() => void save()}>
            Rename branch
          </Button>
        </>
      }
    >
      <Field
        label={`Rename ${name} to:`}
        autoFocus
        value={next}
        error={error}
        onChange={(e) => setNext(e.target.value)}
      />
      <p className='mt-3 text-sm text-(--c-fg2)'>
        Copies of this repository keep the old name until they are updated:
      </p>
      <pre className='mt-2 rounded-md bg-(--c-muted) p-3 font-mono text-xs whitespace-pre-wrap'>{`git branch -m ${name} ${next}\ngit fetch origin\ngit branch -u origin/${next} ${next}`}</pre>
    </Modal>
  );
}

export function BranchesPage(): React.JSX.Element {
  const { repo, base, writable, version, reload } = useRepo();
  const { navigate } = usePage();
  const refs = useRefs();
  const [text, setText] = useState('');
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState('');
  const { data: rows } = useAsync(
    async (): Promise<Row[]> => {
      if (!refs) return [];
      if (!repo.own) return refs.branches.map(({ name }) => ({ name }));
      const store = gitStore(repo.own.volume);
      const main = refs.branches.find(({ name }) => name === repo.defaultBranch)?.sha;
      const all = await Promise.all(
        refs.branches.map(async ({ name, sha }) => ({
          name,
          tip: viewCommit(await store.commit(sha)),
          ...(main && name !== repo.defaultBranch ? await aheadBehind(store, main, sha) : {})
        }))
      );
      return all.sort(
        (a, b) =>
          Number(b.name === repo.defaultBranch) - Number(a.name === repo.defaultBranch) || b.tip.at - a.tip.at
      );
    },
    [refs, version],
    repo.fullName
  );
  if (!refs || !rows) return <Loading />;
  const pulls = repo.own ? threadsOf(repo.own.key).filter(({ pull }) => pull && !pull.fork) : [];
  const remove = async (name: string): Promise<void> => {
    if (!repo.own) return;
    const done = await deleteBranch(repo.own.key, name);
    if (!done.ok) return toast(done.error);
    reload();
    toast(`Deleted ${name}`);
  };
  const shown = rows.filter(({ name }) => name.toLowerCase().includes(text.trim().toLowerCase()));
  return (
    <div className='mx-auto w-full max-w-[980px] px-4 py-6'>
      <div className='mb-4 flex items-center justify-between'>
        <h1 className='text-2xl font-semibold'>Branches</h1>
        {writable && rows.length > 0 && (
          <Button look='primary' onClick={() => setCreating(true)}>
            New branch
          </Button>
        )}
      </div>
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder='Search branches…'
        aria-label='Search branches'
        className={inputClass}
      />
      {creating && <NewBranch branches={rows.map(({ name }) => name)} onClose={() => setCreating(false)} />}
      {renaming && <Rename name={renaming} onClose={() => setRenaming('')} />}
      <ul className='mt-4 rounded-md border border-(--c-line) text-sm'>
        {shown.map(({ name, tip, ahead, behind }) => {
          const pull = pulls.find((thread) => thread.pull?.head === name);
          return (
            <li
              key={name}
              className='flex min-h-14 flex-wrap items-center gap-x-4 gap-y-1 border-t border-(--c-line-soft) px-4 py-2 first:border-t-0'
            >
              <span className='flex min-w-0 flex-1 basis-48 items-center gap-2'>
                <A
                  to={name === repo.defaultBranch ? base : at(base, 'tree', name)}
                  className='truncate rounded-md bg-(--c-chip) px-1.5 py-0.5 font-mono text-xs text-(--c-link) hover:underline'
                >
                  {name}
                </A>
                {name === repo.defaultBranch && <Pill>Default</Pill>}
              </span>
              {tip && (
                <span className='flex items-center gap-1.5 text-xs text-(--c-fg2)'>
                  <Face person={tip.author} size={16} /> Updated <When at={tip.at} />
                </span>
              )}
              {ahead !== undefined && (
                <span
                  className='w-24 text-center text-xs text-(--c-fg2)'
                  title={`${behind} commits behind, ${ahead} commits ahead of ${repo.defaultBranch}`}
                >
                  {behind} | {ahead}
                </span>
              )}
              {pull && (
                <A
                  to={`${base}/pull/${pull.num}`}
                  className='flex items-center gap-1 text-xs text-(--c-link) hover:underline'
                >
                  <Icon
                    name={pull.state === 'merged' ? 'git-merge' : 'git-pull-request'}
                    className={
                      pull.state === 'merged'
                        ? 'text-(--c-done)'
                        : pull.state === 'open'
                          ? 'text-(--c-open)'
                          : 'text-(--c-danger)'
                    }
                  />{' '}
                  #{pull.num}
                </A>
              )}
              {writable && (
                <Dropdown
                  label='Branch menu'
                  trigger={<IconButton icon='kebab-horizontal' label={`Actions for ${name}`} />}
                  items={[
                    !!ahead &&
                      !pull && {
                        label: 'New pull request',
                        onSelect: () =>
                          navigate(
                            `${base}/compare/${encodeURIComponent(repo.defaultBranch)}...${encodeURIComponent(name)}`
                          )
                      },
                    { label: 'Rename branch', onSelect: () => setRenaming(name) },
                    name !== repo.defaultBranch && {
                      label: 'Delete branch',
                      danger: true,
                      onSelect: () => void remove(name)
                    }
                  ]}
                />
              )}
            </li>
          );
        })}
        {!shown.length && (
          <li className='p-8 text-center text-(--c-fg2)'>
            {rows.length ? 'No branches match the search.' : 'This repository has no branches yet.'}
          </li>
        )}
      </ul>
    </div>
  );
}

export function TagsPage(): React.JSX.Element {
  const { repo, base, writable } = useRepo();
  const { navigate } = usePage();
  const refs = useRefs();
  const [error, setError] = useState('');
  if (!refs) return <Loading />;
  const zip = async (name: string): Promise<void> => {
    const tree = await loadTree(repo, name);
    if (tree.state === 'ok') await downloadZip(repo, name, tree.data.files);
    else setError('The files of this tag cannot be read right now.');
  };
  return (
    <div className='mx-auto w-full max-w-[980px] px-4 py-6'>
      <ReleaseTabs active='tags' />
      {error && (
        <Flash tone='danger' icon='alert' className='mb-4'>
          {error}
        </Flash>
      )}
      {refs.tags.length ? (
        <ul className='rounded-md border border-(--c-line) text-sm'>
          {refs.tags.map(({ name, sha }) => (
            <li key={name} className='border-t border-(--c-line-soft) p-4 first:border-t-0'>
              <A
                to={`${base}/releases/tag/${name}`}
                className='text-base font-semibold hover:text-(--c-link)'
              >
                {name}
              </A>
              <p className='mt-2 flex gap-4 text-xs text-(--c-fg2)'>
                <A
                  to={`${base}/commit/${sha}`}
                  className='flex items-center gap-1 font-mono hover:text-(--c-link)'
                >
                  <Icon name='git-commit' /> {sha.slice(0, 7)}
                </A>
                <button
                  type='button'
                  onClick={() => void zip(name)}
                  className='flex cursor-pointer items-center gap-1 hover:text-(--c-link)'
                >
                  <Icon name='file-zip' /> zip
                </button>
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <Blank
          icon='tag'
          title='There aren’t any tags here'
          action={
            writable && (
              <Button look='primary' onClick={() => navigate(`${base}/releases/new`)}>
                Create a new release
              </Button>
            )
          }
        >
          Tags mark a point in the history, usually a version. Push one with{' '}
          <code className='font-mono'>git push --tags</code>, or make a release.
        </Blank>
      )}
    </div>
  );
}

export function ReleaseTabs({ active }: { active: 'releases' | 'tags' }): React.JSX.Element {
  const { base, writable } = useRepo();
  const { navigate } = usePage();
  return (
    <div className='mb-6 flex flex-wrap items-center gap-3'>
      <div className='flex rounded-md border border-(--c-line) text-sm font-medium'>
        {(['releases', 'tags'] as const).map((id) => (
          <A
            key={id}
            to={`${base}/${id}`}
            aria-current={id === active ? 'page' : undefined}
            className={`px-4 py-1.5 capitalize first:rounded-l-md last:rounded-r-md ${id === active ? 'bg-[#0969da] text-white' : 'hover:bg-(--c-hover)'}`}
          >
            {id}
          </A>
        ))}
      </div>
      {writable && (
        <Button look='primary' className='ml-auto' onClick={() => navigate(`${base}/releases/new`)}>
          Draft a new release
        </Button>
      )}
    </div>
  );
}
