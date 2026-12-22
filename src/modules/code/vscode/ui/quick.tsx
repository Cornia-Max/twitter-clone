import { useEffect, useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import { Dialog } from '@/ui/dialog';
import { answer, asking, dismiss } from '../engine/ask';
import { COMMANDS, keysOf, run } from '../engine/commands';
import { currentText } from '../engine/docs';
import { heavy } from '../engine/files';
import { relative } from '../engine/folders';
import { keyCaps } from '../engine/keys';
import { code } from '../engine/state';
import { symbolsOf } from '../engine/symbols';
import { activePath, openFile } from '../engine/tabs';
import { fuzzy, lettersIn } from '../../fuzzy';
import { FileIcon } from './file-icon';
import { Icon } from './icon';
import { Button, Field, KeyCaps } from './kit';
import { useTree } from './side/explorer';
import { SYMBOL } from './symbol';
import type { ReactNode } from 'react';
import type { Asking } from '../engine/ask';
import type { Folder } from '../engine/types';

interface Line {
  key: string;
  label: ReactNode;
  description?: string;
  detail?: string;
  icon?: ReactNode;
  group?: string;
  hint?: ReactNode;
  go: () => void;
}

/** A file name with the letters that were typed in bold. */
function Marked({ text, at }: { text: string; at: number[] }): React.JSX.Element {
  const hit = new Set(at);
  return (
    <>
      {[...text].map((letter, i) =>
        hit.has(i) ? (
          <b key={i} className='text-(--v-link)'>
            {letter}
          </b>
        ) : (
          letter
        )
      )}
    </>
  );
}

const SHOWN = 100;

function useLines(now: Asking, text: string, folder: Folder | null): Line[] {
  const files = useTree(now.kind === 'open' ? folder : null);
  const { recentCommands, recentFiles, keys } = code.use((s) => ({
    recentCommands: s.recentCommands,
    recentFiles: s.recentFiles[folder?.id ?? ''],
    keys: s.keys
  }));
  const front = activePath();
  const [source, setSource] = useState('');
  useEffect(() => {
    if (now.kind === 'open' && folder && front)
      void currentText(folder.volume, front).then(setSource, () => setSource(''));
  }, [now.kind, folder, front]);
  return useMemo((): Line[] => {
    if (now.kind === 'pick') {
      const wanted = text.trim().toLowerCase();
      const typed = wanted ? now.typed?.(text) : null;
      const matching = now.items.filter(
        (item) =>
          item.always || !wanted || `${item.label} ${item.description ?? ''}`.toLowerCase().includes(wanted)
      );
      return [...(typed ? [typed] : []), ...matching].map((item, i) => ({
        key: String(i),
        label: item.label,
        description: item.description,
        detail: item.detail,
        group: item.group,
        icon: item.icon && <Icon name={item.icon} />,
        go: () => answer(item.value)
      }));
    }
    if (now.kind !== 'open') return [];
    if (text.startsWith('>')) {
      const wanted = text.slice(1).trim();
      const usable = COMMANDS.filter(({ when, id }) => id !== 'palette' && (!when || when()));
      const names = usable.map(({ category, title }) => (category ? `${category}: ${title}` : title));
      const line = (id: string, label: ReactNode, group?: string): Line => ({
        key: id,
        label,
        group,
        hint: <KeyCaps caps={keyCaps(keysOf(id, keys))} />,
        go: () => {
          dismiss();
          run(id);
        }
      });
      if (!wanted) {
        const recent = recentCommands.filter((id) => usable.some((one) => one.id === id)).slice(0, 5);
        const all = usable
          .map(({ id }, i) => ({ id, name: names[i] }))
          .sort((a, b) => a.name.localeCompare(b.name));
        const nameOf = (id: string): string => all.find((one) => one.id === id)?.name ?? '';
        return [
          ...recent.map((id) => line(id, nameOf(id), 'recently used')),
          ...all
            .filter(({ id }) => !recent.includes(id))
            .map(({ id, name }) => line(id, name, recent.length ? 'other commands' : undefined))
        ];
      }
      return fuzzy(names, wanted, SHOWN).map((name) =>
        line(usable[names.indexOf(name)].id, <Marked text={name} at={lettersIn(name, wanted)} />)
      );
    }
    if (text.startsWith(':')) {
      const [line, column] = text.slice(1).split(/[:,]/).map(Number);
      const total = source.split('\n').length;
      return front
        ? [
            {
              key: 'line',
              label: line
                ? `Go to line ${Math.min(line, total)}${column ? `, column ${column}` : ''}.`
                : `Type a line number between 1 and ${total} to navigate to.`,
              go: () => {
                dismiss();
                if (line) openFile(front, { line, column });
              }
            }
          ]
        : [{ key: 'none', label: 'Open a text editor first to go to a line.', go: dismiss }];
    }
    if (text.startsWith('@')) {
      if (!front)
        return [
          {
            key: 'none',
            label: 'To go to a symbol, first open a text editor with symbol information.',
            go: dismiss
          }
        ];
      const wanted = text.slice(1).trim().toLowerCase();
      return symbolsOf(front, source)
        .filter(({ name }) => name.toLowerCase().includes(wanted))
        .slice(0, 300)
        .map((symbol, i) => ({
          key: String(i),
          label: <span style={{ paddingLeft: wanted ? 0 : symbol.depth * 12 }}>{symbol.name}</span>,
          icon: <Icon name={SYMBOL[symbol.kind][0]} className={SYMBOL[symbol.kind][1]} />,
          hint: <span className='text-xs text-(--v-dim)'>{symbol.line}</span>,
          go: () => {
            dismiss();
            openFile(front, {
              line: symbol.line,
              column: symbol.column,
              endColumn: symbol.column + symbol.name.length
            });
          }
        }));
    }
    if (!folder) return [];
    const inner = (files ?? [])
      .filter(({ type }) => type === 'file')
      .map(({ path }) => relative(folder, path))
      .filter((path) => !heavy(path));
    // 'main.py:12' opens the file at that line.
    const [wanted, at] = text.trim().split(/:(?=\d*$)/);
    const line = (path: string, label: ReactNode, group?: string): Line => {
      const name = path.slice(path.lastIndexOf('/') + 1);
      return {
        key: path,
        label,
        description: path.slice(0, -name.length - 1),
        icon: <FileIcon name={name} />,
        group,
        go: () => {
          dismiss();
          openFile(`${folder.root === '/' ? '' : folder.root}/${path}`, { line: Number(at) || undefined });
        }
      };
    };
    const short = (path: string): string => path.slice(path.lastIndexOf('/') + 1);
    if (!wanted) {
      const recent = (recentFiles ?? [])
        .map((path) => relative(folder, path))
        .filter((path) => inner.includes(path));
      return [
        ...recent.map((path) => line(path, short(path), 'recently opened')),
        ...inner
          .filter((path) => !recent.includes(path))
          .slice(0, 40)
          .map((path) => line(path, short(path), recent.length ? 'files' : undefined))
      ];
    }
    return fuzzy(inner, wanted, SHOWN).map((path) =>
      line(path, <Marked text={short(path)} at={lettersIn(short(path), wanted)} />)
    );
  }, [now, text, files, folder, front, source, recentCommands, recentFiles, keys]);
}

function QuickPick({
  now,
  folder
}: {
  now: Asking & { kind: 'pick' | 'open' };
  folder: Folder | null;
}): React.JSX.Element {
  const [text, setText] = useState(now.kind === 'open' ? now.text : '');
  const [at, setAt] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const lines = useLines(now, text, folder);
  const current = Math.min(at, lines.length - 1);
  useEffect(() => {
    list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  }, [current]);
  const placeholder =
    now.kind === 'pick'
      ? now.placeholder
      : 'Search files by name (append : to go to line or @ to go to symbol)';
  return (
    <>
      {now.kind === 'pick' && now.title && (
        <p className='pt-1.5 text-center text-xs text-(--v-dim)'>{now.title}</p>
      )}
      <div className='p-1.5'>
        <Field
          autoFocus
          value={text}
          onChange={(next) => {
            setText(next);
            setAt(0);
          }}
          onFocus={(event) => event.target.setSelectionRange(text.length, text.length)}
          placeholder={placeholder}
          aria-label={placeholder}
          role='combobox'
          aria-expanded
          aria-controls='vscode-quick'
          onKeyDown={(event) => {
            const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 12, PageUp: -12 }[event.key];
            if (step && lines.length) {
              event.preventDefault();
              setAt(
                Math.abs(step) === 1
                  ? (current + step + lines.length) % lines.length
                  : Math.min(lines.length - 1, Math.max(0, current + step))
              );
            }
            if (event.key === 'Enter') {
              event.preventDefault();
              lines[current]?.go();
            }
          }}
        />
      </div>
      <div
        ref={list}
        id='vscode-quick'
        role='listbox'
        className='thin-scrollbar max-h-[min(440px,60cqh)] overflow-y-auto pb-1.5'
      >
        {lines.map((line, i) => (
          <div key={line.key} className='px-1.5'>
            {line.group && line.group !== lines[i - 1]?.group && (
              <p
                className={cn(
                  'px-2 pt-1 text-right text-xs text-(--v-link)',
                  i > 0 && 'mt-1 border-t border-(--v-widget-line)'
                )}
              >
                {line.group}
              </p>
            )}
            <button
              type='button'
              role='option'
              tabIndex={-1}
              aria-selected={i === current}
              onClick={line.go}
              className={cn(
                'flex min-h-[22px] w-full items-center gap-1.5 rounded-[3px] px-2 text-left text-[13px] pointer-coarse:min-h-10',
                i === current ? 'bg-(--v-focus) text-(--v-on-focus)' : 'hover:bg-(--v-hover)'
              )}
            >
              {line.icon}
              <span className='min-w-0 flex-1 truncate'>
                {line.label}
                {line.description && <span className='ml-2 text-xs opacity-70'>{line.description}</span>}
                {line.detail && <span className='block text-xs opacity-70'>{line.detail}</span>}
              </span>
              {line.hint}
            </button>
          </div>
        ))}
        {!lines.length && (
          <p className='px-3.5 py-1 text-[13px]'>
            {now.kind === 'open' && !folder && !text
              ? 'Open a folder to find its files, or type > for commands.'
              : 'No matching results'}
          </p>
        )}
      </div>
    </>
  );
}

function QuickInput({ now }: { now: Asking & { kind: 'input' } }): React.JSX.Element {
  const [text, setText] = useState(now.value);
  const [tried, setTried] = useState(false);
  const problem = now.problem?.(text) ?? null;
  const enter = (): void => {
    if (problem) setTried(true);
    else answer(text.trim());
  };
  return (
    <div className='space-y-1.5 p-1.5'>
      {now.title && <p className='text-center text-xs text-(--v-dim)'>{now.title}</p>}
      <div className='flex gap-1.5'>
        <Field
          autoFocus
          value={text}
          onChange={setText}
          onEnter={enter}
          placeholder={now.placeholder}
          aria-label={now.prompt ?? now.placeholder ?? 'Input'}
          bad={!!problem && (tried || !!text)}
          type={now.secret ? 'password' : 'text'}
          boxClassName='flex-1'
        />
        <Button className='pointer-fine:hidden' onClick={enter}>
          OK
        </Button>
      </div>
      {problem && (tried || text) ? (
        <p className='border border-(--v-error) px-2 py-1 text-[13px]'>{problem}</p>
      ) : (
        <p className='px-2 pb-1 text-[13px]'>
          {now.prompt
            ? `${now.prompt} (Press ‘Enter’ to confirm or ‘Escape’ to cancel)`
            : 'Press ‘Enter’ to confirm or ‘Escape’ to cancel'}
        </p>
      )}
    </div>
  );
}

const SEVERITY = {
  info: ['info', 'text-(--v-link)'],
  warning: ['warning', 'text-(--v-warning)'],
  error: ['error', 'text-(--v-error)']
} as const;

/** Whatever wants an answer: the palette, a list, a field, or a box with buttons. One at a time. */
export function Quick({ folder }: { folder: Folder | null }): React.JSX.Element {
  const { now, round } = asking.use((s) => ({ now: s.now, round: s.round }));
  const box = now?.kind === 'box' ? now : null;
  const line = now && now.kind !== 'box' ? now : null;
  return (
    <>
      <Dialog
        open={!!line}
        onClose={dismiss}
        label={line?.kind === 'open' && line.text.startsWith('>') ? 'Command Palette' : 'Quick input'}
        placement='top'
        backdropClassName='bg-transparent'
        className='-mt-[5cqh] w-[600px] max-w-full overflow-hidden rounded-lg border border-(--v-widget-line) bg-(--v-widget) text-(--v-fg) shadow-[0_0_12px_rgb(0_0_0/.4)]'
      >
        {line &&
          (line.kind === 'input' ? (
            <QuickInput key={round} now={line} />
          ) : (
            <QuickPick key={round} now={line} folder={folder} />
          ))}
      </Dialog>
      <Dialog
        open={!!box}
        onClose={dismiss}
        role='alertdialog'
        label={box?.text ?? ''}
        className='w-[450px] max-w-full rounded-lg border border-(--v-widget-line) bg-(--v-widget) p-4 text-[13px] text-(--v-fg) shadow-2xl'
      >
        {box && (
          <>
            <div className='flex gap-3.5'>
              <Icon name={SEVERITY[box.severity][0]} size={34} className={SEVERITY[box.severity][1]} />
              <div className='min-w-0 flex-1 [overflow-wrap:anywhere]'>
                <p className='text-[15px] leading-snug'>{box.text}</p>
                {box.detail && (
                  <p className='mt-2.5 max-h-60 overflow-y-auto whitespace-pre-line'>{box.detail}</p>
                )}
              </div>
            </div>
            <div className='mt-5 flex flex-wrap justify-end gap-2'>
              {box.buttons.map((label, i) => (
                <Button key={label} autoFocus={i === 0} quiet={i > 0} onClick={() => answer(label)}>
                  {label}
                </Button>
              ))}
              <Button quiet onClick={dismiss}>
                Cancel
              </Button>
            </div>
          </>
        )}
      </Dialog>
    </>
  );
}
