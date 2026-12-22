import { useEffect, useState } from 'react';
import cn from 'clsx';
import { vfs } from '@/kernel/vfs';
import { money } from '@/world/money';
import { mail } from '@/world/comms';
import { driveBytes, mailBytes, type Allowance } from '../engine/storage';
import { gmail, storageLimit, useGoogle } from '../engine/state';
import type { SimAccount } from '@/contracts/identity';

/** Mail and Drive share one allowance. */
export function useStorage(account: SimAccount | null): Allowance {
  mail.use((s) => s.items);
  gmail.use((s) => s.workspaces);
  money.use((s) => s.subscriptions);
  const [drive, setDrive] = useState(0);
  useEffect(() => {
    let alive = true;
    const load = (): void =>
      void driveBytes().then(
        (size) => alive && setDrive(size),
        () => undefined
      );
    load();
    const stops = ['drive', 'trash'].map((volume) => vfs.watch(volume, load));
    return () => {
      alive = false;
      stops.forEach((stop) => stop());
    };
  }, []);
  const mails = mailBytes(account);
  return { used: mails + drive, mailBytes: mails, driveBytes: drive, limit: storageLimit(account) };
}
/** For Drive, which shows the allowance of whoever is signed in. */
export const useCurrentStorage = (): Allowance => useStorage(useGoogle());

export function StorageBar({ used, limit }: { used: number; limit: number }): React.JSX.Element {
  const share = Math.min(1, used / limit);
  return (
    <div
      role='meter'
      aria-valuenow={Math.round(share * 100)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label='Storage used'
      className='h-1 overflow-hidden rounded-full bg-[#e1e3e1] dark:bg-[#444746]'
    >
      <div
        className={cn(
          'h-full rounded-full',
          share > 0.9 ? 'bg-[#b3261e] dark:bg-[#f2b8b5]' : 'bg-[#0b57d0] dark:bg-[#a8c7fa]'
        )}
        style={{ width: `max(4px, ${share * 100}%)` }}
      />
    </div>
  );
}
