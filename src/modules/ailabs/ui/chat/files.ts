import { newId } from '@/kernel/ids';
import { vfs } from '@/kernel/vfs';
import { toast } from '@/os/api';
import { filesFromDrop, importToPhone, pickFiles } from '@/ui/file-picker';
import type { PickedFile } from '@/ui/file-picker';
import type { ChatFile } from '../../engine/chat/store';

const READABLE =
  /^(text\/|application\/(json|xml|javascript|x-ndjson|x-yaml|yaml|toml|x-sh|sql|x-ipynb\+json))|\+(json|xml)$/;
const CODE =
  /\.(md|txt|csv|tsv|json|jsonl|ya?ml|toml|ini|py|ipynb|[jt]sx?|css|html?|sql|sh|rs|go|java|c|cc|cpp|h|rb|php|log)$/i;
const MOST = 200_000;
export const MAX_FILES = 10;

async function toChatFile(file: PickedFile): Promise<ChatFile> {
  const { name, mime, sizeBytes, url } = file;
  const readable = (READABLE.test(mime) || CODE.test(name)) && sizeBytes < 4_000_000;
  const text = readable ? await vfs.readText(file.volume, file.path).catch(() => undefined) : undefined;
  return { id: newId('file'), name, mime, sizeBytes, url, text: text?.slice(0, MOST) };
}

export async function chooseFiles(room: number): Promise<ChatFile[]> {
  if (room <= 0) {
    toast(`You can add up to ${MAX_FILES} files.`);
    return [];
  }
  const picked = await pickFiles({ multiple: true, max: room, title: 'Add files or photos' });
  return Promise.all(picked.slice(0, room).map(toChatFile));
}

export async function takeFiles(data: DataTransfer, room: number): Promise<ChatFile[]> {
  const { files, skipped } = await importToPhone(await filesFromDrop(data));
  if (skipped.length) toast(`${skipped[0].name}: ${skipped[0].reason}`);
  if (files.length > room) toast(`You can add up to ${MAX_FILES} files.`);
  return Promise.all(files.slice(0, room).map(toChatFile));
}

/** Puts something the assistant made into the phone's downloads. */
export async function saveFile(name: string, content: string): Promise<void> {
  const file = new File([content], name);
  const { files } = await importToPhone([{ file, relativePath: name }]);
  toast(files.length ? `Saved ${files[0].name} to Downloads` : 'Could not be saved');
}
