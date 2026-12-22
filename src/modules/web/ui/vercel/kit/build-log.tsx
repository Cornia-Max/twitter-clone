import { useEffect, useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import { ChevronRight, Copy, Search } from 'lucide-react';
import { toast } from '@/os/api';
import { copyText } from '@/ui/code-block';
import { IconButton, Input, ring } from './controls';
import { BuildTime, Dot, statusOf } from './status';
import { Card } from './surface';
import type { Deployment } from '@/contracts/web';

const TWO = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
/** '15:10:53.721' */
export const clockTime = (at: number): string =>
  `${TWO.format(at)}.${String(Math.floor(at % 1000)).padStart(3, '0')}`;

const BAD = /^(npm )?error\b|^Error:|^\s*✘|failed to compile|^\S+Error:|exited with [1-9]|Build failed/i;
const ODD = /^(npm )?warn|^warning|deprecated/i;
const kind = (line: string): 'error' | 'warning' | 'info' =>
  BAD.test(line) ? 'error' : ODD.test(line) ? 'warning' : 'info';

/** The log as it is written, following its end until the reader scrolls up. */
export function BuildLog({
  deployment,
  open = true,
  height = 'max-h-[480px]'
}: {
  deployment: Deployment;
  open?: boolean;
  height?: string;
}): React.JSX.Element {
  const [shown, setShown] = useState(open);
  const [query, setQuery] = useState('');
  const [only, setOnly] = useState<'all' | 'error' | 'warning'>('all');
  const box = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const lines = useMemo(
    () => deployment.log.map((entry, i) => ({ ...entry, i, kind: kind(entry.line) })),
    [deployment.log]
  );
  const count = (wanted: 'error' | 'warning'): number => lines.filter((l) => l.kind === wanted).length;
  const found = lines.filter(
    (l) => (only === 'all' || l.kind === only) && l.line.toLowerCase().includes(query.trim().toLowerCase())
  );
  const running = ['queued', 'building'].includes(deployment.status);

  useEffect(() => {
    if (follow.current && running && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [lines.length, running, shown]);

  return (
    <Card className='overflow-hidden'>
      <div className='flex h-12 items-center gap-2 px-2 pr-3'>
        <button
          type='button'
          aria-expanded={shown}
          onClick={() => setShown(!shown)}
          className={cn(
            ring,
            'flex h-9 min-w-0 flex-1 items-center gap-2 rounded-md px-2 font-medium hover:bg-(--hover)'
          )}
        >
          <ChevronRight
            size={16}
            className={cn('text-(--muted) transition-transform', shown && 'rotate-90')}
          />
          Build Logs
        </button>
        <span className='text-[13px] text-(--muted)'>
          <BuildTime deployment={deployment} />
        </span>
        <Dot status={statusOf(deployment)} />
      </div>
      {shown && (
        <div className='border-t border-(--edge)'>
          <div className='flex flex-wrap items-center gap-2 border-b border-(--edge) px-3 py-2'>
            <span className='text-[13px] text-(--muted)'>{lines.length} lines</span>
            {(['error', 'warning'] as const).map((level) => {
              const n = count(level);
              return (
                <button
                  key={level}
                  type='button'
                  aria-pressed={only === level}
                  disabled={!n}
                  onClick={() => setOnly(only === level ? 'all' : level)}
                  className={cn(
                    ring,
                    'h-7 rounded-md px-2 text-[13px] disabled:opacity-50',
                    only === level
                      ? 'bg-(--chosen)'
                      : 'shadow-[0_0_0_1px_var(--edge)] enabled:hover:bg-(--hover)',
                    n > 0 && (level === 'error' ? 'text-(--red-ink)' : 'text-(--amber-ink)')
                  )}
                >
                  {n} {level === 'error' ? 'Errors' : 'Warnings'}
                </button>
              );
            })}
            <Input
              type='search'
              value={query}
              aria-label='Find in logs'
              placeholder='Find in logs'
              before={<Search size={14} />}
              className='ml-auto h-8! w-44'
              onChange={(event) => setQuery(event.target.value)}
            />
            <IconButton
              label='Copy logs'
              onClick={() =>
                void copyText(lines.map((l) => `${clockTime(l.at)}  ${l.line}`).join('\n')).then(() =>
                  toast('Copied to clipboard')
                )
              }
            >
              <Copy size={15} />
            </IconButton>
          </div>
          <div
            ref={box}
            tabIndex={0}
            aria-label='Build logs'
            role='log'
            onScroll={({ currentTarget: el }) => {
              follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
            }}
            className={cn(
              'overflow-auto py-2 font-[family-name:var(--mono)] text-[12.5px] leading-5 outline-none',
              height
            )}
          >
            {!lines.length && (
              <p className='px-4 py-3 text-(--muted)'>
                {deployment.status === 'queued'
                  ? 'Waiting for a build machine…'
                  : 'There are no logs for this build.'}
              </p>
            )}
            {found.map((l) => (
              <div
                key={l.i}
                className={cn(
                  'grid grid-cols-[96px_1fr] gap-3 px-4 hover:bg-(--hover)',
                  l.kind === 'error' && 'bg-(--red-soft) text-(--red-ink)',
                  l.kind === 'warning' && 'bg-(--amber-soft) text-(--amber-ink)'
                )}
              >
                <span className='text-(--faint) select-none'>{clockTime(l.at)}</span>
                <span className='min-w-0 break-words whitespace-pre-wrap'>{l.line || ' '}</span>
              </div>
            ))}
            {!!lines.length && !found.length && <p className='px-4 py-3 text-(--muted)'>No lines match.</p>}
          </div>
        </div>
      )}
    </Card>
  );
}
