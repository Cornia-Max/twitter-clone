import type { Id } from './common';

export interface ShellIo {
  out: (text: string) => void;
  err: (text: string) => void;
  /** Resolves with a line typed by the player (for prompts such as `huggingface-cli login`). */
  readLine: (prompt: string, opts?: { secret?: boolean }) => Promise<string>;
  /** Terminal size for table/progress layouts. */
  cols: number;
  rows: number;
}

export interface ShellSession {
  id: Id;
  user: string;
  host: string;
  cwd: string;
  env: Record<string, string>;
  history: string[];
  prompt(): string;
  /** Runs a full command line (pipes, redirects, &&, ;, &, $VARS, globs, quotes). Resolves with the exit code. */
  run(line: string, io: ShellIo): Promise<number>;
  interrupt(): void;
  complete(line: string): Promise<string[]>;
  dispose(): void;
}

export interface PythonOutput {
  kind: 'stdout' | 'stderr' | 'result' | 'display' | 'error';
  text?: string;
  /** data:image/png from matplotlib, html from pandas/tqdm.notebook ... */
  data?: Record<string, string>;
}

export interface PythonExecOptions {
  filename?: string;
  /** Run as `__main__` in a fresh namespace, like `python file.py`. Default: share the session's namespace (notebooks, REPL). */
  fresh?: boolean;
  argv?: string[];
  cwd?: string;
  env?: Record<string, string>;
  onOutput: (o: PythonOutput) => void;
  /** Answers `input()` and `getpass()`. */
  readLine?: (prompt: string, opts?: { secret?: boolean }) => Promise<string>;
}

export interface PythonSession {
  id: Id;
  status: 'loading' | 'idle' | 'busy' | 'dead';
  /** Runs real CPython (Pyodide) code. Top-level await allowed. */
  exec(
    code: string,
    opts: { filename?: string; onOutput: (o: PythonOutput) => void }
  ): Promise<{ ok: boolean; error?: string }>;
  interrupt(): void;
  restart(): Promise<void>;
  dispose(): void;
}

export interface RuntimeService {
  openShell(opts: { machineId?: Id; volume: string; cwd: string; user: string; host: string }): ShellSession;
  openPython(opts: { machineId?: Id; volume: string; cwd: string }): PythonSession;
}
