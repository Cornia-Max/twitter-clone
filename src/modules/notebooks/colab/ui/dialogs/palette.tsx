import { useState } from 'react';
import cn from 'clsx';
import { Dialog } from '@/ui/dialog';
import { useNotebook } from '../context';

export function PaletteDialog(): React.JSX.Element {
  const { view, commands } = useNotebook();
  const [query, setQuery] = useState('');
  const [at, setAt] = useState(0);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = Object.entries(commands()).filter(
    ([, command]) =>
      !command.quiet && !command.disabled && words.every((word) => command.label.toLowerCase().includes(word))
  );
  const close = (): void => view.set({ dialog: null });
  const run = (i: number): void => {
    const command = shown[i]?.[1];
    if (!command) return;
    close();
    // The palette gives the focus back first.
    setTimeout(command.run, 0);
  };
  return (
    <Dialog
      open
      label='Command palette'
      placement='top'
      onClose={close}
      backdropClassName='bg-black/20'
      className='flex max-h-[70cqh] w-[500px] max-w-full flex-col rounded-lg bg-(--c-card) text-(--c-text) shadow-2xl'
    >
      <input
        autoFocus
        role='combobox'
        aria-expanded
        aria-controls='colab-commands'
        aria-label='Search for a command'
        placeholder='Search for a command'
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setAt(0);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') run(at);
          else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            const next =
              (at + (event.key === 'ArrowDown' ? 1 : -1) + shown.length) % Math.max(1, shown.length);
            setAt(next);
            document.getElementById(`colab-command-${next}`)?.scrollIntoView({ block: 'nearest' });
          }
        }}
        className='h-12 shrink-0 border-b border-(--c-soft) bg-transparent px-4 text-sm outline-none'
      />
      <ul id='colab-commands' role='listbox' className='min-h-0 flex-1 overflow-y-auto py-2'>
        {shown.map(([id, command], i) => (
          <li
            key={id}
            id={`colab-command-${i}`}
            role='option'
            aria-selected={i === at}
            onPointerMove={() => setAt(i)}
            onClick={() => run(i)}
            className={cn(
              'flex min-h-9 cursor-pointer items-center justify-between gap-4 px-4 text-sm',
              i === at && 'bg-(--c-hover)'
            )}
          >
            {command.label}
            <span className='shrink-0 text-xs text-(--c-quiet)'>{command.keys}</span>
          </li>
        ))}
        {!shown.length && <li className='px-4 py-2 text-sm text-(--c-quiet)'>No matching commands</li>}
      </ul>
    </Dialog>
  );
}
