import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { tryService } from '@/kernel/services';
import { TerminalPane, VSCODE_DARK, VSCODE_LIGHT } from '@/ui/terminal';
import { useKernel, useNotebook, useView } from './context';
import { VariablesTable } from './panels/variables';
import { FOCUS, IconButton, Note, Pill } from './parts';
import type { TerminalSession } from '@/contracts/runtime';
import type { Runtime } from '../engine/store';

/** One shell for each runtime, open until it is closed or the runtime ends. */
const shells = new Map<string, TerminalSession>();

function shellFor(runtime: Runtime): TerminalSession | null {
  const open = shells.get(runtime.id);
  if (open && open.status !== 'exited') return open;
  const session = tryService('terminals')?.open({
    machineId: runtime.machineId,
    volume: runtime.volume,
    cwd: runtime.custom ? '/workspace' : '/content',
    user: 'root',
    host: runtime.machineId.replace(/\W/g, '').slice(-12).toLowerCase()
  });
  if (session) shells.set(runtime.id, session);
  return session ?? null;
}

function Shell({ runtime }: { runtime: Runtime }): React.JSX.Element {
  const { theme, view } = useNotebook();
  const [session, setSession] = useState(() => shellFor(runtime));
  useEffect(
    () =>
      tryService('terminals')?.subscribe(() => {
        // "exit" closes the panel, like the window of any terminal.
        if (session?.status === 'exited') view.set({ bottom: null });
      }),
    [session, view]
  );
  if (!session)
    return (
      <div className='p-4'>
        <Note>The terminal could not be opened.</Note>
        <Pill tone='text' className='h-8' onClick={() => setSession(shellFor(runtime))}>
          Try again
        </Pill>
      </div>
    );
  const colours = theme === 'dark' ? VSCODE_DARK : VSCODE_LIGHT;
  return (
    <div className='h-full pl-3' style={{ background: colours.background }}>
      <TerminalPane session={session} theme={colours} fontSize={13} autoFocus />
    </div>
  );
}

const LEAST = 120;

export function BottomPanel(): React.JSX.Element | null {
  const { view, commands } = useNotebook();
  const bottom = useView((s) => s.bottom);
  const runtime = useKernel((s) => (s.phase === 'on' ? s.runtime : null));
  const [height, setHeight] = useState(260);
  const drag = useRef<{ y: number; height: number } | null>(null);
  if (!bottom) return null;
  const resize = (next: number): void => setHeight(Math.max(LEAST, Math.min(620, next)));
  return (
    <section
      aria-label={bottom === 'terminal' ? 'Terminal' : 'Variables'}
      className='relative flex shrink-0 flex-col border-t border-(--c-soft) bg-(--c-bar)'
      style={{ height, maxHeight: '60cqh' }}
    >
      <div
        role='separator'
        aria-orientation='horizontal'
        aria-label='Height'
        aria-valuenow={height}
        tabIndex={0}
        className={cn(
          'absolute inset-x-0 -top-1 z-10 h-2 cursor-row-resize touch-none focus-visible:bg-(--c-link)',
          FOCUS
        )}
        onKeyDown={(event) => {
          if (event.key === 'ArrowUp') resize(height + 24);
          if (event.key === 'ArrowDown') resize(height - 24);
        }}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { y: event.clientY, height };
        }}
        onPointerMove={(event) =>
          drag.current && resize(drag.current.height + drag.current.y - event.clientY)
        }
        onPointerUp={() => (drag.current = null)}
      />
      <div className='flex h-9 shrink-0 items-center px-3'>
        <h2 className='flex-1 text-sm font-medium'>{bottom === 'terminal' ? 'Terminal' : 'Variables'}</h2>
        <IconButton icon='close' label='Close panel' onClick={() => view.set({ bottom: null })} />
      </div>
      <div className='min-h-0 flex-1'>
        {bottom === 'variables' ? (
          <VariablesTable />
        ) : runtime ? (
          <Shell key={runtime.id} runtime={runtime} />
        ) : (
          <div className='px-4'>
            <Note>Connect to a runtime to use its terminal.</Note>
            <Pill tone='tonal' className='mt-3 h-9' onClick={() => commands().connect.run()}>
              Connect
            </Pill>
          </div>
        )}
      </div>
    </section>
  );
}
