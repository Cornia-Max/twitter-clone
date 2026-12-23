import { useState } from 'react';
import { MINUTE, useNow } from '@/kernel/clock';
import { toast } from '@/os/api';
import { bytes as fileSize, timeAgo } from '@/ui/format';
import { usd } from '@/world/money';
import { COPY_CENTS, keepCopies, restore, stopCopies } from '../engine/copies';
import { crime } from '../engine/state';
import { askPay } from './kit';
import type { OwnedNode } from '@/contracts/compute';

const BUTTON =
  'inline-flex min-h-8 items-center rounded-[2px] border border-[#3b3e47] bg-[#22252b] px-3 text-[13px] text-[#d8d9e4] hover:bg-[#2c3038] disabled:opacity-40';

/** What is left of a server when it is gone: a copy, and a disk nobody can read. Shown on its own page. */
export function Copies({ node }: { node: OwnedNode }): React.JSX.Element {
  const now = useNow(MINUTE);
  const { copies, encrypted } = crime.use();
  const [busy, setBusy] = useState(false);
  const mine = copies[node.id];
  const others = Object.entries(copies).filter(([id, { at }]) => id !== node.id && at);
  const locked = encrypted.includes(node.id);
  return (
    <div className='grid gap-3 text-[13px] text-[#c7c8d4]'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <p>
          Nightly copy to Backblaze: {mine?.on ? 'on' : 'off'}
          <span className='block text-xs text-[#8e8f9a]'>
            {mine?.at
              ? `Last copy ${timeAgo(mine.at, { now })}, ${fileSize(mine.bytes ?? 0)}`
              : mine?.on
                ? 'The first one is made in a few minutes'
                : `${usd(COPY_CENTS)} a month`}
          </span>
        </p>
        <button
          type='button'
          className={BUTTON}
          onClick={() =>
            mine?.on
              ? stopCopies(node.id)
              : void askPay({
                  title: 'Nightly copy',
                  text: `Everything on ${node.name}, every night, somewhere else.`,
                  cents: COPY_CENTS,
                  monthly: true,
                  pay: (source) => keepCopies(node, source)
                })
          }
        >
          {mine?.on ? 'Turn off' : 'Turn on'}
        </button>
      </div>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <p>
          Disk encryption: {locked ? 'on' : 'off'}
          <span className='block text-xs text-[#8e8f9a]'>
            {locked ? 'Who carries the disk away cannot read it' : 'Who has the disk can read it'}
          </span>
        </p>
        {!locked && (
          <button
            type='button'
            className={BUTTON}
            onClick={() => crime.set((s) => void s.encrypted.push(node.id))}
          >
            Encrypt
          </button>
        )}
      </div>
      {others.map(([id, { name, at = 0, bytes = 0 }]) => (
        <div key={id} className='flex flex-wrap items-center justify-between gap-2'>
          <p>
            Copy of {name}
            <span className='block text-xs text-[#8e8f9a]'>
              {timeAgo(at, { now })}, {fileSize(bytes)}
            </span>
          </p>
          <button
            type='button'
            className={BUTTON}
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void restore(id, node)
                .then(({ ok, message }) =>
                  toast(ok ? `The files of ${name} are on ${node.name}` : (message ?? 'That did not work.'))
                )
                .catch(() => toast('The copy could not be read.'))
                .finally(() => setBusy(false));
            }}
          >
            {busy ? 'Restoring' : 'Restore here'}
          </button>
        </div>
      ))}
    </div>
  );
}
