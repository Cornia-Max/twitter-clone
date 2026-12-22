import { normalizePath } from '@/kernel/vfs';
import { Fatal } from '../host/proc';
import { FsError, reason, signalNumber, SIGNALS } from '../host/errors';
import { evaluate } from './arith';
import { formatPrintf } from './printf';
import { unescapeAnsi } from './parser';
import { ExitShell, LoopControl, quoteIfNeeded, ReturnFrom } from './shell';
import { testCommand } from './test-expr';
import type { Job } from '../host/job';
import type { Reader } from '../host/streams';
import type { Io, Shell } from './shell';

export type Builtin = (sh: Shell, args: string[], io: Io, job: Job) => number | Promise<number>;

const integer = (name: string, text: string | undefined, fallback: number): number => {
  if (text === undefined) return fallback;
  if (!/^-?\d+$/.test(text)) throw new Fatal(`${text}: numeric argument required`, 2);
  return Number(text);
};

async function changeDir(sh: Shell, target: string, shown = target): Promise<void> {
  const path = normalizePath(target, sh.cwd);
  const stat = await sh.fs.stat(path);
  if (!stat) throw new FsError('ENOENT', shown);
  if (stat.type !== 'dir') throw new FsError('ENOTDIR', shown);
  sh.assignValue('OLDPWD', sh.cwd);
  sh.mark('OLDPWD', { exported: true });
  sh.cwd = path;
  sh.assignValue('PWD', path);
}

const tildeName = (sh: Shell, path: string): string => {
  const home = sh.get('HOME') ?? '/';
  return path === home || path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
};

/** The job a %spec or pid refers to. */
export function findJob(sh: Shell, spec: string | undefined): Job | undefined {
  const live = sh.jobs.filter((j) => j.state !== 'done');
  if (!spec || spec === '%%' || spec === '%+' || spec === '%')
    return live.findLast((j) => j.state === 'stopped') ?? live.at(-1);
  if (spec === '%-') return live.at(-2) ?? live.at(-1);
  if (/^%\d+$/.test(spec)) return live.find((j) => j.number === Number(spec.slice(1)));
  if (spec.startsWith('%?')) return live.find((j) => j.command.includes(spec.slice(2)));
  if (spec.startsWith('%')) return live.find((j) => j.command.startsWith(spec.slice(1)));
  return sh.jobs.find((j) => j.pgid === Number(spec));
}

const SIGNAL_TEXT: Record<number, string> = {
  1: 'Hangup',
  9: 'Killed',
  11: 'Segmentation fault',
  15: 'Terminated'
};

export function describeJob(sh: Shell, job: Job): string {
  const live = sh.jobs.filter((j) => j.state !== 'done' || j === job);
  const mark = job === live.at(-1) ? '+' : job === live.at(-2) ? '-' : ' ';
  const state =
    job.state === 'running'
      ? 'Running'
      : job.state === 'stopped'
        ? 'Stopped'
        : job.killedBy
          ? (SIGNAL_TEXT[job.killedBy] ?? 'Terminated')
          : job.exitCode
            ? `Exit ${job.exitCode}`
            : 'Done';
  return `[${job.number}]${mark}  ${state.padEnd(24)}${job.command}${job.state === 'running' ? ' &' : ''}`;
}

/** Puts a job in the foreground and waits until it ends or stops again. */
export async function foreground(sh: Shell, job: Job): Promise<number> {
  const { tty } = sh;
  if (tty) tty.foreground = job;
  let off = (): void => undefined;
  const stopped = new Promise<'stopped'>((resolve) => {
    off = job.onChange(() => job.state === 'stopped' && resolve('stopped'));
  });
  if (job.state === 'stopped') job.resume();
  const outcome = await Promise.race([job.finished, stopped]);
  off();
  if (tty) tty.foreground = null;
  if (outcome === 'stopped') {
    sh.addJob(job);
    if (tty?.column) tty.write('\n');
    tty?.write(`\n${describeJob(sh, job)}\n`);
    return 148;
  }
  sh.jobs = sh.jobs.filter((j) => j !== job);
  return outcome;
}

function declare(
  sh: Shell,
  args: string[],
  io: Io,
  flags: { exported?: boolean; readonly?: boolean; integer?: boolean } = {}
): number {
  const letters = args.filter((a) => /^[-+]\w+$/.test(a)).join('');
  const names = args.filter((a) => !/^[-+]\w*$/.test(a));
  const removing = args.some((a) => a.startsWith('+')) || /n/.test(letters);
  if (/x/.test(letters)) flags = { ...flags, exported: !removing };
  if (/r/.test(letters)) flags = { ...flags, readonly: true };
  if (/i/.test(letters)) flags = { ...flags, integer: !removing };
  if (/[fF]/.test(letters) && names.length) return names.every((n) => sh.functions.has(n)) ? 0 : 1;
  if (/[fF]/.test(letters) && !names.length) {
    for (const name of sh.functions.keys()) io.stdout.write(`declare -f ${name}\n`);
    return 0;
  }
  if (!names.length) {
    for (const name of sh.names()) {
      const variable = sh.variable(name);
      if (!variable || variable.value === undefined) continue;
      if (flags.exported && !variable.exported) continue;
      if (flags.readonly && !variable.readonly) continue;
      const attributes = `${Array.isArray(variable.value) ? 'a' : ''}${variable.value instanceof Map ? 'A' : ''}${variable.readonly ? 'r' : ''}${variable.exported ? 'x' : ''}`;
      const shown =
        typeof variable.value === 'string'
          ? `"${variable.value.replace(/(["\\$`])/g, '\\$1')}"`
          : `(${(variable.value instanceof Map ? [...variable.value] : Object.entries(variable.value)).map(([k, v]) => `[${k}]="${v}"`).join(' ')})`;
      io.stdout.write(`declare -${attributes || '-'} ${name}=${shown}\n`);
    }
    return 0;
  }
  let status = 0;
  for (const item of names) {
    const match = /^([A-Za-z_]\w*)(?:(\+?=)([\s\S]*))?$/.exec(item);
    if (!match) {
      sh.complain(io, `export: \`${item}': not a valid identifier`);
      status = 1;
      continue;
    }
    const [, name, op, value] = match;
    if (/p/.test(letters)) {
      const variable = sh.variable(name);
      if (!variable) {
        sh.complain(io, `declare: ${name}: not found`);
        status = 1;
      } else io.stdout.write(`declare -${variable.exported ? 'x' : '-'} ${name}="${sh.get(name) ?? ''}"\n`);
      continue;
    }
    if (/A/.test(letters) && !(sh.variable(name)?.value instanceof Map)) sh.assignValue(name, new Map());
    else if (/a/.test(letters) && !Array.isArray(sh.variable(name)?.value)) sh.assignValue(name, []);
    if (op) {
      const base = op === '+=' ? (sh.get(name) ?? '') + value : value;
      sh.assign(
        name,
        /i/.test(letters)
          ? String(evaluate(base, { get: (n) => sh.param(n) ?? '', set: (n, v) => sh.assign(n, v) }))
          : /u/.test(letters)
            ? base.toUpperCase()
            : /l/.test(letters)
              ? base.toLowerCase()
              : base
      );
    }
    sh.mark(name, flags);
  }
  return status;
}

const REAL = Object.assign(Object.create(null) as Record<string, Builtin>, {
  ':': () => 0,
  true: () => 0,
  false: () => 1,

  async cd(sh, args, io) {
    const list = args.filter((a) => !/^-[LPe]$/.test(a) && a !== '--');
    if (list.length > 1) throw new Fatal('too many arguments');
    let target = list[0];
    if (target === undefined) {
      target = sh.get('HOME') ?? '';
      if (!target) throw new Fatal('HOME not set');
    }
    if (target === '-') {
      target = sh.get('OLDPWD') ?? '';
      if (!target) throw new Fatal('OLDPWD not set');
      await changeDir(sh, target);
      io.stdout.write(`${sh.cwd}\n`);
      return 0;
    }
    if (target) await changeDir(sh, target);
    return 0;
  },

  pwd(sh, args, io) {
    io.stdout.write(`${args.includes('-P') ? sh.fs.real(sh.cwd) : sh.cwd}\n`);
    return 0;
  },

  echo(_, args, io) {
    let newline = true;
    let escapes = false;
    let i = 0;
    for (; i < args.length && /^-[neE]+$/.test(args[i]); i++) {
      if (args[i].includes('n')) newline = false;
      if (args[i].includes('e')) escapes = true;
      if (args[i].includes('E')) escapes = false;
    }
    let text = args.slice(i).join(' ');
    if (escapes) {
      const stop = text.indexOf('\\c');
      if (stop >= 0) newline = false;
      text = unescapeAnsi(stop >= 0 ? text.slice(0, stop) : text);
    }
    io.stdout.write(text + (newline ? '\n' : ''));
    return 0;
  },

  printf(sh, args, io) {
    let target: string | null = null;
    if (args[0] === '-v') {
      target = args[1];
      args = args.slice(2);
    }
    if (args[0] === '--') args = args.slice(1);
    if (!args.length) throw new Fatal('usage: printf [-v var] format [arguments]', 2, false);
    let status = 0;
    const text = formatPrintf(args[0], args.slice(1), (message) => {
      status = 1;
      sh.complain(io, `printf: ${message}`);
    });
    if (target) sh.assign(target, text);
    else io.stdout.write(text);
    return status;
  },

  async test(sh, args) {
    return (await testCommand(args, sh)) ? 0 : 1;
  },
  async '['(sh, args) {
    if (args.at(-1) !== ']') throw new Fatal("missing `]'", 2);
    return (await testCommand(args.slice(0, -1), sh)) ? 0 : 1;
  },

  export: (sh, args, io) => declare(sh, args, io, { exported: true }),
  readonly: (sh, args, io) => declare(sh, args, io, { readonly: true }),
  declare(sh, args, io) {
    for (const arg of args) {
      const name = /^([A-Za-z_]\w*)/.exec(arg)?.[1];
      if (name && !args.some((a) => /^-\w*g/.test(a))) sh.local(name);
    }
    return declare(sh, args, io);
  },
  typeset: (sh, args, io, job) => BUILTINS.declare(sh, args, io, job),
  local(sh, args, io) {
    for (const arg of args) {
      const name = /^([A-Za-z_]\w*)/.exec(arg)?.[1];
      if (name && !sh.local(name)) throw new Fatal('can only be used in a function');
    }
    return declare(sh, args, io);
  },

  unset(sh, args) {
    const functions = args[0] === '-f';
    for (const name of args.filter((a) => !/^-[fvn]$/.test(a))) {
      const element = /^(\w+)\[(.+)\]$/.exec(name);
      if (element) sh.unset(element[1], element[2]);
      else if (functions || (!sh.variable(name) && sh.functions.has(name))) sh.functions.delete(name);
      else sh.unset(name);
    }
    return 0;
  },

  set(sh, args, io) {
    if (!args.length) {
      for (const name of sh.names()) {
        const value = sh.get(name);
        if (value !== undefined) io.stdout.write(`${name}=${quoteIfNeeded(value)}\n`);
      }
      return 0;
    }
    const letters: Record<string, keyof Shell['options']> = {
      e: 'errexit',
      u: 'nounset',
      x: 'xtrace',
      f: 'noglob',
      C: 'noclobber'
    };
    for (let i = 0; i < args.length; i++) {
      const arg = args[i];
      if (arg === '--') {
        sh.positional = args.slice(i + 1);
        return 0;
      }
      if (!/^[-+]\w/.test(arg)) {
        sh.positional = args.slice(i);
        return 0;
      }
      const on = arg[0] === '-';
      for (const letter of arg.slice(1)) {
        if (letter === 'o') {
          const name = args[++i];
          if (!name)
            for (const [key, value] of Object.entries(sh.options))
              io.stdout.write(`${key.padEnd(16)}${value ? 'on' : 'off'}\n`);
          else if (name in sh.options) sh.options[name as keyof Shell['options']] = on;
          else if (
            !/^(posix|vi|emacs|history|histexpand|monitor|notify|errtrace|functrace|physical|allexport|braceexpand)$/.test(
              name
            )
          )
            throw new Fatal(`${name}: invalid option name`, 2);
        } else if (letters[letter]) sh.options[letters[letter]] = on;
        else if (!/[abhkmnptvBEHPT]/.test(letter)) throw new Fatal(`-${letter}: invalid option`, 2);
      }
    }
    return 0;
  },

  shopt(sh, args, io) {
    const names = args.filter((a) => !a.startsWith('-'));
    if (args.includes('-s') || args.includes('-u')) {
      for (const name of names) {
        if (
          !(name in sh.shopt) &&
          !/^(lastpipe|cmdhist|autocd|cdspell|dirspell|lithist|inherit_errexit|failglob)$/.test(name)
        )
          throw new Fatal(`${name}: invalid shell option name`);
        sh.shopt[name] = args.includes('-s');
      }
      return 0;
    }
    let all = true;
    for (const name of names.length ? names : Object.keys(sh.shopt).sort()) {
      if (!args.includes('-q')) io.stdout.write(`${name.padEnd(16)}\t${sh.shopt[name] ? 'on' : 'off'}\n`);
      all &&= !!sh.shopt[name];
    }
    return names.length && !all ? 1 : 0;
  },

  async source(sh, args, io, job) {
    if (!args.length) throw new Fatal('filename argument required', 2);
    const [name, ...rest] = args;
    let path = normalizePath(name, sh.cwd);
    if (!name.includes('/') && !(await sh.fs.exists(path))) path = (await sh.which(name)) ?? path;
    const text = await sh.fs.readText(path).catch((error) => {
      throw new Fatal(`${name}: ${reason(error)}`, 1, false);
    });
    const { positional, source, line } = sh;
    if (rest.length) sh.positional = rest;
    if (!sh.interactive || source !== null) sh.source = name;
    try {
      return await sh.runText(text, io, job);
    } catch (error) {
      if (error instanceof ReturnFrom) return error.status;
      throw error;
    } finally {
      sh.positional = positional;
      sh.source = source;
      sh.line = line;
    }
  },
  '.': (sh, args, io, job) => BUILTINS.source(sh, args, io, job),

  eval: (sh, args, io, job) => sh.runText(args.join(' '), io, job),

  async exec(sh, args, io, job) {
    throw new ExitShell(await sh.execute(args[0] === '-a' ? args.slice(2) : args, io, job));
  },

  exit(sh, args, io) {
    if (sh.interactive) io.stderr.write(sh.login ? 'logout\n' : 'exit\n');
    if (args[0] !== undefined && !/^-?\d+$/.test(args[0])) {
      sh.complain(io, `exit: ${args[0]}: numeric argument required`);
      throw new ExitShell(2);
    }
    throw new ExitShell(args[0] === undefined ? sh.status : Number(args[0]) & 255);
  },
  logout: (sh, args, io, job) => BUILTINS.exit(sh, args, io, job),
  return(sh, args) {
    throw new ReturnFrom(integer('return', args[0], sh.status) & 255);
  },
  break(_, args) {
    throw new LoopControl('break', integer('break', args[0], 1));
  },
  continue(_, args) {
    throw new LoopControl('continue', integer('continue', args[0], 1));
  },
  shift(sh, args) {
    const count = integer('shift', args[0], 1);
    if (count > sh.positional.length) return 1;
    sh.positional = sh.positional.slice(count);
    return 0;
  },

  async read(sh, args, io, job) {
    let raw = false;
    let prompt = '';
    let secret = false;
    let into: string | null = null;
    let count = 0;
    let timeout = 0;
    let input: Reader = io.stdin;
    const names: string[] = [];
    for (let i = 0; i < args.length; i++) {
      const arg = args[i];
      if (!/^-\w/.test(arg)) {
        names.push(arg);
        continue;
      }
      for (let k = 1; k < arg.length; k++) {
        const value = (): string => {
          const text = arg.slice(k + 1) || args[++i] || '';
          k = arg.length;
          return text;
        };
        const letter = arg[k];
        if (letter === 'r') raw = true;
        else if (letter === 's') secret = true;
        else if (letter === 'p') prompt = value();
        else if (letter === 'a') into = value();
        else if (letter === 'n' || letter === 'N') count = Number(value());
        else if (letter === 't') timeout = Number(value());
        else if (letter === 'd') value();
        else if (letter === 'u') input = (io.extra?.get(Number(value())) as Reader | undefined) ?? input;
        else if (letter !== 'e') throw new Fatal(`-${letter}: invalid option`, 2);
      }
    }
    const once = async (): Promise<string | null> => {
      if (!input.isTty) return input.readLine();
      if (count && sh.tty) {
        sh.tty.write(prompt);
        const keys = sh.tty.raw(job);
        let text = '';
        while (text.length < count) {
          const more = await keys.read();
          if (more === null || more === '\r') break;
          text += more;
        }
        keys.close();
        if (!secret) sh.tty.write(text);
        return text;
      }
      return sh.ask(prompt, { secret }, job, input);
    };
    const line = await (timeout
      ? Promise.race([once(), job.sleep(timeout * 1000).then(() => null)])
      : once());
    let text = line ?? '';
    if (!raw) {
      while (text.endsWith('\\') && line !== null)
        text = text.slice(0, -1) + ((await input.readLine()) ?? '');
      text = text.replace(/\\(.)/g, '$1');
    }
    if (count) text = text.slice(0, count);
    const ifs = sh.param('IFS') ?? ' \t\n';
    const blank = [...ifs].filter((c) => /\s/.test(c)).join('');
    const strip = (value: string): string => {
      let [from, to] = [0, value.length];
      while (from < to && blank.includes(value[from])) from++;
      while (to > from && blank.includes(value[to - 1])) to--;
      return value.slice(from, to);
    };
    const split = (value: string, limit: number): string[] => {
      const out: string[] = [];
      let rest = strip(value);
      while (rest && out.length < limit - 1) {
        let end = 0;
        while (end < rest.length && !ifs.includes(rest[end])) end++;
        out.push(rest.slice(0, end));
        let skip = end;
        while (skip < rest.length && blank.includes(rest[skip])) skip++;
        if (skip < rest.length && ifs.includes(rest[skip]) && !blank.includes(rest[skip])) skip++;
        else if (skip === end) skip++;
        rest = rest.slice(skip);
        while (rest && blank.includes(rest[0])) rest = rest.slice(1);
      }
      if (rest) out.push(rest);
      return out;
    };
    if (into) sh.assignValue(into, split(text, Infinity));
    else if (!names.length) sh.assign('REPLY', text);
    else {
      const values = split(text, names.length);
      for (const [i, name] of names.entries()) sh.assign(name, values[i] ?? '');
    }
    return line === null ? 1 : 0;
  },

  async mapfile(sh, args, io) {
    const trim = args.includes('-t');
    const name = args.filter((a) => !a.startsWith('-')).at(-1) ?? 'MAPFILE';
    const list: string[] = [];
    for await (const line of io.stdin.lines()) list.push(trim ? line : `${line}\n`);
    sh.assignValue(name, list);
    return 0;
  },
  readarray: (sh, args, io, job) => BUILTINS.mapfile(sh, args, io, job),

  let(sh, args) {
    let value = 0;
    for (const arg of args)
      value = evaluate(arg, { get: (n) => sh.param(n) ?? '', set: (n, v) => sh.assign(n, v) });
    return value ? 0 : 1;
  },

  alias(sh, args, io) {
    const show = (name: string): void =>
      io.stdout.write(`alias ${name}='${(sh.aliases.get(name) ?? '').replace(/'/g, "'\\''")}'\n`);
    if (!args.length) for (const name of [...sh.aliases.keys()].sort()) show(name);
    let status = 0;
    for (const arg of args) {
      const match = /^([^=]+)=([\s\S]*)$/.exec(arg);
      if (match) sh.aliases.set(match[1], match[2]);
      else if (sh.aliases.has(arg)) show(arg);
      else {
        sh.complain(io, `alias: ${arg}: not found`);
        status = 1;
      }
    }
    return status;
  },
  unalias(sh, args) {
    if (args[0] === '-a') sh.aliases.clear();
    for (const name of args) sh.aliases.delete(name);
    return 0;
  },

  history(sh, args, io) {
    if (args[0] === '-c') {
      sh.history.length = 0;
      return 0;
    }
    if (args[0] === '-d') {
      sh.history.splice(Number(args[1]) - 1, 1);
      return 0;
    }
    if (/^-[aw]$/.test(args[0] ?? '')) return 0;
    const count = integer('history', args[0], sh.history.length);
    for (let i = Math.max(0, sh.history.length - count); i < sh.history.length; i++)
      io.stdout.write(`${String(i + 1).padStart(5)}  ${sh.history[i]}\n`);
    return 0;
  },

  jobs(sh, args, io) {
    for (const job of sh.jobs) {
      if (job.disowned) continue;
      if (args.includes('-p')) io.stdout.write(`${job.pgid}\n`);
      else {
        const text = describeJob(sh, job);
        io.stdout.write(
          `${args.includes('-l') ? text.replace(/^(\[\d+\].)\s+/, `$1 ${job.pgid} `) : text}\n`
        );
      }
    }
    sh.jobs = sh.jobs.filter((j) => j.state !== 'done');
    return 0;
  },
  async fg(sh, args, io) {
    const job = findJob(sh, args[0]);
    if (!job) throw new Fatal(`${args[0] ?? 'current'}: no such job`);
    io.stdout.write(`${job.command}\n`);
    return foreground(sh, job);
  },
  bg(sh, args, io) {
    const job = findJob(sh, args[0]);
    if (!job) throw new Fatal(`${args[0] ?? 'current'}: no such job`);
    if (job.state === 'running') throw new Fatal(`job ${job.number} already in background`, 0);
    io.stdout.write(`[${job.number}]+ ${job.command} &\n`);
    job.resume();
    return 0;
  },
  async wait(sh, args, _, job) {
    const targets = args.filter((a) => !a.startsWith('-')).map((spec) => findJob(sh, spec));
    const waiting = targets.length ? targets : sh.jobs.filter((j) => j.state !== 'done');
    let status = 0;
    if (args.includes('-n'))
      status = await job.race(Promise.race(waiting.flatMap((j) => (j ? [j.finished] : []))));
    else for (const target of waiting) status = target ? await job.race(target.finished) : 127;
    sh.jobs = sh.jobs.filter((j) => j.state !== 'done');
    return targets.length ? status : 0;
  },
  disown(sh, args) {
    const chosen = args.includes('-a')
      ? sh.jobs
      : [
          findJob(
            sh,
            args.find((a) => !a.startsWith('-'))
          )
        ];
    for (const job of chosen) {
      if (!job) throw new Fatal('current: no such job');
      job.ignoresHangup = true;
      if (!args.includes('-h')) job.disowned = true;
    }
    if (!args.includes('-h')) sh.jobs = sh.jobs.filter((j) => !j.disowned);
    return 0;
  },
  async kill(sh, args, io, self) {
    let signal = SIGNALS.TERM;
    const list = [...args];
    if (list[0] === '-l' || list[0] === '-L') {
      io.stdout.write(
        `${Object.entries(SIGNALS)
          .map(([n, k]) => `${String(k).padStart(2)}) SIG${n}`)
          .join('\t')}\n`
      );
      return 0;
    }
    if (list[0] === '-s' || list[0] === '-n') {
      signal = signalNumber(list[1] ?? '') ?? -1;
      list.splice(0, 2);
    } else if (/^-\w+$/.test(list[0] ?? '')) signal = signalNumber(list.shift()?.slice(1) ?? '') ?? -1;
    if (signal < 0) throw new Fatal(`${args[0].slice(1)}: invalid signal specification`);
    if (!list.length)
      throw new Fatal(
        'usage: kill [-s sigspec | -n signum | -sigspec] pid | jobspec ... or kill -l [sigspec]',
        2,
        false
      );
    let status = 0;
    for (const target of list) {
      const job = target.startsWith('%') ? findJob(sh, target) : undefined;
      if (job) job.kill(signal);
      else if (target.startsWith('%')) {
        sh.complain(io, `kill: ${target}: no such job`);
        status = 1;
      } else {
        if (Number(target) === sh.pid) {
          const action = sh.traps.get(Object.entries(SIGNALS).find(([, n]) => n === signal)?.[0] ?? '');
          if (action !== undefined) await sh.runText(action, io, self);
          else if (!sh.interactive || signal === SIGNALS.KILL || signal === SIGNALS.HUP) self.kill(signal);
          self.check();
          continue;
        }
        const problem = /^-?\d+$/.test(target)
          ? sh.host.signal(Math.abs(Number(target)), signal)
          : 'arguments must be process or job IDs';
        if (problem) {
          sh.complain(
            io,
            /^-?\d+$/.test(target) ? `kill: (${target}) - ${problem}` : `kill: ${target}: ${problem}`
          );
          status = 1;
        }
      }
    }
    return status;
  },

  trap(sh, args, io, job) {
    if (!args.length || args[0] === '-p') {
      for (const [name, action] of sh.traps)
        io.stdout.write(`trap -- '${action}' ${name === 'EXIT' ? name : `SIG${name}`}\n`);
      return 0;
    }
    const [action, ...signals] = args;
    for (const signal of signals.length ? signals : [action]) {
      const name = signal === '0' ? 'EXIT' : signal.toUpperCase().replace(/^SIG/, '');
      if (action === '-' || !signals.length) sh.traps.delete(name);
      else {
        sh.traps.set(name, action);
        const number = signalNumber(name);
        if (number)
          job.trap(number, () => {
            const run = sh.traps.get(name);
            if (run === undefined) return job.controller.abort(new Fatal(''));
            if (run)
              void sh.runText(run, io, job).catch((error: unknown) => {
                if (error instanceof ExitShell) {
                  job.killedBy = number;
                  job.controller.abort(new ExitShell(error.status));
                }
              });
          });
      }
    }
    return 0;
  },

  async type(sh, args, io) {
    let status = 0;
    const short = args.includes('-t');
    const pathOnly = args.includes('-p') || args.includes('-P');
    for (const name of args.filter((a) => !/^-[tpaPf]+$/.test(a))) {
      if (!pathOnly && sh.aliases.has(name))
        io.stdout.write(short ? 'alias\n' : `${name} is aliased to \`${sh.aliases.get(name)}'\n`);
      else if (!pathOnly && KEYWORDS.has(name))
        io.stdout.write(short ? 'keyword\n' : `${name} is a shell keyword\n`);
      else if (!pathOnly && sh.functions.has(name))
        io.stdout.write(short ? 'function\n' : `${name} is a function\n`);
      else if (!pathOnly && name in BUILTINS)
        io.stdout.write(short ? 'builtin\n' : `${name} is a shell builtin\n`);
      else {
        const path = await sh.which(name);
        if (path) io.stdout.write(short ? 'file\n' : pathOnly ? `${path}\n` : `${name} is ${path}\n`);
        else {
          if (!short && !pathOnly) sh.complain(io, `type: ${name}: not found`);
          status = 1;
        }
      }
    }
    return status;
  },
  async command(sh, args, io, job) {
    if (args[0] === '-v' || args[0] === '-V') {
      let status = 0;
      for (const name of args.slice(1)) {
        const path = sh.aliases.has(name)
          ? `alias ${name}='${sh.aliases.get(name)}'`
          : sh.functions.has(name) || name in BUILTINS || KEYWORDS.has(name)
            ? name
            : await sh.which(name);
        if (path)
          io.stdout.write(
            args[0] === '-V' ? `${name} is ${path === name ? 'a shell builtin' : path}\n` : `${path}\n`
          );
        else {
          status = 1;
          if (args[0] === '-V') sh.complain(io, `command: ${name}: not found`);
        }
      }
      return status;
    }
    const list = args[0] === '-p' ? args.slice(1) : args;
    if (!list.length) return 0;
    const builtin = BUILTINS[list[0]];
    return builtin ? builtin(sh, list.slice(1), io, job) : sh.execute(list, io, job);
  },
  builtin(sh, args, io, job) {
    const run = BUILTINS[args[0]];
    if (!run) throw new Fatal(`${args[0]}: not a shell builtin`);
    return run(sh, args.slice(1), io, job);
  },
  hash: () => 0,

  getopts(sh, args) {
    const [spec, name, ...given] = args;
    const list = given.length ? given : sh.positional;
    const [index, offset] = (sh.get('OPTIND') ?? '1').split('.').map(Number);
    const current = list[index - 1];
    const at = offset || 1;
    if (!current || !/^-./.test(current) || current === '--') {
      if (current === '--') sh.assign('OPTIND', String(index + 1));
      sh.assign(name, '?');
      return 1;
    }
    const letter = current[at];
    const known = spec.replace(/^:/, '').indexOf(letter);
    const takes = known >= 0 && spec.replace(/^:/, '')[known + 1] === ':';
    let next = at + 1 < current.length ? `${index}.${at + 1}` : String(index + 1);
    sh.unset('OPTARG');
    if (known < 0) {
      sh.assign(name, '?');
      if (spec.startsWith(':')) sh.assign('OPTARG', letter);
    } else {
      sh.assign(name, letter);
      if (takes) {
        const inline = current.slice(at + 1);
        const value = inline || list[index];
        if (value === undefined) {
          sh.assign(name, spec.startsWith(':') ? ':' : '?');
          sh.assign('OPTARG', letter);
          next = String(index + 1);
        } else {
          sh.assign('OPTARG', value);
          next = String(inline ? index + 1 : index + 2);
        }
      }
    }
    sh.assign('OPTIND', next);
    return 0;
  },

  async pushd(sh, args, io, job) {
    const from = sh.cwd;
    const target = args[0] ?? sh.directories.pop();
    if (!target) throw new Fatal('no other directory');
    await changeDir(sh, target);
    sh.directories.push(from);
    return BUILTINS.dirs(sh, [], io, job);
  },
  async popd(sh, _, io, job) {
    const target = sh.directories.pop();
    if (!target) throw new Fatal('directory stack empty');
    await changeDir(sh, target);
    return BUILTINS.dirs(sh, [], io, job);
  },
  dirs(sh, _, io) {
    io.stdout.write(`${[sh.cwd, ...sh.directories.toReversed()].map((d) => tildeName(sh, d)).join(' ')}\n`);
    return 0;
  },

  umask(_, args, io) {
    if (!args.length) io.stdout.write('0022\n');
    return 0;
  },
  ulimit(_, args, io) {
    if (args.includes('-a'))
      io.stdout.write(
        'core file size              (blocks, -c) unlimited\nfile size                   (blocks, -f) unlimited\nopen files                          (-n) 1048576\nstack size                  (kbytes, -s) 8192\nmax user processes                  (-u) unlimited\nvirtual memory              (kbytes, -v) unlimited\n'
      );
    else if (args.length <= 1)
      io.stdout.write(`${args[0] === '-n' ? 1048576 : args[0] === '-s' ? 8192 : 'unlimited'}\n`);
    return 0;
  },
  help(_, __, io) {
    io.stdout.write(
      `GNU bash, version 5.2.21(1)-release (x86_64-pc-linux-gnu)\nThese shell commands are defined internally.  Type \`help' to see this list.\n\n${Object.keys(BUILTINS).sort().join('  ')}\n`
    );
    return 0;
  },
  times(_, __, io) {
    io.stdout.write('0m0.012s 0m0.004s\n0m0.043s 0m0.018s\n');
    return 0;
  }
} satisfies Record<string, Builtin>);

export const BUILTINS: Record<string, Builtin> = REAL;

const KEYWORDS = new Set(
  'if then else elif fi for while until do done case esac in function time select [[ ]] { } !'.split(' ')
);
