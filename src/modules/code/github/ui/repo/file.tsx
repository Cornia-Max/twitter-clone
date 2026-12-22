import { lazy, Suspense, useState } from 'react';
import cn from 'clsx';
import { bytes } from '@/ui/format';
import { copyText } from '@/ui/code-block';
import { useMediaUrl } from '@/ui/media-url';
import { openApp, isInstalled, toast } from '@/os/api';
import { languageOf } from '@/ui/code-language';
import { loadCommits, loadFile, loadTree, viewCommit } from '../../data/source';
import { blame } from '../../../git/history';
import { gitStore } from '../../../git/store';
import { usePage, A } from '../context';
import { Icon } from '../icon';
import { Dropdown, Face, IconButton, Loading, Offline, Segments, When } from '../kit';
import { NotFound } from '../not-found';
import { useAsync } from '../use';
import { BranchMenu } from './branch-menu';
import { CommitLine } from './commit-line';
import { at, useRepo } from './context';
import { Crumbs } from './code';
import { saveToPhone } from './download';
import { entriesIn } from './files';
import { GoToFile } from './go-to-file';
import { RepoMarkdown } from './readme';
import { useGitRef } from './ref';
import type { TreeFile } from '../../data/source';

const CodeBlock = lazy(() => import('@/ui/code-block').then((m) => ({ default: m.CodeBlock })));

const IMAGE = /\.(png|jpe?g|gif|webp|svg|ico|bmp|avif)$/i;

function TreeRows({
  files,
  dir,
  depth,
  ref_,
  current
}: {
  files: TreeFile[];
  dir: string;
  depth: number;
  ref_: string;
  current: string;
}): React.JSX.Element {
  const { base } = useRepo();
  const [open, setOpen] = useState<Record<string, boolean>>({});
  return (
    <ul>
      {entriesIn(files, dir).map((entry) => {
        const inside = current.startsWith(`${entry.path}/`);
        const isOpen = entry.dir && (open[entry.path] ?? inside);
        const row = cn(
          'relative flex h-8 w-full cursor-pointer items-center gap-2 rounded-md pr-2 text-left text-sm hover:bg-(--c-hover)',
          entry.path === current &&
            'bg-(--c-hover) before:absolute before:inset-y-1 before:-left-2 before:w-1 before:rounded-full before:bg-(--c-link)'
        );
        const style = { paddingLeft: 8 + depth * 12 };
        return (
          <li key={entry.path}>
            {entry.dir ? (
              <button
                type='button'
                aria-expanded={isOpen}
                style={style}
                className={row}
                onClick={() => setOpen({ ...open, [entry.path]: !isOpen })}
              >
                <Icon name={isOpen ? 'chevron-down' : 'chevron-right'} size={12} className='text-(--c-fg2)' />
                <Icon
                  name={isOpen ? 'file-directory-open-fill' : 'file-directory-fill'}
                  className='text-(--c-folder)'
                />
                <span className='truncate'>{entry.name}</span>
              </button>
            ) : (
              <A to={at(base, 'blob', ref_, entry.path)} className={row}>
                <span style={style} className='flex min-w-0 items-center gap-2'>
                  <Icon name='file' className='ml-5 text-(--c-fg2)' />
                  <span className='truncate'>{entry.name}</span>
                </span>
              </A>
            )}
            {isOpen && (
              <TreeRows files={files} dir={entry.path} depth={depth + 1} ref_={ref_} current={current} />
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Picture({ path, data }: { path: string; data?: Uint8Array }): React.JSX.Element {
  const { repo } = useRepo();
  const own = useMediaUrl(repo.own ? `vfs:${repo.own.volume}:/${path}` : undefined);
  const [size, setSize] = useState('');
  const src =
    own ??
    (repo.own
      ? undefined
      : `https://raw.githubusercontent.com/${repo.fullName}/${repo.defaultBranch}/${path}`);
  return (
    <div className='grid place-items-center gap-3 p-8'>
      {src && (
        <img
          src={src}
          alt={path}
          onLoad={({ currentTarget: img }) => setSize(`${img.naturalWidth} × ${img.naturalHeight}`)}
          className='max-h-[60cqh] max-w-full border border-(--c-line) bg-[repeating-conic-gradient(#8883_0_25%,transparent_0_50%)] bg-[length:16px_16px]'
        />
      )}
      <p className='text-xs text-(--c-fg2)'>
        {[size, data && bytes(data.length)].filter(Boolean).join(' · ')}
      </p>
    </div>
  );
}

function Blame({ ref_, path }: { ref_: string; path: string }): React.JSX.Element {
  const { repo, base, version } = useRepo();
  const { data, loading } = useAsync(
    async () => {
      if (!repo.own) return null;
      const store = gitStore(repo.own.volume);
      const tip = await store.resolve(ref_);
      return tip ? blame(store, tip, path) : null;
    },
    [version, ref_, path],
    `${ref_}:${path}`
  );
  if (loading && !data) return <Loading />;
  if (!data)
    return (
      <p className='p-8 text-center text-sm text-(--c-fg2)'>
        Blame needs the whole history, which real repositories only give to a clone.
      </p>
    );
  return (
    <div className='overflow-x-auto'>
      <table className='w-full border-collapse font-mono text-xs leading-5'>
        <tbody>
          {data.map(({ text, commit }, i) => {
            const first = data[i - 1]?.commit.sha !== commit.sha;
            const view = first ? viewCommit(commit) : null;
            return (
              <tr key={i} className={cn(first && i > 0 && 'border-t border-(--c-line-soft)')}>
                <td className='w-72 max-w-72 min-w-44 border-r border-(--c-line-soft) px-2 font-sans whitespace-nowrap'>
                  {view && (
                    <span className='flex items-center gap-2'>
                      <Face person={view.author} size={16} />
                      <A
                        to={`${base}/commit/${view.sha}`}
                        className='min-w-0 flex-1 truncate hover:text-(--c-link) hover:underline'
                      >
                        {view.title}
                      </A>
                      <span className='text-(--c-fg2)'>
                        <When at={view.at} bare />
                      </span>
                    </span>
                  )}
                </td>
                <td className='w-12 px-2 text-right text-(--c-fg2) select-none'>{i + 1}</td>
                <td className='pr-4 pl-2 whitespace-pre'>{text}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function FilePage({ rest, blame: blamed }: { rest: string[]; blame: boolean }): React.JSX.Element {
  const { repo, base, writable, version } = useRepo();
  const { navigate, theme } = usePage();
  const git = useGitRef(rest);
  const ref = git?.ref ?? '';
  const path = git?.path ?? '';
  const key = `${repo.fullName}:${ref}:${path}`;
  const [side, setSide] = useState(true);
  const [source, setSource] = useState(false);
  const tree = useAsync(
    () => (ref ? loadTree(repo, ref) : null),
    [version, ref],
    `${repo.fullName}:${ref}`
  ).data;
  const { data, reload } = useAsync(
    () => (path ? loadFile(repo, ref, path) : null),
    [version, ref, path],
    key
  );
  const log = useAsync(
    () => (path ? loadCommits(repo, ref, { path }) : null),
    [version, ref, path],
    key
  ).data;
  if (!git) return <Loading />;
  if (!path) return <NotFound />;
  const files = tree?.state === 'ok' ? tree.data.files : [];
  const name = path.split('/').pop() ?? path;
  const file = data?.state === 'ok' ? data.data : undefined;
  const image = IMAGE.test(name);
  const markdown = /\.(md|markdown|mdx)$/i.test(name);
  const view = blamed ? 'blame' : markdown && !source ? 'preview' : 'code';
  const text = file?.text;
  const lines = text?.split('\n') ?? [];
  if (lines.at(-1) === '') lines.pop();
  const latest = log?.state === 'ok' ? log.data.commits[0] : undefined;
  const pick = (id: string): void => {
    setSource(id === 'code');
    navigate(at(base, id === 'blame' ? 'blame' : 'blob', ref, path), { replace: true });
  };
  if (data?.state === 'missing') return <NotFound />;
  return (
    <div className='flex min-h-0 items-start'>
      {side && (
        <aside className='sticky top-0 hidden max-h-[100cqh] w-80 shrink-0 self-stretch overflow-y-auto border-r border-(--c-line) p-4 @5xl:block'>
          <div className='mb-3 flex items-center gap-2'>
            <IconButton
              icon='sidebar-expand'
              label='Collapse file tree'
              className='bg-(--c-pill)'
              onClick={() => setSide(false)}
            />
            <h2 className='text-base font-semibold'>Files</h2>
          </div>
          <BranchMenu
            wide
            refs={git.refs}
            value={ref}
            creating={false}
            onPick={(next) => navigate(at(base, 'blob', next, path))}
          />
          <GoToFile files={files} ref_={ref} className='my-2' />
          <TreeRows files={files} dir='' depth={0} ref_={ref} current={path} />
        </aside>
      )}
      <div className='min-w-0 flex-1 p-4'>
        <div className='mb-4 flex flex-wrap items-center gap-2'>
          {!side && (
            <IconButton
              icon='sidebar-collapse'
              label='Expand file tree'
              className='hidden! @5xl:grid!'
              boxed
              onClick={() => setSide(true)}
            />
          )}
          <span className={cn(side && '@5xl:hidden')}>
            <BranchMenu
              refs={git.refs}
              value={ref}
              creating={false}
              onPick={(next) => navigate(at(base, 'blob', next, path))}
            />
          </span>
          <Crumbs dir={path.split('/').slice(0, -1).join('/')} ref_={ref} file={name} />
          <IconButton
            icon='copy'
            label='Copy path'
            onClick={() => void copyText(path).then(() => toast('Copied!'))}
          />
          <span className='ml-auto'>
            <Dropdown
              label='More file actions'
              trigger={<IconButton icon='kebab-horizontal' label='More file actions' boxed />}
              items={[
                {
                  icon: <Icon name='link' className='text-(--c-fg2)' />,
                  label: 'Copy permalink',
                  onSelect: () =>
                    void copyText(`https://github.com${at(base, 'blob', latest?.sha ?? ref, path)}`).then(
                      () => toast('Copied!')
                    )
                },
                {
                  icon: <Icon name='history' className='text-(--c-fg2)' />,
                  label: 'History',
                  onSelect: () => navigate(at(base, 'commits', ref, path))
                },
                isInstalled('vscode') && {
                  icon: <Icon name='code-square' className='text-(--c-fg2)' />,
                  label: 'Open in VS Code',
                  onSelect: () =>
                    openApp(
                      'vscode',
                      `/?clone=${encodeURIComponent(repo.fullName)}&open=${encodeURIComponent(path)}`
                    )
                },
                writable && git.isBranch && 'divider',
                writable &&
                  git.isBranch && {
                    icon: <Icon name='trash' />,
                    label: 'Delete file',
                    danger: true,
                    onSelect: () => navigate(at(base, 'delete', ref, path))
                  }
              ]}
            />
          </span>
        </div>
        {latest && (
          <div className='mb-4 rounded-md border border-(--c-line)'>
            <CommitLine commit={latest}>
              <A
                to={at(base, 'commits', ref, path)}
                className='flex shrink-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-xs font-semibold hover:bg-(--c-hover)'
              >
                <Icon name='history' className='text-(--c-fg2)' />{' '}
                <span className='hidden @lg:inline'>History</span>
              </A>
            </CommitLine>
          </div>
        )}
        <section className='rounded-md border border-(--c-line)'>
          <header className='sticky top-0 z-2 flex min-h-11 flex-wrap items-center gap-2 rounded-t-md border-b border-(--c-line) bg-(--c-muted) px-2 py-1.5'>
            {text !== null && text !== undefined && (
              <Segments
                label='File view'
                value={view}
                onChange={pick}
                options={[
                  ...(markdown ? [{ id: 'preview', label: 'Preview' }] : []),
                  { id: 'code', label: 'Code' },
                  { id: 'blame', label: 'Blame' }
                ]}
              />
            )}
            {file && (
              <span className='font-mono text-xs text-(--c-fg2)'>
                {text !== null && text !== undefined && (
                  <span className='hidden @lg:inline'>
                    {lines.length} lines ({lines.filter((line) => line.trim()).length} loc) ·{' '}
                  </span>
                )}
                {bytes(file.data.length)}
              </span>
            )}
            <span className='ml-auto flex items-center'>
              {text && (
                <IconButton
                  icon='copy'
                  label='Copy raw file'
                  onClick={() => void copyText(text).then(() => toast('Copied!'))}
                />
              )}
              {file && (
                <IconButton
                  icon='download'
                  label='Download raw file'
                  onClick={() => void saveToPhone(name, file.data)}
                />
              )}
              {writable && git.isBranch && text !== null && (
                <IconButton
                  icon='pencil'
                  label='Edit this file'
                  onClick={() => navigate(at(base, 'edit', ref, path))}
                />
              )}
            </span>
          </header>
          {image ? (
            <Picture path={path} data={file?.data} />
          ) : !data ? (
            <Loading />
          ) : data.state === 'offline' ? (
            <Offline retry={reload} what='This file' />
          ) : text === null || text === undefined ? (
            <p className='p-10 text-center text-sm text-(--c-fg2)'>
              This is a binary file. Download it to open it.
            </p>
          ) : view === 'preview' ? (
            <div className='p-6 @3xl:p-8'>
              <RepoMarkdown text={text} dir={path.split('/').slice(0, -1).join('/')} ref_={ref} />
            </div>
          ) : view === 'blame' ? (
            <Blame ref_={ref} path={path} />
          ) : (
            <Suspense fallback={<Loading />}>
              <CodeBlock
                code={text}
                language={languageOf(path)}
                theme={theme}
                lineNumbers
                className='rounded-t-none! text-xs! leading-5!'
              />
            </Suspense>
          )}
        </section>
      </div>
    </div>
  );
}
