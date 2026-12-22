import { useEffect, useState } from 'react';
import cn from 'clsx';
import { vfs } from '@/kernel/vfs';
import { useAccount } from '@/world/accounts';
import { Dialog } from '@/ui/dialog';
import { filesFromDrop } from '@/ui/file-picker';
import { fullDate } from '@/ui/format';
import { Spinner } from '@/ui/spinner';
import { EXAMPLES } from '../../gallery';
import { listNotebooks, listRepos, parseGitHub } from '../../engine/github';
import { driveNotebooks, importNotebook } from '../../engine/library';
import { colab, DRIVE, driveKey, drivePath, routeOf } from '../../engine/store';
import { useNotebook, useView } from '../context';
import { ColabLogo, Icon } from '../icons';
import { FIELD, FOCUS, Note, Pill } from '../parts';
import { FilePickButton } from '../upload';
import type { IconName } from '../icons';
import type { VStat } from '@/kernel/vfs';

type Tab = 'examples' | 'recent' | 'drive' | 'github' | 'upload';
const TABS: { id: Tab; label: string; icon: IconName; private?: boolean }[] = [
  { id: 'examples', label: 'Examples', icon: 'right' },
  { id: 'recent', label: 'Recent', icon: 'right', private: true },
  { id: 'drive', label: 'Google Drive', icon: 'right', private: true },
  { id: 'github', label: 'GitHub', icon: 'right' },
  { id: 'upload', label: 'Upload', icon: 'right', private: true }
];

interface Row {
  key: string;
  title: string;
  detail?: string;
}

function Rows({
  rows,
  open,
  head = 'Title'
}: {
  rows: Row[];
  open: (route: string) => void;
  head?: string;
}): React.JSX.Element {
  return (
    <div>
      <p className='border-b border-(--c-soft) px-3 py-2 text-xs font-medium text-(--c-quiet)'>{head}</p>
      <ul>
        {rows.map(({ key, title, detail }) => (
          <li key={key} className='border-b border-(--c-soft)'>
            <button
              type='button'
              onClick={() => open(routeOf(key))}
              className={cn(
                'flex min-h-12 w-full items-center gap-3 rounded px-3 py-2 text-left hover:bg-(--c-hover)',
                FOCUS
              )}
            >
              <ColabLogo size={24} className='shrink-0' />
              <span className='min-w-0 flex-1'>
                <span className='block truncate text-sm'>{title}</span>
                {detail && <span className='block truncate text-xs text-(--c-quiet)'>{detail}</span>}
              </span>
              <Icon name='openNew' size={18} className='shrink-0 text-(--c-quiet)' />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

const search = (rows: Row[], query: string): Row[] =>
  rows.filter(({ title, detail }) =>
    `${title} ${detail ?? ''}`.toLowerCase().includes(query.trim().toLowerCase())
  );

const Search = ({
  value,
  onChange,
  placeholder
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) => (
  <input
    autoFocus
    aria-label={placeholder}
    placeholder={placeholder}
    value={value}
    onChange={(event) => onChange(event.target.value)}
    className={cn(FIELD, 'mb-3')}
  />
);

function DriveTab({ open }: { open: (route: string) => void }): React.JSX.Element {
  const [query, setQuery] = useState('');
  const [files, setFiles] = useState<VStat[] | null>(null);
  useEffect(() => {
    const load = (): void => void driveNotebooks().then(setFiles);
    load();
    return vfs.watch(DRIVE, load);
  }, []);
  if (!files) return <Spinner className='m-6' />;
  if (!files.length)
    return (
      <Note className='p-3'>There are no notebooks in your Drive yet. Create one with “New notebook”.</Note>
    );
  const rows = search(
    files.map((file) => ({
      key: driveKey(file.path),
      title: file.name,
      detail: `${file.path.slice(0, -file.name.length - 1) || 'My Drive'} · ${fullDate(file.mtime)}`
    })),
    query
  );
  return (
    <>
      <Search value={query} onChange={setQuery} placeholder='Search notebooks in Drive' />
      {rows.length ? <Rows rows={rows} open={open} /> : <Note className='p-3'>No results</Note>}
    </>
  );
}

function GitHubTab({ open }: { open: (route: string) => void }): React.JSX.Element {
  const [query, setQuery] = useState('');
  const [state, setState] = useState<
    | { at: 'idle' }
    | { at: 'busy' }
    | { at: 'error'; message: string }
    | { at: 'repos'; owner: string; repos: string[] }
    | { at: 'files'; repo: string; ref: string; paths: string[] }
  >({ at: 'idle' });
  const find = async (text: string): Promise<void> => {
    const place = parseGitHub(text);
    if (!place)
      return setState({ at: 'error', message: 'Enter a GitHub address, “owner/repository” or a user name.' });
    if (place.repo && place.path?.endsWith('.ipynb'))
      return open(routeOf(`github:${place.owner}/${place.repo}/${place.ref ?? 'HEAD'}/${place.path}`));
    setState({ at: 'busy' });
    try {
      if (place.repo)
        setState({
          at: 'files',
          repo: `${place.owner}/${place.repo}`,
          ...(await listNotebooks(place.owner, place.repo, place.ref))
        });
      else setState({ at: 'repos', owner: place.owner, repos: await listRepos(place.owner) });
    } catch (error) {
      setState({
        at: 'error',
        message: error instanceof Error ? error.message : 'GitHub could not be read.'
      });
    }
  };
  return (
    <>
      <form
        className='mb-3 flex gap-2'
        onSubmit={(event) => {
          event.preventDefault();
          void find(query);
        }}
      >
        <input
          autoFocus
          aria-label='Enter a GitHub URL or search by organization or user'
          placeholder='Enter a GitHub URL or search by organization or user'
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className={FIELD}
        />
        <Pill tone='tonal' type='submit' className='px-4' aria-label='Search GitHub'>
          <Icon name='search' size={20} />
        </Pill>
      </form>
      {state.at === 'busy' && <Spinner className='m-4' />}
      {state.at === 'error' && (
        <p role='alert' className='p-3 text-sm text-(--c-error)'>
          {state.message}
        </p>
      )}
      {state.at === 'repos' && (
        <ul>
          {!state.repos.length && <Note className='p-3'>No repositories.</Note>}
          {state.repos.map((name) => (
            <li key={name} className='border-b border-(--c-soft)'>
              <button
                type='button'
                className={cn(
                  'flex h-11 w-full items-center gap-2 rounded px-3 text-left text-sm hover:bg-(--c-hover)',
                  FOCUS
                )}
                onClick={() => {
                  setQuery(`${state.owner}/${name}`);
                  void find(`${state.owner}/${name}`);
                }}
              >
                <span className='min-w-0 flex-1 truncate'>
                  {state.owner}/{name}
                </span>
                <Icon name='right' size={18} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {state.at === 'files' &&
        (state.paths.length ? (
          <Rows
            head={`Path in ${state.repo}`}
            open={open}
            rows={state.paths
              .slice(0, 300)
              .map((path) => ({ key: `github:${state.repo}/${state.ref}/${path}`, title: path }))}
          />
        ) : (
          <Note className='p-3'>No notebooks in this repository.</Note>
        ))}
      {state.at === 'idle' && (
        <Note className='p-3'>Public repositories, and the ones you made in this world.</Note>
      )}
    </>
  );
}

function UploadTab({ open }: { open: (route: string) => void }): React.JSX.Element {
  const [error, setError] = useState('');
  const [over, setOver] = useState(false);
  const receive = async (name: string, text: string): Promise<void> => {
    try {
      open(routeOf(driveKey(await importNotebook(text, name))));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'The file could not be read.');
    }
  };
  return (
    <div
      className={cn(
        'grid h-72 place-content-center justify-items-center gap-4 rounded-xl border-2 border-dashed text-center',
        over ? 'border-(--c-link) bg-(--c-rail)/40' : 'border-(--c-line)'
      )}
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        void filesFromDrop(event.dataTransfer).then(
          async ([first]) => first && receive(first.file.name, await first.file.text())
        );
      }}
    >
      <Icon name='upload' size={40} className='text-(--c-quiet)' />
      <FilePickButton
        accept='.ipynb'
        onFiles={([file]) =>
          void vfs.readText(file.volume, file.path).then((text) => receive(file.name, text))
        }
        className={cn(
          'h-10 rounded-full bg-(--c-primary) px-6 text-sm font-medium text-(--c-on-primary)',
          FOCUS
        )}
      >
        Browse
      </FilePickButton>
      <Note>or drop a notebook here</Note>
      {error && (
        <p role='alert' className='text-sm text-(--c-error)'>
          {error}
        </p>
      )}
    </div>
  );
}

export function OpenDialog(): React.JSX.Element {
  const { view, navigate } = useNotebook();
  const wanted = useView((s) => s.dialogTab) as Tab;
  const account = useAccount('google');
  const recents = colab.use((s) => s.recents);
  const [query, setQuery] = useState('');
  const tabs = TABS.filter((tab) => account || !tab.private);
  const tab = tabs.some(({ id }) => id === wanted) ? wanted : 'examples';
  const close = (): void => view.set({ dialog: null });
  const open = (route: string): void => {
    close();
    navigate(route);
  };
  const recentRows = recents.map(({ key, title, at }) => ({
    key,
    title,
    detail: `${drivePath(key) ? 'Drive' : key.startsWith('hf:') ? 'Hugging Face' : 'GitHub'} · opened ${fullDate(at)}`
  }));
  const exampleRows = EXAMPLES.map(({ id, title, summary }) => ({
    key: `gallery:${id}`,
    title: title.replace(/\.ipynb$/, ''),
    detail: summary
  }));
  return (
    <Dialog
      open
      label='Open notebook'
      onClose={close}
      fullScreenOnNarrow
      className='flex h-[650px] max-h-[92cqh] w-[900px] max-w-full flex-col rounded-[28px] bg-(--c-card) text-(--c-text) shadow-2xl @max-[640px]:h-full @max-[640px]:max-h-full @max-[640px]:rounded-none'
    >
      <h2 className='px-6 pt-6 pb-4 text-2xl leading-8'>Open notebook</h2>
      <div className='flex min-h-0 flex-1 flex-col gap-2 px-4 @2xl:flex-row @2xl:gap-6 @2xl:px-6'>
        <div
          role='tablist'
          aria-label='Where from'
          className='flex shrink-0 [scrollbar-width:none] gap-1 overflow-x-auto @2xl:w-48 @2xl:flex-col'
        >
          {tabs.map(({ id, label, icon }) => (
            <button
              key={id}
              type='button'
              role='tab'
              aria-selected={tab === id}
              onClick={() => view.set({ dialogTab: id })}
              className={cn(
                'flex h-10 shrink-0 items-center rounded-full px-4 text-left text-sm font-medium @2xl:h-12',
                tab === id ? 'bg-(--c-rail) text-(--c-on-rail)' : 'hover:bg-(--c-hover)',
                FOCUS
              )}
            >
              <span className='flex-1'>{label}</span>
              <Icon name={icon} size={20} className='@max-2xl:hidden' />
            </button>
          ))}
        </div>
        <div role='tabpanel' className='min-h-0 min-w-0 flex-1 overflow-y-auto'>
          {tab === 'examples' && (
            <>
              <Search value={query} onChange={setQuery} placeholder='Search examples' />
              <Rows rows={search(exampleRows, query)} open={open} />
            </>
          )}
          {tab === 'recent' && (
            <>
              <Search value={query} onChange={setQuery} placeholder='Search recent notebooks' />
              {recentRows.length ? (
                <Rows rows={search(recentRows, query)} open={open} />
              ) : (
                <Note className='p-3'>Notebooks you open show up here.</Note>
              )}
            </>
          )}
          {tab === 'drive' && <DriveTab open={open} />}
          {tab === 'github' && <GitHubTab open={open} />}
          {tab === 'upload' && <UploadTab open={open} />}
        </div>
      </div>
      <div className='flex shrink-0 justify-between gap-2 px-6 py-4'>
        {account ? (
          <Pill tone='text' onClick={() => open('/new')}>
            <Icon name='add' size={20} /> New notebook
          </Pill>
        ) : (
          <span />
        )}
        <Pill tone='text' onClick={close}>
          Cancel
        </Pill>
      </div>
    </Dialog>
  );
}
