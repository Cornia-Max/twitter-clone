import { useEffect, useState } from 'react';
import cn from 'clsx';
import {
  ArchiveRestore,
  ArrowLeft,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Copy,
  CornerLeftUp,
  Download,
  Eye,
  FileArchive,
  FileCode2,
  FileImage,
  FilePlus,
  FileText,
  Folder,
  FolderInput,
  FolderPlus,
  Home,
  KeyRound,
  Package,
  PackageOpen,
  Pencil,
  RefreshCw,
  Settings,
  SquarePen,
  Trash2,
  Upload,
  X
} from 'lucide-react';
import { basename, dirname, normalizePath, useDir, vfs } from '@/kernel/vfs';
import { toast } from '@/os/api';
import { CodeEditor, languageOf } from '@/ui/code-editor';
import { pickFiles } from '@/ui/file-picker';
import { useMediaUrl, vfsUrl } from '@/ui/media-url';
import { Spinner } from '@/ui/spinner';
import {
  compress,
  copyTo,
  emptyTrash,
  extract,
  freeName,
  isArchive,
  modeOf,
  moveTo,
  needRoom,
  remove,
  restore,
  setMode,
  TRASH
} from '../../../../engine/hosted/files';
import { isText, mimeOf } from '../../../../engine/files';
import { Alert, Button, bytes, Field, Input, Modal, NAVY, ring, stamp } from './kit';
import type { LucideIcon } from 'lucide-react';
import type { VStat } from '@/kernel/vfs';
import type { HostingAccount } from '../../../../engine/hosted/state';
import type { PageProps } from './kit';

const editable = (name: string): boolean =>
  isText(mimeOf(name)) ||
  /^\.|\.(php|phtml|sh|py|rb|ts|tsx|jsx|vue|env|ini|conf|yml|yaml|toml|sql|log|htaccess)$|^[^.]+$/i.test(
    name
  );

const iconOf = ({ type, name }: VStat): LucideIcon =>
  type === 'dir'
    ? Folder
    : isArchive(name)
      ? FileArchive
      : mimeOf(name).startsWith('image/')
        ? FileImage
        : /\.(html?|css|m?js|php|json|tsx?|jsx|htaccess|py)$/i.test(name)
          ? FileCode2
          : FileText;

const kindOf = ({ type, path }: VStat): string =>
  type === 'dir'
    ? path === '/public_html'
      ? 'publichtml'
      : 'httpd/unix-directory'
    : mimeOf(path).split(';')[0];

/* ---------------------------------------------------------- tree -------------------------------------------------- */

function Branch({
  account,
  path,
  label,
  current,
  hidden,
  depth,
  onOpen
}: {
  account: HostingAccount;
  path: string;
  label: string;
  current: string;
  hidden: boolean;
  depth: number;
  onOpen: (path: string) => void;
}): React.JSX.Element {
  const [open, setOpen] = useState(depth === 0);
  const folders = (useDir(account.volume, path) ?? []).filter(
    (e) => e.type === 'dir' && (hidden || !e.name.startsWith('.'))
  );
  return (
    <li>
      <span
        className={cn('flex h-8 items-center', current === path && 'bg-[#dce7fa]')}
        style={{ paddingLeft: depth * 14 }}
      >
        <button
          type='button'
          aria-label={open ? `Close ${label}` : `Open ${label}`}
          className={cn(ring, 'p-1', !folders.length && 'invisible')}
          onClick={() => setOpen(!open)}
        >
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </button>
        <button
          type='button'
          className={cn(ring, 'flex min-w-0 items-center gap-1.5 pr-2')}
          onClick={() => onOpen(path)}
        >
          <Folder size={16} fill='#f5c04d' className='shrink-0 text-[#c98f18]' />
          <span className='truncate'>{label}</span>
        </button>
      </span>
      {open && folders.length > 0 && (
        <ul>
          {folders.map((f) => (
            <Branch
              key={f.path}
              {...{ account, current, hidden, onOpen }}
              path={f.path}
              label={f.name}
              depth={depth + 1}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

/* --------------------------------------------------------- windows ------------------------------------------------- */

function Permissions({
  account,
  entry,
  onClose
}: {
  account: HostingAccount;
  entry: VStat;
  onClose: () => void;
}): React.JSX.Element {
  const [mode, setNew] = useState(modeOf(account, entry.path, entry.type === 'dir'));
  const rows = [
    ['Read', 4],
    ['Write', 2],
    ['Execute', 1]
  ] as const;
  const groups = [
    ['User', 6],
    ['Group', 3],
    ['World', 0]
  ] as const;
  return (
    <Modal
      title='Change Permissions'
      onClose={onClose}
      action='Change Permissions'
      onAction={() => {
        setMode(account, entry.path, mode);
        onClose();
      }}
    >
      <p className='mb-4 break-all text-[#667085]'>
        /home/{account.username}
        {entry.path}
      </p>
      <table className='w-full text-center'>
        <thead>
          <tr>
            <th className='text-left font-semibold'>Mode</th>
            {groups.map(([name]) => (
              <th key={name} className='font-semibold'>
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([name, bit]) => (
            <tr key={name}>
              <td className='py-2 text-left'>{name}</td>
              {groups.map(([group, shift]) => (
                <td key={group}>
                  <input
                    type='checkbox'
                    aria-label={`${group} ${name}`}
                    className='size-5 accent-[#2c56a3]'
                    checked={!!(mode & (bit << shift))}
                    onChange={() => setNew(mode ^ (bit << shift))}
                  />
                </td>
              ))}
            </tr>
          ))}
          <tr>
            <td className='py-2 text-left'>Permission</td>
            {groups.map(([group, shift]) => (
              <td key={group} className='font-mono text-base'>
                {(mode >> shift) & 7}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </Modal>
  );
}

function Editor({
  account,
  path,
  onClose
}: {
  account: HostingAccount;
  path: string;
  onClose: () => void;
}): React.JSX.Element {
  const [text, setText] = useState<string | null>(null);
  const [saved, setSaved] = useState('');
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    let alive = true;
    void vfs.readText(account.volume, path).then((value) => {
      if (!alive) return;
      setText(value);
      setSaved(value);
    });
    return () => void (alive = false);
  }, [account.volume, path]);
  const save = async (value = text ?? ''): Promise<void> => {
    try {
      await needRoom(account, Math.max(0, value.length - saved.length), 0);
      await vfs.write(account.volume, path, value);
      setSaved(value);
      toast('Success! Changes saved.');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'The file could not be saved.');
    }
  };
  return (
    <div className='flex h-full flex-col bg-white'>
      <header
        className='flex shrink-0 flex-wrap items-center gap-2 px-3 py-2 text-white'
        style={{ background: NAVY }}
      >
        <span className='min-w-0 flex-1 basis-40 truncate text-sm'>
          /home/{account.username}
          {path}
        </span>
        <Button className='min-h-9' disabled={text === null || text === saved} onClick={() => void save()}>
          Save Changes
        </Button>
        <Button
          look='quiet'
          className='min-h-9'
          onClick={() => (text !== null && text !== saved ? setLeaving(true) : onClose())}
        >
          Close
        </Button>
      </header>
      <div className='min-h-0 flex-1'>
        {text === null ? (
          <div className='grid h-full place-items-center'>
            <Spinner size={24} />
          </div>
        ) : (
          <CodeEditor
            value={text}
            onChange={setText}
            language={languageOf(path)}
            theme='light'
            onSave={(value) => void save(value)}
            label={basename(path)}
          />
        )}
      </div>
      {leaving && (
        <Modal
          title='Unsaved changes'
          onClose={() => setLeaving(false)}
          action='Leave without saving'
          danger
          onAction={onClose}
        >
          The changes to {basename(path)} are not saved.
        </Modal>
      )}
    </div>
  );
}

const Picture = ({ account, path }: { account: HostingAccount; path: string }): React.JSX.Element => {
  const url = useMediaUrl(vfsUrl(account.volume, path));
  return url ? (
    <img src={url} alt={basename(path)} className='mx-auto max-h-[60vh] max-w-full' />
  ) : (
    <Spinner size={22} />
  );
};

function UploadPage({
  account,
  dir,
  onClose
}: {
  account: HostingAccount;
  dir: string;
  onClose: () => void;
}): React.JSX.Element {
  const [overwrite, setOverwrite] = useState(false);
  const [done, setDone] = useState<{ name: string; size: number; error?: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const pick = async (): Promise<void> => {
    const files = await pickFiles({ multiple: true, title: 'Select File' });
    if (!files.length) return;
    setBusy(true);
    for (const file of files) {
      const target = normalizePath(`${dir}/${file.name}`);
      let error: string | undefined;
      try {
        if (!overwrite && (await vfs.exists(account.volume, target)))
          throw new Error(
            'A file with this name exists already. Tick "Overwrite existing files" to replace it.'
          );
        await needRoom(account, file.sizeBytes);
        await vfs.copy(file.volume, file.path, account.volume, target);
      } catch (problem) {
        error = problem instanceof Error ? problem.message : 'Upload failed.';
      }
      setDone((list) => [{ name: file.name, size: file.sizeBytes, error }, ...list]);
    }
    setBusy(false);
  };
  return (
    <div className='h-full overflow-y-auto bg-white px-4 py-6 text-[#293a4a]'>
      <div className='mx-auto max-w-2xl'>
        <h1 className='text-[26px] font-light'>File Upload</h1>
        <p className='mt-2 text-sm leading-6 break-all text-[#4a5568]'>
          Select the file you want to upload to “/home/{account.username}
          {dir === '/' ? '' : dir}”.
        </p>
        <label className='mt-4 flex min-h-11 items-center gap-2.5 text-sm'>
          <input
            type='checkbox'
            className='size-4.5 accent-[#2c56a3]'
            checked={overwrite}
            onChange={(e) => setOverwrite(e.target.checked)}
          />
          Overwrite existing files
        </label>
        <div className='mt-3 rounded-[4px] border-2 border-dashed border-[#b7bdcc] px-4 py-10 text-center'>
          <p className='mb-4 text-sm text-[#667085]'>Files from this phone and from your own device</p>
          <Button busy={busy} onClick={() => void pick()}>
            <Upload size={16} /> Select File
          </Button>
        </div>
        <ul className='mt-5 grid gap-3'>
          {done.map((file, i) => (
            <li key={`${file.name}-${i}`} className='rounded-[4px] border border-[#e3e7ef] p-3 text-sm'>
              <span className='flex justify-between gap-3'>
                <b className='min-w-0 truncate'>{file.name}</b>
                <span className={file.error ? 'text-[#c4342c]' : 'text-[#138a50]'}>
                  {file.error ? 'Failed' : `${bytes(file.size)} complete`}
                </span>
              </span>
              <span className='mt-2 block h-2 rounded-full bg-[#e3e7ef]'>
                <span
                  className={cn(
                    'block h-full rounded-full',
                    file.error ? 'w-1/12 bg-[#c4342c]' : 'w-full bg-[#138a50]'
                  )}
                />
              </span>
              {file.error && <span className='mt-2 block text-[#c4342c]'>{file.error}</span>}
            </li>
          ))}
        </ul>
        <button
          type='button'
          className={cn(
            ring,
            'mt-6 flex items-center gap-2 text-sm break-all text-[#2c56a3] hover:underline'
          )}
          onClick={onClose}
        >
          <ArrowLeft size={16} /> Go Back to “/home/{account.username}
          {dir === '/' ? '' : dir}”
        </button>
      </div>
    </div>
  );
}

/* -------------------------------------------------------- the window ------------------------------------------------ */

type Ask =
  | { kind: 'file' | 'folder' | 'rename' | 'copy' | 'move' | 'extract' | 'compress'; text: string }
  | { kind: 'delete'; forGood: boolean }
  | { kind: 'permissions'; entry: VStat }
  | { kind: 'view'; entry: VStat }
  | { kind: 'results'; files: string[] }
  | { kind: 'settings' }
  | { kind: 'empty' };

const ASKS = {
  file: { title: 'New File', label: 'New File Name', action: 'Create New File' },
  folder: { title: 'New Folder', label: 'New Folder Name', action: 'Create New Folder' },
  rename: { title: 'Rename', label: 'Enter the new name', action: 'Rename File' },
  copy: {
    title: 'Copy',
    label: 'Enter the file path that you want to copy this file to',
    action: 'Copy Files'
  },
  move: {
    title: 'Move',
    label: 'Enter the file path that you want to move this file to',
    action: 'Move Files'
  },
  extract: {
    title: 'Extract',
    label:
      'Enter the path you wish to extract to (if you enter a directory that does not exist it will be created) and click Extract Files',
    action: 'Extract Files'
  },
  compress: { title: 'Compress', label: 'Enter the name of the compressed archive', action: 'Compress Files' }
};

export default function FileManager({ account, query, open }: PageProps): React.JSX.Element {
  const { volume } = account;
  const dir = normalizePath(query.get('dir') ?? '/public_html');
  const [hidden, setHidden] = useState(true);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [ask, setAsk] = useState<Ask | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [tree, setTree] = useState(false);
  const entries = useDir(volume, dir);
  const rows = (entries ?? []).filter((e) => hidden || !e.name.startsWith('.'));
  const picked = rows.filter(({ path }) => chosen.has(path));
  const one = picked.length === 1 ? picked[0] : undefined;
  const inTrash = dir === TRASH;

  const goTo = (path: string): void => {
    setChosen(new Set());
    setTree(false);
    open(`filemanager/index.html?dir=${encodeURIComponent(path)}`);
  };
  const start = (next: Ask): void => {
    setError(null);
    setAsk(next);
  };
  const work = async (job: () => Promise<Ask | void>): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const next = await job();
      setAsk(next ?? null);
      if (!next) setChosen(new Set());
    } catch (problem) {
      setError(problem instanceof Error ? problem.message.replace(/^E\w+: /, '') : 'That did not work.');
    } finally {
      setBusy(false);
    }
  };
  const submit = (): void => {
    if (!ask) return;
    if ('text' in ask) {
      const text = ask.text.trim();
      if (!text) return setError('Enter a name.');
      const { kind } = ask;
      void work(async () => {
        const named = normalizePath(`${dir}/${text}`);
        if ((kind === 'file' || kind === 'folder' || kind === 'rename') && text.includes('/'))
          throw new Error('A name cannot contain a slash.');
        if (kind === 'file' || kind === 'folder') {
          if (await vfs.exists(volume, named)) throw new Error(`${text} exists already.`);
          await needRoom(account, 0);
          return kind === 'file' ? vfs.write(volume, named, '') : vfs.mkdir(volume, named);
        }
        if (kind === 'rename') return moveTo(account, picked[0].path, named);
        if (kind === 'compress')
          return compress(
            account,
            picked.map(({ path }) => path),
            await freeName(volume, normalizePath(text.endsWith('.zip') ? text : `${text}.zip`))
          );
        if (kind === 'extract') {
          const files = await extract(account, picked[0].path, normalizePath(text));
          return { kind: 'results', files };
        }
        const target = normalizePath(text);
        const folder = (await vfs.stat(volume, target))?.type === 'dir';
        for (const { path, name } of picked)
          await (kind === 'copy' ? copyTo : moveTo)(
            account,
            path,
            folder || picked.length > 1 ? `${target}/${name}` : target
          );
      });
    } else if (ask.kind === 'delete')
      void work(async () => {
        for (const { path } of picked) await remove(account, path, ask.forGood);
      });
    else if (ask.kind === 'empty') void work(() => emptyTrash(account));
  };
  const download = async (entry: VStat): Promise<void> => {
    await vfs.copy(volume, entry.path, 'phone', await freeName('phone', `/Download/${entry.name}`));
    toast(`${entry.name} downloaded`);
  };
  const enter = (entry: VStat): void => {
    if (entry.type === 'dir') return goTo(entry.path);
    if (isArchive(entry.name)) {
      setChosen(new Set([entry.path]));
      return start({ kind: 'extract', text: dir });
    }
    if (mimeOf(entry.name).startsWith('image/') && !/svg/.test(mimeOf(entry.name)))
      return start({ kind: 'view', entry });
    if (editable(entry.name)) setEditing(entry.path);
    else void download(entry);
  };

  if (editing) return <Editor account={account} path={editing} onClose={() => setEditing(null)} />;
  if (uploading) return <UploadPage account={account} dir={dir} onClose={() => setUploading(false)} />;

  const tools: { label: string; icon: LucideIcon; off?: boolean; run: () => void }[] = inTrash
    ? [
        {
          label: 'Restore',
          icon: ArchiveRestore,
          off: !picked.length,
          run: () =>
            void work(async () => {
              for (const { path } of picked) await restore(account, path);
            })
        },
        {
          label: 'Delete',
          icon: X,
          off: !picked.length,
          run: () => start({ kind: 'delete', forGood: true })
        },
        { label: 'Empty Trash', icon: Trash2, off: !rows.length, run: () => start({ kind: 'empty' }) }
      ]
    : [
        { label: 'File', icon: FilePlus, run: () => start({ kind: 'file', text: '' }) },
        { label: 'Folder', icon: FolderPlus, run: () => start({ kind: 'folder', text: '' }) },
        { label: 'Upload', icon: Upload, run: () => setUploading(true) },
        {
          label: 'Extract',
          icon: PackageOpen,
          off: !one || !isArchive(one.name),
          run: () => start({ kind: 'extract', text: dir })
        },
        {
          label: 'Edit',
          icon: Pencil,
          off: !one || one.type === 'dir' || !editable(one.name),
          run: () => one && setEditing(one.path)
        },
        { label: 'Copy', icon: Copy, off: !picked.length, run: () => start({ kind: 'copy', text: dir }) },
        {
          label: 'Move',
          icon: FolderInput,
          off: !picked.length,
          run: () => start({ kind: 'move', text: dir })
        },
        {
          label: 'Rename',
          icon: SquarePen,
          off: !one,
          run: () => one && start({ kind: 'rename', text: one.name })
        },
        {
          label: 'Permissions',
          icon: KeyRound,
          off: !one,
          run: () => one && start({ kind: 'permissions', entry: one })
        },
        {
          label: 'Download',
          icon: Download,
          off: !one || one.type === 'dir',
          run: () => one && void download(one)
        },
        { label: 'View', icon: Eye, off: !one || one.type === 'dir', run: () => one && enter(one) },
        {
          label: 'Compress',
          icon: Package,
          off: !picked.length,
          run: () =>
            start({
              kind: 'compress',
              text: `${dir === '/' ? '' : dir}/${one ? one.name.replace(/\.\w+$/, '') : 'archive'}.zip`
            })
        },
        {
          label: 'Delete',
          icon: X,
          off: !picked.length,
          run: () => start({ kind: 'delete', forGood: false })
        }
      ];
  const small = cn(
    ring,
    'flex h-9 shrink-0 items-center gap-1.5 rounded px-2 text-[13px] text-[#2c56a3] hover:bg-[#e7eefb] disabled:text-[#98a1b3]'
  );
  const all = rows.length > 0 && picked.length === rows.length;

  return (
    <div className='flex h-full flex-col bg-white text-[14px] text-[#293a4a]'>
      <header className='flex h-12 shrink-0 items-center gap-3 px-3 text-white' style={{ background: NAVY }}>
        <button
          type='button'
          aria-label='Back to cPanel'
          className={cn(ring, 'rounded p-1.5')}
          onClick={() => open('index.html')}
        >
          <ArrowLeft size={20} />
        </button>
        <h1 className='flex-1 text-[17px]'>File Manager</h1>
        <button
          type='button'
          className={cn(ring, 'flex items-center gap-1.5 rounded p-1.5 text-sm')}
          onClick={() => start({ kind: 'settings' })}
        >
          <Settings size={17} /> Settings
        </button>
      </header>
      <div
        role='toolbar'
        aria-label='File actions'
        className='flex shrink-0 overflow-x-auto border-b border-[#d5dae5] bg-[#f3f5fa] px-1'
      >
        {tools.map(({ label, icon: Icon, off, run }) => (
          <button
            key={label}
            type='button'
            disabled={off}
            onClick={run}
            className={cn(
              ring,
              'flex h-13 shrink-0 flex-col items-center justify-center gap-1 rounded px-3 text-[12px] hover:bg-[#e3e9f5] disabled:text-[#a5adbd]'
            )}
          >
            <Icon size={18} strokeWidth={1.7} /> {label}
          </button>
        ))}
      </div>
      <div className='flex shrink-0 items-center gap-1 overflow-x-auto border-b border-[#d5dae5] px-2'>
        <button
          type='button'
          className={cn(small, '@3xl:hidden')}
          aria-expanded={tree}
          onClick={() => setTree(!tree)}
        >
          <Folder size={15} /> Folders
        </button>
        <button type='button' className={small} onClick={() => goTo('/')}>
          <Home size={15} /> Home
        </button>
        <button type='button' className={small} disabled={dir === '/'} onClick={() => goTo(dirname(dir))}>
          <CornerLeftUp size={15} /> Up One Level
        </button>
        <button type='button' className={small} onClick={() => goTo(dir)}>
          <RefreshCw size={14} /> Reload
        </button>
        <button
          type='button'
          className={small}
          disabled={!rows.length}
          onClick={() => setChosen(all ? new Set() : new Set(rows.map(({ path }) => path)))}
        >
          <CheckSquare size={15} /> {all ? 'Unselect All' : 'Select All'}
        </button>
        <button type='button' className={small} onClick={() => goTo(inTrash ? '/public_html' : TRASH)}>
          <Trash2 size={15} /> {inTrash ? 'Leave Trash' : 'View Trash'}
        </button>
      </div>
      <p className='shrink-0 truncate border-b border-[#e3e7ef] bg-[#fafbfd] px-3 py-1.5 font-mono text-[12px] text-[#667085]'>
        /home/{account.username}
        {dir === '/' ? '' : dir}
      </p>
      <div className='relative flex min-h-0 flex-1'>
        <nav
          aria-label='Folders'
          className={cn(
            'w-60 shrink-0 overflow-auto border-r border-[#d5dae5] bg-white py-2 text-[13px]',
            tree ? 'absolute inset-y-0 left-0 z-10 shadow-xl' : 'hidden @3xl:block'
          )}
        >
          <ul>
            <Branch
              account={account}
              path='/'
              label={`(/home/${account.username})`}
              current={dir}
              hidden={hidden}
              depth={0}
              onOpen={goTo}
            />
          </ul>
        </nav>
        <div className='min-w-0 flex-1 overflow-auto'>
          <table className='w-full border-collapse text-left text-[13.5px]'>
            <thead className='sticky top-0 bg-[#f3f5fa] text-[12.5px]'>
              <tr className='h-9'>
                <th className='w-9' />
                <th className='font-semibold'>Name</th>
                <th className='w-20 font-semibold'>Size</th>
                <th className='hidden w-44 font-semibold @2xl:table-cell'>Last Modified</th>
                <th className='hidden w-44 font-semibold @4xl:table-cell'>Type</th>
                <th className='w-15 font-semibold'>
                  <span className='@xl:hidden'>Perm.</span>
                  <span className='hidden @xl:inline'>Permissions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((entry) => {
                const Icon = iconOf(entry);
                const on = chosen.has(entry.path);
                return (
                  <tr
                    key={entry.path}
                    className={cn(
                      'h-11 border-b border-[#edf0f5]',
                      on ? 'bg-[#dce7fa]' : 'hover:bg-[#f3f6fc]'
                    )}
                  >
                    <td className='pl-3'>
                      <input
                        type='checkbox'
                        aria-label={`Select ${entry.name}`}
                        checked={on}
                        className='size-4.5 accent-[#2c56a3]'
                        onChange={() => {
                          const next = new Set(chosen);
                          if (on) next.delete(entry.path);
                          else next.add(entry.path);
                          setChosen(next);
                        }}
                      />
                    </td>
                    <td className='max-w-0'>
                      <button
                        type='button'
                        onClick={() => enter(entry)}
                        className={cn(ring, 'flex h-11 w-full items-center gap-2 text-left')}
                      >
                        <Icon
                          size={18}
                          strokeWidth={1.5}
                          fill={entry.type === 'dir' ? '#f5c04d' : 'none'}
                          className={cn(
                            'shrink-0',
                            entry.type === 'dir' ? 'text-[#c98f18]' : 'text-[#2c56a3]'
                          )}
                        />
                        <span className='truncate'>{entry.name}</span>
                      </button>
                    </td>
                    <td className='text-[12.5px] whitespace-nowrap'>
                      {entry.type === 'dir' ? '4 KB' : bytes(entry.size)}
                    </td>
                    <td className='hidden text-[12.5px] @2xl:table-cell'>{stamp(entry.mtime)}</td>
                    <td className='hidden truncate text-[12.5px] @4xl:table-cell'>{kindOf(entry)}</td>
                    <td>
                      <button
                        type='button'
                        aria-label={`Permissions of ${entry.name}`}
                        className={cn(ring, 'h-9 font-mono text-[12.5px] text-[#2c56a3]')}
                        onClick={() => start({ kind: 'permissions', entry })}
                      >
                        {`0${modeOf(account, entry.path, entry.type === 'dir').toString(8)}`}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {entries === undefined ? (
            <div className='grid h-28 place-items-center'>
              <Spinner size={22} />
            </div>
          ) : (
            !rows.length && (
              <p className='px-4 py-10 text-center text-[#667085]'>
                {inTrash
                  ? 'The trash is empty.'
                  : entries === null
                    ? 'This folder does not exist.'
                    : 'This folder is empty.'}
              </p>
            )
          )}
        </div>
      </div>

      {ask && 'text' in ask && (
        <Modal
          title={ASKS[ask.kind].title}
          onClose={() => setAsk(null)}
          action={ASKS[ask.kind].action}
          busy={busy}
          onAction={submit}
        >
          {(ask.kind === 'copy' || ask.kind === 'move' || ask.kind === 'compress') && (
            <ul className='mb-4 max-h-28 overflow-y-auto text-[#667085]'>
              {picked.map(({ path }) => (
                <li key={path} className='break-all'>
                  {path}
                </li>
              ))}
            </ul>
          )}
          <Field
            label={`${ASKS[ask.kind].label}:`}
            error={error}
            hint={
              ask.kind === 'file' || ask.kind === 'folder'
                ? `Will be created in /home/${account.username}${dir}`
                : undefined
            }
          >
            {(id) => (
              <Input
                id={id}
                autoFocus
                autoCapitalize='off'
                spellCheck={false}
                value={ask.text}
                onChange={(e) => setAsk({ ...ask, text: e.target.value })}
              />
            )}
          </Field>
        </Modal>
      )}
      {ask?.kind === 'delete' && (
        <Modal
          title={ask.forGood ? 'Delete' : 'Trash'}
          onClose={() => setAsk(null)}
          action='Confirm'
          danger
          busy={busy}
          onAction={submit}
        >
          <p>
            Are you sure you want to delete the selected{' '}
            {picked.length === 1 ? 'item' : `${picked.length} items`}?
          </p>
          <ul className='my-3 max-h-32 overflow-y-auto text-[#667085]'>
            {picked.map(({ path }) => (
              <li key={path} className='break-all'>
                {path}
              </li>
            ))}
          </ul>
          {!inTrash && (
            <label className='flex min-h-10 items-center gap-2.5'>
              <input
                type='checkbox'
                className='size-4.5 accent-[#2c56a3]'
                checked={ask.forGood}
                onChange={(e) => setAsk({ ...ask, forGood: e.target.checked })}
              />
              Skip the trash and permanently delete the files
            </label>
          )}
          {error && <Alert kind='error'>{error}</Alert>}
        </Modal>
      )}
      {ask?.kind === 'empty' && (
        <Modal
          title='Empty Trash'
          onClose={() => setAsk(null)}
          action='Empty Trash'
          danger
          busy={busy}
          onAction={submit}
        >
          Everything in the trash is deleted for good.
        </Modal>
      )}
      {ask?.kind === 'permissions' && (
        <Permissions account={account} entry={ask.entry} onClose={() => setAsk(null)} />
      )}
      {ask?.kind === 'view' && (
        <Modal title={ask.entry.name} onClose={() => setAsk(null)}>
          <Picture account={account} path={ask.entry.path} />
        </Modal>
      )}
      {ask?.kind === 'results' && (
        <Modal
          title='Extraction Results'
          onClose={() => {
            setAsk(null);
            setChosen(new Set());
          }}
        >
          <p className='mb-2'>{ask.files.length.toLocaleString('en-US')} items were unpacked.</p>
          <pre className='max-h-72 overflow-auto rounded bg-[#f3f5fa] p-3 font-mono text-[12px] leading-5'>
            {ask.files
              .slice(0, 400)
              .map((f) => `inflating: /home/${account.username}${f}`)
              .join('\n')}
          </pre>
        </Modal>
      )}
      {ask?.kind === 'settings' && (
        <Modal title='Preferences' onClose={() => setAsk(null)}>
          <label className='flex min-h-11 items-center gap-2.5'>
            <input
              type='checkbox'
              className='size-4.5 accent-[#2c56a3]'
              checked={hidden}
              onChange={(e) => setHidden(e.target.checked)}
            />
            Show Hidden Files (dotfiles)
          </label>
          <p className='mt-3 mb-1 font-semibold'>Go to:</p>
          <div className='grid gap-1'>
            {[
              ['Home Directory', '/'],
              ['Web Root (public_html)', '/public_html'],
              ['Public FTP Root (public_ftp)', '/public_ftp']
            ].map(([label, path]) => (
              <button
                key={path}
                type='button'
                className={cn(ring, 'min-h-10 text-left text-[#2c56a3] hover:underline')}
                onClick={() => {
                  setAsk(null);
                  goTo(path);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </Modal>
      )}
    </div>
  );
}
