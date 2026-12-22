import { filesFromDrop, importToPhone } from '@/ui/file-picker';
import type { PickedFile } from '@/ui/file-picker';

/** Files dropped onto the page from the real computer. */
export async function onDrop(data: DataTransfer): Promise<PickedFile[]> {
  const files = await filesFromDrop(data);
  return files.length ? (await importToPhone(files)).files : [];
}
