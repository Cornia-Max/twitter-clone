import cn from 'clsx';
import { Icon } from './icons';
import { FOCUS } from './parts';
import { useNotebook, useView } from './context';
import type { IconName } from './icons';
import type { LeftPanel } from './view';

export const PANELS: { id: LeftPanel; icon: IconName; label: string }[] = [
  { id: 'toc', icon: 'toc', label: 'Table of contents' },
  { id: 'find', icon: 'find', label: 'Find and replace' },
  { id: 'snippets', icon: 'code', label: 'Code snippets' },
  { id: 'variables', icon: 'inspect', label: 'Data inspector' },
  { id: 'secrets', icon: 'key', label: 'Secrets' },
  { id: 'files', icon: 'folder', label: 'Files' }
];

/** Down the left side; along the bottom on a phone, where the space above it belongs to the code. */
export function Rail({ bottom }: { bottom?: boolean }): React.JSX.Element {
  const { view } = useNotebook();
  const open = useView((s) => s.left);
  return (
    <nav
      aria-label='Panels'
      className={cn(
        'flex shrink-0 gap-1',
        bottom ? 'items-center' : 'w-12 flex-col self-start rounded-3xl bg-(--c-bar) p-1 py-2'
      )}
    >
      {PANELS.map(({ id, icon, label }) => (
        <button
          key={id}
          type='button'
          aria-label={label}
          title={label}
          aria-pressed={open === id}
          onClick={() => view.set({ left: open === id ? null : id })}
          className={cn(
            'grid size-10 place-items-center rounded-full',
            open === id ? 'bg-(--c-rail) text-(--c-on-rail)' : 'hover:bg-(--c-hover)',
            FOCUS
          )}
        >
          <Icon name={icon} size={24} />
        </button>
      ))}
    </nav>
  );
}
