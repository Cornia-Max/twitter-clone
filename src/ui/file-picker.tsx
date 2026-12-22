import { openSheet } from '@/os/api';
import { FilePickerSheet } from './file-picker-sheet';
import type { PickedFile } from './phone-files';

export { filesBelow, filesFromDrop, importToPhone, unzipInPlace } from './phone-files';
export type { PickedFile } from './phone-files';

export interface PickOptions {
  /** Same grammar as `<input accept>`: 'image/*,video/*' or '.zip,.html'. Everything when empty. */
  accept?: string;
  multiple?: boolean;
  /**
   * For site and project uploads: a folder, or a .zip that gets unpacked. Resolves with every file inside; use
   * `relativePath`.
   */
  directory?: boolean;
  title?: string;
  /** Where to begin instead of the recent files: 'drive', 'camera', 'pictures', 'downloads'. */
  start?: string;
  /** At most this many files (4 pictures on a post). */
  max?: number;
}

/**
 * Android's file picker over the current app: files on the simulated phone, or imported from the player's own device.
 * Resolves with [] when it is dismissed.
 */
export async function pickFiles(options: PickOptions = {}): Promise<PickedFile[]> {
  const picked = await openSheet<PickedFile[]>((close) => <FilePickerSheet {...options} close={close} />);
  return picked ?? [];
}

/** One file, or null. */
export const pickFile = async (
  options: Omit<PickOptions, 'multiple' | 'max'> = {}
): Promise<PickedFile | null> => (await pickFiles(options))[0] ?? null;
