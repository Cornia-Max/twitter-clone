import { useMemo, useState } from 'react';
import { dirname, vfs } from '@/kernel/vfs';
import { ContextMenu } from '@/ui/menu';
import { currentText, keyFor, useDisk } from '../../engine/docs';
import { hidden } from '../../engine/files';
import { inFolder, relative } from '../../engine/folders';
import { code, live } from '../../engine/state';
import { symbolsOf } from '../../engine/symbols';
import { openFile } from '../../engine/tabs';
import { FileIcon } from '../file-icon';
import { Icon } from '../icon';
import { MENU, MENU_ITEM } from '../kit';
import { SYMBOL } from '../symbol';
import { useSettled } from '../use';
import type { CodeSymbol } from '../../engine/symbols';
import type { Folder } from '../../engine/types';
import type { MenuEntry } from '@/ui/menu';

/** The symbols around a line, outermost first. */
export function around(symbols: CodeSymbol[], line: number): CodeSymbol[] {
  const out: CodeSymbol[] = [];
  for (const symbol of symbols) {
    if (symbol.line > line) break;
    out.length = Math.min(out.length, symbol.depth);
    out.push(symbol);
  }
  return out.filter(({ kind }) => kind !== 'variable');
}

/** Where the file is and where the caret is in it. Every part lists what lies beside it. */
export function Breadcrumbs({
  folder,
  path,
  focused
}: {
  folder: Folder;
  path: string;
  focused: boolean;
}): React.JSX.Element {
  const parts = relative(folder, path).split('/');
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuEntry[] } | null>(null);
  const file = useDisk(folder.volume, path);
  const { draft } = code.use((s) => ({ draft: s.drafts[keyFor(folder.volume, path)] }));
  const { line } = live.use((s) => ({ line: focused ? (s.cursor?.line ?? 1) : 1 }));
  const text = useSettled(draft?.text ?? file?.text ?? '', 300);
  const symbols = useMemo(() => symbolsOf(path, text), [path, text]);
  const shown = around(symbols, line);

  const open = async (event: React.MouseEvent, dir: string): Promise<void> => {
    const { left, bottom } = event.currentTarget.getBoundingClientRect();
    const list = async (at: string): Promise<MenuEntry[]> =>
      (await vfs.list(folder.volume, at))
        .filter((one) => !hidden(one.path))
        .sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'dir' ? -1 : 1))
        .map((one) => ({
          label: one.name,
          icon: one.type === 'dir' ? <Icon name='chevron-right' /> : <FileIcon name={one.name} />,
          onSelect: () =>
            one.type === 'dir'
              ? void list(one.path).then((items) => setMenu({ x: left, y: bottom, items }))
              : openFile(one.path, { preview: true })
        }));
    setMenu({ x: left, y: bottom, items: await list(dir) });
  };
  const openSymbols = async (event: React.MouseEvent): Promise<void> => {
    const { left, bottom } = event.currentTarget.getBoundingClientRect();
    const all = symbolsOf(path, await currentText(folder.volume, path));
    setMenu({
      x: left,
      y: bottom,
      items: all.slice(0, 200).map((symbol) => ({
        label: <span style={{ paddingLeft: symbol.depth * 12 }}>{symbol.name}</span>,
        icon: <Icon name={SYMBOL[symbol.kind][0]} className={SYMBOL[symbol.kind][1]} />,
        onSelect: () => openFile(path, { line: symbol.line, column: symbol.column })
      }))
    });
  };
  const button = 'flex shrink-0 items-center gap-1 hover:text-(--v-fg)';
  return (
    <nav
      aria-label='Breadcrumbs'
      className='flex h-[22px] shrink-0 items-center gap-1 overflow-x-auto bg-(--v-editor) px-4 text-[13px] whitespace-nowrap text-(--v-dim) [scrollbar-width:none] pointer-coarse:h-8'
    >
      {parts.map((part, i) => (
        <span key={i} className='flex items-center gap-1'>
          {i > 0 && <Icon name='chevron-right' size={14} className='opacity-70' />}
          <button
            type='button'
            className={button}
            onClick={(event) => void open(event, dirname(inFolder(folder, parts.slice(0, i + 1).join('/'))))}
          >
            {i === parts.length - 1 && <FileIcon name={part} size={15} />}
            {part}
          </button>
        </span>
      ))}
      {(shown.length ? shown : symbols.length ? [null] : []).map((symbol, i) => (
        <span key={i} className='flex items-center gap-1'>
          <Icon name='chevron-right' size={14} className='opacity-70' />
          <button type='button' className={button} onClick={(event) => void openSymbols(event)}>
            {symbol ? (
              <>
                <Icon name={SYMBOL[symbol.kind][0]} size={15} className={SYMBOL[symbol.kind][1]} />
                {symbol.name}
              </>
            ) : (
              '…'
            )}
          </button>
        </span>
      ))}
      <ContextMenu
        at={menu}
        onClose={() => setMenu(null)}
        items={menu?.items ?? []}
        className={`${MENU} max-h-80! overflow-y-auto!`}
        itemClassName={MENU_ITEM}
      />
    </nav>
  );
}
