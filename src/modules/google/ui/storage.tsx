import { useEffect, useState } from 'react';
import cn from 'clsx';
import { vfs } from '@/kernel/vfs';
import { mail } from '@/world/comms';
import { mailSize } from '../engine/search';
import { addressesOf, storageLimit } from '../engine/state';
import { belongsTo } from '../engine/threads';
import type { SimAccount } from '@/contracts/identity';

export interface Storage {
  used: number;
  mailBytes: number;
  driveBytes: number;
  limit: number;
}

/** Mail and Drive share one allowance. */
export function useStorage(account: SimAccount): Storage {
  const items = mail.use((s) => s.items);
  const [driveBytes, setDriveBytes] = useState(0);
  useEffect(() => {
    let alive = true;
    const load = (): void =>
      void vfs.usage('drive').then(
        (size) => alive && setDriveBytes(size),
        () => undefined
      );
    load();
    const stop = vfs.watch('drive', load);
    return () => {
      alive = false;
      stop();
    };
  }, []);
  const owner = { id: account.id, addresses: addressesOf(account) };
  const mailBytes = items
    .filter((item) => belongsTo(item, owner))
    .reduce((sum, item) => sum + mailSize(item), 0);
  return { used: mailBytes + driveBytes, mailBytes, driveBytes, limit: storageLimit(account) };
}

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
