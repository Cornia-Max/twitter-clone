import { basename, normalizePath, vfs } from '@/kernel/vfs';
import { vfsUrl } from '@/ui/media-url';

/** Where files of the team go: the player's Google Drive. */
const VOLUME = 'drive';

/** Saves what somebody hands over in the shared folder, next to older files of the same name. */
export async function saveFiles(
  folder: string,
  files: { name: string; content: string | Uint8Array }[]
): Promise<{ name: string; url: string; sizeBytes: number }[]> {
  const dir = normalizePath(`/Team/${folder.replace(/[\\/:*?"<>|]+(?=[^/]*$)/g, ' ')}`);
  const out: { name: string; url: string; sizeBytes: number }[] = [];
  for (const { name, content } of files.slice(0, 6)) {
    const clean = basename(normalizePath(`/${name.replace(/[\\:*?"<>|]+/g, '-')}`)).slice(0, 80);
    if (!clean || !content.length) continue;
    const path = await freeName(dir, clean);
    await vfs.write(VOLUME, path, content);
    out.push({
      name: basename(path),
      url: vfsUrl(VOLUME, path),
      sizeBytes: typeof content === 'string' ? new TextEncoder().encode(content).length : content.length
    });
  }
  return out;
}

async function freeName(dir: string, name: string): Promise<string> {
  const dot = name.lastIndexOf('.');
  const [stem, end] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
  for (let n = 1; ; n++) {
    const path = normalizePath(`${dir}/${n === 1 ? name : `${stem} (${n})${end}`}`);
    if (!(await vfs.exists(VOLUME, path))) return path;
  }
}
