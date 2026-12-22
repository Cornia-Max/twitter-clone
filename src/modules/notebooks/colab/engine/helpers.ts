import { openApp, toast } from '@/os/api';
import { registerPythonHost } from '@/modules/runtime/python';
import { basename, vfs } from '@/kernel/vfs';
import { freePath, PHONE } from '@/ui/phone-files';
import { kernelOfMachine } from './kernel';
import { colab, secrets } from './store';
import type { PythonCaller } from '@/modules/runtime/python';
import type { Unsubscribe } from '@/contracts/common';
import type { PickedFile } from '@/ui/phone-files';
import type { Kernel } from './kernel';

/** The page's half of `google.colab`. */

const kernelFor = ({ host }: PythonCaller): Kernel => {
  const kernel = kernelOfMachine(host.machineId);
  if (!kernel) throw new Error('This function works in a Colab notebook only.');
  return kernel;
};

export const toBase64 = (bytes: Uint8Array): string => {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
};
export const fromBase64 = (text: string): Uint8Array =>
  Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

/** Saves to the phone's Download folder, like a browser. */
export async function saveDownload(name: string, data: string | Uint8Array): Promise<void> {
  const path = await freePath(PHONE, `/Download/${name}`);
  await vfs.write(PHONE, path, data);
  toast(`Downloaded ${basename(path)}`, {
    label: 'Open folder',
    run: () => openApp('files', `/?volume=phone&path=${encodeURIComponent('/Download')}`)
  });
}

/** Whether this notebook may read a secret without being asked again. */
export const hasAccess = (key: string, name: string): boolean =>
  Boolean(colab.get().access[key]?.includes(name));
export function setAccess(key: string, name: string, allowed: boolean): void {
  colab.set((s) => {
    const names = (s.access[key] ?? []).filter((item) => item !== name);
    s.access[key] = allowed ? [...names, name] : names;
  });
}

const views = new Set<(path: string, key: string) => void>();
/** `files.view(path)`: the notebook that is on the screen opens the file. */
export function onView(listener: (path: string, key: string) => void): Unsubscribe {
  views.add(listener);
  return () => void views.delete(listener);
}

export const startHelpers = (): Unsubscribe[] => [
  registerPythonHost<{ path: string; force: boolean }>('colab.mount', async ({ path, force }, caller) => {
    const kernel = kernelFor(caller);
    if (kernel.get().runtime?.custom) throw new Error('Mounting drive is unsupported in this environment.');
    if (kernel.mount && !force) return 'already';
    if (!(await kernel.question<boolean>('mount'))) throw new Error('mount failed');
    await kernel.mountAt(path);
    await caller.settled();
    return 'mounted';
  }),
  registerPythonHost('colab.unmount', async (_payload, caller) => {
    const kernel = kernelFor(caller);
    const { mount } = kernel;
    if (!mount) return false;
    await caller.settled();
    await mount.settled();
    kernel.unmount();
    await vfs.rm(mount.volume, mount.root).catch(() => undefined);
    return true;
  }),
  registerPythonHost<{ single?: boolean }>('colab.upload', async ({ single }, caller) => {
    const picked = await kernelFor(caller).question<PickedFile[]>('upload', single ? 'single' : '');
    return Promise.all(
      (picked ?? []).map(async (file) => ({
        name: file.name,
        data: toBase64(await vfs.read(file.volume, file.path))
      }))
    );
  }),
  registerPythonHost<{ name: string; data: string }>('colab.download', async ({ name, data }) => {
    await saveDownload(name, fromBase64(data));
  }),
  registerPythonHost<{ path: string }>('colab.view', ({ path }, caller) => {
    const { key } = kernelFor(caller).doc;
    for (const listener of views) listener(path, key);
  }),
  registerPythonHost<{ name: string }>('colab.secret', async ({ name }, caller) => {
    const kernel = kernelFor(caller);
    const secret = secrets.get().items.find((item) => item.name === name);
    if (!secret) return { state: 'missing' };
    const { key } = kernel.doc;
    if (!hasAccess(key, name)) {
      if (!(await kernel.question<boolean>('secret', name))) return { state: 'denied' };
      setAccess(key, name, true);
    }
    return { state: 'ok', value: secret.value };
  })
];
