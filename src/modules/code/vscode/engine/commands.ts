import {
  indentLess,
  indentMore,
  redo,
  selectAll,
  toggleBlockComment,
  toggleComment,
  undo,
  deleteLine,
  moveLineDown,
  moveLineUp,
  copyLineDown,
  copyLineUp
} from '@codemirror/commands';
import { openSearchPanel, selectNextOccurrence } from '@codemirror/search';
import { foldAll, unfoldAll } from '@codemirror/language';
import { openUrl } from '@/os/api';
import { languageOf } from '@/ui/code-language';
import { copyText } from '@/ui/code-block';
import { readClipboard } from '@/ui/terminal';
import { allRepos, fullNameOf } from '../../github/engine/state';
import { me } from '../../github/engine/account';
import { notice, pick, quickOpen } from './ask';
import { clearChat } from './copilot';
import { currentText, edit, revert, save, saveAll } from './docs';
import { download, upload } from './files';
import {
  cloneRepo,
  inFolder,
  localFolders,
  machineFolder,
  newProject,
  openFolder,
  PHONE,
  relative,
  shellPath,
  TERMUX,
  TERMUX_HOME,
  volumeFolder
} from './folders';
import {
  commit,
  discard,
  fetchAll,
  initRepo,
  publish,
  pull,
  push,
  stage,
  switchBranch,
  sync,
  unstage
} from './git';
import { act, refresh, stateOf } from './scm';
import { DEFAULTS, code, layoutOf, live } from './state';
import { definitionOf } from './symbols';
import {
  activePath,
  activeTab,
  closeTabs,
  collapseAll,
  focusGroup,
  joinGroups,
  openFile,
  openTab,
  split,
  step
} from './tabs';
import { enabled } from './extensions';
import { canRun, closeTerminal, deploy, newTerminal, openInTerminal, runFile } from './terminal';
import { views } from './views';
import { tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import type { EditorView } from '@codemirror/view';
import type { GitState } from './git';
import type { Folder, PanelView, SideView, ThemeId } from './types';

export interface Command {
  id: string;
  title: string;
  category?: string;
  keys?: string;
  /** Not offered while it returns false. */
  when?: () => boolean;
  run: () => unknown;
}

const folder = (): Folder | null => code.get().folder;
const hasFolder = (): boolean => !!folder();
const hasFile = (): boolean => !!folder() && !!activePath();
const withFile = (work: (folder: Folder, path: string) => unknown) => (): unknown => {
  const at = folder();
  const path = activePath();
  return at && path ? work(at, path) : undefined;
};
const withFolder = (work: (folder: Folder) => unknown) => (): unknown => {
  const at = folder();
  if (at) return work(at);
  return notice('Open a folder first.', { severity: 'warning' });
};
const inEditor = (work: (view: EditorView) => unknown) => (): void => {
  const view = views.active();
  if (!view) return;
  work(view);
  view.focus();
};
const git = (what: string, work: (folder: Folder, state: GitState) => Promise<boolean>): (() => unknown) =>
  withFolder((at) => {
    showSide('scm');
    return act(at, what, (state) => work(at, state));
  });

export function showSide(view: SideView, toggle = false): void {
  const { side, sideOpen } = code.get();
  const { drawer } = live.get();
  code.set((s) => {
    s.sideOpen = !(toggle && side === view && sideOpen);
    s.side = view;
  });
  live.set((s) => void (s.drawer = !(toggle && side === view && drawer)));
}
export function showPanel(view: PanelView, toggle = false): void {
  const { panel, panelOpen } = code.get();
  const closing = toggle && panel === view && panelOpen;
  code.set((s) => void Object.assign(s, { panel: view, panelOpen: !closing }));
  const id = folder()?.id ?? '';
  if (view === 'terminal' && !closing && !live.get().terms[id]?.length) newTerminal();
}
const setting = (change: (settings: typeof DEFAULTS) => void): void =>
  code.set((s) => change((s.settings = { ...DEFAULTS, ...s.settings })));

export async function newFile(): Promise<void> {
  if (!folder()) return void (await newProject());
  showSide('explorer');
  live.set((s) => void (s.create = 'file'));
}

async function openFolderPicker(): Promise<void> {
  const [local, phone, termux] = await Promise.all([
    localFolders(),
    vfs.list(PHONE, '/').catch(() => []),
    vfs.exists(TERMUX, TERMUX_HOME).catch(() => false)
  ]);
  const machines = (tryService('compute')?.machines() ?? []).filter(
    ({ status }) => status === 'running' || status === 'degraded'
  );
  const choice = await pick<Folder | 'new' | 'clone'>({
    title: 'Open Folder',
    placeholder: 'Select the folder to open',
    items: [
      { label: 'New Folder…', icon: 'new-folder', value: 'new', always: true },
      { label: 'Clone Repository…', icon: 'repo-clone', value: 'clone', always: true },
      ...local.map((one) => ({
        label: one.name,
        description: shellPath(one),
        icon: 'folder' as const,
        group: 'folders',
        value: one
      })),
      ...machines.map((machine) => ({
        label: machine.name,
        description: `SSH: ${machine.ssh.user}@${machine.ssh.host}`,
        icon: 'remote' as const,
        group: 'machines',
        value: machineFolder(machine)
      })),
      ...(termux
        ? [
            {
              label: 'Termux home',
              description: TERMUX_HOME,
              icon: 'terminal' as const,
              group: 'internal storage',
              value: volumeFolder(TERMUX, TERMUX_HOME, 'Termux home')
            }
          ]
        : []),
      ...phone
        .filter(({ type, name }) => type === 'dir' && !name.startsWith('.'))
        .map((dir) => ({
          label: dir.name,
          description: `/storage/emulated/0${dir.path}`,
          icon: 'device-mobile' as const,
          group: 'internal storage',
          value: volumeFolder(PHONE, dir.path)
        }))
    ]
  });
  if (choice === 'new') await newProject();
  else if (choice === 'clone') await clonePicker();
  else if (choice) openFolder(choice);
}
async function clonePicker(): Promise<void> {
  const mine = allRepos().filter(({ owner }) => owner === me()?.username);
  const choice = await pick<string>({
    title: 'Clone Git Repository',
    placeholder: 'Provide repository URL or owner/name.',
    typed: (text) =>
      /^(https?:\/\/\S+|[\w.-]+\/[\w.-]+)$/.test(text.trim())
        ? { label: `Clone from ${text.trim()}`, icon: 'repo-clone', value: text.trim() }
        : null,
    items: mine.map((repo) => ({
      label: fullNameOf(repo),
      description: repo.description,
      icon: repo.private ? ('lock' as const) : ('repo' as const),
      group: 'your repositories',
      value: fullNameOf(repo)
    }))
  });
  if (choice) await cloneRepo(choice);
}
export async function connect(): Promise<void> {
  const machines =
    tryService('compute')
      ?.machines()
      .filter(({ status }) => status !== 'terminated') ?? [];
  if (!machines.length)
    return void notice('There is no machine to connect to. Rent one, and it shows up here by itself.', {
      severity: 'info',
      source: 'Remote - SSH'
    });
  const choice = await pick<string>({
    title: 'Remote - SSH',
    placeholder: 'Select configured SSH host',
    items: machines.map((machine) => ({
      label: machine.name,
      description: `${machine.ssh.user}@${machine.ssh.host} -p ${machine.ssh.port}`,
      detail: machine.status === 'running' ? undefined : machine.status,
      icon: 'vm',
      value: machine.id
    }))
  });
  const machine = machines.find(({ id }) => id === choice);
  if (!machine) return;
  if (machine.status !== 'running' && machine.status !== 'degraded')
    return void notice(
      `Could not establish connection to “${machine.name}”: the machine is ${machine.status}.`,
      { severity: 'error', source: 'Remote - SSH' }
    );
  openFolder(machineFolder(machine));
}

async function chooseTheme(): Promise<void> {
  const before = code.get().settings.theme ?? 'auto';
  const names: [ThemeId, string, string][] = [
    ['auto', 'Same as the device', 'automatic'],
    ['light-modern', 'Light Modern', 'light themes'],
    ['solarized-light', 'Solarized Light', 'light themes'],
    ['dark-modern', 'Dark Modern', 'dark themes'],
    ['monokai', 'Monokai', 'dark themes'],
    ['high-contrast', 'Dark High Contrast', 'high contrast themes']
  ];
  const choice = await pick<ThemeId>({
    placeholder: 'Select Color Theme',
    items: names.map(([value, label, group]) => ({
      value,
      label,
      group,
      icon: value === before ? 'check' : 'blank'
    }))
  });
  if (choice) setting((s) => void (s.theme = choice));
}

/** JSON is the only language with a formatter here. */
async function format(at: Folder, path: string): Promise<void> {
  if (languageOf(path) !== 'json')
    return void notice(`There is no formatter for ‘${languageOf(path)}’ files installed.`, {
      severity: 'warning'
    });
  try {
    const text = await currentText(at.volume, path);
    edit(at, path, `${JSON.stringify(JSON.parse(text), null, code.get().settings.tabSize || 2)}\n`);
  } catch {
    notice('The document cannot be formatted while it has errors.', { severity: 'warning' });
  }
}

export async function goToDefinition(at: Folder, path: string): Promise<void> {
  const view = views.active(path);
  if (!view) return;
  const word = view.state.wordAt(view.state.selection.main.head);
  const name = word && view.state.sliceDoc(word.from, word.to);
  const found = name && (await definitionOf(at, path, view.state.doc.toString(), name));
  if (!found) return void notice(name ? `No definition found for ‘${name}’` : 'No definition found');
  openFile(found.path, {
    line: found.symbol.line,
    column: found.symbol.column,
    endColumn: found.symbol.column + found.symbol.name.length
  });
}

/** HTML and SVG need the Live Preview extension; Markdown is part of the editor. */
export const canPreview = (path: string | null): boolean =>
  !!path && (/\.(md|markdown)$/i.test(path) || (enabled('live-preview') && /\.(html?|svg)$/i.test(path)));

const zoom = (by: number): void =>
  setting((s) => void (s.fontSize = Math.min(28, Math.max(8, s.fontSize + by))));
const close = (which: 'one' | 'others' | 'saved' | 'all'): Promise<boolean> => {
  const layout = layoutOf();
  const group = layout.groups[layout.focused];
  const { drafts } = code.get();
  const volume = folder()?.volume;
  const ids = (which === 'all' ? layout.groups.flatMap(({ tabs }) => tabs) : group.tabs)
    .filter((tab) =>
      which === 'one'
        ? tab.id === group.active
        : which === 'others'
          ? tab.id !== group.active
          : which === 'saved'
            ? !('path' in tab && `${volume}:${tab.path}` in drafts)
            : true
    )
    .map(({ id }) => id);
  return closeTabs(folder(), ids);
};

export const COMMANDS: Command[] = [
  { id: 'palette', title: 'Show All Commands', keys: 'ctrl+shift+p', run: () => quickOpen('>') },
  { id: 'go.file', title: 'Go to File…', keys: 'ctrl+p', run: () => quickOpen('') },
  {
    id: 'go.symbol',
    title: 'Go to Symbol in Editor…',
    keys: 'ctrl+shift+o',
    when: hasFile,
    run: () => quickOpen('@')
  },
  { id: 'go.line', title: 'Go to Line/Column…', keys: 'ctrl+g', when: hasFile, run: () => quickOpen(':') },
  {
    id: 'go.definition',
    title: 'Go to Definition',
    keys: 'f12',
    when: hasFile,
    run: withFile(goToDefinition)
  },
  { id: 'go.next', title: 'Open Next Editor', category: 'View', keys: 'ctrl+pagedown', run: () => step(1) },
  {
    id: 'go.previous',
    title: 'Open Previous Editor',
    category: 'View',
    keys: 'ctrl+pageup',
    run: () => step(-1)
  },

  { id: 'file.new', title: 'New File…', category: 'File', keys: 'ctrl+alt+n', run: newFile },
  { id: 'file.newFolder', title: 'New Project Folder…', category: 'File', run: newProject },
  {
    id: 'file.openFolder',
    title: 'Open Folder…',
    category: 'File',
    keys: 'ctrl+k ctrl+o',
    run: openFolderPicker
  },
  { id: 'file.recent', title: 'Open Recent…', category: 'File', keys: 'ctrl+r', run: openRecent },
  { id: 'file.clone', title: 'Clone', category: 'Git', run: clonePicker },
  {
    id: 'file.closeFolder',
    title: 'Close Folder',
    category: 'Workspaces',
    keys: 'ctrl+k f',
    when: hasFolder,
    run: () => openFolder(null)
  },
  { id: 'file.save', title: 'Save', category: 'File', keys: 'ctrl+s', when: hasFile, run: withFile(save) },
  {
    id: 'file.saveAll',
    title: 'Save All',
    category: 'File',
    keys: 'ctrl+k s',
    when: hasFolder,
    run: withFolder(saveAll)
  },
  {
    id: 'file.revert',
    title: 'Revert File',
    category: 'File',
    when: hasFile,
    run: withFile((at, path) => revert(at.volume, path))
  },
  {
    id: 'file.upload',
    title: 'Upload…',
    category: 'File',
    when: hasFolder,
    run: withFolder((at) => upload(at, at.root))
  },
  {
    id: 'file.uploadFolder',
    title: 'Upload Folder…',
    category: 'File',
    when: hasFolder,
    run: withFolder((at) => upload(at, at.root, true))
  },
  { id: 'file.download', title: 'Download…', category: 'File', when: hasFile, run: withFile(download) },
  {
    id: 'file.downloadFolder',
    title: 'Download Folder as .zip',
    category: 'File',
    when: hasFolder,
    run: withFolder((at) => download(at, at.root))
  },
  {
    id: 'file.copyPath',
    title: 'Copy Path of Active File',
    category: 'File',
    keys: 'shift+alt+c',
    when: hasFile,
    run: withFile((at, path) => copyText(shellPath(at, path)))
  },
  {
    id: 'file.copyRelativePath',
    title: 'Copy Relative Path of Active File',
    category: 'File',
    keys: 'ctrl+k ctrl+shift+alt+c',
    when: hasFile,
    run: withFile((at, path) => copyText(relative(at, path)))
  },
  { id: 'file.close', title: 'Close Editor', category: 'View', keys: 'alt+w', run: () => close('one') },
  {
    id: 'file.closeOthers',
    title: 'Close Other Editors in Group',
    category: 'View',
    run: () => close('others')
  },
  {
    id: 'file.closeSaved',
    title: 'Close Saved Editors in Group',
    category: 'View',
    keys: 'ctrl+k u',
    run: () => close('saved')
  },
  {
    id: 'file.closeAll',
    title: 'Close All Editors',
    category: 'View',
    keys: 'ctrl+k w',
    run: () => close('all')
  },

  { id: 'edit.undo', title: 'Undo', category: 'Edit', keys: 'ctrl+z', when: hasFile, run: inEditor(undo) },
  { id: 'edit.redo', title: 'Redo', category: 'Edit', keys: 'ctrl+y', when: hasFile, run: inEditor(redo) },
  {
    id: 'edit.cut',
    title: 'Cut',
    category: 'Edit',
    keys: 'ctrl+x',
    when: hasFile,
    run: inEditor((view) => copySelection(view, true))
  },
  {
    id: 'edit.copy',
    title: 'Copy',
    category: 'Edit',
    keys: 'ctrl+c',
    when: hasFile,
    run: inEditor((view) => copySelection(view, false))
  },
  {
    id: 'edit.paste',
    title: 'Paste',
    category: 'Edit',
    keys: 'ctrl+v',
    when: hasFile,
    run: inEditor(async (view) => view.dispatch(view.state.replaceSelection(await readClipboard())))
  },
  {
    id: 'edit.find',
    title: 'Find',
    category: 'Edit',
    keys: 'ctrl+f',
    when: hasFile,
    run: inEditor(openSearchPanel)
  },
  {
    id: 'edit.findInFiles',
    title: 'Find in Files',
    category: 'Search',
    keys: 'ctrl+shift+f',
    run: () => findInFiles(false)
  },
  {
    id: 'edit.replaceInFiles',
    title: 'Replace in Files',
    category: 'Search',
    keys: 'ctrl+shift+h',
    run: () => findInFiles(true)
  },
  {
    id: 'edit.comment',
    title: 'Toggle Line Comment',
    category: 'Edit',
    keys: 'ctrl+/',
    when: hasFile,
    run: inEditor(toggleComment)
  },
  {
    id: 'edit.blockComment',
    title: 'Toggle Block Comment',
    category: 'Edit',
    keys: 'shift+alt+a',
    when: hasFile,
    run: inEditor(toggleBlockComment)
  },
  {
    id: 'edit.indent',
    title: 'Indent Line',
    category: 'Edit',
    keys: 'ctrl+]',
    when: hasFile,
    run: inEditor(indentMore)
  },
  {
    id: 'edit.outdent',
    title: 'Outdent Line',
    category: 'Edit',
    keys: 'ctrl+[',
    when: hasFile,
    run: inEditor(indentLess)
  },
  {
    id: 'edit.format',
    title: 'Format Document',
    category: 'Edit',
    keys: 'shift+alt+f',
    when: hasFile,
    run: withFile(format)
  },
  {
    id: 'edit.foldAll',
    title: 'Fold All',
    category: 'Edit',
    keys: 'ctrl+k ctrl+0',
    when: hasFile,
    run: inEditor(foldAll)
  },
  {
    id: 'edit.unfoldAll',
    title: 'Unfold All',
    category: 'Edit',
    keys: 'ctrl+k ctrl+j',
    when: hasFile,
    run: inEditor(unfoldAll)
  },
  {
    id: 'select.all',
    title: 'Select All',
    category: 'Selection',
    keys: 'ctrl+a',
    when: hasFile,
    run: inEditor(selectAll)
  },
  {
    id: 'select.next',
    title: 'Add Next Occurrence',
    category: 'Selection',
    keys: 'ctrl+d',
    when: hasFile,
    run: inEditor(selectNextOccurrence)
  },
  {
    id: 'select.moveUp',
    title: 'Move Line Up',
    category: 'Selection',
    keys: 'alt+up',
    when: hasFile,
    run: inEditor(moveLineUp)
  },
  {
    id: 'select.moveDown',
    title: 'Move Line Down',
    category: 'Selection',
    keys: 'alt+down',
    when: hasFile,
    run: inEditor(moveLineDown)
  },
  {
    id: 'select.copyUp',
    title: 'Copy Line Up',
    category: 'Selection',
    keys: 'shift+alt+up',
    when: hasFile,
    run: inEditor(copyLineUp)
  },
  {
    id: 'select.copyDown',
    title: 'Copy Line Down',
    category: 'Selection',
    keys: 'shift+alt+down',
    when: hasFile,
    run: inEditor(copyLineDown)
  },
  {
    id: 'select.deleteLine',
    title: 'Delete Line',
    category: 'Selection',
    keys: 'ctrl+shift+k',
    when: hasFile,
    run: inEditor(deleteLine)
  },

  {
    id: 'view.explorer',
    title: 'Show Explorer',
    category: 'View',
    keys: 'ctrl+shift+e',
    run: () => showSide('explorer')
  },
  { id: 'view.search', title: 'Show Search', category: 'View', run: () => showSide('search') },
  {
    id: 'view.scm',
    title: 'Show Source Control',
    category: 'View',
    keys: 'ctrl+shift+g',
    run: () => showSide('scm')
  },
  {
    id: 'view.run',
    title: 'Show Run and Debug',
    category: 'View',
    keys: 'ctrl+shift+d',
    run: () => showSide('run')
  },
  { id: 'view.remote', title: 'Show Remote Explorer', category: 'View', run: () => showSide('remote') },
  {
    id: 'view.extensions',
    title: 'Show Extensions',
    category: 'View',
    keys: 'ctrl+shift+x',
    run: () => showSide('extensions')
  },
  {
    id: 'view.sidebar',
    title: 'Toggle Primary Side Bar Visibility',
    category: 'View',
    keys: 'ctrl+b',
    run: () => showSide(code.get().side, true)
  },
  {
    id: 'view.panel',
    title: 'Toggle Panel Visibility',
    category: 'View',
    keys: 'ctrl+j',
    run: () => showPanel(code.get().panel, true)
  },
  {
    id: 'view.problems',
    title: 'Toggle Problems',
    category: 'View',
    keys: 'ctrl+shift+m',
    run: () => showPanel('problems', true)
  },
  {
    id: 'view.output',
    title: 'Toggle Output',
    category: 'View',
    keys: 'ctrl+shift+u',
    run: () => showPanel('output', true)
  },
  {
    id: 'view.collapse',
    title: 'Collapse Folders in Explorer',
    category: 'File',
    when: hasFolder,
    run: collapseAll
  },
  {
    id: 'view.split',
    title: 'Split Editor Right',
    category: 'View',
    keys: 'ctrl+\\',
    when: () => layoutOf().groups.length < 2 && !!activeTab(),
    run: split
  },
  {
    id: 'view.join',
    title: 'Join All Editor Groups',
    category: 'View',
    when: () => layoutOf().groups.length > 1,
    run: joinGroups
  },
  {
    id: 'view.group1',
    title: 'Focus First Editor Group',
    category: 'View',
    keys: 'ctrl+1',
    run: () => focusGroup(0)
  },
  {
    id: 'view.group2',
    title: 'Focus Second Editor Group',
    category: 'View',
    keys: 'ctrl+2',
    run: () => focusGroup(1)
  },
  {
    id: 'view.wrap',
    title: 'Toggle Word Wrap',
    category: 'View',
    keys: 'alt+z',
    run: () => setting((s) => void (s.wordWrap = !s.wordWrap))
  },
  {
    id: 'view.minimap',
    title: 'Toggle Minimap',
    category: 'View',
    run: () => setting((s) => void (s.minimap = !s.minimap))
  },
  { id: 'view.zoomIn', title: 'Zoom In', category: 'View', keys: 'ctrl+=', run: () => zoom(1) },
  { id: 'view.zoomOut', title: 'Zoom Out', category: 'View', keys: 'ctrl+-', run: () => zoom(-1) },
  {
    id: 'view.zoomReset',
    title: 'Reset Zoom',
    category: 'View',
    keys: 'ctrl+0',
    run: () => setting((s) => void (s.fontSize = DEFAULTS.fontSize))
  },
  {
    id: 'view.preview',
    title: 'Open Preview to the Side',
    category: 'Markdown and HTML',
    keys: 'ctrl+k v',
    when: () => canPreview(activePath()),
    run: withFile((_, path) =>
      openTab({ kind: /\.(md|markdown)$/i.test(path) ? 'markdown' : 'web', path }, { beside: true })
    )
  },

  {
    id: 'terminal.toggle',
    title: 'Toggle Terminal',
    category: 'View',
    keys: 'ctrl+`',
    run: () => showPanel('terminal', true)
  },
  {
    id: 'terminal.new',
    title: 'Create New Terminal',
    category: 'Terminal',
    keys: 'ctrl+shift+`',
    run: () => newTerminal()
  },
  {
    id: 'terminal.kill',
    title: 'Kill the Active Terminal Instance',
    category: 'Terminal',
    run: () => closeTerminal(live.get().activeTerm[folder()?.id ?? ''] ?? '')
  },
  {
    id: 'terminal.here',
    title: 'Open Active File’s Folder in Terminal',
    category: 'Terminal',
    when: hasFile,
    run: withFile((at, path) => openInTerminal(at, path, false))
  },
  {
    id: 'run.file',
    title: 'Run Active File in Terminal',
    category: 'Run',
    keys: 'ctrl+f5',
    when: () => enabled('code-runner') && canRun(activePath() ?? ''),
    run: withFile(runFile)
  },
  {
    id: 'run.deploy',
    title: 'Deploy Folder with the Vercel CLI',
    category: 'Vercel',
    when: () => hasFolder() && enabled('vercel'),
    run: withFolder((at) => deploy(at))
  },

  {
    id: 'git.init',
    title: 'Initialize Repository',
    category: 'Git',
    when: hasFolder,
    run: withFolder(async (at) => (await initRepo(at)) && refresh(at))
  },
  { id: 'git.commit', title: 'Commit', category: 'Git', when: hasFolder, run: git('commit', commit) },
  {
    id: 'git.amend',
    title: 'Commit (Amend)',
    category: 'Git',
    when: hasFolder,
    run: git('commit', (at, state) => commit(at, state, { amend: true }))
  },
  {
    id: 'git.stageAll',
    title: 'Stage All Changes',
    category: 'Git',
    when: hasFolder,
    run: git('stage', (at) => stage(at, ['.']))
  },
  {
    id: 'git.unstageAll',
    title: 'Unstage All Changes',
    category: 'Git',
    when: hasFolder,
    run: git('unstage', (at, state) => unstage(at, ['.'], state.empty))
  },
  {
    id: 'git.discardAll',
    title: 'Discard All Changes',
    category: 'Git',
    when: hasFolder,
    run: git('discard', (at, state) =>
      state.changes.length ? discard(at, state.changes) : Promise.resolve(false)
    )
  },
  { id: 'git.pull', title: 'Pull', category: 'Git', when: hasFolder, run: git('pull', pull) },
  {
    id: 'git.push',
    title: 'Push',
    category: 'Git',
    when: hasFolder,
    run: git('push', (at, state) => push(at, state))
  },
  { id: 'git.sync', title: 'Sync', category: 'Git', when: hasFolder, run: git('sync', sync) },
  { id: 'git.fetch', title: 'Fetch', category: 'Git', when: hasFolder, run: git('fetch', fetchAll) },
  {
    id: 'git.branch',
    title: 'Checkout to…',
    category: 'Git',
    when: hasFolder,
    run: git('checkout', switchBranch)
  },
  {
    id: 'git.publish',
    title: 'Publish to GitHub',
    category: 'GitHub',
    when: hasFolder,
    run: withFolder(async (at) => {
      if (!stateOf(at)) await refresh(at);
      if (!stateOf(at) && !(await initRepo(at))) return;
      if (!stateOf(at)) await refresh(at);
      await git('publish', publish)();
    })
  },
  {
    id: 'git.output',
    title: 'Show Git Output',
    category: 'Git',
    run: () => {
      live.set((s) => void (s.channel = 'Git'));
      showPanel('output');
    }
  },
  {
    id: 'git.website',
    title: 'Open Repository on GitHub',
    category: 'GitHub',
    when: hasFolder,
    run: withFolder(openRemote)
  },

  { id: 'remote.connect', title: 'Connect to Host…', category: 'Remote-SSH', run: connect },
  {
    id: 'chat.open',
    title: 'Toggle Chat',
    category: 'Chat',
    keys: 'ctrl+alt+i',
    run: () => code.set((s) => void (s.chatOpen = !s.chatOpen))
  },
  { id: 'chat.new', title: 'New Chat', category: 'Chat', run: () => clearChat(folder()) },

  {
    id: 'prefs.settings',
    title: 'Open Settings',
    category: 'Preferences',
    keys: 'ctrl+,',
    run: () => openTab({ kind: 'settings' })
  },
  {
    id: 'prefs.keys',
    title: 'Open Keyboard Shortcuts',
    category: 'Preferences',
    keys: 'ctrl+k ctrl+s',
    run: () => openTab({ kind: 'keys' })
  },
  {
    id: 'prefs.theme',
    title: 'Color Theme',
    category: 'Preferences',
    keys: 'ctrl+k ctrl+t',
    run: chooseTheme
  },
  { id: 'help.welcome', title: 'Welcome', category: 'Help', run: () => openTab({ kind: 'welcome' }) }
];

async function openRecent(): Promise<void> {
  const { recent } = code.get();
  if (!recent.length) return openFolderPicker();
  const choice = await pick<Folder>({
    placeholder: 'Select to open',
    items: recent.map((one) => ({
      label: one.name,
      description: one.remote ? `${one.remote} [SSH]` : shellPath(one),
      icon: one.remote ? ('remote' as const) : ('folder' as const),
      group: 'folders',
      value: one
    }))
  });
  if (choice) openFolder(choice);
}
function findInFiles(replace: boolean): void {
  const view = views.active();
  const word = view && view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to);
  showSide('search');
  live.set((s) => {
    if (word && !word.includes('\n')) s.search.text = word;
    if (replace) s.replaceOpen = true;
    s.searchFocus++;
  });
}
function copySelection(view: EditorView, cut: boolean): void {
  const { from, to } = view.state.selection.main;
  const line = view.state.doc.lineAt(from);
  const [start, end] = from === to ? [line.from, Math.min(line.to + 1, view.state.doc.length)] : [from, to];
  void copyText(view.state.sliceDoc(start, end));
  if (cut) view.dispatch({ changes: { from: start, to: end } });
}
async function openRemote(at: Folder): Promise<void> {
  const config = await vfs.readText(at.volume, inFolder(at, '.git/config')).catch(() => '');
  const url = /url = (https:\/\/github\.com\/[^\s]+?)(?:\.git)?\s/.exec(`${config}\n`)?.[1];
  if (url) openUrl(url);
  else
    notice('This folder has no repository on GitHub yet.', {
      source: 'GitHub',
      actions: [{ label: 'Publish to GitHub', run: () => run('git.publish') }]
    });
}
const byId = new Map(COMMANDS.map((command) => [command.id, command]));
export const command = (id: string): Command | undefined => byId.get(id);
export const keysOf = (id: string, own = code.get().keys): string => own[id] ?? byId.get(id)?.keys ?? '';
export const bindings = (own = code.get().keys): Map<string, string> =>
  new Map([
    // VS Code gives the palette two shortcuts; the list shows the first.
    ['f1', 'palette'],
    ...COMMANDS.flatMap(({ id }): [string, string][] => (keysOf(id, own) ? [[keysOf(id, own), id]] : []))
  ]);

export function run(id: string): void {
  const found = byId.get(id);
  if (!found) return;
  if (found.when && !found.when()) return;
  code.set(
    (s) => void (s.recentCommands = [id, ...s.recentCommands.filter((one) => one !== id)].slice(0, 8))
  );
  try {
    void Promise.resolve(found.run()).catch((error: unknown) =>
      notice(error instanceof Error ? error.message : 'The command failed.', { severity: 'error' })
    );
  } catch (error) {
    notice(error instanceof Error ? error.message : 'The command failed.', { severity: 'error' });
  }
}
