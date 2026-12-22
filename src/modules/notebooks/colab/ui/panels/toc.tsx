import cn from 'clsx';
import { Menu } from '@/ui/menu';
import { headingsOf, sectionCells } from '../../engine/cells';
import { runCells } from '../commands';
import { useDoc, useNotebook, useView } from '../context';
import { Icon } from '../icons';
import { FOCUS, IconButton, MENU, MENU_ITEM, Note, PanelTitle } from '../parts';

export function TocPanel(): React.JSX.Element {
  const context = useNotebook();
  const { view, doc } = context;
  const cells = useDoc((s) => s.cells);
  const current = useView((s) => s.current);
  const headings = headingsOf(cells);
  const top = Math.min(...headings.map(({ level }) => level), 6);
  const at = cells.findIndex(({ id }) => id === current);
  const active = headings.findLast(({ cellId }) => cells.findIndex(({ id }) => id === cellId) <= at);
  return (
    <>
      <PanelTitle onClose={() => view.set({ left: null })}>Table of contents</PanelTitle>
      <div className='min-h-0 flex-1 overflow-y-auto px-5 pb-6'>
        {headings.length === 0 && (
          <Note className='mb-3'>
            Headings of your text cells show up here. Start one with # to make a section.
          </Note>
        )}
        <ul className='border-l-2 border-(--c-soft)'>
          {headings.map((heading, i) => {
            const on = heading === active;
            return (
              <li
                key={i}
                className={cn(
                  'group/row -ml-0.5 flex h-[29px] items-center border-l-2',
                  on ? 'border-(--c-link)' : 'border-transparent'
                )}
              >
                <button
                  type='button'
                  onClick={() => view.reveal(heading.cellId)}
                  style={{ paddingLeft: 20 + Math.min(4, heading.level - top) * 12 }}
                  className={cn(
                    'h-full min-w-0 flex-1 truncate rounded text-left text-sm font-medium',
                    on ? 'text-(--c-link)' : 'text-(--c-quiet)',
                    FOCUS
                  )}
                >
                  {heading.text}
                </button>
                <span
                  className={cn(
                    'flex',
                    !on && 'opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100'
                  )}
                >
                  <IconButton
                    icon='play'
                    label={`Run cells in ${heading.text}`}
                    box={28}
                    onClick={() =>
                      runCells(
                        context,
                        sectionCells(cells, heading.cellId)
                          .filter((cell) => cell.type === 'code')
                          .map(({ id }) => id)
                      )
                    }
                  />
                  <Menu
                    align='end'
                    label='Section actions'
                    className={cn(MENU, 'w-[220px]')}
                    itemClassName={MENU_ITEM}
                    trigger={<IconButton icon='more' label='Section actions' box={28} />}
                    items={[
                      { label: 'Collapse or expand', onSelect: () => view.toggleSection(heading.cellId) },
                      {
                        label: 'Delete section',
                        onSelect: () =>
                          view.remove([
                            heading.cellId,
                            ...sectionCells(cells, heading.cellId).map(({ id }) => id)
                          ])
                      }
                    ]}
                  />
                </span>
              </li>
            );
          })}
        </ul>
        <button
          type='button'
          onClick={() => view.edit(view.insertAt(doc.get().cells.length, 'markdown', '# New Section'))}
          className={cn(
            'mt-3 ml-4 flex h-8 items-center gap-2.5 rounded px-1 text-sm font-medium text-(--c-link)',
            FOCUS
          )}
        >
          <Icon name='add' size={20} /> Section
        </button>
      </div>
    </>
  );
}
