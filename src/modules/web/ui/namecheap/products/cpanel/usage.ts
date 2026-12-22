import { useEffect, useState } from 'react';
import { vfs } from '@/kernel/vfs';

/** How much of the account's disk and file limit is taken, kept up to date. */
export function useUsage(volume: string): { disk: number; files: number } {
  const [usage, setUsage] = useState({ disk: 0, files: 0 });
  useEffect(() => {
    let alive = true;
    const look = (): void =>
      void vfs.tree(volume).then((list) => {
        if (alive) setUsage({ disk: list.reduce((sum, { size }) => sum + size, 0), files: list.length });
      });
    look();
    const stop = vfs.watch(volume, look);
    return () => {
      alive = false;
      stop();
    };
  }, [volume]);
  return usage;
}
