import type { Id, Ms, Unsubscribe } from './common';

export interface ShellIo {
  out: (text: string) => void;
  err: (text: string) => void;
  /** Resolves with a line typed by the player (for prompts such as `huggingface-cli login`). */
  readLine: (prompt: string, opts?: { secret?: boolean }) => Promise<string>;
  /** Terminal size for table/progress layouts. */
  cols: number;
  rows: number;
}

/** For "!cmd" in notebooks and scripts: runs commands and hands back text. Windows people type into use `TerminalService`. */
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
  /** 'clear': IPython.display.clear_output(). Remove what the cell has shown so far (with `wait`: when the next output comes). */
  kind: 'stdout' | 'stderr' | 'result' | 'display' | 'error' | 'clear';
  /** May contain ANSI colours, and carriage returns that rewrite the line (tqdm). For 'error' the whole traceback. */
  text?: string;
  /**
   * What Jupyter calls a mime bundle: 'text/html' from pandas and tqdm.notebook, 'image/png' (base64) from matplotlib,
   * 'text/latex' ... Errors carry `ename` and `evalue`.
   */
  data?: Record<string, string>;
  /** Names a display so that it can change later: with `update`, replace what was shown under this id. */
  displayId?: string;
  update?: boolean;
  wait?: boolean;
}

export interface PythonExecOptions {
  /**
   * Left out: a notebook cell, run by IPython with magics, "!cmd", rich results and coloured tracebacks.
   * '<stdin>': one statement of the REPL. Otherwise the path tracebacks show.
   */
  filename?: string;
  /** Run as `__main__` in a fresh namespace, like `python file.py`. Default: share the session's namespace (notebooks, REPL). */
  fresh?: boolean;
  argv?: string[];
  cwd?: string;
  env?: Record<string, string>;
  /** The program's own process on its machine and the one that started it. */
  pid?: number;
  ppid?: number;
  /** Set when the output goes to a terminal of this size: isatty(), coloured tracebacks, width of progress bars. */
  tty?: { cols: number; rows: number };
  onOutput: (o: PythonOutput) => void;
  /** Answers `input()` and `getpass()`. */
  readLine?: (prompt: string, opts?: { secret?: boolean }) => Promise<string>;
  /** The code set a handler for a signal (15 is SIGTERM), or took it back: `interrupt(signal)` reaches it. */
  onCatch?: (signal: number, on: boolean) => void;
}

export interface PythonResult {
  ok: boolean;
  /** 'ValueError: ...', 'KeyboardInterrupt', 'SystemExit: 3'. */
  error?: string;
  exitCode?: number;
  /** The number in "In [3]". */
  executionCount?: number;
}

export interface PythonSession {
  id: Id;
  status: 'loading' | 'idle' | 'busy' | 'dead';
  /** What is being waited for right now ('Starting Python', 'Loading pandas'), '' otherwise. */
  progress: string;
  /** Runs real CPython (Pyodide) code. Top-level await allowed. Calls queue up like cells of a notebook. */
  exec(code: string, opts: PythonExecOptions): Promise<PythonResult>;
  /** Suggestions at a position of the code, from the live objects. `start` and `end` are what a match replaces. */
  complete(
    code: string,
    cursor: number
  ): Promise<{ matches: { text: string; type: string }[]; start: number; end: number }>;
  /** Help on the name at a position, as a mime bundle; null when there is none. */
  inspect(code: string, cursor: number): Promise<{ name: string; data: Record<string, string> } | null>;
  /** Ctrl-C, or another signal its code handles. */
  interrupt(signal?: number): void;
  restart(): Promise<void>;
  dispose(): void;
  /** `status` or `progress` changed. */
  subscribe(listener: () => void): Unsubscribe;
}

export interface RuntimeService {
  openShell(opts: {
    machineId?: Id;
    volume: string;
    cwd: string;
    user: string;
    host: string;
    /** The process that starts it: $PPID. */
    parent?: number;
  }): ShellSession;
  openPython(opts: {
    machineId?: Id;
    volume: string;
    cwd: string;
    /** Directory of the virtual environment whose python this is. */
    venv?: string;
    /** `python3` in a terminal, which may wait for its first line for long and is no notebook even so. */
    terminal?: boolean;
  }): PythonSession;
}

/**
 * Paths on a machine: /workspace (and /content on notebook VMs, /storage/emulated/0 on the phone) is the machine's
 * volume. Everything else (/root, /tmp, /etc) is its container disk, this volume; a Runpod pod loses it when it is stopped.
 */
/** Volumes that begin like this are the whole disk of somebody else's own computer. */
export const PERSONAL = 'desk_';
/**
 * Logins of git that the machine itself looks after, like the keyring of a desktop: one address per line. Outside of the
 * home folder, so that nobody publishes them by uploading a folder of theirs.
 */
export const KEYRING = '/run/user/1000/keyring/git';
export const containerVolume = (machineId: Id): string => `sys_${machineId}`;

/** What a terminal draws on, normally xterm.js. */
export interface TerminalView {
  cols: number;
  rows: number;
  /** False while the window has no size yet: it calls resize as soon as it does. */
  measured?: boolean;
  /** Text with ANSI escapes. */
  write(data: string): void;
}

/**
 * An interactive login shell with everything a tty does: line editing, history, Ctrl-R, completion, Ctrl-C/Z, full-screen
 * programs (nano, vim, htop, tmux). Lives outside React and keeps running while no window shows it:
 *
 *   const off = session.attach({ cols, rows, write: (d) => xterm.write(d) });   // replays the screen
 *   xterm.onData((d) => session.input(d));  xterm.onResize(({ cols, rows }) => session.resize(cols, rows));
 */
export interface TerminalSession {
  id: Id;
  machineId?: Id;
  volume: string;
  user: string;
  host: string;
  createdAt: Ms;
  /** 'disconnected': the machine went away; Enter tries to reconnect. 'exited': the player typed exit. */
  status: 'running' | 'disconnected' | 'exited';
  /** Window title, e.g. 'root@3f2a91c0d7be: /workspace'. */
  title: string;
  cwd: string;
  /** What a program named the window with an escape sequence; '' when none did. */
  windowTitle: string;
  /** The shell's process id on its machine. */
  pid?: number;
  /** How the shell ended, once `status` is 'exited'. */
  exitCode?: number;
  /** Program in the foreground: 'bash', 'python', 'vim'. */
  foreground: string;
  attach(view: TerminalView): Unsubscribe;
  /** Raw keystrokes and pastes, as xterm.js reports them. */
  input(data: string): void;
  resize(cols: number, rows: number): void;
  /** Closes the window: like a closed ssh connection, only tmux, screen and nohup survive. */
  close(): void;
}

export interface TerminalService {
  open(opts: {
    machineId?: Id;
    volume: string;
    cwd: string;
    user: string;
    host: string;
    /** Typed for the player right after the prompt appears ("Run in terminal"). */
    command?: string;
  }): TerminalSession;
  /** Open sessions, oldest first. */
  list(filter?: { machineId?: Id; volume?: string }): TerminalSession[];
  get(id: Id): TerminalSession | undefined;
  /** Something about the list changed: opened, closed, title, foreground program, status. */
  subscribe(listener: () => void): Unsubscribe;
}

/** What `git` needs from the simulated GitHub. Repos keep real git objects under /.git of their volume. */
export interface GitHubService {
  /** Personal access tokens; also accepted as the password when pushing over https. */
  verifyToken(token: string): { login: string } | null;
  /** Repositories that exist in this world (not mirrored ones). */
  repo(
    fullName: string
  ): { fullName: string; volume: string; defaultBranch: string; private: boolean } | null;
  /** Repositories of the signed-in player, the most recently pushed first. */
  mine(): { fullName: string; volume: string; defaultBranch: string; private: boolean; pushedAt: Ms }[];
  /** Every file as it was at a commit. */
  filesAt(fullName: string, sha: string): Promise<Map<string, Uint8Array>>;
  /** A commit of the signed-in player, as github.com makes it. Without data the file is deleted. */
  commit?(input: {
    fullName: string;
    branch: string;
    message: string;
    files: { path: string; data: Uint8Array | string | null }[];
  }): Promise<{ ok: true; sha: string } | { ok: false; error: string }>;
  /** A new, empty repository of the signed-in player. */
  create?(input: {
    name: string;
    description?: string;
    private?: boolean;
  }): Promise<{ ok: true; fullName: string } | { ok: false; error: string }>;
  /** What an account may do in a repository of this world: read it, or push to it as well. Null: it does not see it. */
  mayUse?(login: string, fullName: string): 'read' | 'write' | null;
  /** GitHub lets nobody at it, its owner included: what git prints then. Null: it does. */
  locked?(fullName: string): string | null;
  /**
   * Asked when the objects of a push have arrived, before the branch moves. What git prints when GitHub refuses it; null
   * lets it in.
   */
  refusesPush?(push: {
    fullName: string;
    branch: string;
    commits: { sha: string }[];
  }): Promise<string | null>;
  /** What somebody who holds this token sees and may push to, the private repositories included. */
  opens?(token: string): { fullName: string; volume: string; private: boolean; defaultBranch: string }[];
  /** The public repository of the player whose commits carry this mail address, readable for anybody who looks. */
  showsMail?(email: string): Promise<string | null>;
  /** After a successful push; /.git and the files of the default branch are already up to date. */
  pushed?(push: {
    fullName: string;
    branch: string;
    commits: { sha: string; message: string; author: string; at: Ms }[];
    /** Whose token it was, and the disk it came from. */
    by?: string;
    from?: string;
  }): void;
}

declare module '@/kernel/services' {
  interface Services {
    terminals: TerminalService;
    github: GitHubService;
  }
}
