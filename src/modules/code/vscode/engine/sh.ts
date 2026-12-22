import { service } from '@/kernel/services';
import { shellPath } from './folders';
import type { Folder } from './types';

export interface ShResult {
  exit: number;
  out: string;
  err: string;
}

/** Quotes one word for the shell. */
export const quote = (word: string): string =>
  /^[\w@%+=:,./-]+$/.test(word) ? word : `'${word.replace(/'/g, "'\\''")}'`;

const waiting = new Map<string, Promise<unknown>>();
/** Runs a command on the folder's machine, out of sight. One after the other per folder, as git needs it. */
export function sh(folder: Folder, line: string): Promise<ShResult> {
  const run = async (): Promise<ShResult> => {
    const { machineId, volume, user, host } = folder;
    const shell = service('runtime').openShell({ machineId, volume, cwd: shellPath(folder), user, host });
    const result: ShResult = { exit: 1, out: '', err: '' };
    try {
      // Through a pipe, as programs colour and page what they print for a terminal.
      result.exit = await shell.run(`set -o pipefail; { ${line}; } | cat`, {
        out: (text) => void (result.out += text),
        err: (text) => void (result.err += text),
        readLine: () => Promise.resolve(''),
        cols: 200,
        rows: 50
      });
    } catch (error) {
      result.err += error instanceof Error ? error.message : String(error);
    } finally {
      shell.dispose();
    }
    return result;
  };
  const next = (waiting.get(folder.id) ?? Promise.resolve()).then(run, run);
  waiting.set(folder.id, next);
  return next;
}
