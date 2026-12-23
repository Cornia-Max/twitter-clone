import { tryService } from '@/kernel/services';
import { DRIVE, HOME, driveKey } from './store';
import { NotebookDocument, keepDocument, loadDrive, openDocument, storeNotebook } from './document';
import { openFromGitHub } from './github';
import { hubModelOf, openFromHub } from './hub';
import { parseNotebook, serializeNotebook } from './nbformat';
import { vfs } from '@/kernel/vfs';
import { example } from '../gallery';
import type { NotebookFile } from './nbformat';
import type { VStat } from '@/kernel/vfs';

/** What a path inside Colab stands for. */
export type Place =
  { kind: 'notebook'; key: string } | { kind: 'new' } | { kind: 'signup' } | { kind: 'unknown' };

export function placeOf(path: string): Place {
  const model = hubModelOf(path);
  if (model) return { kind: 'notebook', key: `hf:${model}` };
  if (/#(?:.*&)?create=true\b/.test(path)) return { kind: 'new' };
  const [pathname] = path.split(/[?#]/);
  let plain: string;
  try {
    plain = decodeURIComponent(pathname);
  } catch {
    plain = pathname;
  }
  if (plain === '/' || plain === '') return { kind: 'notebook', key: 'gallery:welcome' };
  if (plain === '/new') return { kind: 'new' };
  if (plain === '/signup' || plain.startsWith('/signup/')) return { kind: 'signup' };
  if (plain.startsWith('/drive/')) {
    const file = tryService('googleDrive')?.fileAt(plain);
    return file ? { kind: 'notebook', key: driveKey(file.path) } : { kind: 'unknown' };
  }
  if (plain.startsWith('/notebook/'))
    return { kind: 'notebook', key: `drive:${plain.slice('/notebook'.length)}` };
  const shown = /^\/notebooks\/([\w-]+)\.ipynb$/.exec(plain);
  if (shown) return { kind: 'notebook', key: `gallery:${shown[1]}` };
  const hub = /^\/github\/([^/]+)\/([^/]+)\/blob\/([^/]+)\/(.+)$/.exec(plain);
  if (hub) return { kind: 'notebook', key: `github:${hub.slice(1).join('/')}` };
  return { kind: 'unknown' };
}

export class NotFoundError extends Error {}

export async function openByKey(key: string): Promise<NotebookDocument> {
  const ready = openDocument(key);
  if (ready) return ready;
  const rest = key.slice(key.indexOf(':') + 1);
  if (key.startsWith('drive:')) {
    if (!(await vfs.exists(DRIVE, rest)))
      throw new NotFoundError('This notebook is not in your Drive any more.');
    return loadDrive(rest);
  }
  if (key.startsWith('github:')) return openFromGitHub(rest);
  if (key.startsWith('hf:')) return openFromHub(rest);
  const found = example(rest);
  if (!found) throw new NotFoundError('There is no such example.');
  const file = found.file();
  return keepDocument(new NotebookDocument(key, found.title, file, serializeNotebook(file), null));
}

/** Every notebook in Drive, last changed first. */
export async function driveNotebooks(): Promise<VStat[]> {
  const files = await vfs.tree(DRIVE, '/').catch(() => []);
  return files
    .filter((file) => file.type === 'file' && file.name.endsWith('.ipynb'))
    .sort((a, b) => b.mtime - a.mtime);
}

export const importNotebook = (text: string, name: string): Promise<string> =>
  storeNotebook(parseNotebook(text), HOME, name);
export const copyToDrive = (file: NotebookFile, title: string): Promise<string> =>
  storeNotebook(file, HOME, `Copy of ${title}`);
