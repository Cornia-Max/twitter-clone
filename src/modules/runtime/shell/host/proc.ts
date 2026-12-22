import { normalizePath } from '@/kernel/vfs';
import { FsError, reason } from './errors';
import { readFifo } from './fifo';
import { Reader, TextReader, toText } from './streams';
import type { Shell } from '../lang/shell';
import type { Tty } from '../tty/tty';
import type { Host } from './host';
import type { Fs, Stat } from './fs';
import type { Job } from './job';
import type { Chunk, Writer } from './streams';

/** Ends a program with a message on stderr and a status, like `exit(1)` after `perror`. */
export class Fatal extends Error {
  constructor(
    message: string,
    readonly status = 1,
    /** False prints the message as it is, without 'name: ' in front. */
    readonly prefixed = true
  ) {
    super(message);
  }
}

export type Program = (p: Proc) => number | void | Promise<number | void>;

export interface Streams {
  stdin: Reader;
  stdout: Writer;
  stderr: Writer;
}

const STDIN = /^(\/dev\/stdin|(\/dev|\/proc\/self)\/fd\/0)$/;

/** What a running program sees of the system. */
export class Proc {
  readonly name: string;
  readonly args: string[];
  readonly stdin: Reader;
  readonly stdout: Writer;
  readonly stderr: Writer;

  constructor(
    readonly pid: number,
    readonly argv: string[],
    readonly host: Host,
    readonly shell: Shell,
    readonly job: Job,
    readonly io: Streams,
    readonly env: Record<string, string>,
    readonly cwd: string
  ) {
    this.name = argv[0].slice(argv[0].lastIndexOf('/') + 1);
    this.args = argv.slice(1);
    this.stdin = io.stdin;
    this.stdout = io.stdout;
    this.stderr = io.stderr;
  }

  /** The files as whoever runs it may use them. */
  get fs(): Fs {
    return this.shell.fs;
  }
  /** Who runs it: root under sudo. */
  get user(): string {
    return this.shell.user;
  }
  get uid(): number {
    return this.shell.uid;
  }
  /** The terminal, when there is one to draw on. */
  get tty(): Tty | null {
    return this.shell.tty;
  }
  /** Colours, progress bars and tables only make sense when somebody is looking. */
  get isTty(): boolean {
    return this.stdout.isTty;
  }
  get cols(): number {
    return this.shell.cols;
  }
  get rows(): number {
    return this.shell.rows;
  }

  out(data: Chunk): void {
    this.job.check();
    this.job.whenRunning(() => this.stdout.write(data));
  }
  line(text = ''): void {
    this.out(`${text}\n`);
  }
  err(text: string): void {
    this.job.check();
    this.job.whenRunning(() => this.stderr.write(text));
  }
  /** `name: message` on stderr. */
  warn(message: string): void {
    this.err(`${this.name}: ${message}\n`);
  }
  /** Give the other end of a pipe (and the browser) a chance. Use in long loops. */
  async drain(): Promise<void> {
    await this.job.race(this.stdout.drain());
    await this.job.pass();
  }
  sleep(ms: number): Promise<void> {
    return this.job.sleep(ms);
  }
  race<T>(promise: Promise<T>): Promise<T> {
    return this.job.race(promise);
  }

  path(path: string): string {
    return normalizePath(path, this.cwd);
  }

  /** Asks on the terminal. null when the player pressed Ctrl-D. */
  async ask(prompt: string, options: { secret?: boolean } = {}): Promise<string | null> {
    return this.shell.ask(prompt, options, this.job, this.stdin);
  }

  /** Contents of the named files, or stdin when there are none (or '-'); missing ones are reported and skipped. */
  async *inputs(files: string[]): AsyncGenerator<{ name: string; reader: Reader }> {
    for (const name of files.length ? files : ['-']) {
      if (name === '-' || STDIN.test(name)) {
        yield { name, reader: this.stdin };
        continue;
      }
      try {
        const stream =
          this.fs.streams.get(name) ??
          ((await this.fs.stat(this.path(name)))?.type === 'fifo' && (await this.fs.may(this.path(name), 'r'))
            ? readFifo(this.fs.base, this.fs.real(this.path(name)))
            : this.fs.endless(this.path(name)));
        yield {
          name,
          reader: stream instanceof Reader ? stream : new TextReader(await this.fs.read(this.path(name)))
        };
      } catch (error) {
        this.failed = true;
        this.warn(`${name}: ${reason(error)}`);
      }
    }
  }
  /** Something went wrong that does not stop the program but decides its exit status. */
  failed = false;

  async textOf(file: string): Promise<string> {
    if (file === '-' || STDIN.test(file)) return this.stdin.text();
    try {
      return toText(await this.fs.read(this.path(file)));
    } catch (error) {
      throw new Fatal(`${file}: ${reason(error)}`);
    }
  }

  async statOf(file: string): Promise<Stat> {
    const stat = await this.fs.stat(this.path(file));
    if (!stat) throw new FsError('ENOENT', file);
    return stat;
  }

  /** Runs another command with this program's streams (xargs, sudo, time, env). */
  exec(
    argv: string[],
    options: Partial<Streams> & { env?: Record<string, string>; cwd?: string; user?: string } = {}
  ): Promise<number> {
    const { user } = options;
    return (user && user !== this.user ? this.shell.as(user) : this.shell).execute(
      argv,
      { stdin: this.stdin, stdout: this.stdout, stderr: this.stderr, ...options },
      this.job,
      { env: options.env ?? this.env, cwd: options.cwd }
    );
  }
}

/* ----------------------------------------------------- arguments --------------------------------------------------- */

export interface Options {
  opts: Record<string, string | true>;
  /** Values of options that may be repeated. */
  all: Record<string, string[]>;
  rest: string[];
}

/**
 * getopt_long. `short`: letters, those followed by ':' take a value. `long`: name to the letter (or key) it stands for;
 * a trailing ':' takes a value, '?' an optional one after '='. In `short`, '::' marks an optional value.
 */
export function options(
  p: Proc,
  short: string,
  long: Record<string, string> = {},
  config: { status?: number; stopAtFirst?: boolean; args?: string[]; numeric?: string } = {}
): Options {
  const status = config.status ?? 1;
  const opts: Options['opts'] = {};
  const all: Options['all'] = {};
  const rest: string[] = [];
  const args = config.args ?? p.args;
  const takes = (letter: string): boolean => short[short.indexOf(letter) + 1] === ':';
  const put = (key: string, value: string | true): void => {
    opts[key] = value;
    (all[key] ??= []).push(value === true ? '' : value);
  };
  const usage = (message: string): Fatal =>
    new Fatal(`${p.name}: ${message}\nTry '${p.name} --help' for more information.`, status, false);
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--') {
      for (const one of args.slice(i + 1)) rest.push(one);
      break;
    }
    if (arg.startsWith('--')) {
      const equals = arg.indexOf('=');
      const name = arg.slice(2, equals < 0 ? undefined : equals);
      const names = Object.keys(long);
      const match =
        names.includes(name) || names.includes(`${name}:`) || names.includes(`${name}?`)
          ? [name]
          : [...new Set(names.map((n) => n.replace(/[:?]$/, '')))].filter((n) => n.startsWith(name));
      if (!match.length) throw usage(`unrecognized option '${arg}'`);
      if (match.length > 1)
        throw usage(
          `option '--${name}' is ambiguous; possibilities: ${match.map((m) => `'--${m}'`).join(' ')}`
        );
      const found = names.find((n) => n.replace(/[:?]$/, '') === match[0]) as string;
      const key = long[found];
      if (found.endsWith(':')) {
        const value = equals < 0 ? args[++i] : arg.slice(equals + 1);
        if (value === undefined) throw usage(`option '--${match[0]}' requires an argument`);
        put(key, value);
      } else put(key, equals < 0 ? true : arg.slice(equals + 1));
      continue;
    }
    if (config.numeric && /^-\d+$/.test(arg)) {
      put(config.numeric, arg.slice(1));
      continue;
    }
    if (arg.startsWith('-') && arg.length > 1) {
      for (let k = 1; k < arg.length; k++) {
        const letter = arg[k];
        if (letter === ':' || !short.includes(letter)) throw usage(`invalid option -- '${letter}'`);
        // 'n::' takes a value only when it is attached: -n20.
        if (short.startsWith('::', short.indexOf(letter) + 1)) {
          put(letter, arg.slice(k + 1) || true);
          break;
        }
        if (takes(letter)) {
          const value = arg.slice(k + 1) || args[++i];
          if (value === undefined) throw usage(`option requires an argument -- '${letter}'`);
          put(letter, value);
          break;
        }
        put(letter, true);
      }
      continue;
    }
    if (config.stopAtFirst) {
      for (const one of args.slice(i)) rest.push(one);
      break;
    }
    rest.push(arg);
  }
  return { opts, all, rest };
}
