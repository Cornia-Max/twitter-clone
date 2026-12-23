import { useState } from 'react';
import cn from 'clsx';
import { Avatar } from '@/ui/avatar';
import { Menu } from '@/ui/menu';
import { openApp, openUrl } from '@/os/api';
import { signOut, useAccount } from '@/world/accounts';
import { RelativeTime } from '@/ui/format';
import { drivePath, routeOf } from '../engine/store';
import { ColabLogo, Icon } from './icons';
import { FOCUS, IconButton, MENU, MENU_ITEM, MENU_LINE, MENU_NARROW, Pill } from './parts';
import { useDoc, useNotebook, useView } from './context';
import type { MenuEntry } from '@/ui/menu';
import type { CommandId } from './commands';

type Row = CommandId | 'divider';
const MENUS: Record<string, Row[]> = {
  File: [
    'newNotebook',
    'openNotebook',
    'searchDrive',
    'uploadNotebook',
    'divider',
    'rename',
    'divider',
    'copyToDrive',
    'copyToGitHub',
    'divider',
    'save',
    'revisions',
    'info',
    'divider',
    'downloadIpynb',
    'downloadPy'
  ],
  Edit: [
    'undo',
    'redo',
    'divider',
    'selectAll',
    'cut',
    'copy',
    'paste',
    'deleteCells',
    'divider',
    'moveUp',
    'moveDown',
    'merge',
    'split',
    'toCode',
    'toText',
    'divider',
    'find',
    'divider',
    'notebookSettings',
    'clearOutputs'
  ],
  View: [
    'toc',
    'executed',
    'comments',
    'divider',
    'collapseAll',
    'expandAll',
    'divider',
    'toggleOutput',
    'toggleAllOutputs',
    'lineNumbers',
    'divider',
    'files',
    'secrets',
    'variables',
    'terminal'
  ],
  Insert: ['addCode', 'addCodeAbove', 'addText', 'addSection', 'divider', 'snippets'],
  Runtime: [
    'runAll',
    'runBefore',
    'runFocused',
    'runSelection',
    'runAfter',
    'divider',
    'interrupt',
    'restart',
    'restartRun',
    'disconnect',
    'factoryReset',
    'divider',
    'runtimeType',
    'customVm',
    'divider',
    'sessions',
    'resources'
  ],
  Tools: ['palette', 'divider', 'settings', 'shortcuts', 'divider', 'gemini', 'plans']
};

function useEntries(): (rows: Row[]) => MenuEntry[] {
  const { commands } = useNotebook();
  return (rows) => {
    const all = commands();
    return rows.map((row): MenuEntry => {
      if (row === 'divider') return 'divider';
      const { label, keys, run, disabled, checked } = all[row];
      return { label, hint: keys, onSelect: run, disabled, checked };
    });
  };
}

const HELP: MenuEntry[] = [
  { label: 'FAQ', onSelect: () => openUrl('https://research.google.com/colaboratory/faq.html') },
  {
    label: 'Report a bug',
    onSelect: () => openUrl('https://github.com/googlecolab/colabtools/issues')
  },
  {
    label: 'Ask a question on Stack Overflow',
    onSelect: () => openUrl('https://stackoverflow.com/questions/tagged/google-colaboratory')
  },
  'divider',
  {
    label: 'View terms of service',
    onSelect: () => openUrl('https://research.google.com/colaboratory/tos_v5.html')
  }
];

/** The menus of a wide window; on a phone they are one list behind the three lines. */
function MenuBar(): React.JSX.Element {
  // The entries are read again whenever a menu opens.
  const [, setOpened] = useState(0);
  const entries = useEntries();
  const button = (label: string) => (
    <button
      type='button'
      className={cn(
        'h-6 rounded px-2 text-sm font-medium whitespace-nowrap hover:bg-(--c-hover) @3xl:px-2',
        FOCUS
      )}
    >
      {label}
    </button>
  );
  return (
    <div role='menubar' className='-ml-2 flex h-6 items-center'>
      {Object.entries(MENUS).map(([name, rows]) => (
        <Menu
          key={name}
          trigger={button(name)}
          items={entries(rows)}
          align='start'
          className={cn(MENU, name === 'Insert' && 'w-[300px]')}
          itemClassName={MENU_ITEM}
          dividerClassName={MENU_LINE}
          onOpenChange={() => setOpened((n) => n + 1)}
          label={name}
        />
      ))}
      <Menu
        trigger={button('Help')}
        items={HELP}
        align='start'
        className={MENU_NARROW}
        itemClassName={MENU_ITEM}
        dividerClassName={MENU_LINE}
        label='Help'
      />
    </div>
  );
}

function PhoneMenu(): React.JSX.Element {
  const entries = useEntries();
  const [group, setGroup] = useState<string | null>(null);
  const items: MenuEntry[] = [...Object.keys(MENUS), 'Help'].map((name) => ({
    label: name,
    onSelect: () => setTimeout(() => setGroup(name), 0),
    hint: <Icon name='right' size={18} />
  }));
  return (
    <Menu
      trigger={<IconButton icon='menu' label='Menu' size={24} box={40} />}
      className={cn(MENU, 'w-[300px]')}
      itemClassName={cn(MENU_ITEM, 'min-h-11')}
      dividerClassName={MENU_LINE}
      label='Menu'
      onOpenChange={(open) => open && setGroup(null)}
    >
      {(close) =>
        group ? (
          <>
            <button
              type='button'
              className='flex h-11 w-full items-center gap-2 px-3 text-left font-medium'
              onClick={() => setGroup(null)}
            >
              <Icon name='back' size={20} /> {group}
            </button>
            {(group === 'Help' ? HELP : entries(MENUS[group])).map((entry, i) =>
              entry === 'divider' || !entry ? (
                <div key={i} className='my-1 h-px bg-(--c-soft)' />
              ) : (
                <button
                  key={i}
                  type='button'
                  role='menuitem'
                  disabled={entry.disabled}
                  className='flex min-h-11 w-full items-center gap-3 px-4 text-left hover:bg-(--c-hover) disabled:opacity-40'
                  onClick={() => {
                    close();
                    entry.onSelect();
                  }}
                >
                  <span className='flex-1'>{entry.label}</span>
                  {entry.checked && <Icon name='check' size={18} />}
                </button>
              )
            )}
          </>
        ) : (
          items.map(
            (entry, i) =>
              entry &&
              entry !== 'divider' && (
                <button
                  key={i}
                  type='button'
                  role='menuitem'
                  className='flex min-h-11 w-full items-center gap-3 px-4 text-left hover:bg-(--c-hover)'
                  onClick={entry.onSelect}
                >
                  <span className='flex-1'>{entry.label}</span>
                  {entry.hint}
                </button>
              )
          )
        )
      }
    </Menu>
  );
}

function Name(): React.JSX.Element {
  const { doc, view, navigate } = useNotebook();
  const title = useDoc((s) => s.title);
  const [draft, setDraft] = useState<string | null>(null);
  const editable = drivePath(doc.key) !== null;
  const save = async (): Promise<void> => {
    if (draft === null) return;
    const wanted = draft;
    setDraft(null);
    if (wanted.trim() === title) return;
    const result = await doc.rename(wanted);
    if ('error' in result) view.snack(result.error);
    else navigate(routeOf(result.key), { replace: true });
  };
  const shown = draft ?? title;
  return (
    <span className='relative inline-grid max-w-full min-w-0 text-lg leading-6'>
      <span aria-hidden className='invisible col-start-1 row-start-1 truncate px-1 whitespace-pre'>
        {shown || ' '}
      </span>
      <input
        data-notebook-name
        value={shown}
        readOnly={!editable}
        size={1}
        aria-label='Notebook name'
        spellCheck={false}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => void save()}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
          if (event.key === 'Escape') setDraft(null);
        }}
        className={cn(
          'col-start-1 row-start-1 w-full min-w-0 truncate rounded bg-transparent px-1 outline-none',
          editable && 'hover:shadow-[0_0_0_1px_var(--c-line)] focus:shadow-[0_0_0_2px_var(--c-link)]'
        )}
      />
    </span>
  );
}

function Saving(): React.JSX.Element | null {
  const { doc, commands } = useNotebook();
  const { saving, savedAt } = useDoc((s) => ({ saving: s.saving, savedAt: s.savedAt }));
  const quiet = 'truncate text-sm text-(--c-quiet)';
  if (saving === 'unsaved')
    return doc.key === 'gallery:welcome' ? null : (
      <button type='button' className={cn(quiet, 'underline')} onClick={() => commands().copyToDrive.run()}>
        Cannot save changes
      </button>
    );
  if (saving === 'failed')
    return (
      <button
        type='button'
        className={cn(quiet, 'text-(--c-error) underline')}
        onClick={() => commands().save.run()}
      >
        Could not save. Try again
      </button>
    );
  return (
    <button
      type='button'
      className={cn(quiet, 'hover:underline')}
      title='Revision history'
      onClick={() => commands().revisions.run()}
    >
      {saving === 'saved' ? 'All changes saved' : 'Saving…'}
      {saving === 'saved' && savedAt && (
        <span className='sr-only'>
          {' '}
          <RelativeTime at={savedAt} />
        </span>
      )}
    </button>
  );
}

export function AccountButton(): React.JSX.Element {
  const account = useAccount('google');
  const { view } = useNotebook();
  if (!account)
    return (
      <Pill className='px-5' onClick={() => view.open('sign-in')}>
        Sign in
      </Pill>
    );
  return (
    <Menu
      align='end'
      className={cn(MENU, 'w-[300px]')}
      itemClassName={cn(MENU_ITEM, 'min-h-10')}
      dividerClassName={MENU_LINE}
      label='Google Account'
      trigger={
        <button
          type='button'
          aria-label={`Google Account: ${account.displayName}`}
          className={cn('grid size-10 place-items-center rounded-full', FOCUS)}
        >
          <Avatar src={account.avatarUrl} name={account.displayName} size={32} />
        </button>
      }
      items={[
        {
          label: account.displayName,
          description: account.email,
          onSelect: () => openUrl('https://myaccount.google.com/')
        },
        'divider',
        { label: 'Google Drive files', onSelect: () => openApp('files', '/?volume=drive&path=%2F') },
        { label: 'Sign out', onSelect: () => signOut('google') }
      ]}
    />
  );
}

export function Header(): React.JSX.Element {
  const { doc, commands } = useNotebook();
  const starred = useDoc((s) => Boolean((s.metadata.colab as { starred?: boolean } | undefined)?.starred));
  const hidden = useView((s) => s.headerHidden);
  if (hidden) return <></>;
  const inDrive = drivePath(doc.key) !== null;
  return (
    <header className='flex h-14 shrink-0 items-center @3xl:h-16'>
      <div className='@3xl:hidden'>
        <PhoneMenu />
      </div>
      <button
        type='button'
        aria-label='Open notebook'
        className={cn('ml-4 hidden size-11 shrink-0 place-items-center rounded-full @3xl:grid', FOCUS)}
        onClick={() => commands().openNotebook.run()}
      >
        <ColabLogo size={40} />
      </button>
      <div className='min-w-0 flex-1 @3xl:mt-1.5 @3xl:ml-2.5'>
        <div className='flex min-w-0 items-center gap-1 @3xl:h-6'>
          <span className='shrink-0 @3xl:hidden'>
            <ColabLogo size={26} />
          </span>
          <Name />
          {inDrive && (
            <IconButton
              icon={starred ? 'starSolid' : 'star'}
              label={starred ? 'Remove star' : 'Star this notebook'}
              size={18}
              box={26}
              className={cn('hidden @md:grid', starred && 'text-[#f9ab00]')}
              aria-pressed={starred}
              onClick={() => {
                const { metadata } = doc.get();
                doc.setMetadata({ ...metadata, colab: { ...(metadata.colab as object), starred: !starred } });
              }}
            />
          )}
        </div>
        <div className='hidden min-w-0 items-center gap-3 pl-1 @3xl:flex'>
          <MenuBar />
          <Saving />
        </div>
        <div className='pl-8 text-xs leading-4 @3xl:hidden'>
          <Saving />
        </div>
      </div>
      <div className='flex shrink-0 items-center gap-1 pr-2 @3xl:gap-3 @3xl:pr-5'>
        <span className='hidden @3xl:block'>
          <IconButton
            icon='comment'
            label='Comments'
            size={22}
            box={40}
            onClick={() => commands().comments.run()}
          />
        </span>
        <IconButton
          icon='settings'
          label='Settings'
          size={24}
          box={40}
          onClick={() => commands().settings.run()}
        />
        <Pill
          tone='tonal'
          className='h-10 @max-3xl:w-10 @max-3xl:px-0! @3xl:px-4.5'
          aria-label='Share'
          onClick={() => commands().share.run()}
        >
          <Icon name='link' size={22} />
          <span className='hidden @3xl:inline'>Share</span>
        </Pill>
        <AccountButton />
      </div>
    </header>
  );
}
