import { lazy, Suspense, useMemo, useState } from 'react';
import { clock } from '@/kernel/clock';
import { bytes } from '@/ui/format';
import { pickFiles } from '@/ui/file-picker';
import { vfs } from '@/kernel/vfs';
import { GITIGNORE, LICENSES, licenseText } from '../../data/templates';
import { languageOf } from '@/ui/code-language';
import { loadFile, loadTree } from '../../data/source';
import { commitFiles } from '../../engine/commits';
import { commitReal } from '../../engine/real';
import { isBinary, textOf } from '../../../git/store';
import { findSecrets } from '../../engine/secrets';
import { me } from '../../engine/account';
import { diffTexts } from '../../../git/diff';
import { cleanPath } from '../../../git/write';
import { usePage } from '../context';
import { Icon } from '../icon';
import { Blank, Button, Dropdown, Flash, IconButton, inputClass, Loading, Segments } from '../kit';
import { NotFound } from '../not-found';
import { useAsync } from '../use';
import { BranchMenu } from './branch-menu';
import { CommitDialog } from './commit-dialog';
import { at, useRepo } from './context';
import { DiffView } from './diff';
import { RepoMarkdown } from './readme';
import { useGitRef } from './ref';
import type { FileInput } from '../../../git/write';
import type { CommitChoice } from './commit-dialog';
import type { Refs } from './ref';

const CodeEditor = lazy(() => import('@/ui/code-editor').then((m) => ({ default: m.CodeEditor })));

/** Commits and goes to where the change can be seen. Returns what went wrong. */
function useCommit(
  branch: string,
  expected: string | null
): (files: FileInput[], choice: CommitChoice, to: string) => Promise<string | null> {
  const { repo, base, reload } = useRepo();
  const { navigate } = usePage();
  return async (files, { message, newBranch }, to) => {
    if (!repo.own) {
      const made = files.map(({ path, data }) => ({
        path,
        text: data === null ? null : typeof data === 'string' ? data : isBinary(data) ? undefined : textOf(data)
      }));
      if (made.some(({ text }) => text === undefined)) return 'Only text files can be added here.';
      const done = await commitReal(repo.fullName, {
        files: made as { path: string; text: string | null }[],
        message
      });
      if (!done.ok) return done.error;
      reload();
      navigate(to, { replace: true });
      return null;
    }
    const done = await commitFiles(repo.own.key, {
      branch: newBranch ?? branch,
      from: newBranch ? branch : undefined,
      files,
      message,
      expected
    });
    if (!done.ok) return done.error;
    reload();
    navigate(
      newBranch ? `${base}/compare/${encodeURIComponent(branch)}...${encodeURIComponent(newBranch)}` : to,
      { replace: true }
    );
    return null;
  };
}

/** Only the owner writes, and only on a branch. */
function useWritable(
  rest: string[]
): { state: 'loading' | 'no' } | { state: 'yes'; ref: string; path: string; refs: Refs; tip: string | null } {
  const { writable, repo } = useRepo();
  const git = useGitRef(rest);
  if (!writable) return { state: 'no' };
  if (!git) return { state: 'loading' };
  if (!git.isBranch && git.refs.branches.length) return { state: 'no' };
  const tip = git.refs.branches.find(({ name }) => name === git.ref)?.sha ?? null;
  return { state: 'yes', ref: tip ? git.ref : repo.defaultBranch, path: git.path, refs: git.refs, tip };
}

const Denied = (): React.JSX.Element => (
  <div className='p-6'>
    <Blank icon='lock' title='You cannot change files here'>
      Files are changed on a branch of a repository you own. Fork this one, or switch to a branch, to propose
      changes.
    </Blank>
  </div>
);

export function EditPage({
  rest,
  fresh,
  suggested = '',
  value
}: {
  rest: string[];
  fresh?: boolean;
  suggested?: string;
  value?: string;
}): React.JSX.Element {
  const { repo } = useRepo();
  const target = useWritable(rest);
  const ready = target.state === 'yes' ? target : null;
  const { data, loading } = useAsync(
    () => (ready && !fresh ? loadFile(repo, ready.ref, ready.path) : null),
    [ready?.ref, ready?.path],
    rest.join('/')
  );
  if (target.state === 'no') return <Denied />;
  if (target.state === 'loading' || (!fresh && !data && loading)) return <Loading />;
  if (!ready) return <Loading />;
  if (fresh)
    return <Editor key='new' target={ready} dir={ready.path} before={null} name={suggested} value={value} />;
  if (data?.state !== 'ok') return data ? <NotFound /> : <Loading />;
  if (data.data.text === null) return <Denied />;
  const name = ready.path.split('/').pop() ?? '';
  return (
    <Editor
      key={ready.path}
      target={ready}
      dir={ready.path.split('/').slice(0, -1).join('/')}
      before={{ path: ready.path, text: data.data.text }}
      name={name}
    />
  );
}

type Target = Extract<ReturnType<typeof useWritable>, { state: 'yes' }>;

function Editor({
  target,
  dir,
  before,
  name: first,
  value
}: {
  target: Target;
  dir: string;
  before: { path: string; text: string } | null;
  name: string;
  value?: string;
}): React.JSX.Element {
  const { repo, base } = useRepo();
  const { navigate, theme } = usePage();
  const [folder, setFolder] = useState(dir);
  const [name, setName] = useState(first);
  const [text, setText] = useState(
    before?.text ??
      value ??
      (first === 'README.md' ? `# ${repo.name}\n${repo.description ? `\n${repo.description}\n` : ''}` : '')
  );
  const [view, setView] = useState<'edit' | 'preview'>('edit');
  const [open, setOpen] = useState(false);
  const [allowed, setAllowed] = useState(false);
  const commit = useCommit(target.ref, target.tip);
  const path = cleanPath([folder, name].filter(Boolean).join('/'));
  const changed = !before || text !== before.text || path !== before.path;
  const markdown = /\.(md|markdown|mdx)$/i.test(name);
  const secrets = useMemo(() => (repo.private ? [] : findSecrets(text)), [text, repo.private]);
  const files: FileInput[] = [
    ...(before && before.path !== path ? [{ path: before.path, data: null }] : []),
    { path, data: text }
  ];
  const typed = (value: string): void => {
    // A slash turns what was typed into a folder, as on the real page.
    if (!value.includes('/')) return setName(value);
    const parts = value.split('/');
    setName(parts.pop() ?? '');
    setFolder(cleanPath([folder, ...parts].filter(Boolean).join('/')));
  };
  return (
    <div className='flex min-h-[70cqh] flex-col p-4'>
      <div className='flex flex-wrap items-center gap-2'>
        <div className='flex min-w-0 flex-1 basis-60 items-center gap-1.5 text-sm'>
          <button
            type='button'
            onClick={() => navigate(base)}
            className='cursor-pointer truncate font-semibold text-(--c-link) hover:underline'
          >
            {repo.name}
          </button>
          <span className='text-(--c-fg2)'>/</span>
          {folder && (
            <>
              <span className='truncate text-(--c-fg2)'>{folder.replace(/\//g, ' / ')}</span>
              <span className='text-(--c-fg2)'>/</span>
            </>
          )}
          <input
            autoFocus={!before}
            value={name}
            aria-label='File name'
            placeholder='Name your file…'
            onChange={(e) => typed(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Backspace' || name || !folder) return;
              e.preventDefault();
              const parts = folder.split('/');
              setName(parts.pop() ?? '');
              setFolder(parts.join('/'));
            }}
            className={`${inputClass} max-w-64 min-w-32`}
          />
          <span className='hidden shrink-0 text-(--c-fg2) @lg:inline'>
            in{' '}
            <code className='rounded-md bg-(--c-chip) px-1.5 py-0.5 font-mono text-xs text-(--c-link)'>
              {target.ref}
            </code>
          </span>
        </div>
        {/^licen[cs]e(\.\w+)?$/i.test(name) && (
          <Dropdown
            label='Choose a license template'
            trigger={<Button caret>Choose a license template</Button>}
            items={LICENSES.map(({ id, name: label }) => ({
              label,
              onSelect: () =>
                void licenseText(id, me()?.displayName ?? repo.owner, clock.date().getFullYear()).then(
                  setText
                )
            }))}
          />
        )}
        {name === '.gitignore' && (
          <Dropdown
            label='Choose .gitignore'
            trigger={<Button caret>Choose .gitignore</Button>}
            items={Object.entries(GITIGNORE).map(([label, content]) => ({
              label,
              onSelect: () => setText(content)
            }))}
          />
        )}
        <Button onClick={() => navigate(before ? at(base, 'blob', target.ref, before.path) : base)}>
          Cancel changes
        </Button>
        <Button look='primary' disabled={!name.trim() || !changed} onClick={() => setOpen(true)}>
          Commit changes…
        </Button>
      </div>
      {secrets.length > 0 && !allowed && (
        <Flash
          tone='warning'
          icon='shield-lock'
          className='mt-3'
          action={
            <Button size='sm' onClick={() => setAllowed(true)}>
              I understand
            </Button>
          }
        >
          <b className='font-semibold'>
            Secret scanning found {secrets.map(({ issuer }) => issuer).join(', ')} in this file.
          </b>{' '}
          The repository is public: anybody who sees a key can use it, and it stays in the history after it is
          removed.
        </Flash>
      )}
      <div className='mt-4 flex min-h-96 flex-1 flex-col overflow-hidden rounded-md border border-(--c-line)'>
        <div className='flex h-11 shrink-0 items-center gap-2 border-b border-(--c-line) bg-(--c-muted) px-2'>
          <Segments
            label='View'
            value={view}
            onChange={setView}
            options={[
              { id: 'edit', label: 'Edit' },
              { id: 'preview', label: 'Preview' }
            ]}
          />
          <span className='ml-auto text-xs text-(--c-fg2)'>
            {bytes(new TextEncoder().encode(text).length)}
          </span>
        </div>
        {view === 'edit' ? (
          <Suspense fallback={<Loading />}>
            <div className='min-h-0 flex-1'>
              <CodeEditor
                value={text}
                onChange={setText}
                language={languageOf(name)}
                theme={theme}
                onSave={() => name.trim() && changed && setOpen(true)}
              />
            </div>
          </Suspense>
        ) : markdown ? (
          <div className='overflow-auto p-6'>
            <RepoMarkdown text={text} dir={folder} ref_={target.ref} />
          </div>
        ) : (
          <div className='overflow-auto p-4'>
            <DiffView
              files={[
                {
                  path: path || 'untitled',
                  status: before ? 'modified' : 'added',
                  binary: false,
                  hunks: diffTexts(before?.text ?? '', text),
                  ...count(before?.text ?? '', text)
                }
              ]}
            />
          </div>
        )}
      </div>
      <CommitDialog
        open={open}
        onClose={() => setOpen(false)}
        branch={target.ref}
        suggestion={`${before ? (before.path === path ? 'Update' : 'Rename') : 'Create'} ${name}`}
        onCommit={(choice) => commit(files, choice, at(base, 'blob', target.ref, path))}
      />
    </div>
  );
}
const count = (before: string, after: string): { additions: number; deletions: number } => {
  const lines = diffTexts(before, after).flatMap((hunk) => hunk.lines);
  return {
    additions: lines.filter(({ op }) => op === '+').length,
    deletions: lines.filter(({ op }) => op === '-').length
  };
};

export function UploadPage({ rest }: { rest: string[] }): React.JSX.Element {
  const { base } = useRepo();
  const { navigate } = usePage();
  const target = useWritable(rest);
  const [files, setFiles] = useState<{ path: string; data: Uint8Array }[]>([]);
  const [open, setOpen] = useState(false);
  const commit = useCommit(
    target.state === 'yes' ? target.ref : '',
    target.state === 'yes' ? target.tip : null
  );
  if (target.state === 'loading') return <Loading />;
  if (target.state !== 'yes') return <Denied />;
  const { ref, path: dir } = target;
  const add = async (directory: boolean): Promise<void> => {
    const picked = await pickFiles({ multiple: true, directory });
    const read = await Promise.all(
      picked.map(async (file) => ({
        path: cleanPath([dir, file.relativePath || file.name].filter(Boolean).join('/')),
        data: (await vfs.read(file.volume, file.path)) ?? new Uint8Array()
      }))
    );
    const kept = read.filter(({ path }) => path && !/(^|\/)\.git(\/|$)/.test(path));
    setFiles((old) => [...old.filter(({ path }) => !kept.some((file) => file.path === path)), ...kept]);
  };
  const back = dir ? at(base, 'tree', ref, dir) : base;
  return (
    <div className='mx-auto w-full max-w-[980px] px-4 py-6'>
      <BranchMenu
        refs={target.refs}
        value={ref}
        creating={false}
        onPick={(name) => navigate(at(base, 'upload', name, dir))}
      />
      <div className='mt-4 rounded-md border border-dashed border-(--c-line) bg-(--c-muted) px-6 py-14 text-center'>
        <Icon name='upload' size={24} className='mx-auto text-(--c-fg2)' />
        <h1 className='mt-3 text-2xl font-semibold'>Add files to your repository</h1>
        <div className='mt-5 flex flex-wrap justify-center gap-2'>
          <Button onClick={() => void add(false)}>Choose your files</Button>
          <Button onClick={() => void add(true)}>Choose a folder</Button>
        </div>
      </div>
      {files.length > 0 && (
        <ul className='mt-4 rounded-md border border-(--c-line) text-sm'>
          {files.map(({ path, data }) => (
            <li
              key={path}
              className='flex items-center gap-2 border-t border-(--c-line-soft) py-1 pr-1 pl-4 first:border-t-0'
            >
              <Icon name='file' className='text-(--c-fg2)' />
              <span className='min-w-0 flex-1 truncate'>{path}</span>
              <span className='text-xs text-(--c-fg2)'>{bytes(data.length)}</span>
              <IconButton
                icon='x'
                label={`Remove ${path}`}
                onClick={() => setFiles((old) => old.filter((file) => file.path !== path))}
              />
            </li>
          ))}
        </ul>
      )}
      <div className='mt-4 flex gap-2'>
        <Button look='primary' disabled={!files.length} onClick={() => setOpen(true)}>
          Commit changes…
        </Button>
        <Button onClick={() => navigate(back)}>Cancel</Button>
      </div>
      <CommitDialog
        open={open}
        onClose={() => setOpen(false)}
        branch={ref}
        suggestion='Add files via upload'
        onCommit={(choice) => commit(files, choice, back)}
      />
    </div>
  );
}

export function DeletePage({ rest }: { rest: string[] }): React.JSX.Element {
  const { repo, base } = useRepo();
  const { navigate } = usePage();
  const target = useWritable(rest);
  const ready = target.state === 'yes' ? target : null;
  const [open, setOpen] = useState(false);
  const commit = useCommit(ready?.ref ?? '', ready?.tip ?? null);
  const { data } = useAsync(
    async () => {
      if (!ready) return null;
      const tree = await loadTree(repo, ready.ref);
      if (tree.state !== 'ok') return [];
      const paths = tree.data.files
        .map(({ path }) => path)
        .filter((path) => path === ready.path || path.startsWith(`${ready.path}/`));
      const read = await Promise.all(
        paths.slice(0, 300).map(async (path) => ({ path, file: await loadFile(repo, ready.ref, path) }))
      );
      return read.map(({ path, file }) => ({ path, text: file.state === 'ok' ? file.data.text : null }));
    },
    [ready?.ref, ready?.path],
    rest.join('/')
  );
  if (target.state === 'no') return <Denied />;
  if (!ready || !data) return <Loading />;
  if (!data.length) return <NotFound />;
  const name = ready.path.split('/').pop() ?? '';
  const parent = ready.path.split('/').slice(0, -1).join('/');
  return (
    <div className='mx-auto w-full max-w-[1280px] px-4 py-6'>
      <div className='mb-4 flex flex-wrap items-center gap-2'>
        <h1 className='min-w-0 flex-1 text-xl font-semibold break-all'>Delete {ready.path}</h1>
        <Button
          onClick={() =>
            navigate(
              at(
                base,
                data.length === 1 && data[0].path === ready.path ? 'blob' : 'tree',
                ready.ref,
                ready.path
              )
            )
          }
        >
          Cancel changes
        </Button>
        <Button look='danger' onClick={() => setOpen(true)}>
          Commit changes…
        </Button>
      </div>
      <DiffView
        files={data.map(({ path, text }) => ({
          path,
          status: 'removed' as const,
          binary: text === null,
          hunks: diffTexts(text ?? '', ''),
          additions: 0,
          deletions: count(text ?? '', '').deletions
        }))}
      />
      <CommitDialog
        open={open}
        onClose={() => setOpen(false)}
        branch={ready.ref}
        suggestion={`Delete ${name}`}
        onCommit={(choice) =>
          commit(
            data.map(({ path }) => ({ path, data: null })),
            choice,
            parent ? at(base, 'tree', ready.ref, parent) : base
          )
        }
      />
    </div>
  );
}
