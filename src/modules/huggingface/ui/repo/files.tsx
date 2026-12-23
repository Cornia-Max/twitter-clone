import { useState } from 'react';
import cn from 'clsx';
import { clock } from '@/kernel/clock';
import { copyText } from '@/ui/code-block';
import { toast } from '@/os/api';
import { CodeEditor, languageOf } from '@/ui/code-editor';
import { Media, useMediaUrl, vfsUrl } from '@/ui/media';
import { mimeOf } from '@/ui/mime';
import { commit as commitTo, usedBytes } from '../../engine/repos';
import { MAIN } from '../../engine/branches';
import { changeAt } from '../../engine/changes';
import { isText } from '../../engine/inspect';
import { asPerson } from '../../engine/me';
import { useHub } from '../../data/client';
import { apiOf } from '../../data/api';
import {
  A,
  btn,
  btnDark,
  Drop,
  Empty,
  Face,
  Icon,
  inputAlt,
  line,
  link,
  Modal,
  mono,
  Notice,
  Offline,
  soft,
  Time,
  TextInput,
  useNav,
  Waiting,
  wrap
} from '../kit';
import { fileSize, plural } from '../format';
import { NotFound } from '../frame';
import prose from '../prose.module.css';
import { Gate } from './gate';
import { Readme } from './card';
import { saveFile } from './save';
import { linkTo, useRefs } from './revision';
import { resolveOf, useTextOf } from './text';
import { useEntries, useVersions } from './tree';
import type { TreeEntry } from '../../data/api';
import type { RepoView } from './view';
import type { Entry, Version } from './tree';

/** Hashes are shown short, as everywhere on the Hub. */
export const shownRevision = (rev: string): string => (/^[0-9a-f]{40}$/.test(rev) ? rev.slice(0, 7) : rev);

/** Branch, breadcrumb and whatever stands on the right. */
export function PathBar({
  repo,
  path = '',
  children
}: {
  repo: RepoView;
  path?: string;
  children?: React.ReactNode;
}): React.JSX.Element {
  const parts = path.split('/').filter(Boolean);
  const { navigate } = useNav();
  const { branches, tags } = useRefs(repo);
  return (
    <div className='mb-4 flex flex-col gap-3 @3xl:flex-row @3xl:items-center @3xl:justify-between'>
      <div className='flex min-w-0 flex-wrap items-center gap-y-1'>
        <Drop
          label='Branches and tags'
          items={[...branches, ...tags].map((name, i) => ({
            label: i < branches.length ? name : `Tag: ${name}`,
            onSelect: () => navigate(linkTo({ ...repo, rev: name }, 'tree'))
          }))}
          trigger={
            <button type='button' className={cn(btn, 'mr-3')}>
              <Icon name='branch' className='mr-1.5 text-gray-700 dark:text-gray-400' />
              <span className='max-w-40 truncate'>{shownRevision(repo.rev)}</span>
              <Icon name='caret' className='-mr-1 ml-0.5 text-sm text-gray-500' />
            </button>
          }
        />
        <A to={linkTo(repo, 'tree')} className='text-gray-800 hover:underline dark:text-gray-300'>
          {repo.name}
        </A>
        {parts.map((part, i) => (
          <span key={i} className='flex items-center'>
            <span className='mx-1'>/</span>
            {i < parts.length - 1 ? (
              <A to={linkTo(repo, 'tree', parts.slice(0, i + 1).join('/'))} className='hover:underline'>
                {part}
              </A>
            ) : (
              <span className='break-all'>{part}</span>
            )}
          </span>
        ))}
        {parts.length > 0 && <CopyPath path={path} />}
        {!parts.length && <Total repo={repo} />}
      </div>
      <div className='flex min-w-0 flex-wrap items-center gap-2 @3xl:flex-nowrap'>{children}</div>
    </div>
  );
}

const CopyPath = ({ path }: { path: string }): React.JSX.Element => (
  <button
    type='button'
    aria-label='Copy path'
    className='ml-2 cursor-pointer text-sm text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
    onClick={() => void copyText(path).then((done) => done && toast('Path copied'))}
  >
    <Icon name='copy' />
  </button>
);

function Total({ repo }: { repo: RepoView }): React.JSX.Element | null {
  const { entries } = useEntries(repo, '');
  // Folders do not say how big they are, and the storage the API reports includes the whole history.
  const total = repo.record
    ? usedBytes(repo.record.files)
    : entries.some(({ dir }) => dir)
      ? 0
      : usedBytes(entries);
  return total ? (
    <span className={cn('ml-3 rounded-md border px-1 text-sm text-gray-400', mono, line)}>
      {fileSize(total)}
    </span>
  ) : null;
}

/** Who committed last, above lists and files. */
export function CommitHead({
  repo,
  version,
  className
}: {
  repo: RepoView;
  version: Version | undefined;
  className?: string;
}): React.JSX.Element {
  const author = version?.authors[0];
  return (
    <div
      className={cn(
        'flex min-h-[41px] items-baseline gap-x-4 overflow-hidden rounded-t-lg border border-b-0 bg-linear-to-t from-gray-100 to-white px-3 py-2 dark:from-gray-900 dark:to-[#101623]',
        line,
        className
      )}
    >
      {version && author && (
        <>
          <A to={`/${author.name}`} className='flex shrink-0 items-center gap-2 self-center hover:underline'>
            <Face src={author.avatarUrl} name={author.name} size={16} />
            {author.name}
          </A>
          <span className={cn('min-w-0 truncate text-sm text-gray-500', mono)}>
            <A to={`${repo.path}/commit/${version.sha}`} className='hover:underline'>
              {version.title}
            </A>
            {version.pr && (
              <A to={`${repo.path}/discussions/${version.pr}`} className={cn(link, 'ml-1')}>
                #{version.pr}
              </A>
            )}
          </span>
          <A
            to={`${repo.path}/commit/${version.sha}`}
            className={cn(
              'shrink-0 rounded-sm border bg-gray-50 px-1.5 text-sm hover:underline dark:bg-gray-900',
              mono,
              line
            )}
          >
            {version.sha.slice(0, 7)}
          </A>
          {version.signed && (
            <span className='rounded-full border border-green-200 px-1.5 text-xs text-green-600 uppercase @max-3xl:hidden dark:border-green-800 dark:text-green-500'>
              verified
            </span>
          )}
          <Time at={version.at} className='ml-auto shrink-0 text-gray-500 @max-5xl:hidden' />
        </>
      )}
    </div>
  );
}

const XetChip = (): React.JSX.Element => (
  <span
    className={cn(
      'ml-1.5 inline-flex items-center rounded-md border px-1 font-source text-xs font-semibold text-gray-800 @max-xl:hidden dark:text-gray-300',
      line
    )}
  >
    <Icon name='xet' className='mr-1' />
    Xet
  </span>
);

function Row({ repo, entry }: { repo: RepoView; entry: Entry }): React.JSX.Element {
  const to = linkTo(repo, entry.dir ? 'tree' : 'blob', entry.path);
  return (
    <li
      className={cn(
        'grid h-10 grid-cols-24 items-center gap-x-3 border-t px-3 first:border-t-0 hover:bg-gray-50/70 dark:hover:bg-gray-900/50',
        line
      )}
    >
      <A
        to={to}
        className={cn(
          'flex min-w-0 items-center hover:underline @3xl:col-span-10',
          entry.dir ? 'col-span-24 @3xl:col-span-10' : 'col-span-15'
        )}
      >
        <Icon
          name={entry.dir ? 'folder' : 'file'}
          className={cn('mr-2.5 shrink-0', entry.dir ? 'text-blue-400' : 'text-gray-300 dark:text-gray-500')}
        />
        <span className='truncate'>{entry.name}</span>
        {/\.(safetensors|gguf)$/.test(entry.name) && (
          <span
            className={cn(
              'ml-1.5 inline-flex shrink-0 items-center rounded-md border px-1 py-0.5 text-xs @max-3xl:hidden',
              line
            )}
          >
            <Icon name={entry.name.endsWith('gguf') ? 'lib-gguf' : 'safetensors'} />
          </span>
        )}
      </A>
      {!entry.dir && (
        <span
          className={cn(
            'col-span-9 flex items-center justify-end text-[0.8rem] text-gray-400 @3xl:col-span-6 @5xl:col-span-4 @7xl:pr-10',
            mono
          )}
        >
          <span className='truncate'>{fileSize(entry.size)}</span>
          {entry.lfs && <XetChip />}
          <button
            type='button'
            aria-label={`Download ${entry.name}`}
            title='Download file'
            onClick={() => void saveFile(repo, entry.path, entry.size)}
            className={cn(
              'ml-2 flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-sm border text-xs text-gray-500 hover:shadow-inner',
              line
            )}
          >
            <Icon name='file-download' />
          </button>
        </span>
      )}
      <span
        className={cn(
          'truncate text-sm text-gray-400 @max-3xl:hidden',
          mono,
          entry.dir ? 'col-span-10' : 'col-span-4 @5xl:col-span-6'
        )}
      >
        {entry.commit && (
          <A to={`${repo.path}/commit/${entry.commit.sha}`} className='hover:underline'>
            {entry.commit.title}
          </A>
        )}
      </span>
      <span className='col-span-4 truncate text-right text-gray-400 @max-3xl:hidden'>
        {entry.commit && <Time at={entry.commit.at} />}
      </span>
    </li>
  );
}

export function FilesPage({ repo, dir }: { repo: RepoView; dir: string }): React.JSX.Element {
  const { entries, loading, failed, missing, reload } = useEntries(repo, dir);
  const { versions } = useVersions(repo, repo.record && dir ? dir : undefined);
  const { navigate } = useNav();
  const [wanted, setWanted] = useState('');
  const latest = repo.record || !dir ? versions[0] : undefined;
  const people = [
    ...new Map(versions.flatMap(({ authors }) => authors).map((person) => [person.name, person])).values()
  ];
  if (missing && !failed && !loading) return dir ? <NotFound /> : <Restricted repo={repo} />;
  const up = dir.includes('/') ? dir.slice(0, dir.lastIndexOf('/')) : '';
  return (
    <section className={cn(wrap, 'flex-1 pt-6 pb-16')}>
      <PathBar repo={repo} path={dir}>
        <GoTo repo={repo} value={wanted} onChange={setWanted} />
        {people.length > 0 && (
          <span className='flex items-center text-xs text-gray-500 @max-5xl:hidden'>
            <span className='mr-1.5 flex -space-x-1'>
              {people.slice(0, 5).map((person) => (
                <Face
                  key={person.name}
                  src={person.avatarUrl}
                  name={person.name}
                  size={16}
                  className='ring-2 ring-white dark:ring-[#0b0f19]'
                />
              ))}
            </span>
            {plural(people.length, 'contributor')}
          </span>
        )}
        <A to={linkTo(repo, 'commits', dir)} className={cn(btn, 'rounded-full!')}>
          <Icon name='history' className='mr-1.5' />
          <span className='mr-1 @max-lg:hidden'>History:</span>
          {versions.length >= 50 && !repo.record
            ? '50+ commits'
            : versions.length > 0 && plural(versions.length, 'commit')}
        </A>
        {(repo.writable || (repo.record && !repo.gated && repo.rev === MAIN)) && (
          <Drop
            label='Contribute'
            align='end'
            items={[
              {
                label: 'Create a new file',
                onSelect: () => navigate(linkTo(repo, 'new', dir))
              },
              {
                label: 'Upload files',
                onSelect: () => navigate(linkTo(repo, 'upload', dir))
              }
            ]}
            trigger={
              <button type='button' className={btn}>
                <Icon name='new' className='mr-1.5 text-green-600' />
                Contribute
                <Icon name='caret' className='ml-1 text-gray-400' />
              </button>
            }
          />
        )}
      </PathBar>
      {loading ? (
        <Waiting rows={8} />
      ) : failed ? (
        <Offline reload={reload} what='this folder' />
      ) : (
        <>
          <CommitHead repo={repo} version={latest} />
          <ul className={cn('mb-8 rounded-b-lg border', line)}>
            {dir && (
              <li className={cn('grid h-10 items-center border-t px-3 first:border-t-0', line)}>
                <A to={linkTo(repo, 'tree', up)} aria-label='Parent folder' className='text-gray-500'>
                  ..
                </A>
              </li>
            )}
            {entries.map((entry) => (
              <Row key={entry.path} repo={repo} entry={entry} />
            ))}
          </ul>
          {entries.length === 0 && <Empty>This repository is empty.</Empty>}
          {repo.writable && !dir && entries.length <= 2 && <HowToUpload repo={repo} />}
        </>
      )}
    </section>
  );
}

/** Jumps to a file anywhere in the repo. */
function GoTo({
  repo,
  value,
  onChange
}: {
  repo: RepoView;
  value: string;
  onChange: (value: string) => void;
}): React.JSX.Element {
  const active = value.trim().length > 0;
  const all = useHub<TreeEntry[]>(
    active && !repo.record
      ? `${apiOf(repo.type, repo.id)}/tree/${encodeURIComponent(repo.rev)}?recursive=true`
      : null
  );
  const paths = repo.record
    ? repo.record.files.map(({ path }) => path)
    : (all.data ?? []).filter(({ type }) => type === 'file').map(({ path }) => path);
  const found = active
    ? paths.filter((path) => path.toLowerCase().includes(value.trim().toLowerCase())).slice(0, 12)
    : [];
  const { navigate } = useNav();
  return (
    <div className='relative min-w-0 @max-3xl:flex-1'>
      <Icon name='search' className='absolute top-2.5 left-2.5 text-sm text-gray-400' />
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && found[0]) navigate(linkTo(repo, 'blob', found[0]));
          if (event.key === 'Escape') onChange('');
        }}
        aria-label='Go to file'
        placeholder='Go to file'
        className={cn(inputAlt, 'h-8! w-full pl-8 text-sm @3xl:w-48')}
      />
      {active && (
        <ul
          className={cn(
            'absolute top-9 right-0 left-0 z-10 max-h-72 overflow-y-auto rounded-lg border bg-white py-1 text-sm shadow-lg @3xl:left-auto @3xl:w-80 dark:bg-[#0b0f19]',
            line
          )}
        >
          {found.map((path) => (
            <li key={path}>
              <A
                to={linkTo(repo, 'blob', path)}
                className='block truncate px-3 py-1.5 hover:bg-gray-50 dark:hover:bg-gray-800'
              >
                {path}
              </A>
            </li>
          ))}
          {!found.length && (
            <li className='px-3 py-1.5 text-gray-400'>
              {all.loading ? 'Reading the file list' : 'No file with that name'}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

const Restricted = ({ repo }: { repo: RepoView }): React.JSX.Element => (
  <section className={cn(wrap, 'flex-1 py-10')}>
    <Gate repo={repo} />
    <Notice tone='yellow'>The file list of this repository is not public.</Notice>
  </section>
);

function HowToUpload({ repo }: { repo: RepoView }): React.JSX.Element {
  const noun = repo.type === 'model' ? '' : ` --repo-type ${repo.type}`;
  return (
    <div className={cn('rounded-lg border p-4 @3xl:p-6', line)}>
      <h2 className='text-lg font-semibold'>Get started with your {repo.type}</h2>
      <p className='mt-1 text-gray-500'>
        Upload files from the browser, or from a server or terminal with a token that may write.
      </p>
      <pre
        className={cn(
          'mt-4 overflow-x-auto rounded-lg bg-gray-50 p-4 text-sm leading-6 dark:bg-gray-900',
          mono
        )}
      >
        {`# Log in with a token from https://hf.co/settings/tokens\nhf auth login\n\n# Upload the current folder\nhf upload ${repo.id} .${noun}`}
      </pre>
      <A to={linkTo(repo, 'upload')} className={cn(btn, 'mt-4')}>
        Upload files
      </A>
    </div>
  );
}

/* ---------------------------------------------------------- one file ----------------------------------------------- */

export function BlobPage({ repo, path }: { repo: RepoView; path: string }): React.JSX.Element {
  const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
  const { entries, loading, failed, reload } = useEntries(repo, dir);
  const { versions } = useVersions(repo, repo.record ? path : undefined);
  const entry = entries.find((item) => item.path === path && !item.dir);
  const { navigate } = useNav();
  const [wrapped, setWrapped] = useState(true);
  const [removing, setRemoving] = useState(false);
  const [plain, setPlain] = useState(false);
  const text = !!entry && isText(path, entry.size) && !entry.nominal && !entry.lfs;
  const file = useTextOf(repo.type, repo.id, text && repo.access === 'granted' ? path : null, repo);
  const picture = /^image\//.test(mimeOf(path));
  const media = !text && /^(image|audio|video)\//.test(mimeOf(path)) && !entry?.nominal;
  if (loading) return <Waiting rows={8} className={cn(wrap, 'flex-1 pt-10')} />;
  if (failed) return <Offline reload={reload} what='this file' />;
  if (!entry) return <NotFound text={`404: this file does not exist on ${shownRevision(repo.rev)}`} />;
  const last = entry.commit && versions.find(({ sha }) => sha === entry.commit?.sha);
  const head =
    last ??
    (entry.commit && {
      ...entry.commit,
      authors: [{ name: repo.owner, avatarUrl: repo.avatarUrl, provenance: repo.provenance }],
      signed: false
    });
  const tool = 'flex cursor-pointer items-center hover:underline';
  const card = /(^|\/)README\.md$/i.test(path) && !plain;
  return (
    <section className={cn(wrap, 'flex-1 pt-6 pb-16')}>
      <PathBar repo={repo} path={path} />
      <CommitHead repo={repo} version={head} />
      <div
        className={cn(
          'flex flex-wrap items-center gap-x-5 gap-y-1 border border-b-0 px-3 py-2.5 text-sm leading-5 text-gray-800 dark:bg-[#101623] dark:text-gray-300',
          line
        )}
      >
        <Drop
          label='Download'
          items={[
            { label: 'Download file', onSelect: () => void saveFile(repo, path, entry.size) },
            {
              label: 'Copy download link',
              onSelect: () =>
                void copyText(resolveOf(repo.type, repo.id, path, repo.rev)).then(
                  (ok) => ok && toast('Link copied')
                )
            },
            {
              label: 'Copy hf CLI command',
              onSelect: () =>
                void copyText(
                  `hf download ${repo.id} ${path}${repo.type === 'model' ? '' : ` --repo-type ${repo.type}`}${repo.rev === MAIN ? '' : ` --revision ${repo.rev}`}`
                ).then((ok) => ok && toast('Command copied'))
            }
          ]}
          trigger={
            <button type='button' className={tool}>
              <Icon name='file-download' className='mr-1.5' />
              Download
              <Icon name='caret' className='ml-0.5 text-gray-400' />
            </button>
          }
        />
        {card && (
          <button type='button' className={tool} onClick={() => setPlain(true)}>
            <Icon name='file' className='mr-1.5' />
            Source
          </button>
        )}
        {plain && (
          <button type='button' className={tool} onClick={() => setPlain(false)}>
            <Icon name='file' className='mr-1.5' />
            Rendered
          </button>
        )}
        {text && repo.access === 'granted' && (
          <A to={linkTo(repo, 'raw', path)} className={tool}>
            <Icon name='raw' className='mr-1.5' />
            Raw
          </A>
        )}
        <A to={linkTo(repo, 'commits', path)} className={tool}>
          <Icon name='history' className='mr-1.5' />
          History
        </A>
        {(repo.writable || (text && !repo.gated && !repo.mine && repo.rev === MAIN)) && (
          <A
            to={linkTo(repo, 'edit', path)}
            className={cn(tool, !repo.mine && 'text-green-600 dark:text-green-500')}
          >
            <Icon name='edit' className='mr-1.5' />
            {repo.mine ? 'Edit' : 'Contribute'}
          </A>
        )}
        {repo.writable && (
          <button type='button' className={tool} onClick={() => setRemoving(true)}>
            <Icon name='delete' className='mr-1.5' />
            Delete
          </button>
        )}
        <span className='ml-auto flex items-center gap-4 text-gray-500'>
          {text && !card && (
            <button
              type='button'
              aria-label='Wrap lines'
              title='Wrap lines'
              aria-pressed={wrapped}
              onClick={() => setWrapped(!wrapped)}
              className={cn('cursor-pointer', wrapped && 'text-gray-800 dark:text-gray-200')}
            >
              <Icon name='wrap' />
            </button>
          )}
          {fileSize(entry.size)}
        </span>
      </div>
      <div className={cn('overflow-hidden rounded-b-lg border', line)}>
        {repo.access !== 'granted' ? (
          <div className='p-4 @3xl:p-8'>
            <Gate repo={repo} />
          </div>
        ) : text ? (
          file.loading ? (
            <Waiting rows={5} className='p-4' />
          ) : file.text === null ? (
            <Offline reload={file.reload} what='this file' />
          ) : (
            <>
              {file.overlay && (
                <Notice className='m-3'>
                  This version contains pull request{' '}
                  <A to={`${repo.path}/discussions/${file.overlay.num}`} className={link}>
                    #{file.overlay.num}
                  </A>
                  , merged in this world only.
                </Notice>
              )}
              {card ? (
                <div className='px-4 py-6 @3xl:px-8'>
                  <Readme repo={repo} text={file.text} />
                </div>
              ) : (
                <CodeEditor
                  value={file.text}
                  readOnly
                  language={languageOf(path)}
                  height='auto'
                  wrap={wrapped}
                  fontSize={14}
                  className={cn('py-2 font-plex-mono', prose.code)}
                  label={path}
                />
              )}
              {file.truncated && (
                <p className={cn('border-t px-3 py-2 text-sm text-gray-500', soft)}>
                  The file is longer than what the mirror reads. Download it to see the rest.
                </p>
              )}
            </>
          )
        ) : media ? (
          <div className='flex justify-center bg-gray-50 p-4 dark:bg-gray-900'>
            {picture ? (
              <Picture repo={repo} path={path} />
            ) : (
              <Media
                item={{
                  id: path,
                  kind: mimeOf(path).startsWith('audio') ? 'audio' : 'video',
                  url: repo.record
                    ? vfsUrl(repo.record.volume, `/${path}`)
                    : resolveOf(repo.type, repo.id, path, repo.rev),
                  alt: path,
                  name: entry.name,
                  provenance: repo.provenance
                }}
              />
            )}
          </div>
        ) : (
          <Pointer repo={repo} entry={entry} />
        )}
      </div>
      {removing && (
        <Remove
          repo={repo}
          path={path}
          onClose={() => setRemoving(false)}
          onDone={() => navigate(linkTo(repo, 'tree', dir))}
        />
      )}
    </section>
  );
}

/** The bare text, as a browser shows it. */
export function RawPage({ repo, path }: { repo: RepoView; path: string }): React.JSX.Element {
  const file = useTextOf(repo.type, repo.id, repo.access === 'granted' ? path : null, repo);
  if (file.loading) return <Waiting rows={5} className='p-4' />;
  return (
    <pre className='flex-1 p-2 font-mono text-[13px] whitespace-pre-wrap [overflow-wrap:anywhere]'>
      {file.text ??
        (repo.access === 'granted'
          ? 'Entry not found'
          : `Access to ${repo.type} ${repo.id} is restricted. You must have access to it and be authenticated to access it.`)}
    </pre>
  );
}

function Picture({ repo, path }: { repo: RepoView; path: string }): React.JSX.Element | null {
  const changed = changeAt(repo.key);
  const url = useMediaUrl(
    repo.record || changed?.files?.[path]
      ? vfsUrl((repo.record ?? changed!).volume, `/${path}`)
      : resolveOf(repo.type, repo.original ?? repo.id, path, repo.rev)
  );
  return url ? (
    <img
      src={url}
      alt={path}
      referrerPolicy='no-referrer'
      className='max-h-[600px] max-w-full object-contain'
    />
  ) : null;
}

/** Big and binary files are kept outside of git; the page shows the facts instead of the bytes. */
function Pointer({ repo, entry }: { repo: RepoView; entry: Entry }): React.JSX.Element {
  const params = Object.entries(repo.dtypes);
  return (
    <div className='px-4 py-8 text-center text-sm @3xl:py-12'>
      <p className='text-base'>
        This file is stored with{' '}
        <A to='/docs/hub/xet/index' className={link}>
          Xet
        </A>
        . It is too big to display, but you can still{' '}
        <button
          type='button'
          className={cn(link, 'cursor-pointer')}
          onClick={() => void saveFile(repo, entry.path, entry.size)}
        >
          download
        </button>{' '}
        it.
      </p>
      <dl
        className={cn(
          'mx-auto mt-6 grid max-w-lg grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 rounded-lg border p-4 text-left',
          line
        )}
      >
        <dt className='text-gray-500'>Size of remote file</dt>
        <dd className={mono}>{fileSize(entry.size)}</dd>
        {/\.safetensors$/.test(entry.name) && params.length > 0 && (
          <>
            <dt className='text-gray-500'>Tensor types of the model</dt>
            <dd className={mono}>
              {params.map(([type, n]) => `${type} (${n.toLocaleString('en-US')} params)`).join(', ')}
            </dd>
          </>
        )}
        {entry.nominal && (
          <>
            <dt className='text-gray-500'>Contents</dt>
            <dd>
              {repo.past
                ? 'Only the size of this old version is still known.'
                : 'The size is right, the weights themselves are not kept in this world.'}
            </dd>
          </>
        )}
      </dl>
    </div>
  );
}

function Remove({
  repo,
  path,
  onClose,
  onDone
}: {
  repo: RepoView;
  path: string;
  onClose: () => void;
  onDone: () => void;
}): React.JSX.Element {
  const name = path.split('/').at(-1) ?? path;
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal open onClose={onClose} title={`Delete ${name}`}>
      <label className='block text-sm'>
        Commit message
        <TextInput
          autoFocus
          className='mt-1'
          value={title}
          placeholder={`Delete ${name}`}
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>
      <p className='mt-2 text-sm text-gray-500'>The file stays readable in the history of the repository.</p>
      <div className='mt-4 flex justify-end gap-2'>
        <button type='button' className={btn} onClick={onClose}>
          Cancel
        </button>
        <button
          type='button'
          disabled={busy}
          className={btnDark}
          onClick={async () => {
            setBusy(true);
            const done = await commitTo(repo.key, {
              title: title.trim() || `Delete ${name}`,
              remove: [path],
              branch: repo.rev,
              author: asPerson(),
              at: clock.now()
            });
            setBusy(false);
            if (done.ok) onDone();
            else toast(done.error);
          }}
        >
          {`Commit changes to ${repo.rev}`}
        </button>
      </div>
    </Modal>
  );
}
