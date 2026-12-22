import cn from 'clsx';
import { useNow } from '@/kernel/clock';
import { duration } from '@/ui/format';
import { Icon } from './icons';
import { FOCUS } from './parts';
import { Rail } from './rail';
import { useDoc, useKernel, useNotebook, useView } from './context';

/** '3s', '1m 4s', '1h 2m' */
export const elapsed = (ms: number): string =>
  ms < 60_000 ? `${Math.max(0, Math.round(ms / 1000))}s` : duration(ms);

function Work(): React.JSX.Element | null {
  const { view } = useNotebook();
  const { running, progress, phase, runtime } = useKernel((s) => ({
    running: s.running,
    progress: s.progress,
    phase: s.phase,
    runtime: s.runtime
  }));
  const { run, last, waiting } = useDoc((s) => {
    const done = Object.values(s.runs).filter((item) => item.endedAt);
    return {
      run: running ? s.runs[running] : undefined,
      last: done.reduce<(typeof done)[number] | undefined>(
        (a, b) => ((b.endedAt ?? 0) > (a?.endedAt ?? 0) ? b : a),
        undefined
      ),
      waiting: Object.values(s.runs).filter((item) => item.state === 'queued').length
    };
  });
  const now = useNow(1000);
  if (phase === 'off') return null;
  const time = run?.startedAt
    ? now - run.startedAt
    : last?.endedAt && last.startedAt
      ? last.endedAt - last.startedAt
      : null;
  return (
    <button
      type='button'
      disabled={!running}
      onClick={() => running && view.reveal(running)}
      className={cn(
        'flex h-7 min-w-0 items-center gap-3 rounded px-2 text-sm text-(--c-quiet)',
        running && 'hover:bg-(--c-hover)',
        FOCUS
      )}
    >
      <span role='status' className='truncate'>
        {run?.asking
          ? 'Waiting for input'
          : progress
            ? `${progress}…`
            : running
              ? 'Executing'
              : phase === 'connecting'
                ? 'Connecting…'
                : ''}
        {running && waiting ? ` (${waiting} more)` : ''}
      </span>
      {time !== null && (
        <span className='flex shrink-0 items-center gap-1 tabular-nums'>
          {!running && last && (
            <Icon
              name={last.state === 'failed' ? 'warning' : 'check'}
              size={16}
              className={last.state === 'failed' ? 'text-(--c-error)' : 'text-(--c-ok)'}
            />
          )}
          {elapsed(time)}
        </span>
      )}
      <span className='shrink-0 @max-2xl:hidden'>
        {runtime?.custom ? 'Python 3 (custom VM)' : 'Python 3'}
      </span>
    </button>
  );
}

export function StatusBar(): React.JSX.Element {
  const { commands } = useNotebook();
  const bottom = useView((s) => s.bottom);
  const tab = (id: 'variables' | 'terminal', icon: 'braces' | 'terminal', label: string) => (
    <button
      type='button'
      aria-pressed={bottom === id}
      onClick={() => commands()[id].run()}
      className={cn(
        'flex h-7 items-center gap-2 rounded px-2 text-sm hover:bg-(--c-hover)',
        bottom === id && 'bg-(--c-rail) text-(--c-on-rail)',
        FOCUS
      )}
    >
      <Icon name={icon} size={20} />
      <span className='@max-md:sr-only'>{label}</span>
    </button>
  );
  return (
    <footer className='shrink-0 bg-(--c-bar)'>
      <div className='flex h-9 items-center gap-2 px-3 @3xl:px-5'>
        {tab('variables', 'braces', 'Variables')}
        {tab('terminal', 'terminal', 'Terminal')}
        <span className='flex-1' />
        <Work />
      </div>
      <div className='flex h-12 justify-center border-t border-(--c-soft) @3xl:hidden'>
        <Rail bottom />
      </div>
    </footer>
  );
}
