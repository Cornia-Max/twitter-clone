import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { normalizePath } from '@/kernel/vfs';
import { filesFor, withMask } from '../host/access';
import { Fatal, Proc } from '../host/proc';
import { FsError, Killed, reason, signalName, SIGNALS } from '../host/errors';
import { Job } from '../host/job';
import { BrokenPipe, Capture, devNull, Pipe, Reader, TextReader } from '../host/streams';
import { findProgram } from '../programs/registry';
import { ArithProblem, evaluate } from './arith';
import { BUILTINS } from './builtins';
import { Discard, ExitShell, LoopControl, pause, ReturnFrom } from './control';
import { ansiQuote, doubleQuote, listQuote, needsAnsi, reusable, singleQuote, traceQuote } from './escapes';
import {
  arithmetic,
  arithmeticBig,
  expandPattern,
  expandRegex,
  expandString,
  expandWords,
  ExpansionProblem,
  lower,
  subscriptOf,
  upper
} from './expand';
import { CLASSES, matches } from './glob';
import { parse, Parser, parseSubscript, parseTemplate, SyntaxProblem, wordOf } from './parser';
import { assignText, commandText, functionText } from './print';
import { renderPrompt } from './prompt';
import {
  BadDescriptor,
  ClosedFd,
  FileReader,
  FileWriter,
  isFile,
  isReader,
  isWriter,
  openBoth,
  openInput,
  openOutput,
  settleFiles
} from './redirect';
import { compare, unaryTest } from './test-expr';
import { elements, isMap, mapKeys, gapped, sizeOf, Variables } from './vars';
import type { ArithScope } from './arith';
import type {
  Assign,
  Command,
  CompoundCommand,
  Cond,
  Item,
  Pipeline,
  Redirect,
  Script,
  SimpleCommand,
  Statement,
  Word
} from './ast';
import type { CompletionRule } from './completion';
import type { Scope } from './expand';
import type { Fd } from './redirect';
import type { Value, Variable } from './vars';
import type { Host } from '../host/host';
import type { Streams } from '../host/proc';
import type { Writer } from '../host/streams';
import type { Tty } from '../tty/tty';

export { ExitShell, LoopControl, ReturnFrom } from './control';
export { traceQuote as quoteIfNeeded } from './escapes';

declare module '@/kernel/bus' {
  interface WorldEvents {
    /** The player ran a command in a terminal. */
    'shell.command': { machineId?: string; volume: string; command: string; cwd: string; exitCode: number };
  }
}

export interface Io extends Streams {
  extra?: Map<number, Fd>;
}

export type AskFunction = (prompt: string, options: { secret?: boolean }) => Promise<string>;

export interface ShellSetup {
  cwd: string;
  /** Runs as this user instead of the one that logged in (sudo, su, services). */
  user?: string;
  tty?: Tty | null;
  interactive?: boolean;
  env?: Record<string, string>;
  /** Asks when there is no tty (notebooks). */
  ask?: AskFunction;
  size?: { cols: number; rows: number };
}

/** A function, sourced file or script being run, for FUNCNAME, BASH_SOURCE and BASH_LINENO. */
export interface Frame {
  name: string;
  source: string;
  /** Line it was called from. */
  line: number;
  /** The script itself, below everything it calls. A function may be named main as well. */
  bottom?: true;
}
export interface ShellFunction {
  body: Command;
  source: string;
  exported?: boolean;
  /** declare -t: DEBUG and RETURN traps reach into it. */
  trace?: boolean;
}

export const OPTIONS = {
  allexport: 'a',
  braceexpand: 'B',
  emacs: '',
  errexit: 'e',
  errtrace: 'E',
  functrace: 'T',
  hashall: 'h',
  histexpand: 'H',
  history: '',
  ignoreeof: '',
  'interactive-comments': '',
  keyword: 'k',
  monitor: 'm',
  noclobber: 'C',
  noexec: 'n',
  noglob: 'f',
  nolog: '',
  notify: 'b',
  nounset: 'u',
  onecmd: 't',
  physical: 'P',
  pipefail: '',
  posix: '',
  privileged: 'p',
  verbose: 'v',
  vi: '',
  xtrace: 'x'
} as const;
export type OptionName = keyof typeof OPTIONS;
const SHOPT =
  'autocd assoc_expand_once cdable_vars cdspell checkhash checkjobs checkwinsize cmdhist compat31 compat32 compat40 compat41 compat42 compat43 compat44 complete_fullquote direxpand dirspell dotglob execfail expand_aliases extdebug extglob extquote failglob force_fignore globasciiranges globskipdots globstar gnu_errfmt histappend histreedit histverify hostcomplete huponexit inherit_errexit interactive_comments lastpipe lithist localvar_inherit localvar_unset login_shell mailwarn no_empty_cmd_completion nocaseglob nocasematch noexpand_translation nullglob patsub_replacement progcomp progcomp_alias promptvars restricted_shell shift_verbose sourcepath varredir_close xpg_echo'.split(
    ' '
  );
const SHOPT_ON = new Set(
  'checkwinsize cmdhist complete_fullquote extquote force_fignore globasciiranges globskipdots hostcomplete interactive_comments patsub_replacement progcomp promptvars sourcepath'.split(
    ' '
  )
);

const REPLACED = new Set('nohup env nice ionice setsid stdbuf taskset chrt'.split(' '));
const SLICE_MS = 12;
const DEEPEST = 8000;
/** Pseudo signals a trap can be set on. */
const EVENTS = new Set(['EXIT', 'ERR', 'DEBUG', 'RETURN']);

export class Shell implements Scope {
  cwd: string;
  tty: Tty | null;
  interactive: boolean;
  /** Started by logging in, not from another shell. */
  login = false;
  positional: string[] = [];
  /** $0 */
  scriptName = 'bash';
  /** Name in error messages of scripts, together with the line; null where a person types. */
  source: string | null = null;
  line = 0;
  status = 0;
  /** $$ */
  pid: number;
  /** $PPID */
  parentPid = 1;
  /** The script given with -c. */
  commandString: string | null = null;
  lastBackground: number | null = null;
  /** Who it runs as. The variables USER and SUDO_USER do not decide that. */
  readonly user: string;
  readonly options = Object.fromEntries(Object.keys(OPTIONS).map((name) => [name, false])) as Record<
    OptionName,
    boolean
  >;
  readonly shopt: Record<string, boolean> = Object.fromEntries(
    SHOPT.map((name) => [name, SHOPT_ON.has(name)])
  );
  functions = new Map<string, ShellFunction>();
  aliases = new Map<string, string>();
  traps = new Map<string, string>();
  /** Traps of the parent, which `trap` still lists in a subshell until it sets its own. */
  inheritedTraps: Map<string, string> | null = null;
  history: string[] = [];
  jobs: Job[] = [];
  /** How background jobs ended that were already forgotten, for a late `wait $pid`. */
  readonly ended = new Map<number, number>();
  directories: string[] = [];
  /** Functions being run, innermost first; a script file or `source` is one, too. */
  frames: Frame[] = [];
  mask = 0o022;
  /** What `exec > file` at a prompt left behind. */
  redirected: Partial<Io> = {};
  askWithoutTty?: AskFunction;
  size: { cols: number; rows: number };
  /** A subshell that only exists to run one program: the program takes its place and its number. */
  sole = false;
  /** Nested $(...), eval and source, for the + signs of set -x. */
  nesting = 0;
  /** BASH_COMMAND: worked out only when somebody asks. */
  private running: Command | string = '';
  private vars: Variables;
  depth = 0;
  private calls = 0;
  ownPid: number | null = null;
  private readonly outer: Shell | null = null;
  /** The number this process has in `ps`. */
  private get process(): number {
    return (this.depth && this.ownPid) || this.pid;
  }
  /** Who started a process: the shell, or the one around it when the program took the place of this one. */
  parentOf(pid: number): number {
    return this.process === pid ? (this.outer?.parentOf(pid) ?? this.parentPid) : this.process;
  }
  private tolerant = 0;
  private lastYield = 0;
  private started = clock.now();
  private seed: number | null = null;
  private inTrap: string | null = null;
  private pending: number[] = [];
  private readonly listening = new Map<number, () => void>();
  private readonly children = new Set<Job>();
  /** Outputs of >(...) that have to finish before the shell does. */
  private readonly consumers: { pipe: Pipe; done: Promise<unknown> }[] = [];

  constructor(
    readonly host: Host,
    setup: ShellSetup,
    from?: Shell
  ) {
    this.cwd = setup.cwd;
    this.user = setup.user ?? host.user;
    this.tty = setup.tty ?? null;
    this.interactive = setup.interactive ?? false;
    this.askWithoutTty = setup.ask;
    this.size = setup.size ?? { cols: 80, rows: 24 };
    this.options.braceexpand = this.options.hashall = this.options['interactive-comments'] = true;
    if (from) {
      this.pid = from.pid;
      this.outer = from;
      this.vars = from.vars.fork();
      return;
    }
    this.pid = host.newPid();
    this.shopt.expand_aliases = this.interactive;
    this.vars = new Variables();
    const { vars } = this;
    for (const [name, value] of Object.entries({ ...host.environment(), ...setup.env })) {
      const shared = /^BASH_FUNC_(.+)%%$/.exec(name);
      if (shared) this.importFunction(shared[1], value);
      else if (/^[A-Za-z_]\w*$/.test(name)) vars.set(name, { value, exported: true });
    }
    vars.set('PWD', { value: this.cwd, exported: true });
    if (!vars.get('OLDPWD')?.value) vars.set('OLDPWD', { value: undefined, exported: true });
    vars.set('SHLVL', { value: String((Number(vars.get('SHLVL')?.value) || 0) + 1), exported: true });
    for (const [name, value] of Object.entries({
      IFS: ' \t\n',
      PS4: '+ ',
      BASH: '/bin/bash',
      BASH_VERSION: '5.2.21(1)-release',
      HOSTNAME: host.name,
      HOSTTYPE: 'x86_64',
      MACHTYPE: 'x86_64-pc-linux-gnu',
      OSTYPE: 'linux-gnu',
      OPTIND: '1',
      OPTERR: '1'
    }))
      vars.set(name, { value });
    // Their values are worked out when somebody asks; what counts here is that nobody can change them.
    for (const name of ['UID', 'EUID', 'PPID'])
      vars.set(name, { value: String(this.uid), integer: true, readonly: true });
    for (const name of ['SHELLOPTS', 'BASHOPTS']) vars.set(name, { value: '', readonly: true });
    vars.set('BASH_VERSINFO', {
      value: ['5', '2', '21', '1', 'release', 'x86_64-pc-linux-gnu'],
      readonly: true
    });
    if (this.interactive) vars.set('PS2', { value: '> ' });
  }

  /** The files as this user may use them. On a server only root may do everything. */
  get fs(): Host['fs'] {
    return withMask(filesFor(this.host, this.user), this.mask);
  }
  get cols(): number {
    return this.tty?.cols ?? this.size.cols;
  }
  get rows(): number {
    return this.tty?.rows ?? this.size.rows;
  }
  get flags(): Scope['flags'] {
    const { options, shopt } = this;
    return {
      nounset: options.nounset,
      noglob: options.noglob,
      braceexpand: options.braceexpand,
      nullglob: shopt.nullglob,
      failglob: shopt.failglob,
      dotglob: shopt.dotglob,
      globstar: shopt.globstar,
      nocaseglob: shopt.nocaseglob,
      nocasematch: shopt.nocasematch,
      patsub: shopt.patsub_replacement,
      extglob: shopt.extglob
    };
  }

  /** A forked copy: changes inside do not come back. */
  fork(): Shell {
    const copy = new Shell(
      this.host,
      { cwd: this.cwd, user: this.user, tty: this.tty, ask: this.askWithoutTty, size: this.size },
      this
    );
    copy.parentPid = this.parentPid;
    copy.commandString = this.commandString;
    copy.positional = [...this.positional];
    copy.frames = [...this.frames];
    copy.depth = this.depth + 1;
    copy.nesting = this.nesting;
    copy.scriptName = this.scriptName;
    copy.source = this.source;
    copy.line = this.line;
    copy.status = this.status;
    copy.running = this.running;
    copy.started = this.started;
    copy.lastBackground = this.lastBackground;
    copy.mask = this.mask;
    Object.assign(copy.options, this.options);
    Object.assign(copy.shopt, this.shopt);
    copy.functions = new Map(this.functions);
    copy.aliases = new Map(this.aliases);
    copy.history = this.history;
    copy.jobs = [...this.jobs];
    copy.directories = [...this.directories];
    copy.tolerant = this.tolerant;
    // Signals are back to normal in a subshell, except those that are ignored.
    for (const [name, action] of this.traps)
      if (
        (action === '' && !EVENTS.has(name)) ||
        (name === 'ERR' && this.options.errtrace) ||
        ((name === 'DEBUG' || name === 'RETURN') && this.options.functrace)
      )
        copy.traps.set(name, action);
    copy.inheritedTraps = this.traps.size ? new Map(this.traps) : this.inheritedTraps;
    return copy;
  }

  /** A new shell process that only inherits the environment: scripts, bash -c. */
  child(env = this.exported()): Shell {
    const shell = new Shell(this.host, {
      cwd: this.cwd,
      user: this.user,
      tty: this.tty,
      env,
      ask: this.askWithoutTty,
      size: this.size
    });
    shell.parentPid = this.pid;
    shell.mask = this.mask;
    return shell;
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

  /** Follows namerefs; a reference may point at an element: ref='a[1]'. */
  private resolve(name: string, index?: string): [name: string, index: string | undefined] {
    for (let hops = 0; hops < 20; hops++) {
      const variable = this.vars.get(name);
      if (!variable?.ref || typeof variable.value !== 'string' || !variable.value) break;
      const found = /^([A-Za-z_]\w*)(?:\[([\s\S]*)\])?$/.exec(variable.value);
      if (!found || found[1] === name) break;
      name = found[1];
      if (found[2] !== undefined && index === undefined) index = found[2];
    }
    return [name, index];
  }
  target(name: string): string {
    return this.resolve(name)[0];
  }
  isRef(name: string): boolean {
    return !!this.vars.get(name)?.ref;
  }
  variable(name: string): Variable | undefined {
    return this.vars.get(this.target(name));
  }
  /** The variable itself, also when it is a nameref. */
  rawVariable(name: string): Variable | undefined {
    return this.vars.get(name);
  }
  names(): string[] {
    return this.vars.names().filter((name) => this.vars.get(name)?.value !== undefined);
  }
  allNames(): string[] {
    return this.vars.names();
  }

  param(name: string): string | undefined {
    const c = name.charCodeAt(0);
    // Lower case names are never special.
    if (c >= 97) return this.get(name);
    if (c < 65) {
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
          return this.positional.length ? this.positional.join(' ') : undefined;
        case '0':
          return this.scriptName;
        case '-':
          return this.letters();
      }
      return this.positional[Number(name) - 1];
    }
    switch (name) {
      case '_':
        break;
      case 'RANDOM':
        return String(this.random());
      case 'SRANDOM':
        return String(crypto.getRandomValues(new Uint32Array(1))[0]);
      case 'FUNCNAME':
      case 'BASH_SOURCE':
      case 'BASH_LINENO':
      case 'DIRSTACK':
      case 'GROUPS':
        return this.array(name)?.[0];
      case 'BASH_SUBSHELL':
        return String(this.depth);
      case 'BASH_COMMAND':
        return typeof this.running === 'string' ? this.running : commandText(this.running);
      case 'BASH_EXECUTION_STRING':
        return this.commandString ?? undefined;
      case 'BASH_ARGV0':
        return this.scriptName;
      case 'SECONDS':
        return String(Math.floor((clock.now() - this.started) / 1000));
      case 'EPOCHSECONDS':
        return String(Math.floor(clock.now() / 1000));
      case 'EPOCHREALTIME':
        return (clock.now() / 1000).toFixed(6);
      case 'LINENO':
        return String(this.line);
      case 'COLUMNS':
      case 'LINES':
        if (this.get(name) !== undefined || !this.interactive) break;
        return String(name === 'LINES' ? this.rows : this.cols);
      case 'BASHPID':
        if (!this.depth) return String(this.pid);
        return String((this.ownPid ??= this.host.newPid()));
      case 'PPID':
        return String(this.parentPid);
      case 'UID':
      case 'EUID':
        return String(this.uid);
      case 'SHELLOPTS':
        return Object.keys(OPTIONS)
          .filter((o) => this.options[o as OptionName])
          .join(':');
      case 'BASHOPTS':
        return Object.keys(this.shopt)
          .filter((o) => this.shopt[o])
          .join(':');
    }
    return this.get(name);
  }
  /** $- */
  private letters(): string {
    const order = 'aBbefhkmnptuvxCEHPT';
    const on = new Set(
      Object.entries(OPTIONS)
        .filter(([name, letter]) => letter && this.options[name as OptionName])
        .map(([, letter]) => letter)
    );
    if (this.interactive) for (const letter of 'mH') on.add(letter as 'm');
    const lower = [...order].filter((l) => on.has(l as 'a') && l === l.toLowerCase()).join('');
    const upper = [...'BCEHPT'].filter((l) => on.has(l as 'B')).join('');
    return `${lower.replace(/(?=m)|$/, this.interactive ? 'i' : '')}${upper}${this.commandString !== null ? 'c' : this.interactive || this.source === 'bash' ? 's' : ''}`;
  }
  private random(): number {
    // The generator of bash 5.2, so that RANDOM=42 gives the same numbers there and here.
    let s = this.seed ?? crypto.getRandomValues(new Uint32Array(1))[0] & 0x7fffffff;
    let value: number;
    do {
      if (s === 0) s = 123459876;
      const high = Math.floor(s / 127773);
      const next = 16807 * (s - high * 127773) - 2836 * high;
      s = next < 0 ? next + 0x7fffffff : next;
      value = ((s >>> 16) ^ (s & 65535)) & 32767;
    } while (value === this.lastRandom);
    this.seed = s;
    this.lastRandom = value;
    return value;
  }
  private lastRandom = -1;

  get(name: string): string | undefined {
    let variable = this.vars.get(name);
    if (variable?.ref) {
      const [target, index] = this.resolve(name);
      if (index !== undefined) return this.element(target, index);
      if (target !== name) return this.param(target);
      variable = this.vars.get(target);
    }
    const value = variable?.value;
    if (value === undefined || typeof value === 'string') return value;
    return Array.isArray(value) ? value[0] : value.get('0');
  }
  array(name: string): string[] | undefined {
    switch (name) {
      case 'FUNCNAME':
        return this.frames.some((f) => !f.bottom) ? this.frames.map((f) => f.name) : [];
      case 'BASH_SOURCE':
        return this.frames.map((f) => f.source);
      case 'BASH_LINENO':
        return this.frames.map((f) => String(f.line));
      case 'DIRSTACK':
        return [this.cwd, ...this.directories.toReversed()];
      case 'GROUPS':
        return [String(this.uid)];
    }
    const value = this.variable(name)?.value;
    if (Array.isArray(value)) return elements(value);
    return isMap(value) ? mapKeys(value).map((k) => value.get(k) as string) : undefined;
  }
  /** ${#name[@]}: a loop asks for it at every turn. */
  count(name: string): number | undefined {
    const value = this.variable(name)?.value;
    if (Array.isArray(value)) return sizeOf(value);
    return isMap(value) ? value.size : this.array(name)?.length;
  }
  keys(name: string): string[] | undefined {
    const value = this.variable(name)?.value;
    if (Array.isArray(value)) return Object.keys(value);
    if (isMap(value)) return mapKeys(value);
    const made = value === undefined ? this.array(name) : undefined;
    return made && Object.keys(made);
  }
  keyed(name: string): boolean {
    return isMap(this.variable(name)?.value);
  }
  element(name: string, index: string): string | undefined {
    const value = this.variable(name)?.value ?? this.array(name);
    if (isMap(value)) return value.get(index);
    const at = Number(index);
    if (Array.isArray(value)) return value[at < 0 ? value.length + at : at];
    return at === 0 || at === -1 ? this.param(name) : undefined;
  }
  assign(name: string, value: string, index?: string): void {
    [name, index] = this.resolve(name, index);
    let variable = this.vars.get(name);
    if (!variable)
      this.vars.set(name, (variable = { value: undefined, exported: this.options.allexport || undefined }));
    if (variable.readonly) throw new ExpansionProblem(`${name}: readonly variable`);
    if (variable.integer) value = String(evaluate(value, this.arith));
    else if (variable.letters) {
      if (variable.letters === 'c') value = value.slice(0, 1).toUpperCase() + value.slice(1).toLowerCase();
      else value = variable.letters === 'u' ? upper(value) : lower(value);
    }
    if (this.options.allexport) variable.exported = true;
    if (index === undefined && typeof variable.value !== 'object') {
      variable.value = value;
      this.special(name, value);
      return;
    }
    if (isMap(variable.value)) {
      const map = this.vars.own<Map<string, string>>(variable);
      if (index === '') throw new ExpansionProblem(`${name}[""]: bad array subscript`);
      map.set(index ?? '0', value);
      return;
    }
    if (!Array.isArray(variable.value)) variable.value = variable.value === undefined ? [] : [variable.value];
    const list = this.vars.own<string[]>(variable);
    let at = Number(index ?? 0);
    if (at < 0) at += list.length;
    if (!(at >= 0)) throw new ExpansionProblem(`${name}[${index}]: bad array subscript`);
    if (at > list.length) gapped(list);
    list[at] = value;
  }
  /** Assigning to these does more than storing a value. */
  private special(name: string, value: string): void {
    const c = name.charCodeAt(0);
    if (c >= 97) return;
    if (name === 'RANDOM') {
      this.seed = Number(BigInt.asUintN(32, BigInt(parseInt(value, 10) || 0)));
      this.lastRandom = -1;
    } else if (name === 'SECONDS') this.started = clock.now() - (parseInt(value, 10) || 0) * 1000;
    else if (name === 'OPTIND') this.optionAt = 0;
    else if (name === 'BASH_ARGV0') this.scriptName = value;
    else if (name === 'POSIXLY_CORRECT') this.options.posix = true;
  }
  readonly limits = new Map<string, string>();
  /** Where commands were found before, for `hash`. */
  readonly hashed = new Map<string, { path: string; hits: number }>();
  /** Builtins switched off with `enable -n`. */
  readonly disabled = new Set<string>();
  readonly completions = new Map<string, CompletionRule>();
  /** The script comes from the standard input, which its commands read, too. */
  input: ScriptInput | null = null;
  /** The process group of the shell itself, not of a program it runs. */
  home: Job | null = null;
  /** `exec program`: the next program takes the number of the shell. */
  replaced = false;
  /** Which name `source` was called by, for its messages. */
  sourceName = 'source';
  /** Letter within the argument that getopts looks at next. */
  optionAt = 0;

  /** Assigns to what read, printf -v and the like were given: a name or an element. */
  async assignTo(target: string, value: string, who: string): Promise<void> {
    const found = /^([A-Za-z_]\w*)(?:\[([\s\S]+)\])?$/.exec(target);
    if (!found) throw new Fatal(`\`${target}': not a valid identifier`, who === 'printf' ? 2 : 1);
    const [, name, index] = found;
    this.assign(
      name,
      value,
      index === undefined ? undefined : await subscriptOf(this.target(name), parseSubscript(index), this)
    );
  }
  assignValue(name: string, value: Value | undefined): void {
    name = this.target(name);
    const variable = this.vars.get(name) ?? { value: undefined };
    if (variable.readonly) throw new ExpansionProblem(`${name}: readonly variable`);
    variable.value = value;
    variable.shared = false;
    variable.bare = undefined;
    this.vars.set(name, variable);
  }
  mark(name: string, flags: Omit<Variable, 'value'>): void {
    this.vars.set(name, { value: undefined, ...this.vars.get(name), ...flags });
  }
  get variables(): Variables {
    return this.vars;
  }
  unset(name: string, index?: string): void {
    [name, index] = this.resolve(name, index);
    const variable = this.vars.get(name);
    if (variable?.readonly) throw new ExpansionProblem(`${name}: cannot unset: readonly variable`);
    if (index === undefined) this.vars.unset(name);
    else if (isMap(variable?.value)) this.vars.own<Map<string, string>>(variable as Variable).delete(index);
    else if (Array.isArray(variable?.value)) {
      const list = this.vars.own<string[]>(variable as Variable);
      const at = Number(index);
      delete list[at < 0 ? list.length + at : at];
      gapped(list);
      // Nothing behind the last element: ${a[-1]} is the last one that is set.
      while (list.length && !(list.length - 1 in list)) list.length--;
    } else if (Number(index) === 0) this.vars.unset(name);
  }
  local(name: string, inherit = false): boolean {
    const outer = this.vars.get(name);
    if (outer?.readonly && this.calls && !this.vars.scopes.at(-1)?.has(name))
      throw new ExpansionProblem(`${name}: readonly variable`);
    const fresh = this.vars.local(name);
    if (fresh && inherit && outer && this.vars.get(name)?.value === undefined) {
      if (typeof outer.value === 'object') outer.shared = true;
      this.vars.set(name, { ...outer });
    }
    return fresh;
  }
  locals(): string[] {
    return [...(this.vars.scopes.at(-1)?.keys() ?? [])].sort();
  }
  /** Gives a variable another kind of value and keeps its attributes. */
  shape(name: string, value: Value): void {
    this.vars.set(name, { ...this.vars.get(name), value, shared: false });
  }
  /** declare -g: works on the variable outside of all functions. */
  async globally(name: string, run: () => Promise<void>): Promise<void> {
    const outside = this.vars.global(name);
    const inner = this.vars.get(name);
    const outer = outside.get();
    if (outer === inner) return run();
    if (outer) this.vars.set(name, outer);
    else this.vars.delete(name);
    try {
      await run();
    } finally {
      const now = this.vars.get(name);
      if (now) outside.set(now);
      if (inner) this.vars.set(name, inner);
    }
  }
  path(path: string): string {
    return normalizePath(path, this.cwd);
  }
  exported(): Record<string, string> {
    const env: Record<string, string> = {};
    for (const [name, { value, exported }] of this.vars.entries())
      if (exported && typeof value === 'string') env[name] = value;
    for (const [name, body] of this.functions)
      if (body.exported) env[`BASH_FUNC_${name}%%`] = this.functionSource(name).replace(/^\S+ /, '');
    return env;
  }
  private importFunction(name: string, text: string): void {
    try {
      const [statement] = parse(`${name} ${text}`).statements;
      const [command] = statement.first.commands;
      if (command.t === 'function')
        this.functions.set(name, { body: command.body, source: 'environment', exported: true });
    } catch {
      // Not a function after all.
    }
  }
  functionSource(name: string): string {
    const found = this.functions.get(name);
    return found ? functionText(name, found.body) : '';
  }
  attributes(name: string): string {
    const variable = this.vars.get(name);
    if (!variable) return '';
    return `${Array.isArray(variable.value) ? 'a' : ''}${isMap(variable.value) ? 'A' : ''}${variable.integer ? 'i' : ''}${variable.ref ? 'n' : ''}${variable.readonly ? 'r' : ''}${variable.trace ? 't' : ''}${variable.exported ? 'x' : ''}${variable.letters ?? ''}`;
  }
  /** name="value" or name=(...), as declare prints it. */
  shown(name: string, bare = false): string {
    let value = this.vars.get(name)?.value;
    if (
      value === undefined ||
      (this.vars.get(name)?.bare && (isMap(value) ? value.size : (value as string[]).length) === 0)
    )
      return name;
    if (typeof value === 'string' && /^(E?UID|PPID|SHELLOPTS|BASHOPTS|RANDOM|SECONDS|LINENO)$/.test(name))
      value = this.param(name) ?? value;
    if (typeof value === 'string') return `${name}=${bare ? listQuote(value) : doubleQuote(value)}`;
    const pairs = (isMap(value) ? mapKeys(value) : Object.keys(value)).map((key) => {
      const text = isMap(value) ? (value.get(key) as string) : value[Number(key)];
      const shownKey = isMap(value) && !/^[\w./:@%+-]+$/.test(key) ? doubleQuote(key) : key;
      return `[${shownKey}]=${doubleQuote(text)}`;
    });
    return `${name}=(${pairs.join(' ')}${isMap(value) && pairs.length ? ' ' : ''})`;
  }
  declaration(name: string, value: string | undefined): string {
    const letters = this.attributes(name);
    const text = value === undefined ? name : `${name}=${reusable(value)}`;
    return letters ? `declare -${letters} ${text}` : text;
  }
  listing(name: string): string[] {
    const value = this.vars.get(name)?.value;
    const letters = this.attributes(name);
    if (value === undefined && !letters) return [];
    const text =
      typeof value === 'object'
        ? this.shown(name)
        : value === undefined
          ? name
          : `${name}=${reusable(value)}`;
    return letters ? ['declare', `-${letters}`, text] : [text];
  }

  readonly arith: ArithScope = {
    get: (name, index) => {
      if (index !== undefined) return this.element(name, index) ?? '';
      const value = this.param(name);
      if (value === undefined && this.options.nounset)
        throw new ExpansionProblem(`${name}: unbound variable`, true, 127);
      return value ?? '';
    },
    set: (name, value, index) => this.assign(name, value, index),
    keyed: (name) => this.keyed(name)
  };

  get uid(): number {
    return this.host.accounts.user(this.user)?.uid ?? this.host.uid;
  }
  homeOf(user: string): string | null {
    return this.host.accounts.user(user || this.user)?.home ?? null;
  }

  /* ---------------------------------------------------- substitution ---------------------------------------------- */

  /** Set while a statement runs, so substitutions inside words die with it. */
  private current: { io: Io; job: Job } | null = null;

  async substitute(script: Script): Promise<string> {
    const { io, job } = this.context();
    this.substituted = true;
    // $(<file)
    const [only] = script.statements;
    if (
      script.statements.length === 1 &&
      !only.rest.length &&
      !only.background &&
      only.first.commands.length === 1
    ) {
      const [command] = only.first.commands;
      if (
        command.t === 'simple' &&
        !command.words.length &&
        !command.assigns.length &&
        command.redirects.length === 1 &&
        command.redirects[0].op === '<'
      ) {
        const opened = await this.redirect(command.redirects, io);
        this.status = opened ? 0 : 1;
        return opened ? (await opened.io.stdin.text()).replaceAll('\0', '') : '';
      }
    }
    const capture = new Capture();
    const sub = this.fork();
    sub.nesting++;
    if (!this.shopt.inherit_errexit && !this.options.posix) sub.options.errexit = false;
    const inner: Io = { ...io, stdout: capture };
    this.status = await this.inside(job, (own) => sub.isolated(script, inner, own));
    await job.race(capture.finished());
    const { text } = capture;
    if (!text.includes('\0')) return text;
    this.complain(io, 'warning: command substitution: ignored null byte in input');
    return text.replaceAll('\0', '');
  }

  /** The command behind <(...), running now; its output streams. */
  private produce(script: Script, io: Io, job: Job): Pipe {
    const pipe = new Pipe();
    const own = new Job('process substitution', job);
    this.noteBackground(own);
    const sub = this.fork();
    sub.nesting++;
    void this.supervise(own, () => sub.isolated(script, { ...io, stdout: pipe }, own)).then(() =>
      pipe.close()
    );
    return pipe;
  }
  /** The command behind >(...): what is written to the pipe is its input. */
  private consume(script: Script, io: Io): Pipe {
    const pipe = new Pipe();
    const own = new Job('process substitution');
    this.noteBackground(own);
    const sub = this.fork();
    sub.nesting++;
    const done = this.supervise(own, () => sub.isolated(script, { ...io, stdin: pipe }, own)).then(() =>
      pipe.cancel()
    );
    this.consumers.push({ pipe, done });
    return pipe;
  }
  private noteBackground(job: Job): void {
    job.pgid = this.host.newPid();
    this.lastBackground = job.pgid;
  }
  async processSubstitution(dir: '<' | '>', script: Script): Promise<string> {
    const { io, job } = this.context();
    const pipe = dir === '<' ? this.produce(script, io, job) : this.consume(script, io);
    let number = 63;
    while (this.fs.streams.has(`/dev/fd/${number}`)) number--;
    const path = `/dev/fd/${number}`;
    this.fs.streams.set(path, pipe);
    this.temporary.push({ path, pipe, dir });
    return path;
  }
  /** Stand-ins of <(...) that go away with the command they were made for. */
  private temporary: { path: string; pipe: Pipe; dir: '<' | '>' }[] = [];
  private async dropTemporary(from: number): Promise<void> {
    for (const { path, pipe, dir } of this.temporary.splice(from)) {
      this.fs.streams.delete(path);
      if (dir === '<') pipe.cancel();
      else {
        pipe.close();
        await this.settled(pipe);
      }
    }
  }
  /** Waits for the command behind a >(...) after its input ended; a server that never ends does not hold the shell. */
  private async settled(pipe: Pipe): Promise<void> {
    const at = this.consumers.findIndex((c) => c.pipe === pipe);
    if (at < 0) return;
    const [{ done }] = this.consumers.splice(at, 1);
    await Promise.race([done, new Promise((resolve) => setTimeout(resolve, 5000))]);
  }

  private context(): { io: Io; job: Job } {
    if (!this.current) throw new ExpansionProblem('command substitution: no running command');
    return this.current;
  }
  mention(message: string): void {
    if (this.current) this.complain(this.current.io, message);
  }
  async promptString(text: string): Promise<string> {
    const { io, job } = this.context();
    return (await renderPrompt(this, text, io, job)).replace(/[\x01\x02]/g, '');
  }

  /* ------------------------------------------------ whole programs ------------------------------------------------ */

  /** Runs a script to its end, as a process of its own would: `exit` ends it, then its EXIT trap runs. */
  async isolated(script: Script | string, io: Io, job: Job): Promise<number> {
    let killed: Killed | null = null;
    this.home = job;
    try {
      if (typeof script === 'string') await this.units(script, io, job);
      else await this.guard(() => this.script(script, io, job), io);
    } catch (error) {
      if (error instanceof ExitShell || error instanceof ReturnFrom) this.status = error.status;
      else if (error instanceof LoopControl) this.status = 0;
      else if (error instanceof Killed && !job.signal.aborted) {
        // A signal nobody caught, but there are things to do before the end.
        killed = error;
        this.pending.length = 0;
      } else {
        this.forget();
        this.letGo();
        throw error;
      }
    }
    try {
      const status = await this.finishWithTrap(io, job);
      if (killed) throw killed;
      return status;
    } finally {
      this.forget();
      await this.release(io);
    }
  }
  /** Gives back what the shell held: signal handlers and open files. */
  private forget(): void {
    for (const off of this.listening.values()) off();
    this.listening.clear();
  }
  async release(io: Io): Promise<void> {
    for (const { pipe } of [...this.consumers]) {
      pipe.close();
      await this.settled(pipe);
    }
    this.letGo();
    // The rest belongs to whoever opened it and only has to be on the disk.
    for (const fd of [io.stdout, io.stderr, ...(io.extra?.values() ?? [])])
      if (fd instanceof FileWriter) await fd.flush();
  }
  /** Files this shell opened for itself with `exec`. */
  private readonly opened = new Set<FileWriter | FileReader>();
  private letGo(): void {
    for (const file of this.opened) void file.close();
    this.opened.clear();
  }

  async finishWithTrap(io: Io, job: Job): Promise<number> {
    const action = this.traps.get('EXIT');
    if (!action) return this.status;
    this.traps.delete('EXIT');
    const { status } = this;
    try {
      this.line = 1;
      await this.trapped('EXIT', action, io, job);
    } catch (error) {
      if (error instanceof ExitShell) return (this.status = error.status);
      if (!(error instanceof ReturnFrom || error instanceof LoopControl || error instanceof Discard))
        throw error;
    }
    return (this.status = status);
  }

  /** Turns an error in an expansion into its message; `true` when the rest of the line is given up. */
  private async guard(run: () => Promise<number>, io: Io): Promise<boolean> {
    try {
      this.status = await run();
      return false;
    } catch (error) {
      if (!(error instanceof Discard)) throw error;
      void io;
      this.status = error.status;
      this.keepStatus([error.status]);
      if (this.depth || this.options.errexit) throw new ExitShell(this.status);
      return true;
    }
  }

  /** Reads and runs text the way bash does, line by line: nothing behind an `exit` is ever looked at. */
  private async units(text: string, io: Io, job: Job, line = 1): Promise<void> {
    const parser = new Parser(text, {
      line,
      aliases: this.aliasesNow,
      warn: (message, at) => {
        const { line: before } = this;
        this.line = at;
        this.complain(io, message);
        this.line = before;
      }
    });
    for (;;) {
      let unit: Script | null;
      const from = parser.position;
      try {
        unit = parser.unit();
      } catch (error) {
        if (!(error instanceof SyntaxProblem)) throw error;
        if (this.running) this.line = error.line;
        this.reportSyntax(error, io);
        throw new ExitShell(2);
      }
      if (!unit) return;
      if (this.options.verbose) io.stderr.write(`${text.slice(from, parser.position).replace(/\n$/, '')}\n`);
      if (this.options.noexec && !this.interactive) continue;
      const { statements } = unit;
      if (parser.done && this.commandString !== null && !this.depth && statements.length === 1)
        this.lastWords(statements[0]);
      const { input } = this;
      input?.replace(text.slice(parser.position));
      await this.guard(() => this.script(unit, io, job), io);
      if (input) parser.position = text.length - input.rest.length;
      await this.poll(io, job);
    }
  }
  /** `bash -c 'one command'`: the command takes the place of the shell. */
  private lastWords(statement: Statement): void {
    if (
      !statement.rest.length &&
      !statement.background &&
      statement.first.commands.length === 1 &&
      statement.first.commands[0].t === 'simple' &&
      !this.traps.size
    )
      this.sole = true;
  }
  private get aliasesNow(): ReadonlyMap<string, string> | undefined {
    return this.shopt.expand_aliases ? this.aliases : this.lateAliases;
  }
  /** `shopt -s expand_aliases` in a script counts from the next line on. */
  private readonly lateAliases = {
    get: (name: string) => (this.shopt.expand_aliases ? this.aliases.get(name) : undefined),
    get size() {
      return 1;
    }
  } as unknown as ReadonlyMap<string, string>;

  reportSyntax(error: SyntaxProblem, io: Io, label = ''): void {
    const where =
      this.source === null
        ? 'bash: '
        : `${this.errorName}: ${label || (this.commandString !== null && this.frames.length < 1 ? '-c: ' : '')}line ${error.line}: `;
    for (const text of [error.message, ...(this.source === null ? [] : error.notes)])
      io.stderr.write(`${where}${text}\n`);
  }

  private get errorName(): string {
    return this.frames[0]?.source || this.source || 'bash';
  }
  complain(io: Io, message: string): void {
    const where = this.source === null ? 'bash' : `${this.errorName}: line ${this.line}`;
    try {
      io.stderr.write(`${where}: ${message}\n`);
    } catch (error) {
      if (!(error instanceof BadDescriptor)) throw error;
    }
  }

  /** Runs text inside this shell: eval, source, traps. Syntax errors are reported like bash does. */
  async runText(
    text: string,
    io: Io,
    job: Job,
    options: { label?: string; line?: number } = {}
  ): Promise<number> {
    let parser: Parser;
    let any = false;
    try {
      parser = new Parser(text, {
        line: options.line,
        aliases: this.aliasesNow,
        warn: (message) => this.complain(io, message)
      });
      for (;;) {
        const unit = parser.unit();
        if (!unit) break;
        any = true;
        await this.script(unit, io, job);
      }
    } catch (error) {
      if (!(error instanceof SyntaxProblem)) throw error;
      this.reportSyntax(error, io, options.label);
      return (this.status = 2);
    }
    return any ? this.status : (this.status = 0);
  }

  async script(script: Script, io: Io, job: Job): Promise<number> {
    for (const statement of script.statements) this.status = await this.statement(statement, io, job);
    return this.status;
  }

  /* ------------------------------------------------------ signals ------------------------------------------------- */

  /** Keeps endless loops from freezing the page and makes them interruptible. */
  private async breathe(io: Io, job: Job): Promise<void> {
    job.check();
    if (performance.now() - this.lastYield > SLICE_MS) {
      await pause();
      this.lastYield = performance.now();
    }
    await job.pass();
    if (this.pending.length) await this.poll(io, job);
  }

  /** Sets, changes or removes (undefined) what happens on a signal or event. */
  setTrap(name: string, action: string | undefined, job: Job): void {
    this.inheritedTraps = null;
    if (action === undefined) this.traps.delete(name);
    else {
      // Keep the order bash prints them in: by number.
      this.traps.set(name, action);
    }
    if (EVENTS.has(name) && name !== 'EXIT') return;
    const wanted = new Set<number>();
    for (const key of this.traps.keys()) if (!EVENTS.has(key)) wanted.add(SIGNALS[key]);
    // Whoever cleans up at the end does so when killed, too.
    if (this.traps.get('EXIT'))
      for (const signal of [SIGNALS.HUP, SIGNALS.INT, SIGNALS.TERM, SIGNALS.QUIT]) wanted.add(signal);
    for (const [signal, off] of [...this.listening])
      if (!wanted.has(signal)) {
        off();
        this.listening.delete(signal);
      }
    for (const signal of wanted)
      if (signal && !this.listening.has(signal))
        this.listening.set(
          signal,
          job.trap(signal, (alone) => {
            const action = this.traps.get(signalName(signal));
            if (action === '') return;
            this.pending.push(signal);
            this.wake?.();
            // `kill <pid>` means the shell only: what it runs goes on, and the trap waits for its end.
            if (!alone || !action) for (const child of [...this.children]) child.kill(signal);
          })
        );
  }
  private wake?: () => void;

  /** Runs the traps of signals that came in the meantime. */
  private async poll(io: Io, job: Job): Promise<void> {
    while (this.pending.length) {
      const signal = this.pending.shift() as number;
      const name = signalName(signal);
      const action = this.traps.get(name);
      if (action === undefined) {
        job.killedBy = signal;
        throw new Killed(signal);
      }
      if (action) await this.trapped(name, action, io, job);
    }
  }
  private async trapped(name: string, action: string, io: Io, job: Job): Promise<void> {
    const { status, line, inTrap, tolerant, trapStatus } = this;
    const each = this.vars.get('PIPESTATUS')?.value;
    const statuses = Array.isArray(each) ? each.map(Number) : [];
    this.inTrap = name;
    this.trapStatus = status;
    this.nesting++;
    try {
      await this.runText(action, io, job, { line: name === 'EXIT' ? 1 : line });
    } finally {
      this.nesting--;
      this.inTrap = inTrap;
      this.trapStatus = trapStatus;
      this.line = line;
      this.tolerant = tolerant;
      if (name !== 'EXIT') this.keepStatus(statuses);
    }
    this.status = status;
  }
  /** The ERR, DEBUG and RETURN traps. */
  private async event(name: 'ERR' | 'DEBUG' | 'RETURN', io: Io, job: Job): Promise<void> {
    const action = this.traps.get(name);
    if (!action || this.inTrap === name || (this.inTrap === 'DEBUG' && name !== 'ERR')) return;
    await this.trapped(name, action, io, job);
  }

  /** Waits for something, but hears a signal that has a trap: `wait` and `read` end early with 128 + its number. */
  async listen<T>(promise: Promise<T>, job: Job): Promise<T | { signal: number }> {
    if (!this.listening.size) return job.race(promise);
    if (this.pending.length) return { signal: this.pending[0] };
    try {
      return await job.race(
        Promise.race([
          promise,
          new Promise<{ signal: number }>((resolve) => {
            this.wake = () => resolve({ signal: this.pending[0] });
          })
        ])
      );
    } finally {
      this.wake = undefined;
    }
  }

  /**
   * Runs part of the shell's work so that a signal can end it alone while the shell lives on to deal with it. Without
   * traps there is nothing to live on for, and everything dies together.
   */
  private async inside(job: Job, run: (own: Job) => Promise<number>, always = false): Promise<number> {
    if (!always && !this.listening.size) return run(job);
    const own = new Job(job.command, job);
    own.ignoresHangup = job.ignoresHangup;
    this.children.add(own);
    let status = 1;
    try {
      status = await own.race(run(own));
      return status;
    } catch (error) {
      if (error instanceof ExitShell && own.signal.aborted && !job.signal.aborted)
        return (status = error.status);
      if (!(error instanceof Killed) || job.signal.aborted) throw error;
      status = 128 + error.signal;
      own.killedBy ??= error.signal;
      return status;
    } finally {
      this.children.delete(own);
      own.done(status);
      this.reaped();
      if (own.killedBy && !this.pending.length && !job.signal.aborted) this.childDied(own, job);
    }
  }
  /** A child ended: the trap for SIGCHLD runs before the next command. */
  private reaped(): void {
    if (this.traps.get('CHLD')) this.pending.push(SIGNALS.CHLD);
  }
  /** A program was killed. Ctrl-C reaches the shell as well, so without a trap it ends there. */
  private childDied(own: Job, job: Job): void {
    if (own.killedBy === SIGNALS.INT && job.passedOn === SIGNALS.INT) {
      job.passedOn = 0;
      job.killedBy = SIGNALS.INT;
      job.controller.abort(new Killed(SIGNALS.INT));
      return;
    }
    if (own.killedBy === SIGNALS.INT || own.killedBy === SIGNALS.PIPE || !own.killedBy || !this.current)
      return;
    if (this.interactive) this.current.io.stderr.write(`${deathText(own.killedBy)}\n`);
    if (this.source === null) return;
    if (own.killedBy === SIGNALS.TERM) this.current.io.stderr.write('Terminated\n');
    else this.complain(this.current.io, this.obituary(own, commandText(this.running as Command)));
  }
  private obituary(job: Job, command: string): string {
    const text = SIGNAL_TEXT[job.killedBy as number] ?? '';
    return `${String(job.pgid || this.host.newPid()).padStart(5)} ${text.padEnd(23)} ${command}`;
  }
  /** Jobs in the background that a signal ended. A script says so before its next command. */
  private readonly fallen: Job[] = [];
  private mourn(io: Io): void {
    for (const job of this.fallen.splice(0)) this.complain(io, this.obituary(job, job.command));
  }

  /* ------------------------------------------------------ running ------------------------------------------------- */

  async statement(statement: Statement, io: Io, job: Job): Promise<number> {
    if (
      performance.now() - this.lastYield > SLICE_MS ||
      this.pending.length ||
      job.state !== 'running' ||
      job.signal.aborted
    )
      await this.breathe(io, job);
    if (statement.background) return this.background(statement, io, job);
    const { first, rest } = statement;
    let status = await this.guarded(first, io, job, rest.length > 0);
    for (let i = 0; i < rest.length; i++) {
      const { op, pipeline } = rest[i];
      if ((op === '&&') !== (status === 0)) continue;
      status = await this.guarded(pipeline, io, job, i < rest.length - 1);
    }
    return status;
  }

  private async guarded(pipeline: Pipeline, io: Io, job: Job, tolerated: boolean): Promise<number> {
    const { commands, negate } = pipeline;
    if (tolerated || negate) this.tolerant++;
    let status: number;
    try {
      status = await this.pipeline(pipeline, io, job);
    } finally {
      if (tolerated || negate) this.tolerant--;
    }
    this.status = status;
    if (status !== 0 && !tolerated && !this.tolerant && !negate && commands.length && !pipeline.piece) {
      const only = commands.length === 1 ? commands[0].t : 'pipeline';
      if (/^(simple|pipeline|subshell|cond|arith)$/.test(only)) {
        if (this.traps.has('ERR')) {
          if (only === 'pipeline') this.line = commands[0].line;
          if (only === 'subshell') this.running = commands[0];
          await this.event('ERR', io, job);
        }
        if (this.options.errexit) {
          if (this.pending.length) await this.poll(io, job);
          throw new ExitShell(status);
        }
      }
    }
    if (this.fallen.length) this.mourn(io);
    // A signal that came while it ran, also when nothing follows any more.
    if (this.pending.length) await this.poll(io, job);
    return status;
  }
  private keepStatus(list: number[]): void {
    const variable = this.vars.get('PIPESTATUS');
    if (
      variable &&
      Array.isArray(variable.value) &&
      !variable.shared &&
      variable.value.length === 1 &&
      list.length === 1
    )
      variable.value[0] = String(list[0]);
    else this.vars.set('PIPESTATUS', { value: list.map(String) });
  }

  background(statement: Statement, io: Io, parent: Job, keepInput = false): number {
    const job = new Job(statement.source);
    job.pgid = this.host.newPid();
    const sub = this.fork();
    sub.ownPid = job.pgid;
    sub.interactive = false;
    if (this.source === null) sub.source = 'bash';
    const { first, rest } = statement;
    const program =
      !rest.length && first.commands.length === 1 && first.commands[0].t === 'simple'
        ? first.commands[0]
        : null;
    sub.sole = !!program;
    this.lastBackground = job.pgid;
    this.addJob(job);
    if (this.interactive) io.stderr.write(`[${job.number}] ${job.pgid}\n`);
    else parent.followers.add(job);
    const inherited: Io = {
      ...io,
      stdin: !keepInput && (io.stdin.isTty || !this.interactive) ? new TextReader('') : io.stdin,
      extra: new Map(io.extra)
    };
    // A pipe or a $(...) stays open as long as something in the background can still write to it.
    const held = [...new Set([io.stdout, io.stderr, ...(io.extra?.values() ?? [])])];
    const releases: (() => void)[] = [];
    for (const fd of held)
      if (fd instanceof Pipe || isFile(fd)) releases.push(fd.hold());
      else if (fd instanceof Capture) fd.waitFor(job.finished);
    const entry = program
      ? null
      : this.host.addProcess({
          command: this.interactive
            ? '-bash'
            : `/bin/bash ${[this.scriptName, ...this.positional].join(' ')}`,
          pid: job.pgid,
          tty: this.tty?.name ?? '?',
          state: 'S',
          ppid: this.process,
          job
        });
    void this.supervise(job, () =>
      sub.isolated(
        { statements: [{ ...statement, background: false, first: { ...first, piece: !!program } }] },
        inherited,
        job
      )
    ).finally(() => {
      parent.followers.delete(job);
      if (
        job.killedBy &&
        ![SIGNALS.INT, SIGNALS.TERM, SIGNALS.PIPE].includes(job.killedBy) &&
        !job.disowned &&
        !this.depth &&
        !this.interactive &&
        this.source !== null
      )
        this.fallen.push(job);
      this.reaped();
      if (entry) this.host.unregister(entry);
      for (const release of releases) release();
    });
    return 0;
  }

  addJob(job: Job): void {
    if (job.number) return;
    // A script that starts thousands of jobs and never waits must not remember them all.
    if (!this.interactive && this.jobs.length > 500) this.forgetEnded();
    job.number =
      Math.max(0, ...this.jobs.map((j) => (j.state === 'done' && !this.interactive ? 0 : (j.number ?? 0)))) +
      1;
    this.jobs.push(job);
  }
  /** Drops jobs that ended, but not how they did. */
  forgetEnded(list = this.jobs.filter((j) => j.state === 'done')): void {
    for (const job of list) this.ended.set(job.pgid, job.exitCode);
    this.jobs = this.jobs.filter((j) => !list.includes(j));
    while (this.ended.size > 4096) this.ended.delete(this.ended.keys().next().value as number);
  }

  /** Runs work as a job until it ends or is killed, and records how it ended. */
  async supervise(job: Job, work: () => Promise<number>): Promise<number> {
    job.typed = this.interactive;
    this.host.jobs.add(job);
    let status: number;
    try {
      status = await job.race(work());
    } catch (error) {
      if (error instanceof Killed) {
        status = 128 + error.signal;
        job.killedBy ??= error.signal;
      } else if (error instanceof ExitShell) ({ status } = error);
      else if (error instanceof BrokenPipe) status = 141;
      else if (error instanceof Discard) ({ status } = error);
      else {
        console.error('[shell]', error);
        status = 1;
      }
    } finally {
      this.host.jobs.delete(job);
      this.host.measure();
    }
    job.done(status);
    return status;
  }

  private async pipeline(pipeline: Pipeline, io: Io, job: Job): Promise<number> {
    const started = pipeline.timed ? performance.now() : 0;
    const idle = job.idle;
    let status = 0;
    const { commands, both } = pipeline;
    if (commands.length === 1) {
      status = await this.command(commands[0], io, job);
      if (!/^(group|if|for|while|cfor|case|function)$/.test(commands[0].t)) this.keepStatus([status]);
    } else if (commands.length) status = await this.inside(job, (own) => this.piped(commands, both, io, own));
    if (pipeline.timed) {
      const real = performance.now() - started;
      this.reportTime(real / 1000, Math.max(0, real - (job.idle - idle)) / 1000, !!pipeline.posix, io);
    }
    return pipeline.negate ? +(status === 0) : status;
  }
  private async piped(commands: Command[], both: boolean[], io: Io, job: Job): Promise<number> {
    const statuses: number[] = commands.map(() => 0);
    const pipes = commands.slice(1).map(() => new Pipe());
    const here = this.shopt.lastpipe && !this.interactive ? commands.length - 1 : -1;
    let failure: unknown;
    if (this.traps.has('DEBUG') && !this.options.functrace)
      for (const command of commands)
        if (command.t === 'simple') {
          this.running = command;
          this.line = this.source === null ? this.line : command.line;
          await this.event('DEBUG', io, job);
        }
    await Promise.all(
      commands.map(async (command, i) => {
        const stdin = i ? pipes[i - 1] : io.stdin;
        const stdout = i < pipes.length ? pipes[i] : io.stdout;
        const stage: Io = {
          ...io,
          stdin,
          stdout,
          stderr: both[i] ? stdout : io.stderr,
          extra: new Map(io.extra)
        };
        try {
          if (i === here) statuses[i] = await this.command(command, stage, job);
          else {
            const sub = this.fork();
            sub.sole = command.t === 'simple';
            statuses[i] = await sub.isolated(scriptOf(command, true), stage, job);
          }
        } catch (error) {
          if (error instanceof BrokenPipe) statuses[i] = 141;
          else {
            failure ??= error;
            if (!(error instanceof Killed)) job.kill(SIGNALS.TERM);
          }
        } finally {
          if (i < pipes.length) pipes[i].close();
          if (i) pipes[i - 1].cancel();
        }
      })
    );
    if (failure) throw failure;
    this.keepStatus(statuses);
    this.running = commands[commands.length - 1];
    return this.options.pipefail ? (statuses.findLast((s) => s !== 0) ?? 0) : (statuses.at(-1) ?? 0);
  }
  /** A browser does not say how much of the computing was done for the system: the usual small part is taken. */
  private reportTime(real: number, busy: number, posix: boolean, io: Io): void {
    const sys = busy * 0.05;
    const user = busy - sys;
    const format = posix
      ? 'real %2R\nuser %2U\nsys %2S'
      : (this.get('TIMEFORMAT') ?? '\nreal\t%3lR\nuser\t%3lU\nsys\t%3lS');
    if (!format) return;
    const text = format.replace(
      /%(?:(\d)?(l)?([RUS])|P|%)/g,
      (all, digits = '3', long, which: 'R' | 'U' | 'S') => {
        if (all === '%%') return '%';
        if (all === '%P') return ((100 * (user + sys)) / (real || 1)).toFixed(2);
        const s = { R: real, U: user, S: sys }[which];
        const places = Math.min(3, Number(digits));
        return long ? `${Math.floor(s / 60)}m${(s % 60).toFixed(places)}s` : s.toFixed(places);
      }
    );
    io.stderr.write(`${text}\n`);
  }

  private async command(command: Command, io: Io, job: Job): Promise<number> {
    const outer = this.current;
    const made = this.temporary.length;
    this.current = { io, job };
    if (this.source !== null && command.t !== 'function') this.line = command.line;
    try {
      if (command.t === 'simple') return await this.simple(command, io, job);
      if (!command.redirects.length) return await this.compound(command, io, job);
      const opened = await this.redirect(command.redirects, io);
      if (!opened) return 1;
      this.current = { io: opened.io, job };
      return await this.closing(opened, io, 'write error', () => this.compound(command, opened.io, job));
    } catch (error) {
      if (error instanceof ExpansionProblem || error instanceof ArithProblem) {
        const about =
          error instanceof ArithProblem && command.t === 'arith'
            ? '((: '
            : error instanceof ArithProblem && command.t === 'cond'
              ? '[[: '
              : '';
        this.complain(io, about + error.message);
        if (error instanceof ExpansionProblem && error.fatal && !this.interactive)
          // bash -c ends with 127 here, a script, a subshell and set -e with 1.
          throw new ExitShell(
            error.status === 127 && (this.commandString === null || this.depth || this.options.errexit)
              ? 1
              : error.status
          );
        if (about) return 1;
        throw new Discard();
      }
      if (error instanceof BadDescriptor) {
        this.complain(io, `write error: ${error.message}`);
        return 1;
      }
      throw error;
    } finally {
      this.current = outer;
      if (this.temporary.length > made) await this.dropTemporary(made);
    }
  }

  private async compound(command: CompoundCommand, io: Io, job: Job): Promise<number> {
    const debug = this.traps.has('DEBUG');
    switch (command.t) {
      case 'group':
        return this.script(command.body, io, job);
      case 'subshell': {
        const sub = this.fork();
        return this.inside(job, (own) =>
          sub.isolated(command.body, { ...io, extra: new Map(io.extra) }, own)
        );
      }
      case 'function': {
        if (
          this.options.posix &&
          command.name in BUILTINS &&
          /^(break|:|\.|continue|eval|exec|exit|export|readonly|return|set|shift|trap|unset)$/.test(
            command.name
          )
        ) {
          this.complain(io, `\`${command.name}': is a special builtin`);
          throw new ExitShell(2);
        }
        this.functions.set(command.name, {
          body: command.body,
          source: this.frames[0]?.source ?? this.source ?? 'main'
        });
        return 0;
      }
      case 'if': {
        for (const { test, body } of command.arms)
          if (await this.test(test, io, job)) return this.script(body, io, job);
        // `else` still sees how the last test ended.
        return command.otherwise ? this.script(command.otherwise, io, job) : 0;
      }
      case 'while': {
        let status = 0;
        while ((await this.test(command.test, io, job)) !== command.until) {
          const step = await this.iteration(command.body, io, job);
          ({ status } = step);
          if (step.stop) return status;
        }
        return status;
      }
      case 'for': {
        const words = command.words ? await expandWords(command.words, this) : [...this.positional];
        if (!/^[A-Za-z_]\w*$/.test(command.name)) {
          this.complain(io, `\`${command.name}': not a valid identifier`);
          return 1;
        }
        let status = 0;
        const shown = `for ${command.name} in ${command.words ? command.words.map((w) => w.raw).join(' ') : '"$@"'}`;
        for (const word of words) {
          this.line = this.source === null ? this.line : command.line;
          this.running = command;
          if (this.options.xtrace) await this.trace(io, shown);
          if (debug) await this.event('DEBUG', io, job);
          const variable = this.vars.get(command.name);
          if (variable?.ref) this.mark(command.name, { ref: true, ...{ value: word } });
          else this.assign(command.name, word);
          const step = await this.iteration(command.body, io, job);
          ({ status } = step);
          if (step.stop) return status;
        }
        return status;
      }
      case 'select':
        return this.select(command, io, job);
      case 'cfor': {
        let status = 0;
        const step = async (word: Word, empty: number | bigint): Promise<number | bigint> => {
          if (!word.parts.length) return empty;
          this.line = this.source === null ? this.line : command.line;
          this.running = `((${word.raw}))`;
          if (this.options.xtrace) await this.trace(io, `(( ${word.raw} ))`);
          if (debug) await this.event('DEBUG', io, job);
          return arithmeticBig(word, this);
        };
        await step(command.init, 1);
        while ((await step(command.test, 1)) != 0) {
          const turn = await this.iteration(command.body, io, job);
          ({ status } = turn);
          if (turn.stop) return status;
          await step(command.step, 1);
          await this.breathe(io, job);
        }
        return status;
      }
      case 'case': {
        this.running = command;
        if (this.options.xtrace) await this.trace(io, `case ${command.subject.raw} in`);
        if (debug) await this.event('DEBUG', io, job);
        const subject = await expandString(command.subject, this);
        let status = 0;
        let fallThrough = false;
        for (const { patterns, body, end } of command.arms) {
          let found = fallThrough;
          for (let i = 0; i < patterns.length && !found; i++)
            found = matches(await expandPattern(patterns[i], this), subject, this.shopt.nocasematch);
          if (!found) continue;
          status = body.statements.length ? await this.script(body, io, job) : 0;
          if (end !== ';;&' && end !== ';&') return status;
          fallThrough = end === ';&';
        }
        return status;
      }
      case 'cond': {
        this.running = command;
        if (debug) await this.event('DEBUG', io, job);
        return (await this.condition(command.expr, io)) ? 0 : 1;
      }
      case 'arith': {
        this.running = command;
        if (debug) await this.event('DEBUG', io, job);
        if (this.options.xtrace) await this.trace(io, `(( ${command.expr.raw} ))`);
        return (await arithmeticBig(command.expr, this)) != 0 ? 0 : 1;
      }
      case 'coproc':
        return this.coprocess(command, io, job);
    }
  }

  private async coprocess(
    command: Extract<CompoundCommand, { t: 'coproc' }>,
    io: Io,
    parent: Job
  ): Promise<number> {
    const [input, output] = [new Pipe(), new Pipe()];
    const statement: Statement = { ...scriptOf(command.body).statements[0], source: commandText(command) };
    this.background(statement, { ...io, stdin: input, stdout: output }, parent, true);
    const job = this.jobs.at(-1) as Job;
    this.coprocs.add(input);
    void job.finished.then(() => {
      output.close();
      this.coprocs.delete(input);
    });
    io.extra ??= new Map();
    const free = (from: number): number => {
      while (io.extra?.has(from)) from--;
      return from;
    };
    const read = free(63);
    io.extra.set(read, output);
    const write = free(62);
    io.extra.set(write, input);
    this.assignValue(command.name, [String(read), String(write)]);
    this.assign(`${command.name}_PID`, String(job.pgid));
    return 0;
  }

  private async select(
    command: Extract<CompoundCommand, { t: 'for' | 'select' }>,
    io: Io,
    job: Job
  ): Promise<number> {
    const words = command.words ? await expandWords(command.words, this) : [...this.positional];
    if (!words.length) return 0;
    if (this.options.xtrace)
      await this.trace(
        io,
        `select ${command.name} in ${command.words?.map((w) => w.raw).join(' ') ?? '"$@"'}`
      );
    const digits = String(words.length).length;
    const menu = (): void => {
      const items = words.map((word, i) => `${String(i + 1).padStart(digits)}) ${word}`);
      const width = Math.max(...items.map((i) => i.length)) + 2;
      const total = Number(this.get('COLUMNS')) || this.cols;
      const across = Math.max(1, Math.floor(total / width));
      const rows = across === 1 || items.length <= 1 ? items.length : Math.ceil(items.length / across);
      const down = rows === 1 ? items.length : rows;
      for (let r = 0; r < down; r++) {
        let text = '';
        for (let i = r; i < items.length; i += down)
          text += i + down < items.length ? items[i].padEnd(width) : items[i];
        io.stderr.write(`${text}\n`);
      }
    };
    menu();
    let status = 0;
    for (;;) {
      const reply = await this.ask(
        await renderPrompt(this, this.get('PS3') ?? '#? ', io, job),
        {},
        job,
        io.stdin,
        io
      );
      if (reply === null) {
        io.stdout.write('\n');
        return 1;
      }
      this.assign('REPLY', reply);
      if (!reply.trim()) {
        menu();
        continue;
      }
      this.assign(command.name, words[Number(reply) - 1] ?? '');
      const step = await this.iteration(command.body, io, job);
      ({ status } = step);
      if (step.stop) return status;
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

  private loops = 0;
  private async iteration(body: Script, io: Io, job: Job): Promise<{ status: number; stop: boolean }> {
    this.loops++;
    try {
      return { status: await this.script(body, io, job), stop: false };
    } catch (error) {
      if (!(error instanceof LoopControl)) throw error;
      if (--error.levels > 0 && this.loops > 1) throw error;
      return { status: error.status, stop: error.kind === 'break' };
    } finally {
      this.loops--;
    }
  }
  get inFunction(): boolean {
    return this.calls > 0;
  }
  get canReturn(): boolean {
    return this.frames.some((f) => !f.bottom);
  }
  /** `exit` and `return` in a trap end with the status from before the trap. */
  get statusForExit(): number {
    return this.trapStatus ?? this.status;
  }
  private trapStatus: number | null = null;
  /** `local -`: set changes only this function. */
  keepOptions(): void {
    this.optionsBefore ??= { ...this.options };
  }
  private optionsBefore: Record<OptionName, boolean> | null = null;
  /** Whether `break` has something to break out of. */
  get inLoop(): boolean {
    return this.loops > 0;
  }

  private async condition(expr: Cond, io: Io): Promise<boolean> {
    switch (expr.t) {
      case 'group':
        return this.condition(expr.a, io);
      case 'not':
        return !(await this.condition(expr.a, io));
      case 'and':
        return (await this.condition(expr.a, io)) && (await this.condition(expr.b, io));
      case 'or':
        return (await this.condition(expr.a, io)) || (await this.condition(expr.b, io));
      case 'unary': {
        const a = await expandString(expr.a, this);
        if (this.options.xtrace) await this.trace(io, `[[ ${expr.op} ${a || "''"} ]]`);
        return unaryTest(expr.op, a, this, io);
      }
      case 'binary': {
        const { op } = expr;
        const a = await expandString(expr.a, this);
        const ignoreCase = this.shopt.nocasematch;
        const show = async (b: string): Promise<void> => {
          if (this.options.xtrace) await this.trace(io, `[[ ${a || "''"} ${op} ${b} ]]`);
        };
        if (op === '=~') {
          const text = await expandRegex(expr.b, this);
          await show(text);
          let regex: RegExp;
          try {
            regex = posixRegex(text, ignoreCase);
          } catch {
            this.complain(io, `[[: invalid regular expression \`${text}'`);
            return false;
          }
          const match = regex.exec(a);
          this.vars.set('BASH_REMATCH', { value: match ? match.map((m) => m ?? '') : [] });
          return !!match;
        }
        if (op === '==' || op === '=' || op === '!=') {
          const pattern = await expandPattern(expr.b, this, true);
          if (this.options.xtrace)
            await show(
              expr.b.parts.every((p) => !p.q) ? pattern || "''" : pattern.replace(/\\?([\s\S])/g, '\\$1')
            );
          return matches(pattern, a, ignoreCase) === (op !== '!=');
        }
        const b = await expandString(expr.b, this);
        await show(b || "''");
        return compare(op, a, b, this, true);
      }
    }
  }

  /** A line of set -x. */
  async trace(io: Io, text: string): Promise<void> {
    if (this.inTrace) return;
    this.inTrace = true;
    const { status } = this;
    const prefix = this.get('PS4') ?? '';
    let shown = prefix;
    if (/[$`\\]/.test(prefix)) {
      this.options.xtrace = false;
      try {
        shown = (await renderPrompt(this, prefix, io, this.current?.job ?? new Job('PS4'))).replace(
          /[\x01\x02]/g,
          ''
        );
      } finally {
        this.options.xtrace = true;
      }
    }
    const [first = ''] = shown;
    const to = io.extra?.get(Number(this.get('BASH_XTRACEFD') ?? NaN));
    (isWriter(to) ? to : io.stderr).write(`${first.repeat(this.nesting)}${shown}${text}\n`);
    this.status = status;
    this.inTrace = false;
  }
  private inTrace = false;

  /* ---------------------------------------------------- redirection ----------------------------------------------- */

  private async redirect(list: Redirect[], io: Io): Promise<Opened | null> {
    const next: Io = { ...io, extra: new Map(io.extra) };
    const closers: (() => void | Promise<void>)[] = [];
    const files: FileWriter[] = [];
    const close = async (): Promise<string | undefined> => {
      for (const closer of closers.splice(0)) await closer();
      return files.find((file) => file.failure)?.failure;
    };
    const get = (fd: number): Fd | undefined => {
      const found =
        fd === 0 ? next.stdin : fd === 1 ? next.stdout : fd === 2 ? next.stderr : next.extra?.get(fd);
      return found instanceof ClosedFd ? undefined : found;
    };
    const put = (fd: number, stream: Fd): void => {
      if (fd === 0) next.stdin = isReader(stream) ? stream : new TextReader('');
      else if (fd === 1) next.stdout = isWriter(stream) ? stream : new ClosedFd();
      else if (fd === 2) next.stderr = isWriter(stream) ? stream : new ClosedFd();
      else next.extra?.set(fd, stream);
    };
    for (const { fd, into, op, target, here } of list) {
      let name: string | null = null;
      try {
        /** Where it goes: the number given, the usual one, or a free one that {name} then holds. */
        const place = async (usual: number): Promise<number> => {
          if (!into) return (fd as number) ?? usual;
          let free = 10;
          while (next.extra?.has(free)) free++;
          await this.assignTo(into, String(free), 'exec');
          return free;
        };
        if (here) {
          here.word ??= here.quoted
            ? { parts: [{ t: 'lit', v: here.body, q: true }] }
            : parseTemplate(here.body, this.line);
          put(await place(0), new TextReader(await expandString(here.word, this)));
          continue;
        }
        if (op === '<<<') {
          put(await place(0), new TextReader(`${await expandString(target, this)}\n`));
          continue;
        }
        const [only] = target.parts;
        if (target.parts.length === 1 && only.t === 'proc' && /^(<|>|>>|>\|)$/.test(op)) {
          const { job } = this.context();
          if (only.dir === '<') {
            const pipe = this.produce(only.body, io, job);
            closers.push(() => pipe.cancel());
            put(await place(op === '<' ? 0 : 1), pipe);
          } else {
            const pipe = this.consume(only.body, next);
            closers.push(async () => {
              pipe.close();
              await this.settled(pipe);
            });
            if (fd === 'both') {
              put(1, pipe);
              put(2, pipe);
            } else put(await place(1), pipe);
          }
          continue;
        }
        name = await this.single(target);
        if (op === '<&' || op === '>&') {
          const usual = op === '<&' ? 0 : 1;
          const moved = /^(\d+)-$/.exec(name);
          if (name === '-') {
            const at = into
              ? Number(await expandString(parseTemplate(`\${${into}}`), this))
              : ((fd as number) ?? usual);
            if (at > 2) next.extra?.delete(at);
            else put(at, new ClosedFd());
          } else if (moved || /^\d+$/.test(name)) {
            const from = Number(moved?.[1] ?? name);
            const stream = get(from);
            if (!stream) throw new BadDescriptor();
            put(await place(usual), stream);
            if (moved && from > 2) next.extra?.delete(from);
          } else if (op === '<&' || fd !== undefined) throw new Error('ambiguous redirect');
          else {
            const file = await this.openFile(name, false, this.options.noclobber);
            closers.push(() => file.close());
            put(1, file);
            put(2, file);
          }
        } else if (op === '<') {
          const file = await this.openReader(name, next);
          if (file instanceof FileReader) closers.push(() => file.close());
          put(await place(0), file);
        } else if (op === '<>')
          put(
            await place(0),
            (await this.device(name, next)) ?? (await openBoth(this.host, name, this.cwd, this.fs))
          );
        else {
          const known = /^\/dev\/(?:fd\/(\d+)|stdout|stderr)$/.exec(name);
          const own = known && get(known[1] ? Number(known[1]) : name.endsWith('out') ? 1 : 2);
          const file = isWriter(own ?? undefined)
            ? (own as Writer)
            : await this.openFile(name, op === '>>', op === '>' && this.options.noclobber);
          if (!own) closers.push(() => file.close());
          if (file instanceof FileWriter) files.push(file);
          if (fd === 'both') {
            put(1, file);
            put(2, file);
          } else put(await place(1), file);
        }
      } catch (error) {
        await close();
        if (
          error instanceof ExpansionProblem ||
          error instanceof ArithProblem ||
          error instanceof Killed ||
          error instanceof ExitShell
        )
          throw error;
        const text = reason(error);
        this.complain(io, name && text.startsWith(name) ? text : `${name ?? target.raw}: ${text}`);
        return null;
      }
    }
    return { io: next, close };
  }

  /** Runs something with its output in files. A disk that filled up on the way makes it fail. */
  private async closing(opened: Opened, io: Io, name: string, run: () => Promise<number>): Promise<number> {
    let status: number;
    let failure: string | undefined;
    try {
      status = await run();
    } finally {
      failure = await opened.close();
    }
    if (failure) this.complain(io, `${name}: ${failure}`);
    return failure ? 1 : status;
  }

  private async single(word: Word): Promise<string> {
    const names = await expandWords([word], this);
    if (names.length === 1) return names[0];
    throw new Error('ambiguous redirect');
  }

  /** The files that stand for something else: the terminal, open descriptors, sockets. */
  private async device(name: string, io: Io): Promise<Fd | null> {
    const path = normalizePath(name, this.cwd);
    if (!path.startsWith('/dev/') && !path.startsWith('/proc/self/fd/')) return null;
    const number = /^\/(?:dev|proc\/self)\/fd\/(\d+)$/.exec(path)?.[1];
    const fd =
      path === '/dev/stdin'
        ? 0
        : path === '/dev/stdout'
          ? 1
          : path === '/dev/stderr'
            ? 2
            : number === undefined
              ? -1
              : Number(number);
    if (fd >= 0) {
      const found =
        fd === 0
          ? io.stdin
          : fd === 1
            ? io.stdout
            : fd === 2
              ? io.stderr
              : (io.extra?.get(fd) ?? this.fs.streams.get(path));
      if (!found) throw new FsError('ENOENT', name);
      return found;
    }
    if (path === '/dev/tty') {
      if (!this.tty) throw new Error('No such device or address');
      const { TtyReader } = await import('../tty/tty');
      return Object.assign(new TtyReader(this.tty, this.context().job), {
        write: (data: string) => this.tty?.write(data),
        drain: () => Promise.resolve(),
        close: () => undefined
      }) as unknown as Fd;
    }
    const socket = /^\/dev\/(tcp|udp)\/([^/]+)\/([^/]+)$/.exec(path);
    if (socket) return this.connect(socket[2], socket[3], socket[1] === 'udp');
    return null;
  }
  /** /dev/tcp/host/port: open or refused is all that scripts ask it. */
  private async connect(name: string, service: string, udp: boolean): Promise<Fd> {
    const { findMachine, isListening, isLocal, resolveHost } = await import('../host/network');
    const port = Number(service) || ({ http: 80, https: 443, ssh: 22 }[service] ?? 0);
    const fail = (text: string): never => {
      this.mention(`connect: ${text}`);
      throw new Error(text);
    };
    if (!udp) {
      if (isLocal(name) || name === this.host.name) {
        if (!isListening(this.host, port) && !(port === 22 && this.host.kind !== 'phone'))
          fail('Connection refused');
      } else {
        if (!(await resolveHost(this.host, name))) {
          this.mention(`${name}: Name or service not known`);
          throw new Error('Invalid argument');
        }
        const machine = findMachine(name);
        if (machine ? port !== 22 : port !== 80 && port !== 443 && port !== 53)
          fail(machine ? 'Connection refused' : 'Connection timed out');
      }
    }
    return Object.assign(new TextReader(''), devNull) as unknown as Fd;
  }
  private async openReader(name: string, io: Io): Promise<Fd> {
    const known = await this.device(name, io);
    if (known) return known;
    return openInput(this.fs, name, this.cwd);
  }

  async openFile(name: string, append: boolean, exclusive = false): Promise<Writer> {
    const known = this.current
      ? await this.device(name, this.current.io)
      : name === '/dev/tty'
        ? this.tty
        : null;
    // What is open here already belongs to somebody else: whoever opens it by its name must not end it.
    if (isWriter(known ?? undefined)) {
      const writer = known as Writer;
      return {
        write: (data) => writer.write(data),
        drain: () => writer.drain(),
        close: () => undefined,
        isTty: writer.isTty,
        file: writer.file
      };
    }
    return openOutput(this.host, name, this.cwd, { append, exclusive }, this.fs);
  }

  /* -------------------------------------------------- simple commands --------------------------------------------- */

  private async simple(command: SimpleCommand, io: Io, job: Job): Promise<number> {
    if (this.inTrap === null) this.running = command;
    if (this.traps.has('DEBUG')) await this.event('DEBUG', io, job);
    const { words, assigns } = command;
    const before = this.status;

    if (!words.length) {
      // Only assignments and redirections: the status is that of the last $(...) in them. Until then $? is the one before.
      this.substituted = false;
      for (const assign of assigns) await this.assignment(assign, io);
      const status = this.substituted ? this.status : 0;
      if (!command.redirects.length) return status;
      const opened = await this.redirect(command.redirects, io);
      if (!opened) return 1;
      await opened.close();
      return status;
    }

    this.substituted = false;
    const compounds = words.some((w) => w.assign);
    const argv = compounds ? [] : await expandWords(words, this);
    const given = new Map<number, Assign>();
    if (compounds)
      for (const word of words) {
        if (!word.assign) for (const text of await expandWords([word], this)) argv.push(text);
        else {
          const { assign } = word;
          const left = `${assign.name}${assign.index ? `[${assign.index.raw}]` : ''}${assign.append ? '+' : ''}=`;
          if (Array.isArray(assign.value)) {
            const items = this.options.xtrace ? await this.settledItems(assign.value) : assign.value;
            if (this.options.xtrace)
              await this.trace(
                io,
                `${left}(${items.map((i) => `${i.index ? `[${singleQuote(textOf(i.index))}]${i.append ? '+' : ''}=` : ''}${singleQuote(textOf(i.value))}`).join(' ')})`
              );
            given.set(argv.length, { ...assign, value: items });
          }
          argv.push(left + (Array.isArray(assign.value) ? '' : await expandString(assign.value, this, true)));
        }
      }
    if (!argv.length) {
      // `$empty`: nothing left to run.
      for (const assign of assigns) await this.assignment(assign, io);
      if (!command.redirects.length) return this.substituted ? this.status : 0;
      const opened = await this.redirect(command.redirects, io);
      await opened?.close();
      return !opened ? 1 : this.substituted ? this.status : 0;
    }

    const [name] = argv;
    const own = this.functions.get(name);
    const builtin = own || this.disabled.has(name) ? undefined : BUILTINS[name];
    // VAR=x command: only that command sees it.
    const temporary = new Map<string, string>();
    for (const assign of assigns) {
      if (Array.isArray(assign.value)) continue;
      const value = await expandString(assign.value, this, true);
      const text = assign.append
        ? (temporary.get(assign.name) ?? this.get(assign.name) ?? '') + value
        : value;
      temporary.set(assign.name, text);
      if (this.options.xtrace)
        await this.trace(io, `${assign.name}${assign.append ? '+' : ''}=${value ? traceQuote(value) : ''}`);
    }
    if (this.options.xtrace)
      await this.trace(
        io,
        argv.map((text, i) => (given.has(i) ? text.replace(/\+?=$/, '') : traceQuote(text))).join(' ')
      );

    const opened = command.redirects.length ? await this.redirect(command.redirects, io) : null;
    if (command.redirects.length && !opened) {
      if (this.options.posix && builtin) throw new ExitShell(1);
      return 1;
    }
    const inner = opened?.io ?? io;
    if (name === 'exec' && argv.length === 1 && !own) {
      if (opened) await this.keepOpen(io, inner);
      for (const [key, value] of temporary) this.assign(key, value);
      return 0;
    }
    this.status = before;
    const run = (): Promise<number> => this.dispatch(argv, given, temporary, inner, job, own, builtin);
    return opened ? this.closing(opened, io, `${name}: write error`, run) : run();
  }
  /** The values of name=(...) with everything expanded, so that they can be shown and used without doing it twice. */
  private async settledItems(items: Item[]): Promise<Item[]> {
    const out: Item[] = [];
    for (const { index, append, value } of items)
      if (index)
        out.push({
          index: wordOf(await expandString(index, this)),
          append,
          value: wordOf(await expandString(value, this, true))
        });
      else for (const text of await expandWords([value], this)) out.push({ value: wordOf(text) });
    return out;
  }
  /** Set by a $(...) since the command began. */
  private substituted = false;

  /** What this shell writes to its coprocesses. */
  private readonly coprocs = new Set<Pipe>();
  /** `exec > file`: the shell itself writes there from now on. */
  private async keepOpen(io: Io, opened: Io): Promise<void> {
    const open = (from: Io): Fd[] => [from.stdin, from.stdout, from.stderr, ...(from.extra?.values() ?? [])];
    const kept = new Set(open(opened));
    // Files that were open under these numbers get their last lines now.
    for (const old of open(io)) {
      if (kept.has(old)) continue;
      if (isFile(old) && this.opened.delete(old)) await old.close();
      else if (old instanceof FileWriter) await old.flush();
      if (old instanceof Pipe && this.coprocs.has(old)) old.close();
      if (old instanceof Pipe && this.consumers.some((c) => c.pipe === old)) {
        old.close();
        await this.settled(old);
      }
    }
    const before = new Set(open(io));
    for (const fd of open(opened)) if (isFile(fd) && !before.has(fd)) this.opened.add(fd);
    Object.assign(io, opened);
    if (this.interactive)
      this.redirected = {
        ...(opened.stdin.isTty ? {} : { stdin: opened.stdin }),
        ...(opened.stdout.isTty ? {} : { stdout: opened.stdout }),
        ...(opened.stderr.isTty ? {} : { stderr: opened.stderr }),
        extra: opened.extra
      };
  }

  private async dispatch(
    argv: string[],
    given: Map<number, Assign>,
    temporary: Map<string, string>,
    io: Io,
    job: Job,
    own: ShellFunction | undefined,
    builtin: Builtin | undefined
  ): Promise<number> {
    const { current } = this;
    this.current = { io, job };
    try {
      if (!own && !builtin) {
        const env = this.exported();
        for (const [name, value] of temporary) env[name] = value;
        const known = this.hashed.get(argv[0]);
        if (known) known.hits++;
        const status = await this.start(argv, io, job, env);
        if (!known && !argv[0].includes('/') && status !== 127) {
          const path = await this.which(argv[0]);
          if (path) this.hashed.set(argv[0], { path, hits: 1 });
        }
        this.lastWord(argv);
        return status;
      }
      const restore: [string, Variable | undefined][] = [];
      for (const [name, value] of temporary) {
        const target = this.target(name);
        const old = this.vars.get(target);
        if (old?.readonly) throw new ExpansionProblem(`${name}: readonly variable`);
        restore.push([target, old]);
        this.vars.set(target, { value, exported: true });
        this.special(target, value);
      }
      try {
        if (own) return await this.call(own, argv, io, job);
        const status = await (builtin as Builtin)(
          this,
          argv.slice(1),
          io,
          job,
          given.size ? shiftKeys(given) : undefined
        );
        if (io.stdout instanceof Pipe && io.stdout.full) await job.race(io.stdout.drain());
        return status;
      } finally {
        this.lastWord(argv);
        for (const [name, old] of restore)
          if (old) this.vars.set(name, old);
          else this.vars.delete(name);
      }
    } catch (error) {
      if (error instanceof Fatal || error instanceof FsError || error instanceof BadDescriptor) {
        const about =
          error instanceof BadDescriptor
            ? 'write error: '
            : error instanceof FsError && error.path
              ? `${error.path}: `
              : '';
        if (error instanceof Fatal && !error.prefixed) io.stderr.write(`${error.message}\n`);
        else if (error.message) this.complain(io, `${argv[0]}: ${about}${error.message}`);
        return error instanceof Fatal ? error.status : 1;
      }
      if (error instanceof ArithProblem) {
        this.complain(io, `${argv[0]}: ${error.message}`);
        return 1;
      }
      throw error;
    } finally {
      this.current = current;
    }
  }
  /** $_ */
  private lastWord(argv: string[]): void {
    const variable = this.vars.get('_');
    if (variable) variable.value = argv[argv.length - 1];
    else this.vars.set('_', { value: argv[argv.length - 1] });
  }

  /** name=value, name[i]=value, name+=value and name=(...) */
  async assignment(
    { name, index, append, value }: Assign,
    io: Io,
    scope: { quiet?: boolean } = {}
  ): Promise<void> {
    if (Array.isArray(value)) {
      if (this.options.xtrace && !scope.quiet)
        await this.trace(io, assignText({ name, index, append, value }));
      return this.assignItems(name, value, append);
    }
    const target = this.target(name);
    const text = await expandString(value, this, true);
    const key = index && (await subscriptOf(target, index, this));
    if (this.options.xtrace && !scope.quiet)
      await this.trace(
        io,
        `${name}${index ? `[${index.raw}]` : ''}${append ? '+' : ''}=${text ? traceQuote(text) : ''}`
      );
    this.assignText(name, text, key, append);
  }
  /** The same with everything expanded already. */
  assignText(name: string, text: string, key: string | undefined, append: boolean): void {
    if (!append) return this.assign(name, text, key);
    const before = (key === undefined ? this.get(name) : this.element(name, key)) ?? '';
    if (this.variable(name)?.integer)
      return this.assign(
        name,
        String(evaluate(before || '0', this.arith) + evaluate(text || '0', this.arith)),
        key
      );
    this.assign(name, before + text, key);
  }
  async assignItems(name: string, items: Item[], append: boolean): Promise<void> {
    name = this.target(name);
    const variable = this.vars.get(name) ?? { value: undefined };
    if (variable.readonly) throw new ExpansionProblem(`${name}: readonly variable`);
    const old = variable.value;
    if (isMap(old)) {
      const map = append ? new Map(old) : new Map<string, string>();
      const bare: string[] = [];
      for (const item of items) {
        if (item.index) {
          const key = await expandString(item.index, this);
          const text = await expandString(item.value, this, true);
          map.set(key, item.append ? (map.get(key) ?? '') + text : text);
        } else for (const text of await expandWords([item.value], this)) bare.push(text);
      }
      for (let i = 0; i < bare.length; i += 2) map.set(bare[i], bare[i + 1] ?? '');
      return this.assignValue(name, map);
    }
    // The values come first: they may use the array as it was. Adding to a long one must not copy it.
    const set: [number, string][] = [];
    const grown = append && Array.isArray(old);
    const list: string[] =
      !append || old === undefined ? [] : grown ? this.vars.own<string[]>(variable) : [old as string];
    let at = list.length;
    const change = (text: string): string =>
      variable.integer
        ? String(evaluate(text, this.arith))
        : variable.letters === 'u'
          ? upper(text)
          : variable.letters === 'l'
            ? lower(text)
            : text;
    for (const { index, append: joins, value } of items) {
      if (index) {
        at = await arithmetic(index, this);
        if (at < 0) at += list.length;
        if (at < 0) throw new ExpansionProblem(`${name}: bad array subscript`);
        const text = await expandString(value, this, true);
        set.push([
          at,
          change(joins ? (set.findLast(([i]) => i === at)?.[1] ?? list[at] ?? '') + text : text)
        ]);
        at++;
      } else for (const text of await expandWords([value], this)) set.push([at++, change(text)]);
    }
    for (const [i, text] of set) list[i] = text;
    gapped(list);
    if (grown) variable.bare = undefined;
    else this.assignValue(name, list);
    if (this.options.allexport) this.mark(name, { exported: true });
  }

  private async call(own: ShellFunction, argv: string[], io: Io, job: Job): Promise<number> {
    const limit = Number(this.get('FUNCNEST')) || 0;
    if (limit && this.calls >= limit) throw new Fatal(`maximum function nesting level exceeded (${limit})`);
    if (this.calls >= DEEPEST) {
      // Where the real one runs out of stack.
      job.killedBy = SIGNALS.SEGV;
      throw new Killed(SIGNALS.SEGV);
    }
    const { positional, loops, line } = this;
    this.positional = argv.slice(1);
    this.frames.unshift({ name: argv[0], source: own.source, line: this.line });
    this.vars.enter();
    this.calls++;
    this.loops = 0;
    const { optionsBefore } = this;
    this.optionsBefore = null;
    // These traps belong to the caller unless set -E or -T hands them down.
    const kept = new Map<string, string>();
    for (const name of ['ERR', 'DEBUG', 'RETURN'] as const) {
      const action = this.traps.get(name);
      if (
        action !== undefined &&
        !(name === 'ERR' ? this.options.errtrace : this.options.functrace || own.trace)
      ) {
        kept.set(name, action);
        this.traps.delete(name);
      }
    }
    try {
      let status: number;
      try {
        if (this.traps.has('DEBUG')) {
          this.line = own.body.line;
          await this.event('DEBUG', io, job);
        }
        status = await this.command(own.body, io, job);
      } catch (error) {
        if (!(error instanceof ReturnFrom)) throw error;
        ({ status } = error);
      }
      this.status = status;
      if (this.traps.has('RETURN')) await this.event('RETURN', io, job);
      return status;
    } finally {
      for (const [name, action] of kept) if (!this.traps.has(name)) this.traps.set(name, action);
      this.positional = positional;
      this.frames.shift();
      this.vars.leave();
      if (this.optionsBefore) Object.assign(this.options, this.optionsBefore);
      this.optionsBefore = optionsBefore;
      this.calls--;
      this.loops = loops;
      this.line = line;
    }
  }
  /** Runs a file inside this shell. */
  /** `set` gave new $1 $2 ... since the last `source` began. */
  resetPositional = false;
  async sourceFile(text: string, name: string, args: string[] | null, io: Io, job: Job): Promise<number> {
    const { positional, source, line, loops } = this;
    if (args) this.positional = args;
    const given = this.positional;
    this.resetPositional = false;
    if (!this.interactive || source !== null) this.source ??= name;
    if (source === null && this.interactive) this.source = name;
    this.frames.unshift({ name: 'source', source: name, line });
    this.loops = 0;
    let status: number;
    try {
      try {
        status = await this.runText(text, io, job, { label: '' });
      } catch (error) {
        if (!(error instanceof ReturnFrom)) throw error;
        ({ status } = error);
      }
      this.status = status;
      if (this.traps.has('RETURN')) await this.event('RETURN', io, job);
      return status;
    } finally {
      // `set -- a b` inside of it lasts, everything else goes back to what it was.
      if (args && (this.positional === given || !this.resetPositional)) this.positional = positional;
      this.frames.shift();
      this.source = source;
      this.line = line;
      this.loops = loops;
    }
  }

  /* ----------------------------------------------------- programs ------------------------------------------------- */

  private async start(argv: string[], io: Io, job: Job, env: Record<string, string>): Promise<number> {
    if (this.sole) return this.execute(argv, io, job, { env });
    return this.inside(job, (own) => this.execute(argv, io, own, { env }), true);
  }

  /** `command name`: past functions and builtins. */
  external(argv: string[], io: Io, job: Job, env: Record<string, string> = {}): Promise<number> {
    return this.start(argv, io, job, { ...this.exported(), ...env });
  }
  /** Runs one command that is already split into words. */
  runCommand(argv: string[], io: Io, job: Job): Promise<number> {
    const own = this.functions.get(argv[0]);
    return this.dispatch(argv, new Map(), new Map(), io, job, own, own ? undefined : BUILTINS[argv[0]]);
  }
  /** The words of a list, as compgen -W expands and splits it. */
  async wordsOf(text: string, io: Io, job: Job): Promise<string[]> {
    const { current } = this;
    this.current = { io, job };
    try {
      const expanded = await expandString(parseTemplate(text), this);
      const ifs = this.get('IFS') ?? ' \t\n';
      const words: string[] = [''];
      for (const c of expanded)
        if (ifs.includes(c)) words.push('');
        else words[words.length - 1] += c;
      return words.filter(Boolean);
    } finally {
      this.current = current;
    }
  }
  /** The content of a file to be sourced, which can also be a pipe or the input. */
  async textOf(name: string, path: string, io: Io): Promise<string> {
    const known = await this.device(name, io);
    if (isReader(known ?? undefined)) return (known as Reader).text();
    await settleFiles();
    return this.fs.readText(path);
  }

  /** Finds a command in $PATH. */
  async which(name: string, path = this.get('PATH') ?? ''): Promise<string | null> {
    if (name.includes('/')) return (await this.fs.exists(normalizePath(name, this.cwd))) ? name : null;
    if (!name) return null;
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
    await settleFiles();
    const [name] = argv;
    const found = await this.which(name, env.PATH);
    if (!found) return this.unknown(argv, io, job);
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
    const binary = this.host.isBinary(stat.path);
    const program = binary || this.host.isVenvCommand(stat.path) ? findProgram(stat.name) : undefined;
    if (binary && !program) {
      this.complain(io, `${path}: cannot execute binary file: Exec format error`);
      io.stderr.write(
        `[mirrorworld] ${stat.name} is installed, but it was compiled for a real processor. This machine is a simulation and can only run what it has a version of its own of.\n`
      );
      return 126;
    }
    // $0 of a script found in $PATH is where it was found.
    if (!program) return this.interpret(path, [found, ...argv.slice(1)], io, job, env);

    if (argv[1] === '--help' && argv.length === 2) {
      const { helpText } = await import('../programs/help');
      const help = helpText(stat.name);
      if (help) {
        io.stdout.write(help);
        return 0;
      }
    }
    // /dev/fd/3 as an argument: the program opens what is open here.
    const named = io.extra?.size
      ? argv.filter((arg) => /^\/(dev|proc\/self)\/fd\/\d+$/.test(arg) && !this.fs.streams.has(arg))
      : [];
    for (const arg of named) {
      const fd = io.extra?.get(Number(arg.split('/').pop()));
      if (fd) this.fs.streams.set(arg, fd as Pipe);
    }
    const pid = this.takeNumber(job);
    if (!job.pgid) job.pgid = pid;
    // These start their program in their own place, so that $! is the program's number.
    const gives = REPLACED.has(stat.name);
    const stdin = io.stdin instanceof ClosedFd ? new TextReader('') : io.stdin;
    const proc = new Proc(pid, argv, this.host, this, job, { ...io, stdin }, env, cwd);
    const entry = this.host.register(proc);
    if (gives) job.successor = entry;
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
      if (error instanceof BadDescriptor) {
        proc.warn(`write error: ${error.message}`);
        return 1;
      }
      if (error instanceof BrokenPipe) return 141;
      if (
        error instanceof Killed ||
        error instanceof ExitShell ||
        (error instanceof DOMException && error.name === 'AbortError')
      )
        throw error;
      console.error(`[shell] ${argv.join(' ')}`, error);
      proc.warn(reason(error));
      return 1;
    } finally {
      for (const arg of named) this.fs.streams.delete(arg);
      this.host.unregister(entry);
      if (job.successor === entry) job.successor = undefined;
      await settleFiles();
    }
  }
  /** The process number of a program about to start. */
  private takeNumber(job: Job): number {
    const { successor } = job;
    if (successor) {
      job.successor = undefined;
      this.host.unregister(successor);
      return successor.pid;
    }
    if (this.replaced) return this.depth && this.ownPid ? this.ownPid : this.pid;
    return this.sole && job.pgid && !this.host.hasProcess(job.pgid) ? job.pgid : this.host.newPid();
  }
  private async unknown(argv: string[], io: Io, job: Job): Promise<number> {
    const [name] = argv;
    if (name.includes('/')) {
      this.complain(io, `${name}: No such file or directory`);
      return 127;
    }
    if (/^(echo|printf|test|\[|true|false|pwd|kill)$/.test(name))
      return BUILTINS[name](this.fork(), argv.slice(1), io, job);
    const handle = this.functions.get('command_not_found_handle');
    if (handle) return this.fork().call(handle, ['command_not_found_handle', ...argv], io, job);
    // The helpful text comes from /etc/bash.bashrc, which scripts do not read.
    const helped = this.source === null ? await this.host.notFound(name) : null;
    if (helped === null) this.complain(io, `${needsAnsi(name) ? ansiQuote(name) : name}: command not found`);
    else io.stderr.write(`${helped}\n`);
    return 127;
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
    const shebang = /^#![ \t]*([^ \t\n]+)(?:[ \t]+([^\n]+))?/.exec(text);
    // Saved on Windows: the kernel looks for an interpreter whose name ends in a carriage return.
    if (shebang && /^#!.*\r\n/.test(text) && (!shebang[2] || shebang[1].endsWith('/env'))) {
      if (!shebang[1].endsWith('/env')) {
        this.complain(io, `${argv[0]}: cannot execute: required file not found`);
        return 127;
      }
      io.stderr.write(
        `/usr/bin/env: '${(shebang[2] ?? '').replace(/\r$/, '\\r')}': No such file or directory\n${/\s-/.test(shebang[2] ?? '') ? '/usr/bin/env: use -[v]S to pass options in shebang lines\n' : ''}`
      );
      return 127;
    }
    let flags: string[] = [];
    let interpreter = 'bash';
    if (shebang) {
      const base = shebang[1].split('/').pop() ?? '';
      const extra = shebang[2]?.trim() ?? '';
      const words =
        base === 'env'
          ? extra.startsWith('-S')
            ? extra.replace(/^-S\s*/, '').split(/\s+/)
            : [extra]
          : [shebang[1], ...(extra ? [extra] : [])];
      const [first = ''] = words;
      if (!/^(ba|da|z|k)?sh$/.test(first.split('/').pop() ?? '')) {
        const known = first.includes('/') ? await this.fs.exists(first) : await this.which(first);
        if (!known) {
          if (base === 'env')
            io.stderr.write(
              `/usr/bin/env: ${/\s/.test(first) || needsAnsi(first) ? `‘${first.replace(/\r/g, '\\r')}’` : `‘${first}’`}: No such file or directory\n`
            );
          else this.complain(io, `${argv[0]}: cannot execute: required file not found`);
          return 127;
        }
        return this.execute([...words, path, ...argv.slice(1)], io, job, { env });
      }
      interpreter = first;
      flags = words.slice(1);
    } else if (/^\x7fELF|\0/.test(text.slice(0, 200))) {
      this.complain(io, `${argv[0]}: cannot execute binary file: Exec format error`);
      return 126;
    }
    const pid = this.takeNumber(job);
    const entry = this.host.addProcess({
      command: `${interpreter} ${[...flags, argv[0], ...argv.slice(1)].join(' ')}`,
      pid,
      ppid: this.parentOf(pid),
      tty: this.tty?.name ?? '?',
      state: 'S+',
      user: this.user,
      job
    });
    try {
      return await this.runFile(text, argv[0], argv.slice(1), io, job, env, { pid, flags });
    } finally {
      this.host.unregister(entry);
    }
  }

  /** `bash file args`: a fresh shell process. */
  async runFile(
    text: string,
    name: string,
    args: string[],
    io: Io,
    job: Job,
    env = this.exported(),
    how: { pid?: number; flags?: string[]; setup?: (shell: Shell) => void } = {}
  ): Promise<number> {
    const shell = this.child(env);
    if (how.pid) shell.pid = how.pid;
    shell.scriptName = name;
    shell.source = name;
    shell.positional = args;
    if (name !== 'bash') shell.frames = [{ name: 'main', source: name, line: 0, bottom: true }];
    for (const flag of how.flags ?? []) shell.setLetters(flag);
    how.setup?.(shell);
    return shell.isolated(text, { ...io }, job);
  }
  /** -eux as on a command line or behind #!/bin/bash */
  setLetters(flags: string): void {
    if (!/^[-+]\w+$/.test(flags)) return;
    for (const letter of flags.slice(1))
      for (const [name, own] of Object.entries(OPTIONS))
        if (own === letter) this.options[name as OptionName] = flags[0] === '-';
  }

  /** A line from whoever sits at the keyboard, or from the input when that is no terminal. null at its end. */
  async ask(
    prompt: string,
    options: { secret?: boolean },
    job: Job,
    stdin: Reader,
    io?: Io
  ): Promise<string | null> {
    if (!stdin.isTty) {
      if (prompt && io) io.stderr.write(prompt);
      return stdin.readLine();
    }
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
      // Listeners want to know what was run, not the megabyte that was pasted with it.
      command: command.length > 4000 ? `${command.slice(0, 4000)}...` : command,
      cwd: this.cwd,
      exitCode
    });
  }

  /** Text of PS1/PS2 with \u, \w, $(...) and colours resolved; \[ \] become \x01 \x02. */
  async promptText(name: 'PS1' | 'PS2', job: Job, io: Io): Promise<string> {
    return renderPrompt(this, this.get(name) ?? (name === 'PS1' ? '\\s-\\v\\$ ' : '> '), io, job);
  }
  /** Expands text outside of a command, for prompts. */
  async outside(text: Word, io: Io, job: Job): Promise<string> {
    const { current, status } = this;
    this.current = { io, job };
    try {
      return await expandString(text, this);
    } finally {
      this.current = current;
      this.status = status;
    }
  }

  /** Hang up everything this shell started, as closing the terminal does. */
  hangUp(): void {
    for (const job of this.jobs) if (job.state !== 'done' && !job.disowned) job.kill(SIGNALS.HUP);
  }
}

/** The rest of a script that is read from a pipe, as its commands see it. */
export class ScriptInput extends Reader {
  rest = '';
  replace(text: string): void {
    this.rest = text;
  }
  protected pull(): Promise<string | null> {
    const { rest } = this;
    this.rest = '';
    return Promise.resolve(rest || null);
  }
  override async read(): Promise<string | null> {
    return this.pull();
  }
  override unread(text: string): void {
    this.rest = text + this.rest;
  }
  override get ready(): boolean {
    return true;
  }
}

/** What a command reads and writes; `close` tells why something could not be written. */
interface Opened {
  io: Io;
  close: () => Promise<string | undefined>;
}
type Builtin = (typeof BUILTINS)[string];

/** Positions of array assignments among the arguments, without the command's name. */
const shiftKeys = (given: Map<number, Assign>): Map<number, Assign> =>
  new Map([...given].map(([at, assign]) => [at - 1, assign]));

const textOf = (word: Word): string => (word.parts[0]?.t === 'lit' ? word.parts[0].v : '');

const scriptOf = (command: Command, piece = false): Script => ({
  statements: [
    {
      first: { commands: [command], negate: false, timed: false, both: [], piece },
      rest: [],
      background: false,
      source: ''
    }
  ]
});

export const SIGNAL_TEXT: Record<number, string> = {
  1: 'Hangup',
  3: 'Quit',
  4: 'Illegal instruction',
  6: 'Aborted',
  8: 'Floating point exception',
  9: 'Killed',
  10: 'User defined signal 1',
  11: 'Segmentation fault',
  12: 'User defined signal 2',
  14: 'Alarm clock',
  15: 'Terminated'
};

/** What bash writes under a program that a signal ended. */
export const deathText = (signal: number): string =>
  `${SIGNAL_TEXT[signal] ?? ''}${[3, 4, 6, 8, 11].includes(signal) ? ' (core dumped)' : ''}`;

const regexes = new Map<string, RegExp>();
/** A POSIX extended regular expression, with the extras glibc knows, as one of JavaScript. */
export function posixRegex(source: string, ignoreCase: boolean): RegExp {
  const key = `${ignoreCase}${source}`;
  let regex = regexes.get(key);
  if (regex) return regex;
  let out = '';
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === '\\') {
      const next = source[++i] ?? '';
      if (next === '<') out += '\\b(?=\\w)';
      else if (next === '>') out += '\\b(?<=\\w)';
      else if (/[wWsSbB]/.test(next)) out += `\\${next}`;
      else if (/[1-9]/.test(next)) out += `\\${next}`;
      else out += next.replace(/[.*+?^${}()|[\]\\/]/, '\\$&');
    } else if (c === '[') {
      let end = i + 1;
      if (source[end] === '^') end++;
      if (source[end] === ']') end++;
      while (end < source.length && source[end] !== ']') {
        const named = /^\[([:.=]).*?\1\]/.exec(source.slice(end, end + 20))?.[0];
        end += named?.length ?? 1;
      }
      if (end >= source.length) throw new Error('unmatched [');
      const inner = source.slice(i + 1, end);
      const negate = inner[0] === '^';
      out += `[${negate ? '^' : ''}${(negate ? inner.slice(1) : inner)
        .replace(/\\/g, '\\\\')
        .replace(/\[:(\w+):\]/g, (_, name: string) => `\0${name}\0`)
        .replace(/[[\]^]/g, '\\$&')
        .replace(/\0(\w+)\0/g, (_, name: string) => CLASSES[name] ?? '')
        .replace(/^-|-$/g, '\\-')}]`;
      i = end;
    } else if (c === '{' && !/^\{\d*,?\d*\}/.test(source.slice(i))) out += '\\{';
    else if (c === '{' && source[i + 1] === ',') {
      out += '{0,';
      i++;
    } else if (c === '}' && !/\{\d*,?\d*$/.test(out)) out += '\\}';
    else if (c === '/') out += '\\/';
    else out += c;
  }
  regex = new RegExp(out, ignoreCase ? 'iu' : 'u');
  if (regexes.size > 300) regexes.clear();
  regexes.set(key, regex);
  return regex;
}
