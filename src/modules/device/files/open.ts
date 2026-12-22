import { getApp, isInstalled, openApp, toast } from '@/os/api';
import { basename } from '@/kernel/vfs';
import { mimeOf } from '@/ui/mime';
import { routeTo } from '../shared/route';
import { categoryOf, isText } from './ops';
import { noteOpened } from './state';
import type { FileRef } from './ops';

export interface Opener {
  appId: string;
  label: string;
  run: () => void;
}

const has = (appId: string): boolean => !!getApp(appId) && isInstalled(appId);

/** The apps of this phone that can open a file, best first. */
export function openersFor({ volume, path }: FileRef): Opener[] {
  const out: Opener[] = [];
  const kind = categoryOf(path);
  if ((kind === 'images' || kind === 'videos') && has('photos'))
    out.push({
      appId: 'photos',
      label: 'Photos',
      run: () => openApp('photos', routeTo('/view', { path, volume: volume === 'phone' ? '' : volume }))
    });
  if (path.endsWith('.ipynb') && volume === 'drive' && has('colab'))
    out.push({ appId: 'colab', label: 'Colab', run: () => openApp('colab', `/notebook${encodeURI(path)}`) });
  if (isText(path) && has('vscode'))
    out.push({
      appId: 'vscode',
      label: 'VS Code',
      run: () => openApp('vscode', routeTo('/', { volume, open: path }))
    });
  if ((canPreview(path) || !out.length) && has('files'))
    out.push({
      appId: 'files',
      label: 'Files',
      run: () => openApp('files', routeTo('/open', { volume, path }))
    });
  return out;
}

/** Shown inside Files and Drive. */
export const canPreview = (path: string): boolean =>
  isText(path) || /^(audio|video|image)\/|pdf$/.test(mimeOf(path));

/** Opens a file the way a tap on it does. */
export function openFile(ref: FileRef, preferred?: string): void {
  noteOpened(ref);
  const openers = openersFor(ref);
  const opener = openers.find(({ appId }) => appId === preferred) ?? openers[0];
  if (opener) opener.run();
  else toast(`No app can open ${basename(ref.path)}`);
}
