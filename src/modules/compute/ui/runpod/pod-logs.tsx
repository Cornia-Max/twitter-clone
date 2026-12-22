import { useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, Search } from 'lucide-react';
import { useMachineLogs } from '../../engine';
import { download } from '../shared/labels';
import { IconButton, Input, Tabs } from './kit';
import type { Machine, MachineLogLine } from '@/contracts/compute';

/** Container and system output, following the end until the reader scrolls up. */
export function Logs({ pod }: { pod: Machine }): React.JSX.Element {
  const [stream, setStream] = useState<MachineLogLine['stream']>('container');
  const [query, setQuery] = useState('');
  const lines = useMachineLogs(pod.id, stream);
  const wanted = query.trim().toLowerCase();
  const shown = wanted ? lines.filter((l) => l.text.toLowerCase().includes(wanted)) : lines;
  const box = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  useEffect(() => {
    if (follow.current && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [shown.length, stream]);
  return (
    <div className='grid grid-cols-1 gap-3'>
      <Tabs<MachineLogLine['stream']>
        value={stream}
        onChange={(next) => ((follow.current = true), setStream(next))}
        items={[
          { id: 'container', label: 'Container Logs' },
          { id: 'system', label: 'System Logs' }
        ]}
      />
      <div className='flex gap-2'>
        <span className='relative flex-1'>
          <Search
            size={14}
            className='absolute top-1/2 left-3 -translate-y-1/2 text-neutral-500'
            aria-hidden
          />
          <Input
            aria-label='Search logs'
            placeholder='Search for logs'
            className='pl-8.5!'
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </span>
        <IconButton
          label='Download logs'
          disabled={!lines.length}
          onClick={() =>
            download(
              `${pod.id}-${stream}.log`,
              lines.map((l) => `${new Date(l.at).toISOString()} ${l.text}`).join('\n')
            )
          }
        >
          <ArrowDownToLine size={16} />
        </IconButton>
      </div>
      <div
        ref={box}
        onScroll={(e) => {
          const el = e.currentTarget;
          follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
        }}
        className='thin-scrollbar h-[440px] overflow-auto rounded-md border border-(--rp-line) bg-(--rp-field) p-3 font-mono text-xs leading-5'
        role='log'
      >
        {shown.length ? (
          shown.map((line, i) => (
            <div key={`${line.at}-${i}`} className='flex gap-3 whitespace-pre-wrap'>
              <span className='shrink-0 text-neutral-600'>
                {new Date(line.at).toISOString().slice(0, 19)}Z
              </span>
              <span className='min-w-0 break-words text-neutral-300'>{line.text}</span>
            </div>
          ))
        ) : (
          <p className='text-neutral-500'>{wanted ? 'No line matches your search.' : 'No logs yet.'}</p>
        )}
      </div>
    </div>
  );
}
