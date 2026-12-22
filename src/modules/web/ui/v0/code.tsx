import { useEffect, useMemo, useState } from 'react';
import cn from 'clsx';
import { ArrowLeft, FileCode2, FilePlus2, Trash2 } from 'lucide-react';
import { vfs } from '@/kernel/vfs';
import { CodeEditor, languageOf } from '@/ui/code-editor';
import { useTheme } from '../vercel/kit/theme';
import { Button, IconButton, Input } from '../vercel/kit/controls';
import { Modal } from '../vercel/kit/surface';
import { buildPreview, placeOf, saveVersion, textsOf, touch } from '../../engine/v0/project';
import { useVolume } from './use';
import type { Chat } from '../../engine/v0/state';

/** Every file of the project, to read and to change by hand. */
export function Code({ chat, working }: { chat: Chat; working: boolean }): React.JSX.Element {
  // A repository is not written to before it is published: the changes wait in a copy.
  const { volume, root } = placeOf(chat.id);
  const turn = useVolume(volume);
  const [files, setFiles] = useState<Map<string, string>>();
  const [path, setPath] = useState<string>();
  const [draft, setDraft] = useState<string>();
  const [asking, setAsking] = useState<'new' | 'delete' | null>(null);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const dark = useTheme().includes('dark');
  useEffect(() => {
    let alive = true;
    void textsOf(volume, root).then((next) => alive && setFiles(next));
    return () => {
      alive = false;
    };
  }, [volume, root, turn]);
  const folders = useMemo(() => {
    const out = new Map<string, string[]>();
    for (const one of [...(files?.keys() ?? [])].sort()) {
      const folder = one.slice(1, one.lastIndexOf('/'));
      out.set(folder, [...(out.get(folder) ?? []), one]);
    }
    return [...out].sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b)));
  }, [files]);
  const text = path ? files?.get(path) : undefined;
  const at = (one: string): string => (root === '/' ? one : root + one);
  const changed = draft !== undefined && draft !== text;

  const after = async (title: string): Promise<void> => {
    await buildPreview(chat.id);
    await saveVersion(chat.id, title);
  };
  const save = async (value = draft): Promise<void> => {
    if (!path || value === undefined || value === text) return;
    setSaving(true);
    await vfs.write(volume, at(path), value);
    touch(chat.id, path);
    await after(`Edited ${path.slice(1)}`);
    setDraft(undefined);
    setSaving(false);
  };
  return (
    <div className='flex min-h-0 flex-1'>
      <nav
        aria-label='Files'
        className={cn(
          'min-h-0 w-full shrink-0 overflow-y-auto border-r border-(--line) py-2 text-sm @3xl:block @3xl:w-60',
          path && 'hidden'
        )}
      >
        <div className='flex items-center justify-between pr-2 pl-4'>
          <span className='font-medium'>Files</span>
          <IconButton label='New file' className='size-10!' onClick={() => setAsking('new')}>
            <FilePlus2 size={16} />
          </IconButton>
        </div>
        {folders.map(([folder, paths]) => (
          <section key={folder}>
            {folder && <h3 className='px-4 pt-2.5 pb-1 text-xs text-(--muted)'>{folder}</h3>}
            <ul>
              {paths.map((one) => (
                <li key={one}>
                  <button
                    type='button'
                    aria-current={one === path || undefined}
                    className='flex min-h-10 w-full items-center gap-2 px-4 text-left hover:bg-(--hover) aria-[current]:bg-(--fill) @3xl:min-h-8'
                    onClick={() => {
                      setPath(one);
                      setDraft(undefined);
                    }}
                  >
                    <FileCode2 size={14} className='shrink-0 text-(--faint)' />
                    <span className='truncate'>{one.slice(one.lastIndexOf('/') + 1)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </nav>
      <div className={cn('min-w-0 flex-1 flex-col @3xl:flex', path ? 'flex' : 'hidden')}>
        {path && text !== undefined ? (
          <>
            <div className='flex h-12 shrink-0 items-center gap-1 border-b border-(--line) px-2 text-sm'>
              <span className='@3xl:hidden'>
                <IconButton label='All files' className='size-10!' onClick={() => setPath(undefined)}>
                  <ArrowLeft size={16} />
                </IconButton>
              </span>
              <span className='min-w-0 flex-1 truncate px-1'>{path.slice(1)}</span>
              <IconButton label='Delete file' className='size-10!' onClick={() => setAsking('delete')}>
                <Trash2 size={15} />
              </IconButton>
              <Button size='small' disabled={!changed || working} busy={saving} onClick={() => void save()}>
                Save
              </Button>
            </div>
            <div className='min-h-0 flex-1'>
              <CodeEditor
                key={path}
                value={draft ?? text}
                language={languageOf(path)}
                theme={dark ? 'dark' : 'light'}
                readOnly={working}
                onChange={setDraft}
                onSave={(value) => void save(value)}
              />
            </div>
          </>
        ) : (
          <p className='m-auto p-8 text-center text-sm text-(--muted)'>Choose a file to read or change it.</p>
        )}
      </div>
      <Modal
        open={asking === 'new'}
        onClose={() => setAsking(null)}
        title='New file'
        action='Create'
        disabled={
          !/^[\w@[\]().-]+(\/[\w@[\]().-]+)*\.\w+$/.test(name.trim()) || files?.has(`/${name.trim()}`)
        }
        onAction={() => {
          const made = `/${name.trim()}`;
          void vfs.write(volume, at(made), '').then(() => {
            touch(chat.id, made);
            setPath(made);
            setDraft(undefined);
          });
          setAsking(null);
          setName('');
        }}
      >
        <Input
          mono
          autoFocus
          value={name}
          aria-label='Path'
          placeholder='components/banner.tsx'
          onChange={(event) => setName(event.target.value)}
        />
      </Modal>
      <Modal
        open={asking === 'delete'}
        onClose={() => setAsking(null)}
        title='Delete file'
        text={`${path?.slice(1)} is deleted. Older versions keep it.`}
        action='Delete'
        look='danger'
        onAction={() => {
          const gone = path!;
          setAsking(null);
          setPath(undefined);
          void vfs.rm(volume, at(gone)).then(() => {
            touch(chat.id, gone);
            return after(`Deleted ${gone.slice(1)}`);
          });
        }}
      />
    </div>
  );
}
