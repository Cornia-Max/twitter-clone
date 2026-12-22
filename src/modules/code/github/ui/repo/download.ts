import { zipSync } from 'fflate';
import { clock } from '@/kernel/clock';
import { importToPhone } from '@/ui/file-picker';
import { toast } from '@/os/api';
import { loadFile } from '../../data/source';
import type { RepoView, TreeFile } from '../../data/source';

/** Saves to the phone's Download folder. */
export async function saveToPhone(name: string, data: Uint8Array): Promise<void> {
  const file = new File([new Uint8Array(data)], name, { lastModified: clock.now() });
  await importToPhone([{ file, relativePath: name }]);
  toast(`${name} saved to Download`);
}

/** "Download ZIP": every file of a branch below one folder, as GitHub packs it. */
export async function downloadZip(repo: RepoView, ref: string, files: TreeFile[]): Promise<void> {
  const folder = `${repo.name}-${ref.replace(/\//g, '-')}`;
  const packed: Record<string, Uint8Array> = {};
  for (const { path } of files) {
    const file = await loadFile(repo, ref, path);
    if (file.state === 'ok') packed[`${folder}/${path}`] = file.data.data;
  }
  if (!Object.keys(packed).length) return toast('This branch could not be downloaded');
  await saveToPhone(`${folder}.zip`, zipSync(packed, { level: 6 }));
}
