import cn from 'clsx';
import { openApp } from '@/os/api';
import { Menu, MenuItems } from '@/ui/menu';
import { languageOf } from '@/ui/code-language';
import { signOut } from '@/world/accounts';
import { SERVICE, useMe } from '../../github/engine/account';
import { quickOpen } from '../engine/ask';
import { command, keysOf, run, showPanel, showSide } from '../engine/commands';
import { trouble } from '../engine/folders';
import { keyText } from '../engine/keys';
import { scm, useScm } from '../engine/scm';
import { code, DEFAULTS, live } from '../engine/state';
import { activePath, step } from '../engine/tabs';
import { Icon } from './icon';
import { MENU, MENU_ITEM, Tool } from './kit';
import { useDisk } from '../engine/docs';
import type { ReactNode } from 'react';
import type { CodiconName } from './icon';
import type { Folder, SideView } from '../engine/types';
import type { MenuEntry } from '@/ui/menu';

const DIVIDER = 'my-1 h-px bg-(--v-widget-line)';

/** Menu lines straight from the commands; '-' draws a line. */
const lines = (ids: string[]): MenuEntry[] =>
  ids.map((id) => {
    const found = command(id);
    return found
      ? {
          label: found.title,
          hint: keyText(keysOf(id)),
          disabled: !!found.when && !found.when(),
          onSelect: () => run(id)
        }
      : 'divider';
  });
const MENUS: [string, string[]][] = [
  [
    'File',
    [
      'file.new',
      'file.newFolder',
      '-',
      'file.openFolder',
      'file.recent',
      'file.clone',
      '-',
      'file.save',
      'file.saveAll',
      'file.revert',
      '-',
      'file.upload',
      'file.uploadFolder',
      'file.download',
      'file.downloadFolder',
      '-',
      'file.close',
      'file.closeAll',
      'file.closeFolder'
    ]
  ],
  [
    'Edit',
    [
      'edit.undo',
      'edit.redo',
      '-',
      'edit.cut',
      'edit.copy',
      'edit.paste',
      '-',
      'edit.find',
      'edit.findInFiles',
      'edit.replaceInFiles',
      '-',
      'edit.comment',
      'edit.blockComment',
      'edit.format'
    ]
  ],
  [
    'Selection',
    [
      'select.all',
      'select.next',
      '-',
      'select.copyUp',
      'select.copyDown',
      'select.moveUp',
      'select.moveDown',
      'select.deleteLine'
    ]
  ],
  [
    'View',
    [
      'palette',
      '-',
      'view.explorer',
      'view.search',
      'view.scm',
      'view.run',
      'view.remote',
      'view.extensions',
      '-',
      'view.problems',
      'view.output',
      'terminal.toggle',
      '-',
      'view.preview',
      'view.split',
      'view.wrap',
      'view.minimap',
      '-',
      'view.zoomIn',
      'view.zoomOut',
      'view.zoomReset'
    ]
  ],
  ['Go', ['go.file', 'go.symbol', 'go.definition', 'go.line', '-', 'go.next', 'go.previous']],
  ['Run', ['run.file', 'run.deploy']],
  ['Terminal', ['terminal.new', 'terminal.here', 'terminal.kill', '-', 'run.file']],
  ['Help', ['help.welcome', 'palette', 'prefs.keys', 'prefs.settings', 'prefs.theme']]
];

export function TitleBar({ folder, narrow }: { folder: Folder | null; narrow: boolean }): React.JSX.Element {
  const { sideOpen, panelOpen, chatOpen } = code.use((s) => ({
    sideOpen: s.sideOpen,
    panelOpen: s.panelOpen,
    chatOpen: s.chatOpen,
    layouts: s.layouts
  }));
  const menu = ([name, ids]: [string, string[]]): React.JSX.Element => (
    <Menu
      key={name}
      align='start'
      trigger={
        <button type='button' className='rounded px-2 text-[13px] leading-6 hover:bg-(--v-hover)'>
          {name}
        </button>
      }
      className={MENU}
      itemClassName={MENU_ITEM}
      dividerClassName={DIVIDER}
    >
      {(close) => <MenuLines ids={ids} close={close} />}
    </Menu>
  );
  return (
    <header className='flex h-[35px] shrink-0 items-center gap-1 px-2 pointer-coarse:h-11'>
      {narrow ? (
        <Tool
          icon='menu'
          label='Show side bar'
          onClick={() => live.set((s) => void (s.drawer = !s.drawer))}
        />
      ) : (
        <>
          <Icon name='vscode' className='mx-1 text-(--v-accent)' size={18} />
          <nav aria-label='Application Menu' className='hidden @4xl:flex'>
            {MENUS.map(menu)}
          </nav>
        </>
      )}
      <div className='flex min-w-0 flex-1 items-center justify-center gap-1'>
        {!narrow && (
          <>
            <Tool icon='arrow-left' label='Open Previous Editor' onClick={() => step(-1)} />
            <Tool icon='arrow-right' label='Open Next Editor' onClick={() => step(1)} />
          </>
        )}
        <button
          type='button'
          onClick={() => quickOpen('')}
          aria-label='Search files, or type > for commands'
          className='flex h-6 w-full max-w-[488px] min-w-0 items-center justify-center gap-2 rounded-md border border-(--v-fg)/20 bg-(--v-hover) px-2 text-xs hover:border-(--v-fg)/40 pointer-coarse:h-8'
        >
          <Icon name='search' size={14} />
          <span className='truncate'>
            {folder?.name ?? 'Search'}
            {folder?.remote && ` [SSH: ${folder.remote}]`}
          </span>
        </button>
        <Tool icon='chat-sparkle' label='Toggle Chat' on={chatOpen} onClick={() => run('chat.open')} />
      </div>
      {narrow ? (
        <Menu
          trigger={<Tool icon='ellipsis' label='Application Menu' />}
          className={`${MENU} max-h-[70cqh]! overflow-y-auto!`}
          itemClassName={MENU_ITEM}
          dividerClassName={DIVIDER}
        >
          {(close) => (
            <MenuLines
              close={close}
              ids={[
                'file.new',
                'file.save',
                'file.saveAll',
                'file.openFolder',
                'file.clone',
                'file.upload',
                '-',
                'edit.find',
                'edit.comment',
                'edit.format',
                'view.wrap',
                '-',
                'palette',
                'go.symbol',
                'go.line',
                '-',
                'run.file',
                'terminal.toggle',
                'view.problems',
                '-',
                'prefs.theme',
                'prefs.settings',
                'help.welcome'
              ]}
            />
          )}
        </Menu>
      ) : (
        <>
          <Tool
            icon={sideOpen ? 'layout-sidebar-left' : 'layout-sidebar-left-off'}
            label='Toggle Primary Side Bar'
            onClick={() => run('view.sidebar')}
          />
          <Tool
            icon={panelOpen ? 'layout-panel' : 'layout-panel-off'}
            label='Toggle Panel'
            onClick={() => run('view.panel')}
          />
          <Tool
            icon={chatOpen ? 'layout-sidebar-right' : 'layout-sidebar-right-off'}
            label='Toggle Secondary Side Bar'
            onClick={() => run('chat.open')}
          />
        </>
      )}
    </header>
  );
}
/** Built when the menu opens, so what is possible right now is right. */
function MenuLines({ ids, close }: { ids: string[]; close: () => void }): React.JSX.Element {
  return (
    <MenuItems
      items={lines(ids)}
      close={close}
      itemClassName={`flex w-full items-center ${MENU_ITEM}`}
      dividerClassName={DIVIDER}
    />
  );
}

const VIEWS: [SideView, CodiconName, string][] = [
  ['explorer', 'files', 'Explorer'],
  ['search', 'search', 'Search'],
  ['scm', 'source-control', 'Source Control'],
  ['run', 'debug-alt', 'Run and Debug'],
  ['remote', 'remote-explorer', 'Remote Explorer'],
  ['extensions', 'extensions-large', 'Extensions']
];

export function ActivityBar({
  folder,
  narrow
}: {
  folder: Folder | null;
  narrow: boolean;
}): React.JSX.Element {
  const { side, sideOpen, dirty } = code.use((s) => ({
    side: s.side,
    sideOpen: s.sideOpen,
    dirty: folder
      ? Object.keys(s.drafts).filter((key) =>
          key.startsWith(`${folder.volume}:${folder.root === '/' ? '/' : `${folder.root}/`}`)
        ).length
      : 0
  }));
  const state = useScm(folder);
  const account = useMe();
  const counts: Partial<Record<SideView, number>> = {
    explorer: dirty,
    scm: state ? state.changes.length + state.staged.length + state.conflicts.length : 0
  };
  const button = 'relative grid size-8 place-items-center rounded pointer-coarse:size-10';
  return (
    <nav
      aria-label='Active View Switcher'
      className='flex w-11 shrink-0 flex-col items-center gap-3 border-r border-(--v-line) py-1.5 pointer-coarse:w-12 pointer-coarse:gap-1.5'
    >
      {VIEWS.map(([view, icon, label]) => {
        const on = side === view && (sideOpen || narrow);
        const count = counts[view] ?? 0;
        return (
          <button
            key={view}
            type='button'
            title={label}
            aria-label={count ? `${label}, ${count}` : label}
            aria-pressed={on}
            onClick={() => (narrow ? code.set((s) => void (s.side = view)) : showSide(view, true))}
            className={cn(
              button,
              on ? 'bg-(--v-button) text-(--v-strong)' : 'text-(--v-icon) hover:text-(--v-strong)'
            )}
          >
            <Icon name={icon} size={24} />
            {count > 0 && (
              <span className='absolute right-0 bottom-0 grid h-4 min-w-4 place-items-center rounded-full bg-(--v-accent) px-1 text-[9px] font-semibold text-(--v-on-accent)'>
                {count > 99 ? '99+' : count}
              </span>
            )}
          </button>
        );
      })}
      <span className='flex-1' />
      <Menu
        side='right'
        align='end'
        trigger={
          <button
            type='button'
            title='Accounts'
            aria-label='Accounts'
            className={cn(button, 'text-(--v-icon) hover:text-(--v-strong)')}
          >
            <Icon name='account' size={24} />
          </button>
        }
        className={MENU}
        itemClassName={MENU_ITEM}
        dividerClassName={DIVIDER}
        items={
          account
            ? [
                {
                  label: `${account.username} (GitHub)`,
                  onSelect: () => openApp('github', `/${account.username}`)
                },
                'divider',
                { label: 'Copilot Settings', onSelect: () => run('prefs.settings') },
                { label: 'Sign Out of GitHub', onSelect: () => signOut(SERVICE) }
              ]
            : [
                {
                  label: 'Sign in with GitHub to use Copilot and push',
                  onSelect: () => openApp('github', '/login')
                }
              ]
        }
      />
      <Menu
        side='right'
        align='end'
        trigger={
          <button
            type='button'
            title='Manage'
            aria-label='Manage'
            className={cn(button, 'text-(--v-icon) hover:text-(--v-strong)')}
          >
            <Icon name='settings-gear' size={24} />
          </button>
        }
        className={MENU}
        itemClassName={MENU_ITEM}
        dividerClassName={DIVIDER}
        items={lines(['palette', '-', 'prefs.settings', 'view.extensions', 'prefs.keys', 'prefs.theme'])}
      />
    </nav>
  );
}

const LANGUAGES: Record<string, string> = {
  text: 'Plain Text',
  python: 'Python',
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  jsx: 'JavaScript JSX',
  tsx: 'TypeScript JSX',
  json: 'JSON',
  html: 'HTML',
  css: 'CSS',
  markdown: 'Markdown',
  shell: 'Shell Script',
  yaml: 'YAML',
  toml: 'TOML',
  dockerfile: 'Dockerfile',
  cpp: 'C++',
  c: 'C',
  sql: 'SQL',
  go: 'Go',
  rust: 'Rust',
  properties: 'Properties'
};

export function StatusBar({
  folder,
  narrow,
  bell,
  onBell
}: {
  folder: Folder | null;
  narrow: boolean;
  bell: boolean;
  onBell: () => void;
}): React.JSX.Element {
  const { settings: saved, copilot } = code.use((s) => ({
    settings: s.settings,
    copilot: s.copilot.on,
    layouts: s.layouts
  }));
  const settings = { ...DEFAULTS, ...saved };
  const { cursor, problems, fresh } = live.use((s) => ({
    cursor: s.cursor,
    problems: s.problems,
    fresh: s.notices.length
  }));
  const { busy } = scm.use((s) => ({ busy: s.busy }));
  const state = useScm(folder);
  const path = activePath();
  const file = useDisk(path ? folder?.volume : undefined, path ?? '');
  const all = Object.values(problems).flat();
  const errors = all.filter(({ severity }) => severity === 'error').length;
  const down = trouble(folder);
  const item = 'flex h-full shrink-0 items-center gap-1 rounded-[3px] px-1.5 hover:bg-(--v-hover)';
  const show = (
    label: string,
    title: string,
    onClick: () => void,
    content: ReactNode = label
  ): React.JSX.Element => (
    <button type='button' title={title} aria-label={title} onClick={onClick} className={item}>
      {content}
    </button>
  );
  return (
    <footer className='flex h-[22px] shrink-0 items-center overflow-hidden pr-1 text-xs whitespace-nowrap pointer-coarse:h-7'>
      <button
        type='button'
        title={folder?.remote ? `Editing on ${folder.remote}` : 'Open a Remote Window'}
        onClick={() => run('remote.connect')}
        className={cn(
          'mr-1 flex h-full max-w-48 shrink-0 items-center gap-1 px-2.5',
          folder?.remote
            ? down
              ? 'bg-(--v-error) text-white'
              : 'bg-(--v-accent) text-(--v-on-accent)'
            : 'hover:bg-(--v-hover)'
        )}
      >
        <Icon name='remote' size={14} />
        {folder?.remote && (
          <span className='truncate'>{down ? 'Disconnected' : `SSH: ${folder.remote}`}</span>
        )}
      </button>
      {state && (
        <>
          {show(
            state.branch,
            `${state.branch}, checkout branch…`,
            () => run('git.branch'),
            <>
              <Icon name='source-control' size={13} />
              <span className='max-w-28 truncate'>
                {state.branch}
                {state.changes.length + state.staged.length > 0 && '*'}
              </span>
            </>
          )}
          {show(
            'sync',
            state.upstream ? `Synchronize Changes with ${state.upstream}` : 'Publish Branch',
            () => run('git.sync'),
            <>
              <Icon name={busy ? 'sync' : state.upstream ? 'sync' : 'cloud-upload'} size={14} spin={!!busy} />
              {(state.ahead > 0 || state.behind > 0) && `${state.behind}↓ ${state.ahead}↑`}
            </>
          )}
        </>
      )}
      {show(
        'problems',
        `${errors} errors, ${all.length - errors} warnings`,
        () => showPanel('problems', true),
        <>
          <Icon name='error' size={14} />
          {errors}
          <Icon name='warning' size={14} />
          {all.length - errors}
        </>
      )}
      <span className='flex-1' />
      {path &&
        cursor &&
        show(
          'cursor',
          'Go to Line/Column',
          () => run('go.line'),
          narrow
            ? `${cursor.line}:${cursor.column}`
            : `Ln ${cursor.line}, Col ${cursor.column}${cursor.selected ? ` (${cursor.selected} selected)` : ''}`
        )}
      {path && !narrow && (
        <>
          {show('spaces', 'Select Indentation', () => run('prefs.settings'), `Spaces: ${settings.tabSize}`)}
          <span className='px-1.5'>UTF-8</span>
          <span className='px-1.5'>{file?.text.includes('\r\n') ? 'CRLF' : 'LF'}</span>
        </>
      )}
      {path && <span className='truncate px-1.5'>{LANGUAGES[languageOf(path)] ?? languageOf(path)}</span>}
      {show(
        'copilot',
        copilot ? 'Copilot is on' : 'Set up Copilot',
        () => run('chat.open'),
        <Icon name={copilot ? 'copilot' : 'copilot-not-connected'} size={14} />
      )}
      {show('bell', 'Notifications', onBell, <Icon name={bell || !fresh ? 'bell' : 'bell-dot'} size={14} />)}
    </footer>
  );
}
