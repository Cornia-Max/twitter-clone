import { tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { mail } from '@/world/comms';
import { mailSize } from './search';
import { addressesOf, currentGoogle, storageLimit } from './state';
import { belongsTo } from './threads';
import type { SimAccount } from '@/contracts/identity';

/** What a Google account may keep in mail and Drive together, in bytes. */
export interface Allowance {
  used: number;
  mailBytes: number;
  /** With what lies in Drive's trash. */
  driveBytes: number;
  limit: number;
}

declare module '@/kernel/services' {
  interface Services {
    /** The one allowance of the signed-in Google account. `use` is the same as a React hook. */
    googleStorage: { now(): Promise<Allowance>; use(): Allowance };
    googleDrive: {
      /** What lies in the trash of Drive still takes up space. */
      trashBytes(): number;
      /** Opens a file of the volume 'drive' to anyone with the link. Returns its address. */
      share(path: string): string;
      /** Its address, open or not. */
      addressOf(path: string): string;
      /** Only its owner can open it again. */
      restrict(path: string): void;
      /**
       * The file behind an address of drive.google.com or of a notebook in Colab, and whether strangers can open it. What
       * somebody else shared with the player lies in a volume of its own.
       */
      fileAt(url: string): { volume: string; path: string; open: boolean } | undefined;
    };
  }
}

export function mailBytes(account: SimAccount | null | undefined): number {
  if (!account) return 0;
  const owner = { id: account.id, addresses: addressesOf(account) };
  return mail
    .get()
    .items.filter((item) => belongsTo(item, owner))
    .reduce((sum, item) => sum + mailSize(item), 0);
}

let known = 0;
/** As measured the last time, for whoever cannot wait. */
export const lastDriveBytes = (): number => known;
export const driveBytes = async (): Promise<number> =>
  (known = (await vfs.usage('drive')) + (tryService('googleDrive')?.trashBytes() ?? 0));

/** Nothing goes in or out any more until there is room again. */
export const isFull = (account: SimAccount): boolean =>
  mailBytes(account) + lastDriveBytes() >= storageLimit(account);

export async function allowance(account: SimAccount | null = currentGoogle()): Promise<Allowance> {
  const [mails, drive] = [mailBytes(account), await driveBytes()];
  return { used: mails + drive, mailBytes: mails, driveBytes: drive, limit: storageLimit(account) };
}
