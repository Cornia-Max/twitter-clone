import cn from 'clsx';
import { Menu } from '@/ui/menu';
import { drivePath } from '../engine/store';
import { ConnectButton } from './connect';
import { Icon } from './icons';
import { FOCUS, IconButton, MENU, MENU_ITEM, MENU_LINE } from './parts';
import { useDoc, useNotebook, useView } from './context';
import type { IconName } from './icons';

function Tool({
  icon,
  children,
  onClick,
  disabled,
  className
}: {
  icon?: IconName;
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  className?: string;
}): React.JSX.Element {
  return (
    <button
      type='button'
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'flex h-8 shrink-0 items-center gap-[5px] rounded-full px-1.5 text-sm whitespace-nowrap hover:bg-(--c-hover) disabled:opacity-40',
        FOCUS,
        className
      )}
    >
      {icon && <Icon name={icon} size={18} />}
      {children}
    </button>
  );
}

export function Toolbar(): React.JSX.Element {
  const { doc, commands } = useNotebook();
  const hidden = useView((s) => s.headerHidden);
  const hasCode = useDoc((s) => s.cells.some((cell) => cell.type === 'code'));
  const all = commands();
  const entry = (
    id: 'runAll' | 'runBefore' | 'runFocused' | 'runSelection' | 'runAfter' | 'interrupt' | 'restart'
  ) => ({
    label: all[id].label,
    hint: all[id].keys,
    onSelect: () => commands()[id].run(),
    disabled: all[id].disabled
  });
  return (
    <div
      className={cn(
        'mx-2 flex h-10 shrink-0 items-center rounded-full bg-(--c-bar) @3xl:mx-3',
        hidden && 'mt-2'
      )}
    >
      <div className='flex min-w-0 flex-1 [scrollbar-width:none] items-center overflow-x-auto rounded-l-full pl-2'>
        <Tool
          icon='search'
          className='mr-[5px] bg-(--c-card) pr-2 hover:brightness-95 @max-2xl:pr-1'
          onClick={() => commands().palette.run()}
        >
          <span className='@max-2xl:sr-only'>Commands</span>
        </Tool>
        <Tool icon='add' onClick={() => commands().addCode.run()}>
          Code
        </Tool>
        <Tool icon='add' className='ml-1.5' onClick={() => commands().addText.run()}>
          Text
        </Tool>
        <span className='mx-1.5 h-5 w-px shrink-0 bg-(--c-line)' />
        <Tool icon='play' disabled={!hasCode} onClick={() => commands().runAll.run()}>
          Run all
        </Tool>
        <Menu
          label='Run options'
          className={MENU}
          itemClassName={MENU_ITEM}
          dividerClassName={MENU_LINE}
          trigger={
            <button
              type='button'
              aria-label='Run options'
              className={cn(
                'grid size-8 shrink-0 place-items-center rounded-full hover:bg-(--c-hover)',
                FOCUS
              )}
            >
              <Icon name='dropdown' size={20} />
            </button>
          }
          items={[
            entry('runAll'),
            entry('runBefore'),
            entry('runFocused'),
            entry('runSelection'),
            entry('runAfter'),
            'divider',
            entry('interrupt'),
            entry('restart')
          ]}
        />
        {!drivePath(doc.key) && <Tool onClick={() => commands().copyToDrive.run()}>Copy to Drive</Tool>}
      </div>
      <ConnectButton />
      <IconButton
        icon={hidden ? 'down' : 'up'}
        label={hidden ? 'Show header' : 'Hide header'}
        className='mr-1.5 @max-3xl:hidden'
        onClick={() => commands().header.run()}
      />
    </div>
  );
}
