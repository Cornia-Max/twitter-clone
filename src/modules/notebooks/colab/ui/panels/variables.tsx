import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { Spinner } from '@/ui/spinner';
import { useKernel, useNotebook } from '../context';
import { Icon } from '../icons';
import { FIELD, FOCUS, IconButton, Note, PanelTitle } from '../parts';
import type { Variable } from '../../engine/kernel';

/** The namespace, read again after every cell. Null while it is not known. */
export function useVariables(): { variables: Variable[] | null; loading: boolean; connected: boolean } {
  const { kernel } = useNotebook();
  const { phase, busy, finished, running } = useKernel((s) => ({
    phase: s.phase,
    busy: s.busy,
    finished: s.finished,
    running: s.running
  }));
  const [found, setFound] = useState<{ at: number; variables: Variable[] | null }>({
    at: -1,
    variables: null
  });
  const ready = phase === 'on' && !busy && !running;
  const known = found.at === finished;
  // Reading keeps Python busy for a moment, so a change of `ready` must not throw the answer away.
  const reading = useRef(false);
  useEffect(() => {
    if (!ready || known || reading.current) return;
    reading.current = true;
    void kernel.variables().then((variables) => {
      reading.current = false;
      setFound({ at: finished, variables: variables ?? [] });
    });
  }, [kernel, ready, known, finished]);
  return {
    variables: phase === 'on' ? found.variables : null,
    loading: phase === 'on' && !known,
    connected: phase === 'on'
  };
}

export function DataPanel(): React.JSX.Element {
  const { view } = useNotebook();
  const { variables, loading, connected } = useVariables();
  const [open, setOpen] = useState<string | null>(null);
  const frames = (variables ?? []).filter((item) => item.columns);
  return (
    <>
      <PanelTitle onClose={() => view.set({ left: null })} actions={loading && <Spinner size={16} />}>
        Data inspector
      </PanelTitle>
      <div className='min-h-0 flex-1 overflow-y-auto px-3 pb-6'>
        {!frames.length && (
          <Note className='px-2'>
            {connected
              ? 'Start exploring your data by creating DataFrames.'
              : 'Start exploring your data by creating DataFrames. Connect to a runtime first.'}
          </Note>
        )}
        {frames.map((frame) => (
          <div key={frame.name} className='mb-2 rounded-lg bg-(--c-card) p-1'>
            <div className='flex items-center'>
              <button
                type='button'
                aria-expanded={open === frame.name}
                onClick={() => setOpen(open === frame.name ? null : frame.name)}
                className={cn('flex min-w-0 flex-1 items-center gap-2 rounded px-2 py-2 text-left', FOCUS)}
              >
                <Icon name='table' size={20} className='shrink-0 text-(--c-link)' />
                <span className='min-w-0'>
                  <span className='block truncate text-sm font-medium'>{frame.name}</span>
                  <span className='block text-xs text-(--c-quiet)'>
                    {frame.shape.replace(/\((\d+), (\d+)\)/, '$1 rows, $2 columns')}
                  </span>
                </span>
              </button>
              <IconButton
                icon='play'
                label={`Show ${frame.name}`}
                onClick={() => view.add('code', 'below', `${frame.name}.describe(include='all')`)}
              />
            </div>
            {open === frame.name && (
              <table className='mb-1 w-full text-left text-xs'>
                <tbody>
                  {frame.columns?.map(([name, type]) => (
                    <tr key={name} className='border-t border-(--c-soft)'>
                      <td className='max-w-40 truncate px-2 py-1 font-mono'>{name}</td>
                      <td className='px-2 py-1 text-(--c-quiet)'>{type}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ))}
      </div>
    </>
  );
}

export function VariablesTable(): React.JSX.Element {
  const { variables, loading, connected } = useVariables();
  const [query, setQuery] = useState('');
  const shown = (variables ?? []).filter(({ name, type }) =>
    `${name} ${type}`.toLowerCase().includes(query.toLowerCase())
  );
  return (
    <div className='flex h-full flex-col'>
      <div className='flex items-center gap-2 px-3 py-2'>
        <input
          aria-label='Filter variables'
          placeholder='Filter'
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className={cn(FIELD, 'h-8 max-w-60')}
        />
        {loading && <Spinner size={16} />}
      </div>
      <div className='min-h-0 flex-1 overflow-auto px-3 pb-3'>
        {!connected ? (
          <Note>Connect to a runtime to see what is in memory.</Note>
        ) : !shown.length && !loading ? (
          <Note>{query ? 'No variable matches.' : 'No variables yet. Run a cell that defines one.'}</Note>
        ) : (
          <table className='w-full border-collapse text-left text-sm'>
            <thead className='sticky top-0 bg-(--c-bar) text-xs text-(--c-quiet)'>
              <tr>
                {['Name', 'Type', 'Shape', 'Value'].map((name) => (
                  <th key={name} className='px-2 py-1.5 font-medium'>
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((item) => (
                <tr key={item.name} className='border-t border-(--c-soft)'>
                  <td className='px-2 py-1 font-mono'>{item.name}</td>
                  <td className='px-2 py-1 whitespace-nowrap text-(--c-quiet)'>{item.type}</td>
                  <td className='px-2 py-1 whitespace-nowrap text-(--c-quiet)'>{item.shape}</td>
                  <td className='w-full max-w-0 truncate px-2 py-1 font-mono' title={item.value}>
                    {item.value}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
