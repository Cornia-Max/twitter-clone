import { service } from '@/kernel/services';
import { dirname } from '@/kernel/vfs';
import { languageOf } from '@/ui/code-language';
import { notice } from './ask';
import { save } from './docs';
import { localFolder, relative, shellPath, trouble } from './folders';
import { quote } from './sh';
import { code, live } from './state';
import type { TerminalSession } from '@/contracts/runtime';
import type { Folder } from './types';

/** Where a shell starts: the open folder, or the home folder while none is open. */
export const home = (): Folder => code.get().folder ?? localFolder('/');

/** A new shell in the panel, in the folder that is open. */
export function newTerminal(
  options: { cwd?: string; command?: string; name?: string } = {}
): TerminalSession | null {
  const folder = home();
  const down = trouble(folder);
  if (down) {
    notice(`The terminal could not connect: ${down}`, { severity: 'error', source: 'Remote - SSH' });
    return null;
  }
  const { machineId, volume, user, host } = folder;
  const session = service('terminals').open({
    machineId,
    volume,
    user,
    host,
    cwd: shellPath(folder, options.cwd ?? folder.root),
    command: options.command
  });
  live.set((s) => {
    (s.terms[folder.id] ??= []).push({ id: session.id, name: options.name ?? '' });
    s.activeTerm[folder.id] = session.id;
  });
  code.set((s) => void Object.assign(s, { panel: 'terminal', panelOpen: true }));
  return session;
}

export function closeTerminal(id: string): void {
  service('terminals').get(id)?.close();
  const folder = home();
  live.set((s) => {
    const list = s.terms[folder.id] ?? [];
    const at = list.findIndex((term) => term.id === id);
    if (at < 0) return;
    list.splice(at, 1);
    if (s.activeTerm[folder.id] === id) s.activeTerm[folder.id] = (list[at] ?? list[at - 1])?.id ?? '';
  });
  if (!live.get().terms[folder.id]?.length) code.set((s) => void (s.panelOpen = false));
}

/** Types a command into the terminal in front, or into a new one when that is busy. */
export function runInTerminal(command: string, name?: string): void {
  const folder = home();
  const { terms, activeTerm } = live.get();
  const free = (terms[folder.id] ?? [])
    .toSorted((a, b) => Number(b.id === activeTerm[folder.id]) - Number(a.id === activeTerm[folder.id]))
    .map(({ id }) => service('terminals').get(id))
    .find((session) => session?.status === 'running' && /^(ba|z)?sh$/.test(session.foreground));
  if (!free) return void newTerminal({ command, name });
  live.set((s) => void (s.activeTerm[folder.id] = free.id));
  code.set((s) => void Object.assign(s, { panel: 'terminal', panelOpen: true }));
  free.input(`${command}\r`);
}

const RUNNERS: Record<string, string> = { python: 'python', javascript: 'node', shell: 'bash' };
export const canRun = (path: string): boolean => languageOf(path) in RUNNERS;
/** Saves the file and starts it, with the command written out where it can be read and repeated. */
export async function runFile(folder: Folder, path: string): Promise<void> {
  const runner = RUNNERS[languageOf(path)];
  if (!runner)
    return void notice('There is nothing here that can run this kind of file.', { severity: 'warning' });
  if (await save(folder, path)) runInTerminal(`${runner} ${quote(shellPath(folder, path))}`, runner);
}
export const openInTerminal = (folder: Folder, path: string, isDir: boolean): void =>
  void newTerminal({ cwd: isDir ? path : dirname(path) });
export const deploy = (folder: Folder, dir = folder.root): void =>
  runInTerminal(`vercel${dir === folder.root ? '' : ` ${quote(relative(folder, dir))}`}`);
