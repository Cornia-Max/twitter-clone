import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { tryService } from '@/kernel/services';
import { openUrl } from '@/os/api';
import { TerminalPane, VSCODE_DARK } from '@/ui/terminal';
import { bindings } from '../../engine/commands';
import { relative, trouble } from '../../engine/folders';
import { pressOf } from '../../engine/keys';
import { code, DEFAULTS, live } from '../../engine/state';
import { openFile } from '../../engine/tabs';
import { closeTerminal, home, newTerminal } from '../../engine/terminal';
import { showPanel } from '../../engine/commands';
import { FileIcon } from '../file-icon';
import { Icon } from '../icon';
import { Badge, Button, Tool } from '../kit';
import type { Term } from '../../engine/state';
import type { Folder, PanelView } from '../../engine/types';
import type { Look } from '../theme';

const NONE: Term[] = [];

function Problems({ folder }: { folder: Folder | null }): React.JSX.Element {
  const { problems } = live.use((s) => ({ problems: s.problems }));
  const files = Object.entries(problems).filter(([, list]) => list.length);
  if (!files.length || !folder)
    return <p className='px-4 py-2 text-[13px]'>No problems have been detected in the workspace.</p>;
  return (
    <div className='thin-scrollbar h-full overflow-y-auto py-1 text-[13px]'>
      {files.map(([key, list]) => {
        const path = key.slice(folder.volume.length + 1);
        const inner = relative(folder, path);
        const name = inner.slice(inner.lastIndexOf('/') + 1);
        return (
          <div key={key}>
            <p className='flex h-[22px] items-center gap-1.5 px-3'>
              <Icon name='chevron-down' />
              <FileIcon name={name} />
              {name}
              <span className='truncate text-xs text-(--v-dim)'>{inner.slice(0, -name.length - 1)}</span>
              <Badge className='bg-(--v-button)! text-(--v-fg)!'>{list.length}</Badge>
            </p>
            {list.map((problem, i) => (
              <button
                key={i}
                type='button'
                onClick={() => openFile(path, { line: problem.line, column: problem.column })}
                className='flex min-h-[22px] w-full items-center gap-1.5 px-9 text-left hover:bg-(--v-hover) pointer-coarse:min-h-9'
              >
                <Icon
                  name={problem.severity === 'error' ? 'error' : 'warning'}
                  className={problem.severity === 'error' ? 'text-(--v-error)' : 'text-(--v-warning)'}
                />
                <span>{problem.message}</span>
                <span className='text-(--v-dim)'>{problem.source}</span>
                <span className='whitespace-nowrap text-(--v-dim)'>
                  [Ln {problem.line}, Col {problem.column ?? 1}]
                </span>
              </button>
            ))}
          </div>
        );
      })}
    </div>
  );
}

function Output(): React.JSX.Element {
  const { output, channel } = live.use((s) => ({ output: s.output, channel: s.channel }));
  const end = useRef<HTMLDivElement>(null);
  const lines = output.filter((line) => line.channel === channel);
  useEffect(() => void end.current?.scrollIntoView({ block: 'end' }), [lines.length]);
  return (
    <div className='thin-scrollbar h-full overflow-auto px-4 py-1 font-mono text-xs leading-[1.5] whitespace-pre-wrap select-text'>
      {lines.length ? (
        lines.map((line, i) => <div key={i}>{line.text}</div>)
      ) : (
        <span className='font-sans text-[13px] text-(--v-dim)'>
          Nothing yet. Every git command of the source control view is written down here.
        </span>
      )}
      <div ref={end} />
    </div>
  );
}

function useTerms(): number {
  const [round, setRound] = useState(0);
  useEffect(() => tryService('terminals')?.subscribe(() => setRound((n) => n + 1)), []);
  return round;
}

function Terminals({
  folder,
  look,
  narrow
}: {
  folder: Folder | null;
  look: Look;
  narrow: boolean;
}): React.JSX.Element {
  const { id } = folder ?? home();
  const { terms, active } = live.use((s) => ({ terms: s.terms[id] ?? NONE, active: s.activeTerm[id] }));
  const { size } = code.use((s) => ({ size: { ...DEFAULTS, ...s.settings }.terminalFontSize }));
  useTerms();
  const service = tryService('terminals');
  const front = terms.find((one) => one.id === active) ?? terms.at(-1);
  const session = front && service?.get(front.id);
  const down = trouble(folder);
  if (down && !session)
    return <p className='px-4 py-2 text-[13px]'>{down} Terminals come back when the machine does.</p>;
  if (!service)
    return <p className='px-4 py-2 text-[13px]'>Terminals need Termux. Install it to run commands here.</p>;
  return (
    <div className='flex h-full'>
      <div className='relative min-w-0 flex-1'>
        {session ? (
          <TerminalPane
            key={session.id}
            session={session}
            theme={look.terminal ?? VSCODE_DARK}
            fontSize={size}
            findable
            avoidKeyboard={false}
            // On a phone the keyboard would cover half of what was just opened.
            autoFocus={!narrow || !matchMedia('(pointer: coarse)').matches}
            className='size-full pl-3'
            onLink={openUrl}
            onKey={(event) => {
              // The editor keeps the shortcuts that no program in a terminal uses.
              const press = pressOf(event);
              return (
                event.type === 'keydown' &&
                !!press &&
                /shift\+|`|f\d|^ctrl\+(j|b)$/.test(press) &&
                bindings().has(press)
              );
            }}
          />
        ) : (
          <div className='grid h-full place-items-center'>
            <Button onClick={() => newTerminal()}>New Terminal</Button>
          </div>
        )}
      </div>
      {terms.length > 1 && (
        <div
          className={cn(
            'thin-scrollbar shrink-0 overflow-y-auto border-l border-(--v-line) py-1',
            narrow ? 'w-11' : 'w-40'
          )}
          role='tablist'
          aria-label='Terminals'
        >
          {terms.map((term) => {
            const one = service.get(term.id);
            const name = one ? one.foreground || 'bash' : term.name || 'bash';
            return (
              <div
                key={term.id}
                className={cn(
                  'group/term flex h-[22px] items-center gap-1.5 px-2 text-[13px] pointer-coarse:h-9',
                  term === front
                    ? 'bg-(--v-select) shadow-[inset_1px_0_var(--v-accent)]'
                    : 'hover:bg-(--v-hover)'
                )}
              >
                <button
                  type='button'
                  role='tab'
                  aria-selected={term === front}
                  onClick={() => live.set((s) => void (s.activeTerm[id] = term.id))}
                  className='flex min-w-0 flex-1 items-center gap-1.5 text-left'
                  title={name}
                >
                  <Icon name={one?.status === 'exited' ? 'debug-disconnect' : 'terminal-bash'} />
                  {!narrow && <span className='truncate'>{name}</span>}
                </button>
                {!narrow && (
                  <Tool
                    icon='trash'
                    label={`Kill ${name}`}
                    size={14}
                    className='size-5! opacity-0 group-hover/term:opacity-100'
                    onClick={() => closeTerminal(term.id)}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function Panel({
  folder,
  look,
  narrow,
  full,
  onFull
}: {
  folder: Folder | null;
  look: Look;
  narrow: boolean;
  full: boolean;
  onFull: () => void;
}): React.JSX.Element {
  const { panel } = code.use((s) => ({ panel: s.panel }));
  const { id } = folder ?? home();
  const { problems, channel, active, terms } = live.use((s) => ({
    problems: s.problems,
    channel: s.channel,
    active: s.activeTerm[id],
    terms: s.terms[id] ?? NONE
  }));
  const count = Object.values(problems).reduce((sum, list) => sum + list.length, 0);
  const tabs: [PanelView, string][] = [
    ['problems', 'Problems'],
    ['output', 'Output'],
    ['terminal', 'Terminal']
  ];
  const session = active ? tryService('terminals')?.get(active) : undefined;
  return (
    <section aria-label='Panel' className='flex h-full flex-col bg-(--v-chrome)'>
      <div className='flex h-[35px] shrink-0 items-center pr-2 pl-2'>
        <div role='tablist' className='flex h-full min-w-0 flex-1 overflow-x-auto [scrollbar-width:none]'>
          {tabs.map(([view, label]) => (
            <button
              key={view}
              type='button'
              role='tab'
              aria-selected={panel === view}
              onClick={() => showPanel(view)}
              className={cn(
                'mx-2.5 flex shrink-0 items-center gap-1.5 border-b text-[11px] uppercase',
                panel === view
                  ? 'border-(--v-accent) text-(--v-strong)'
                  : 'border-transparent text-(--v-dim) hover:text-(--v-fg)'
              )}
            >
              {label}
              {view === 'problems' && count > 0 && <Badge>{count}</Badge>}
            </button>
          ))}
        </div>
        {panel === 'terminal' && (
          <>
            {!narrow && session && terms.length < 2 && (
              <span className='mr-1 flex items-center gap-1 text-xs'>
                <Icon name='terminal-bash' />
                {session.foreground || 'bash'}
              </span>
            )}
            <Tool icon='add' label='New Terminal' onClick={() => newTerminal()} />
            <Tool
              icon='trash'
              label='Kill Terminal'
              disabled={!terms.length}
              onClick={() => closeTerminal(active ?? terms[0]?.id ?? '')}
            />
          </>
        )}
        {panel === 'output' && (
          <>
            <span className='rounded border border-(--v-input-line) px-2 text-xs leading-5'>{channel}</span>
            <Tool
              icon='clear-all'
              label='Clear Output'
              onClick={() =>
                live.set((s) => void (s.output = s.output.filter((line) => line.channel !== channel)))
              }
            />
          </>
        )}
        <Tool
          icon={full ? 'chevron-down' : 'chevron-up'}
          label={full ? 'Restore Panel Size' : 'Maximize Panel Size'}
          onClick={onFull}
        />
        <Tool icon='close' label='Hide Panel' onClick={() => code.set((s) => void (s.panelOpen = false))} />
      </div>
      <div className='min-h-0 flex-1'>
        {panel === 'problems' ? (
          <Problems folder={folder} />
        ) : panel === 'output' ? (
          <Output />
        ) : (
          <Terminals folder={folder} look={look} narrow={narrow} />
        )}
      </div>
    </section>
  );
}
