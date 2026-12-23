import { basename, vfs } from '@/kernel/vfs';
import { mirror } from '@/mirror';
import { openApp, toast } from '@/os/api';
import { freePath, PHONE } from '@/ui/phone-files';
import { absolute } from '../../data/client';
import { fileSize } from '../format';
import { encodePath } from './text';
import type { RepoView } from './view';

const LIMIT = 5_000_000;

/** Puts a file of the repo into the Downloads folder of the phone. */
export async function saveFile(repo: RepoView, path: string, size: number): Promise<void> {
  const name = basename(path);
  if (repo.access !== 'granted')
    return toast(`Access to ${repo.type} ${repo.id} is restricted. Request it on its page first.`);
  const own = repo.record?.files.find((file) => file.path === path);
  if (own?.nominal || (!repo.record && size > LIMIT))
    return toast(
      `${name} is ${fileSize(size)}: too big for this phone. On a server, use: hf download ${repo.id} ${path}`
    );
  const target = await freePath(PHONE, `/Download/${name}`);
  try {
    const old = repo.past?.texts[path];
    if (old !== undefined) await vfs.write(PHONE, target, old);
    else if (repo.record) await vfs.copy(repo.record.volume, `/${path}`, PHONE, target);
    else {
      const answer = await mirror.raw(
        absolute(`${repo.path}/resolve/${encodeURIComponent(repo.rev)}/${encodePath(path)}`),
        {
          base64: true
        }
      );
      if (answer?.status !== 200 || answer.truncated) throw new Error('no file');
      const bytes =
        answer.encoding === 'base64'
          ? Uint8Array.from(atob(answer.body), (c) => c.charCodeAt(0))
          : answer.body;
      await vfs.write(PHONE, target, bytes);
    }
    toast(`${name} saved to Downloads`, {
      label: 'Open',
      run: () => openApp('files', `/?volume=phone&path=${encodeURIComponent('/Download')}`)
    });
  } catch {
    toast(`Could not download ${name}. Try again.`);
  }
}
