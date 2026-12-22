import { useEffect, useState } from 'react';
import cn from 'clsx';
import { vfs } from '@/kernel/vfs';
import { planOf } from '../../../../engine/hosted/plans';
import { bytes, Card, link, Page } from './kit';
import { useUsage } from './usage';
import type { PageProps } from './kit';

export default function DiskUsage({ account, open }: PageProps): React.JSX.Element {
  const { disk, files } = useUsage(account.volume);
  const [folders, setFolders] = useState<{ path: string; bytes: number }[]>([]);
  const plan = planOf(account.plan);
  useEffect(() => {
    let alive = true;
    void vfs.tree(account.volume).then((list) => {
      if (!alive) return;
      const sums: Record<string, number> = {};
      for (const { path, size, type } of list) {
        const top = `/${path.split('/')[1]}`;
        if (type === 'dir' && path !== top) continue;
        sums[top] = (sums[top] ?? 0) + size;
      }
      setFolders(
        Object.entries(sums)
          .map(([path, sum]) => ({ path, bytes: sum }))
          .sort((a, b) => b.bytes - a.bytes)
      );
    });
    return () => void (alive = false);
  }, [account.volume, disk]);
  const most = Math.max(1, ...folders.map((f) => f.bytes));
  return (
    <Page
      title='Disk Usage'
      open={open}
      text={`${bytes(disk)} in ${files.toLocaleString('en-US')} files and folders. ${plan.name} allows ${plan.diskGb ? `${plan.diskGb} GB` : 'unmetered storage'} and ${plan.inodes.toLocaleString('en-US')} files.`}
    >
      <Card flush title={`/home/${account.username}`}>
        <ul className='divide-y divide-[#e3e7ef]'>
          {folders.map((f) => (
            <li
              key={f.path}
              className='grid grid-cols-[minmax(0,1fr)_90px] items-center gap-3 px-4 py-3 text-sm @3xl:grid-cols-[220px_90px_1fr] @3xl:px-6'
            >
              <button
                type='button'
                className={cn(link, 'truncate text-left')}
                onClick={() => open(`filemanager/index.html?dir=${encodeURIComponent(f.path)}`)}
              >
                {f.path.slice(1)}
              </button>
              <span className='text-right tabular-nums @3xl:text-left'>{bytes(f.bytes)}</span>
              <span className='col-span-2 h-2.5 rounded-full bg-[#eef1f7] @3xl:col-span-1'>
                <span
                  className='block h-full rounded-full bg-[#2c56a3]'
                  style={{ width: `${(f.bytes / most) * 100}%` }}
                />
              </span>
            </li>
          ))}
        </ul>
      </Card>
    </Page>
  );
}
