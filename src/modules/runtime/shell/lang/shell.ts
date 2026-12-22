import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { normalizePath } from '@/kernel/vfs';
import { Fatal, Proc } from '../host/proc';
import { FsError, Killed, reason, SIGNALS } from '../host/errors';
import { Job } from '../host/job';
import { BrokenPipe, Capture, concat, devNull, Pipe, TextReader, toBytes } from '../host/streams';
import { findProgram } from '../programs/registry';
import { ArithProblem } from './arith';
import { BUILTINS } from './builtins';
import { arithmetic, expandPattern, expandString, expandWords, ExpansionProblem } from './expand';
import { globToRegex } from './glob';
import { parse, parseTemplate, SyntaxProblem } from './parser';
import { compare, unaryTest } from './test-expr';
import type { Assign, Command, Cond, Pipeline, Redirect, Script, Statement, Word } from './ast';
import type { Scope } from './expand';
import type { Host } from '../host/host';
import type { Streams } from '../host/proc';
import type { Chunk, Reader, Writer } from '../host/streams';
import type { Tty } from '../tty/tty';

declare module '@/kernel/bus' {
  interface WorldEvents {
    /** The player ran a command in a terminal. */
    'shell.command': { machineId?: string; volume: string; command: string; cwd: string; exitCode: number };
  }
}

export interface Io extends Streams {
  extra?: Map<number, Reader | Writer>;
}

type Value = string | string[] | Map<string, string>;
interface Variable {
  value: Value | undefined;
  exported?: boolean;
  readonly?: boolean;
  /** declare -i */
  integer?: boolean;
}

export class ExitShell extends Error {
  constructor(readonly status: number) {
    super('exit');
  }
}
export class LoopControl extends Error {
  constructor(
    readonly kind: 'break' | 'continue',
    public levels: number
  ) {
    super(kind);
  }
}
export class ReturnFrom extends Error {
  constructor(readonly status: number) {
    super('return');
  }
}

export type AskFunction = (prompt: string, options: { secret?: boolean }) => Promise<string>;

export interface ShellSetup {
  cwd: string;
  tty?: Tty | null;
  interactive?: boolean;
  env?: Record<string, string>;
  /** Runs as this user instead of the one that logged in (sudo, su, services). */
  user?: string;
  /** Asks when there is no tty (notebooks). */
  ask?: AskFunction;
  size?: { cols: number; rows: number };
}

const YIELD_EVERY = 12;

export class Shell implements Scope {
  cwd: string;
  tty: Tty | null;
  interactive: boolean;
  /** Started by logging in, not from another shell. */
  login = false;
  positional: string[] = [];
  /** $0 */
  scriptName = 'bash';
  /** Prefix of error messages in scripts: file name; line is added. */
  source: string | null = null;
  line = 0;
  status = 0;
  pid: number;
  lastBackground: number | null = null;
  readonly startedAt = clock.now();
  readonly options = {
    errexit: false,
    nounset: false,
    xtrace: false,
    noglob: false,
    pipefail: false,
    noclobber: false
  };
  readonly shopt: Record<string, boolean> = {
    nullglob: false,
    dotglob: false,
    globstar: false,
    nocaseglob: false,
    nocasematch: false,
    checkwinsize: true,
    histappend: false,
    histverify: false,
    expand_aliases: false,
    extglob: true
  };
  functions = new Map<string, Command>();
  aliases = new Map<string, string>();
  traps = new Map<string, string>();
  history: string[] = [];
  jobs: Job[] = [];
  directories: string[] = [];
  askWithoutTty?: AskFunction;
  size: { cols: number; rows: number };
  /** Who it runs as. The variables USER and SUDO_USER do not decide that. */
  readonly user: string;
  private variables = new Map<string, Variable>();
  private locals: Map<string, Variable | undefined>[] = [];
  /** Functions being run, innermost first. */
  private callers: string[] = [];
  private depth = 0;
  private tolerant = 0;
  private lastYield = 0;
  private temporary = 0;

  constructor(
    readonly host: Host,
    setup: ShellSetup
  ) {
    this.cwd = setup.cwd;
    this.user = setup.user ?? host.user;
    this.tty = setup.tty ?? null;
    this.interactive = setup.interactive ?? false;
    this.askWithoutTty = setup.ask;
    this.size = setup.size ?? { cols: 80, rows: 24 };
    this.shopt.expand_aliases = this.interactive;
    this.pid = host.newPid();
    for (const [name, value] of Object.entries({ ...host.environment(), ...setup.env }))
      this.variables.set(name, { value, exported: true });
    this.variables.set('PWD', { value: this.cwd, exported: true });
    this.variables.set('IFS', { value: ' \t\n' });
    this.variables.set('PS2', { value: '> ' });
    this.variables.set('PS4', { value: '+ ' });
    this.variables.set('BASH_VERSION', { value: '5.2.21(1)-release' });
    this.variables.set('BASH_VERSINFO', { value: ['5', '2', '21', '1', 'release', 'x86_64-pc-linux-gnu'] });
    this.variables.set('HOSTNAME', { value: host.name });
    this.variables.set('HOSTTYPE', { value: 'x86_64' });
    this.variables.set('OSTYPE', { value: 'linux-gnu' });
    this.variables.set('OPTIND', { value: '1' });
  }

  get fs(): Host['fs'] {
    return this.host.fs;
  }
  get cols(): number {
    return this.tty?.cols ?? this.size.cols;
  }
  get rows(): number {
    return this.tty?.rows ?? this.size.rows;
  }
  get flags(): Scope['flags'] {
    return {
      nounset: this.options.nounset,
      noglob: this.options.noglob,
      nullglob: this.shopt.nullglob,
      dotglob: this.shopt.dotglob,
      globstar: this.shopt.globstar,
      nocaseglob: this.shopt.nocaseglob
    };
  }

  /** A forked copy: changes inside do not come back. */
  fork(): Shell {
    const copy = new Shell(this.host, {
      cwd: this.cwd,
      user: this.user,
      tty: this.tty,
      ask: this.askWithoutTty,
      size: this.size
    });
    copy.pid = this.pid;
    copy.variables = new Map(
      [...this.variables].map(([k, v]) => [
        k,
        {
          ...v,
          value: Array.isArray(v.value) ? [...v.value] : v.value instanceof Map ? new Map(v.value) : v.value
        }
      ])
    );
    copy.positional = [...this.positional];
    copy.callers = [...this.callers];
    copy.depth = this.depth + 1;
    copy.scriptName = this.scriptName;
    copy.source = this.source;
    copy.line = this.line;
    copy.status = this.status;
    copy.lastBackground = this.lastBackground;
    Object.assign(copy.options, this.options);
    Object.assign(copy.shopt, this.shopt);
    copy.functions = new Map(this.functions);
    copy.aliases = new Map(this.aliases);
    copy.history = this.history;
    copy.jobs = [...this.jobs];
    copy.directories = [...this.directories];
    copy.tolerant = this.tolerant;
    copy.locals = this.locals.map((l) => new Map(l));
    return copy;
  }

  /** A new shell process that only inherits the environment: scripts, bash -c. */
  child(env = this.exported()): Shell {
    return new Shell(this.host, {
      cwd: this.cwd,
      user: this.user,
      tty: this.tty,
      env,
      ask: this.askWithoutTty,
      size: this.size
    });
  }

  /** The same place and environment for a command that runs as somebody else. */
  as(user: string): Shell {
    return new Shell(this.host, {
      cwd: this.cwd,
      user,
      tty: this.tty,
      env: this.exported(),
      ask: this.askWithoutTty,
      size: this.size
    });
  }

  /* ---------------------------------------------------- variables ------------------------------------------------- */

  variable(name: string): Variable | undefined {
    return this.variables.get(name);
  }
  names(): string[] {
    return [...this.variables.keys()].sort();
  }

  param(name: string): string | undefined {
    switch (name) {
      case '?':
        return String(this.status);
      case '$':
        return String(this.pid);
      case '!':
        return this.lastBackground === null ? undefined : String(this.lastBackground);
      case '#':
        return String(this.positional.length);
      case '@':
      case '*':
        return this.positional.join(' ');
      case '0':
        return this.scriptName;
      case '-':
        return `h${this.interactive ? 'im' : ''}B${this.interactive ? 'Hs' : ''}${this.options.errexit ? 'e' : ''}`;
      case '_':
        return this.get('_');
      case 'RANDOM':
        return String(Math.floor(Math.random() * 32768));
      case 'FUNCNAME':
        return this.callers[0];
      case 'BASH_SUBSHELL':
        return String(this.depth);
      case 'SECONDS':
        return String(Math.floor((clock.now() - this.startedAt) / 1000));
      case 'EPOCHSECONDS':
        return String(Math.floor(clock.now() / 1000));
      case 'EPOCHREALTIME':
        return (clock.now() / 1000).toFixed(6);
      case 'LINENO':
        return String(this.line);
      case 'COLUMNS':
        return String(this.cols);
      case 'LINES':
        return String(this.rows);
      case 'BASHPID':
        return String(this.pid);
      case 'PPID':
        return '1';
      case 'UID':
      case 'EUID':
        return String(this.uid);
    }
    if (/^\d+$/.test(name)) return this.positional[Number(name) - 1];
    return this.get(name);
  }
  get(name: string): string | undefined {
    const value = this.variables.get(name)?.value;
    if (value === undefined || typeof value === 'string') return value;
    return Array.isArray(value) ? value[0] : value.get('0');
  }
  array(name: string): string[] | undefined {
    const value = this.variables.get(name)?.value;
    if (Array.isArray(value)) return value.filter((v) => v !== undefined);
    return value instanceof Map ? [...value.values()] : undefined;
  }
  keys(name: string): string[] | undefined {
    const value = this.variables.get(name)?.value;
    if (Array.isArray(value)) return Object.keys(value);
    return value instanceof Map ? [...value.keys()] : undefined;
  }
  element(name: string, index: string): string | undefined {
    const value = this.variables.get(name)?.value;
    if (value instanceof Map) return value.get(index);
    if (Array.isArray(value)) return value.at(Number(index) || 0);
    return Number(index) === 0 ? value : undefined;
  }
  assign(name: string, value: string, index?: string): void {
    const variable = this.variables.get(name) ?? { value: undefined };
    if (variable.readonly) throw new ExpansionProblem(`${name}: readonly variable`);
    if (index === undefined) {
      if (Array.isArray(variable.value)) variable.value[0] = value;
      else if (variable.value instanceof Map) variable.value.set('0', value);
      else variable.value = value;
    } else if (variable.value instanceof Map) variable.value.set(index, value);
    else {
      const list = Array.isArray(variable.value)
        ? variable.value
        : variable.value === undefined
          ? []
          : [variable.value];
      const at = Number(index);
      list[at < 0 ? list.length + at : at] = value;
      variable.value = list;
    }
    this.variables.set(name, variable);
  }
  assignValue(name: string, value: Value | undefined): void {
    const variable = this.variables.get(name) ?? { value: undefined };
    if (variable.readonly) throw new ExpansionProblem(`${name}: readonly variable`);
    variable.value = value;
    this.variables.set(name, variable);
  }
  mark(name: string, flags: Omit<Variable, 'value'>): void {
    this.variables.set(name, { value: undefined, ...this.variables.get(name), ...flags });
  }
  unset(name: string, index?: string): void {
    const variable = this.variables.get(name);
    if (variable?.readonly) throw new ExpansionProblem(`${name}: cannot unset: readonly variable`);
    if (index === undefined) this.variables.delete(name);
    else if (variable?.value instanceof Map) variable.value.delete(index);
    else if (Array.isArray(variable?.value)) delete variable.value[Number(index)];
  }
  local(name: string): boolean {
    const scope = this.locals.at(-1);
    if (!scope) return false;
    if (!scope.has(name)) {
      scope.set(name, this.variables.get(name));
      this.variables.set(name, { value: undefined });
    }
    return true;
  }
  exported(): Record<string, string> {
    const env: Record<string, string> = {};
    for (const [name, { value, exported }] of this.variables)
      if (exported && typeof value === 'string') env[name] = value;
    return env;
  }
  get uid(): number {
    return this.host.accounts.user(this.user)?.uid ?? this.host.uid;
  }
  homeOf(user: string): string | null {
    return this.host.accounts.user(user)?.home ?? null;
  }

  /* ---------------------------------------------------- substitution ---------------------------------------------- */

  /** Set while a statement runs, so substitutions inside words die with it. */
  private current: { io: Io; job: Job } | null = null;

  async substitute(script: Script): Promise<string> {
    const { io, job } = this.context();
    const capture = new Capture();
    const sub = this.fork();
    this.status = await sub.isolated(script, { ...io, stdout: capture }, job);
    return capture.text;
  }
  async processSubstitution(dir: '<' | '>', script: Script): Promise<string> {
    const { io, job } = this.context();
    const path = `/tmp/.sh-fd-${this.pid}-${++this.temporary}`;
    if (dir === '<') {
      const capture = new Capture();
      await this.fork().isolated(script, { ...io, stdout: capture }, job);
      await this.fs.write(path, capture.bytes);
    } else {
      await this.fs.write(path, '');
      job.finished.then(
        async () => {
          const input = new TextReader(await this.fs.read(path));
          await this.fork().isolated(script, { ...io, stdin: input }, new Job('process substitution'));
          await this.fs.rm(path);
        },
        () => undefined
      );
    }
    if (dir === '<') void job.finished.then(() => this.fs.rm(path)).catch(() => undefined);
    return path;
  }
  private context(): { io: Io; job: Job } {
    if (!this.current) throw new ExpansionProblem('command substitution: no running command');
    return this.current;
  }

  /** Runs a script and turns `exit` and friends into a status. */
  async isolated(script: Script, io: Io, job: Job): Promise<number> {
    try {
      this.status = await this.script(script, io, job);
    } catch (error) {
      if (error instanceof ExitShell) this.status = error.status;
      else if (error instanceof ReturnFrom) this.status = error.status;
      else if (error instanceof LoopControl) this.status = 0;
      else throw error;
    }
    return this.finishWithTrap(io, job);
  }

  async finishWithTrap(io: Io, job: Job): Promise<number> {
    const action = this.traps.get('EXIT');
    if (!action) return this.status;
    this.traps.delete('EXIT');
    const { status } = this;
    try {
      await this.script(parse(action), io, job);
    } catch (error) {
      if (error instanceof ExitShell) return error.status;
      throw error;
    }
    return status;
  }

  /* ------------------------------------------------------ running ------------------------------------------------- */

  complain(io: Io, message: string): void {
    const where = this.source === null ? 'bash' : `${this.source}: line ${this.line}`;
    io.stderr.write(`${where}: ${message}\n`);
  }

  /** Parses and runs text; syntax errors are reported like bash does. */
  async runText(text: string, io: Io, job: Job): Promise<number> {
    let script: Script;
    try {
      script = parse(text);
    } catch (error) {
      if (!(error instanceof SyntaxProblem)) throw error;
      if (this.source !== null) this.line = error.line;
      this.complain(io, error.message);
      return (this.status = 2);
    }
    return this.script(script, io, job);
  }

  async script(script: Script, io: Io, job: Job): Promise<number> {
    for (const statement of script.statements) this.status = await this.statement(statement, io, job);
    return this.status;
  }

  /** Keeps endless loops from freezing the page and makes them interruptible. */
  private async breathe(job: Job): Promise<void> {
    job.check();
    const now = performance.now();
    if (now - this.lastYield > YIELD_EVERY) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      this.lastYield = performance.now();
    }
    await job.pass();
  }

  async statement(statement: Statement, io: Io, job: Job): Promise<number> {
    await this.breathe(job);
    if (statement.background) return this.background(statement, io, job);
    const { first, rest } = statement;
    let status = await this.guarded(first, io, job, rest.length > 0);
    for (const [i, { op, pipeline }] of rest.entries()) {
      if ((op === '&&') !== (status === 0)) continue;
      status = await this.guarded(pipeline, io, job, i < rest.length - 1);
    }
    return status;
  }

  private async guarded(pipeline: Pipeline, io: Io, job: Job, tolerated: boolean): Promise<number> {
    if (tolerated || pipeline.negate) this.tolerant++;
    let status: number;
    try {
      status = await this.pipeline(pipeline, io, job);
    } finally {
      if (tolerated || pipeline.negate) this.tolerant--;
    }
    this.status = status;
    if (status !== 0 && this.options.errexit && !tolerated && !this.tolerant && !pipeline.negate)
      throw new ExitShell(status);
    return status;
  }

  background(statement: Statement, io: Io, _parent: Job): number {
    const job = new Job(statement.source);
    job.pgid = this.host.newPid();
    const sub = this.fork();
    sub.interactive = false;
    this.lastBackground = job.pgid;
    this.addJob(job);
    if (this.interactive) io.stderr.write(`[${job.number}] ${job.pgid}\n`);
    const inherited: Io = { ...io, stdin: io.stdin.isTty ? new TextReader('') : io.stdin };
    void this.supervise(job, () =>
      sub.isolated({ statements: [{ ...statement, background: false }] }, inherited, job)
    );
    return 0;
  }

  addJob(job: Job): void {
    if (job.number) return;
    this.jobs = this.jobs.filter((j) => j.state !== 'done' || !j.disowned);
    job.number = Math.max(0, ...this.jobs.map((j) => j.number ?? 0)) + 1;
    this.jobs.push(job);
  }

  /** Runs work as a job until it ends or is killed, and records how it ended. */
  async supervise(job: Job, work: () => Promise<number>): Promise<number> {
    this.host.jobs.add(job);
    let status: number;
    try {
      status = await job.race(work());
    } catch (error) {
      if (error instanceof Killed) status = 128 + error.signal;
      else if (error instanceof ExitShell) ({ status } = error);
      else if (error instanceof BrokenPipe) status = 141;
      else {
        console.error('[shell]', error);
        status = 1;
      }
    } finally {
      this.host.jobs.delete(job);
    }
    job.done(status);
    return status;
  }

  private async pipeline(pipeline: Pipeline, io: Io, job: Job): Promise<number> {
    const started = performance.now();
    let status: number;
    const { commands, both } = pipeline;
    if (commands.length === 1) status = await this.command(commands[0], io, job);
    else {
      const statuses: number[] = [];
      const pipes = commands.slice(1).map(() => new Pipe());
      await Promise.all(
        commands.map(async (command, i) => {
          const sub = this.fork();
          const stdin = i ? pipes[i - 1] : io.stdin;
          const stdout = i < pipes.length ? pipes[i] : io.stdout;
          const stage: Io = { ...io, stdin, stdout, stderr: both[i] ? stdout : io.stderr };
          try {
            statuses[i] = await sub.isolated(
              {
                statements: [
                  {
                    first: { commands: [command], negate: false, timed: false, both: [] },
                    rest: [],
                    background: false,
                    source: ''
                  }
                ]
              },
              stage,
              job
            );
          } catch (error) {
            if (error instanceof BrokenPipe) statuses[i] = 141;
            else throw error;
          } finally {
            if (i < pipes.length) pipes[i].close();
            if (i) pipes[i - 1].cancel();
          }
        })
      );
      this.assignValue('PIPESTATUS', statuses.map(String));
      status = this.options.pipefail ? (statuses.findLast((s) => s !== 0) ?? 0) : (statuses.at(-1) ?? 0);
    }
    if (pipeline.timed) {
      const seconds = (performance.now() - started) / 1000;
      const show = (s: number): string => `${Math.floor(s / 60)}m${(s % 60).toFixed(3)}s`;
      io.stderr.write(
        `\nreal\t${show(seconds)}\nuser\t${show(seconds * 0.12)}\nsys\t${show(seconds * 0.04)}\n`
      );
    }
    return pipeline.negate ? +(status === 0) : status;
  }

  private async command(command: Command, io: Io, job: Job): Promise<number> {
    const outer = this.current;
    this.current = { io, job };
    try {
      if (command.t === 'simple') return await this.simple(command, io, job);
      if (!command.redirects.length) return await this.compound(command, io, job);
      const opened = await this.redirect(command.redirects, io);
      if (!opened) return 1;
      this.current = { io: opened.io, job };
      try {
        return await this.compound(command, opened.io, job);
      } finally {
        await opened.close();
      }
    } catch (error) {
      if (error instanceof ExpansionProblem || error instanceof ArithProblem) {
        this.complain(io, error.message);
        if (!this.interactive && error instanceof ExpansionProblem) throw new ExitShell(1);
        return 1;
      }
      throw error;
    } finally {
      this.current = outer;
    }
  }

  private async compound(command: Exclude<Command, { t: 'simple' }>, io: Io, job: Job): Promise<number> {
    switch (command.t) {
      case 'group':
        return this.script(command.body, io, job);
      case 'subshell':
        return this.fork().isolated(command.body, { ...io }, job);
      case 'function':
        this.functions.set(command.name, command.body);
        return 0;
      case 'if': {
        for (const { test, body } of command.arms)
          if (await this.test(test, io, job)) return this.script(body, io, job);
        return command.otherwise ? this.script(command.otherwise, io, job) : 0;
      }
      case 'while': {
        let status = 0;
        while ((await this.test(command.test, io, job)) !== command.until) {
          const step = await this.iteration(command.body, io, job);
          if (step.stop) return 0;
          status = step.status;
          await this.breathe(job);
        }
        return status;
      }
      case 'for': {
        const words = command.words ? await expandWords(command.words, this) : [...this.positional];
        let status = 0;
        for (const word of words) {
          this.assign(command.name, word);
          const step = await this.iteration(command.body, io, job);
          if (step.stop) return 0;
          status = step.status;
        }
        return status;
      }
      case 'cfor': {
        let status = 0;
        const has = (word: Word): boolean => word.parts.length > 0;
        if (has(command.init)) await arithmetic(command.init, this);
        while (!has(command.test) || (await arithmetic(command.test, this)) !== 0) {
          const step = await this.iteration(command.body, io, job);
          if (step.stop) return 0;
          status = step.status;
          if (has(command.step)) await arithmetic(command.step, this);
          await this.breathe(job);
        }
        return status;
      }
      case 'case': {
        const subject = await expandString(command.subject, this);
        let status = 0;
        let fallThrough = false;
        for (const { patterns, body, end } of command.arms) {
          let matches = fallThrough;
          for (const pattern of patterns)
            matches ||= globToRegex(await expandPattern(pattern, this), {
              ignoreCase: this.shopt.nocasematch
            }).test(subject);
          if (!matches) continue;
          status = await this.script(body, io, job);
          if (end === ';;') return status;
          fallThrough = end === ';&';
        }
        return status;
      }
      case 'cond':
        return (await this.condition(command.expr)) ? 0 : 1;
      case 'arith':
        return (await arithmetic(command.expr, this)) !== 0 ? 0 : 1;
    }
  }

  private async test(script: Script, io: Io, job: Job): Promise<boolean> {
    this.tolerant++;
    try {
      return (await this.script(script, io, job)) === 0;
    } finally {
      this.tolerant--;
    }
  }

  private async iteration(body: Script, io: Io, job: Job): Promise<{ status: number; stop: boolean }> {
    try {
      return { status: await this.script(body, io, job), stop: false };
    } catch (error) {
      if (!(error instanceof LoopControl)) throw error;
      if (--error.levels > 0) throw error;
      return { status: 0, stop: error.kind === 'break' };
    }
  }

  private async condition(expr: Cond): Promise<boolean> {
    switch (expr.t) {
      case 'not':
        return !(await this.condition(expr.a));
      case 'and':
        return (await this.condition(expr.a)) && (await this.condition(expr.b));
      case 'or':
        return (await this.condition(expr.a)) || (await this.condition(expr.b));
      case 'unary':
        return unaryTest(expr.op, await expandString(expr.a, this), this);
      case 'binary': {
        const a = await expandString(expr.a, this);
        const ignoreCase = this.shopt.nocasematch;
        if (expr.op === '=~') {
          const match = new RegExp(await expandPatternAsRegex(expr.b, this), ignoreCase ? 'i' : '').exec(a);
          this.assignValue('BASH_REMATCH', match ? match.map((m) => m ?? '') : []);
          return !!match;
        }
        if (expr.op === '==' || expr.op === '=' || expr.op === '!=')
          return (
            globToRegex(await expandPattern(expr.b, this), { ignoreCase }).test(a) === (expr.op !== '!=')
          );
        const b = await expandString(expr.b, this);
        if (/^-(eq|ne|lt|le|gt|ge)$/.test(expr.op))
          return compare(
            expr.op,
            String(await arithmetic(parseTemplate(a || '0'), this)),
            String(await arithmetic(parseTemplate(b || '0'), this)),
            this
          );
        return compare(expr.op, a, b, this);
      }
    }
  }

  /* ---------------------------------------------------- redirection ----------------------------------------------- */

  private async redirect(list: Redirect[], io: Io): Promise<{ io: Io; close: () => Promise<void> } | null> {
    const next: Io = { ...io, extra: new Map(io.extra) };
    const closers: (() => void | Promise<void>)[] = [];
    const close = async (): Promise<void> => {
      for (const closer of closers.splice(0)) await closer();
    };
    const get = (fd: number): Reader | Writer | undefined =>
      fd === 0 ? next.stdin : fd === 1 ? next.stdout : fd === 2 ? next.stderr : next.extra?.get(fd);
    const put = (fd: number, stream: Reader | Writer): void => {
      if (fd === 0) next.stdin = stream as Reader;
      else if (fd === 1) next.stdout = stream as Writer;
      else if (fd === 2) next.stderr = stream as Writer;
      else next.extra?.set(fd, stream);
    };
    for (const { fd, op, target } of list) {
      const name = op === '<<' ? await expandString(target, this) : await this.single(target);
      try {
        if (op === '<<' || op === '<<<') put(0, new TextReader(op === '<<<' ? `${name}\n` : name));
        else if (op === '<&' || op === '>&') {
          if (name === '-')
            put((fd as number) ?? (op === '<&' ? 0 : 1), op === '<&' ? new TextReader('') : devNull);
          else if (/^\d+$/.test(name)) {
            const stream = get(Number(name));
            if (!stream) throw new Error(`${name}: Bad file descriptor`);
            put((fd as number) ?? (op === '<&' ? 0 : 1), stream);
          } else {
            const file = await this.openFile(name, false);
            closers.push(() => file.close());
            put(1, file);
            put(2, file);
          }
        } else if (op === '<' || op === '<>') {
          const path = normalizePath(name, this.cwd);
          if (path === '/dev/tty' || path === '/dev/stdin') put((fd as number) ?? 0, io.stdin);
          else put((fd as number) ?? 0, new TextReader(await this.fs.read(path)));
        } else {
          const file = await this.openFile(name, op === '>>', op === '>' && this.options.noclobber);
          closers.push(() => file.close());
          if (fd === 'both') {
            put(1, file);
            put(2, file);
          } else put(fd ?? 1, file);
        }
      } catch (error) {
        await close();
        this.complain(io, error instanceof FsError ? `${name}: ${error.message}` : reason(error));
        return null;
      }
    }
    return { io: next, close };
  }

  private async single(word: Word): Promise<string> {
    const names = await expandWords([word], this);
    if (names.length !== 1)
      throw new ExpansionProblem(`${await expandString(word, this)}: ambiguous redirect`);
    return names[0];
  }

  async openFile(name: string, append: boolean, exclusive = false): Promise<Writer> {
    const path = normalizePath(name, this.cwd);
    if (path === '/dev/tty' && this.tty) return this.tty;
    if (path === '/dev/stderr') return this.context().io.stderr;
    if (path === '/dev/stdout') return this.context().io.stdout;
    if (this.fs.isSink(path)) return devNull;
    const existing = await this.fs.stat(path);
    if (exclusive && existing) throw new Error(`${name}: cannot overwrite existing file`);
    if (!append || !existing) await this.fs.write(name.endsWith('/') ? `${path}/` : path, '');
    else if (existing.type === 'dir') throw new FsError('EISDIR', name);
    return new FileWriter(this.host, path);
  }

  /* -------------------------------------------------- simple commands --------------------------------------------- */

  private async simple(
    command: Extract<Command, { t: 'simple' }>,
    io: Io,
    job: Job,
    expanded: string[] = []
  ): Promise<number> {
    if (this.source !== null) this.line = command.line;
    const [head] = command.words;
    const alias =
      this.shopt.expand_aliases && head?.parts.length === 1 && head.parts[0].t === 'lit' && !head.parts[0].q
        ? head.parts[0].v
        : null;
    if (alias && this.aliases.has(alias) && !expanded.includes(alias)) {
      const script = parse(this.aliases.get(alias) as string);
      const last = script.statements.at(-1);
      const tail = (last?.rest.at(-1)?.pipeline ?? last?.first)?.commands;
      const target = tail?.at(-1);
      if (tail && target?.t === 'simple') {
        tail[tail.length - 1] = {
          ...target,
          assigns: [...command.assigns, ...target.assigns],
          words: [...target.words, ...command.words.slice(1)],
          redirects: [...target.redirects, ...command.redirects]
        };
        const only =
          tail.length === 1 && script.statements.length === 1 && !last?.rest.length ? tail[0] : null;
        if (only?.t === 'simple') return this.simple(only, io, job, [...expanded, alias]);
        return this.script(script, io, job);
      }
    }

    const argv = await expandWords(command.words, this);
    const builtin = argv.length ? (this.functions.has(argv[0]) ? undefined : BUILTINS[argv[0]]) : undefined;
    const declares = /^(declare|typeset|local|export|readonly)$/.test(argv[0] ?? '');

    if (!argv.length || declares) {
      const before = this.status;
      this.status = 0;
      if (declares) {
        for (const { name } of command.assigns)
          if (argv[0] !== 'export' && argv[0] !== 'readonly') this.local(name);
        const associative = argv.some((a) => /^-\w*A/.test(a));
        for (const assign of command.assigns) {
          if (associative) this.assignValue(assign.name, new Map());
          await this.assignment(assign);
        }
        argv.push(...command.assigns.map((a) => a.name));
      } else {
        for (const assign of command.assigns) await this.assignment(assign);
        if (this.options.xtrace && command.assigns.length)
          for (const { name } of command.assigns) io.stderr.write(`+ ${name}=${this.get(name) ?? ''}\n`);
        if (!command.redirects.length) return command.assigns.length ? this.status : before;
        const opened = await this.redirect(command.redirects, io);
        await opened?.close();
        return opened ? 0 : 1;
      }
    }

    if (this.options.xtrace)
      io.stderr.write(`${this.get('PS4') ?? '+ '}${argv.map(quoteIfNeeded).join(' ')}\n`);

    const opened = command.redirects.length
      ? await this.redirect(command.redirects, io)
      : { io, close: async () => undefined };
    if (!opened) return 1;
    if (argv[0] === 'exec' && argv.length === 1) {
      // Files that were open under these numbers get their last lines now.
      const open = (from: Io): (Reader | Writer)[] => [
        from.stdout,
        from.stderr,
        ...(from.extra?.values() ?? [])
      ];
      const kept = new Set(open(opened.io));
      for (const old of open(io)) if (old instanceof FileWriter && !kept.has(old)) await old.close();
      Object.assign(io, opened.io);
      return 0;
    }
    try {
      // VAR=x command: only that command sees it.
      const temporary: Record<string, string> = {};
      const restore: [string, Variable | undefined][] = [];
      if (!declares)
        for (const assign of command.assigns) {
          const value = Array.isArray(assign.value) ? '' : await expandString(assign.value, this);
          temporary[assign.name] = assign.append ? (this.get(assign.name) ?? '') + value : value;
        }
      if (builtin || this.functions.has(argv[0]))
        for (const [name, value] of Object.entries(temporary)) {
          restore.push([name, this.variables.get(name)]);
          this.variables.set(name, { value, exported: true });
        }
      try {
        const body = this.functions.get(argv[0]);
        if (body) return await this.call(body, argv, opened.io, job);
        if (builtin) return await builtin(this, argv.slice(1), opened.io, job);
        const status = await this.execute(argv, opened.io, job, {
          env: { ...this.exported(), ...temporary }
        });
        this.assignValue('_', argv.at(-1));
        return status;
      } catch (error) {
        if (error instanceof Fatal || error instanceof FsError) {
          this.complain(
            opened.io,
            `${argv[0]}: ${error instanceof FsError && error.path ? `${error.path}: ` : ''}${error.message}`
          );
          return error instanceof Fatal ? error.status : 1;
        }
        throw error;
      } finally {
        for (const [name, before] of restore) {
          if (before) this.variables.set(name, before);
          else this.variables.delete(name);
        }
      }
    } finally {
      await opened.close();
    }
  }

  private async assignment({ name, index, append, value }: Assign): Promise<void> {
    if (Array.isArray(value)) {
      const current = this.variables.get(name)?.value;
      if (current instanceof Map) {
        const map = append ? new Map(current) : new Map<string, string>();
        for (const word of value) {
          const text = await expandString(word, this);
          const match = /^\[([^\]]*)\]=([\s\S]*)$/.exec(text);
          if (match) map.set(match[1], match[2]);
        }
        return this.assignValue(name, map);
      }
      const items = await expandWords(value, this);
      const list = append ? [...(this.array(name) ?? [])] : [];
      for (const item of items) {
        const match = /^\[(\d+)\]=([\s\S]*)$/.exec(item);
        if (match) list[Number(match[1])] = match[2];
        else list.push(item);
      }
      return this.assignValue(name, list);
    }
    const text = await expandString(value, this);
    const at = index ? await expandString(index, this) : undefined;
    const isMap = this.variables.get(name)?.value instanceof Map;
    const key = at === undefined || isMap ? at : String(await arithmetic(index as Word, this));
    const before = append ? ((key === undefined ? this.get(name) : this.element(name, key)) ?? '') : '';
    if (this.variables.get(name)?.integer) {
      const [a, b] = [
        append ? await arithmetic(parseTemplate(before || '0'), this) : 0,
        await arithmetic(parseTemplate(text || '0'), this)
      ];
      return this.assign(name, String(a + b), key);
    }
    this.assign(name, before + text, key);
  }

  private async call(body: Command, argv: string[], io: Io, job: Job): Promise<number> {
    if (this.locals.length > 500) throw new Fatal('maximum function nesting level exceeded (500)');
    const { positional } = this;
    this.positional = argv.slice(1);
    this.callers.unshift(argv[0]);
    this.locals.push(new Map());
    try {
      return await this.command(body, io, job);
    } catch (error) {
      if (error instanceof ReturnFrom) return error.status;
      throw error;
    } finally {
      this.positional = positional;
      this.callers.shift();
      for (const [name, before] of this.locals.pop() ?? []) {
        if (before) this.variables.set(name, before);
        else this.variables.delete(name);
      }
    }
  }

  /** Finds a command in $PATH. */
  async which(name: string, path = this.get('PATH') ?? ''): Promise<string | null> {
    if (name.includes('/')) return (await this.fs.exists(normalizePath(name, this.cwd))) ? name : null;
    for (const dir of path.split(':')) {
      const candidate = `${dir || '.'}/${name}`;
      const stat = await this.fs.stat(normalizePath(candidate, this.cwd));
      if (stat && stat.type !== 'dir' && stat.mode & 0o111) return candidate;
    }
    return null;
  }

  /** Runs a program or script file by name, as fork+exec would. Builtins included, so that `xargs echo` works. */
  async execute(
    argv: string[],
    io: Io,
    job: Job,
    { env = this.exported(), cwd = this.cwd }: { env?: Record<string, string>; cwd?: string } = {}
  ): Promise<number> {
    const [name] = argv;
    const found = await this.which(name, env.PATH);
    if (!found) {
      if (/^(echo|printf|test|\[|true|false|pwd|kill)$/.test(name))
        return BUILTINS[name](this.fork(), argv.slice(1), io, job);
      const missing = name.includes('/')
        ? `${name}: No such file or directory`
        : await this.host.notFound(name);
      if (name.includes('/') || missing === null) this.complain(io, missing ?? `${name}: command not found`);
      else io.stderr.write(`${missing}\n`);
      return 127;
    }
    const path = normalizePath(found, cwd);
    const stat = await this.fs.stat(path);
    if (stat?.type === 'dir') {
      this.complain(io, `${name}: Is a directory`);
      return 126;
    }
    if (!stat || !(stat.mode & 0o111)) {
      this.complain(io, `${name}: Permission denied`);
      return 126;
    }
    const program = this.host.isBinary(stat.path) ? findProgram(stat.name) : undefined;
    if (!program) return this.interpret(path, argv, io, job, env);

    if (argv[1] === '--help' && argv.length === 2) {
      const { helpText } = await import('../programs/help');
      const help = helpText(stat.name);
      if (help) {
        io.stdout.write(help);
        return 0;
      }
    }
    const proc = new Proc(this.host.newPid(), argv, this.host, this, job, io, env, cwd);
    const entry = this.host.register(proc);
    try {
      const run = await program();
      const status = await run(proc);
      return typeof status === 'number' ? status : proc.failed ? 1 : 0;
    } catch (error) {
      if (error instanceof Fatal) {
        if (error.message) io.stderr.write(`${error.prefixed ? `${proc.name}: ` : ''}${error.message}\n`);
        return error.status;
      }
      if (error instanceof FsError) {
        proc.warn(`${error.path ? `${error.path}: ` : ''}${error.message}`);
        return 1;
      }
      if (
        error instanceof Killed ||
        error instanceof BrokenPipe ||
        error instanceof ExitShell ||
        (error instanceof DOMException && error.name === 'AbortError')
      )
        throw error;
      console.error(`[shell] ${argv.join(' ')}`, error);
      proc.warn(reason(error));
      return 1;
    } finally {
      this.host.unregister(entry);
    }
  }

  /** A file that is not a known binary: look at its first line. */
  private async interpret(
    path: string,
    argv: string[],
    io: Io,
    job: Job,
    env: Record<string, string>
  ): Promise<number> {
    const text = await this.fs.readText(path);
    const shebang = /^#!\s*(\S+)(?:[ \t]+([^\n]+))?/.exec(text);
    if (shebang) {
      const interpreter = shebang[1].split('/').pop() ?? '';
      const extra = shebang[2]?.trim().split(/\s+/) ?? [];
      const words = interpreter === 'env' ? extra.filter((w) => w !== '-S') : [shebang[1], ...extra];
      if (!/^(ba|da|z|k)?sh$/.test(words[0]?.split('/').pop() ?? '')) {
        const known = words[0].includes('/') ? await this.fs.exists(words[0]) : await this.which(words[0]);
        if (!known) {
          if (interpreter === 'env')
            io.stderr.write(`/usr/bin/env: '${words[0]}': No such file or directory\n`);
          else this.complain(io, `${argv[0]}: ${shebang[1]}: bad interpreter: No such file or directory`);
          return interpreter === 'env' ? 127 : 126;
        }
        return this.execute([...words, path, ...argv.slice(1)], io, job, { env });
      }
    } else if (/[\x00-\x08\x0e-\x1a]/.test(text.slice(0, 200))) {
      this.complain(io, `${argv[0]}: cannot execute binary file: Exec format error`);
      return 126;
    }
    return this.runFile(text, argv[0], argv.slice(1), io, job, env);
  }

  /** `bash file args`: a fresh shell process. */
  async runFile(
    text: string,
    name: string,
    args: string[],
    io: Io,
    job: Job,
    env = this.exported()
  ): Promise<number> {
    const shell = this.child(env);
    shell.scriptName = name;
    shell.source = name;
    shell.positional = args;
    let script: Script;
    try {
      script = parse(text);
    } catch (error) {
      if (!(error instanceof SyntaxProblem)) throw error;
      shell.line = error.line;
      shell.complain(io, error.message);
      return 2;
    }
    return shell.isolated(script, { ...io }, job);
  }

  async ask(prompt: string, options: { secret?: boolean }, job: Job, stdin: Reader): Promise<string | null> {
    if (!stdin.isTty) return stdin.readLine();
    if (this.tty) {
      this.tty.write(prompt);
      const line = await this.tty.readLine(job, options);
      return line === null ? null : line.replace(/\n$/, '');
    }
    return this.askWithoutTty ? job.race(this.askWithoutTty(prompt, options)) : null;
  }

  announce(command: string, exitCode: number): void {
    bus.emit('shell.command', {
      machineId: this.host.machineId,
      volume: this.host.volume,
      command,
      cwd: this.cwd,
      exitCode
    });
  }

  /** Text of PS1/PS2 with \u, \w, $(...) and colours resolved; \[ \] become \x01 \x02. */
  async promptText(name: 'PS1' | 'PS2', job: Job, io: Io): Promise<string> {
    const template = this.get(name) ?? (name === 'PS1' ? '\\s-\\v\\$ ' : '> ');
    const { status } = this;
    const home = this.get('HOME') ?? '/';
    const short =
      this.cwd === home || this.cwd.startsWith(`${home}/`) ? `~${this.cwd.slice(home.length)}` : this.cwd;
    const date = clock.date();
    const two = (n: number): string => String(n).padStart(2, '0');
    const text = template.replace(/\\(D\{[^}]*\}|[0-7]{3}|[\s\S])/g, (all, code: string) => {
      switch (code[0]) {
        case 'u':
          return this.user;
        case 'h':
          return this.host.name.split('.')[0];
        case 'H':
          return this.host.name;
        case 'w': {
          const keep = Number(this.get('PROMPT_DIRTRIM')) || 0;
          const parts = short.split('/').slice(1);
          return keep > 0 && parts.length > keep
            ? `${short.startsWith('~') ? '~' : ''}/.../${parts.slice(-keep).join('/')}`.replace(/^\//, '')
            : short;
        }
        case 'W':
          return short === '~' ? '~' : short.split('/').pop() || '/';
        case '$':
          return this.uid === 0 ? '#' : '\\$';
        case 'n':
          return '\n';
        case 'r':
          return '\r';
        case 't':
          return `${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}`;
        case 'A':
          return `${two(date.getHours())}:${two(date.getMinutes())}`;
        case 'd':
          return date.toDateString().slice(0, 10);
        case 'j':
          return String(this.jobs.filter((j) => j.state !== 'done').length);
        case '!':
        case '#':
          return String(this.history.length + 1);
        case 's':
          return 'bash';
        case 'v':
          return '5.2';
        case '[':
          return '\x01';
        case ']':
          return '\x02';
        case 'e':
          return '\x1b';
        case 'a':
          return '\x07';
        case '\\':
          return '\\\\';
      }
      return /^[0-7]{3}$/.test(code) ? String.fromCharCode(parseInt(code, 8)) : all;
    });
    if (!/[$`\\]/.test(text)) return text;
    this.current = { io, job };
    try {
      return await expandString(parseTemplate(text), this);
    } catch {
      return text;
    } finally {
      this.current = null;
      this.status = status;
    }
  }

  /** Hang up everything this shell started, as closing the terminal does. */
  hangUp(): void {
    for (const job of this.jobs) if (job.state !== 'done' && !job.disowned) job.kill(SIGNALS.HUP);
  }
}

async function expandPatternAsRegex(word: Word, scope: Scope): Promise<string> {
  let out = '';
  for (const part of word.parts) {
    const text = await expandString({ parts: [part] }, scope);
    out += part.q ? text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : text;
  }
  return out
    .replace(/\[\[:(\w+):\]\]/g, (_, name: string) => `[${POSIX[name] ?? ''}]`)
    .replace(/\[:(\w+):\]/g, (_, name: string) => POSIX[name] ?? '');
}
const POSIX: Record<string, string> = {
  alpha: 'a-zA-Z',
  digit: '0-9',
  alnum: 'a-zA-Z0-9',
  space: '\\s',
  upper: 'A-Z',
  lower: 'a-z'
};

export const quoteIfNeeded = (text: string): string =>
  /^[\w@%+=:,./-]+$/.test(text) ? text : `'${text.replace(/'/g, "'\\''")}'`;

/** Writes to a file as output arrives, in small batches so `tail -f` can follow. */
class FileWriter implements Writer {
  isTty = false;
  /** Locks taken through this descriptor end with it. */
  closed = false;
  private pending: Chunk[] = [];
  private timer?: ReturnType<typeof setTimeout>;
  private last: Promise<void> = Promise.resolve();
  constructor(
    private readonly host: Host,
    readonly file: string
  ) {}
  write(data: Chunk): void {
    this.pending.push(data);
    this.timer ??= setTimeout(() => void this.flush(), 120);
  }
  async drain(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (this.pending.length > 2000) await this.flush();
  }
  private flush(): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    const chunks = this.pending.splice(0);
    if (!chunks.length) return this.last;
    const data = chunks.every((c) => typeof c === 'string') ? chunks.join('') : concat(chunks.map(toBytes));
    this.last = this.last.then(() => this.host.fs.append(this.file, data)).catch(() => undefined);
    return this.last;
  }
  close(): Promise<void> {
    this.closed = true;
    return this.flush();
  }
}
