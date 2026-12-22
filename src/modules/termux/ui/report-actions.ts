import { vfs } from '@/kernel/vfs';
import { share, toast } from '@/os/api';
import { freePath, PHONE } from '@/ui/phone-files';

export const shareReport = (title: string, text: string): void => void share({ title, text });

/** Puts a report on the phone's storage, where the Files app finds it. */
export async function saveReport(name: string, text: string): Promise<void> {
  const path = await freePath(PHONE, `/Termux-${name}.log.md`);
  await vfs.write(PHONE, path, text);
  toast(`Saved to /storage/emulated/0${path}`);
}
