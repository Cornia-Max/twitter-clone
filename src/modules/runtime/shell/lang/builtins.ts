import { normalizePath } from '@/kernel/vfs';
import { Fatal } from '../host/proc';
import { FsError, reason } from '../host/errors';
import { evaluateBig } from './arith';
import { COMPLETION } from './completion';
import { ExitShell, LoopControl, ReturnFrom } from './control';
import { DECLARE, listAll } from './declare';
import { singleQuote, unescape } from './escapes';
import { JOBS } from './jobs';
import { printf } from './printf';
import { READING } from './reading';
import { OPTIONS } from './shell';
import { testCommand } from './test-expr';
import type { Assign } from './ast';
import type { Job } from '../host/job';
import type { Io, OptionName, Shell } from './shell';

export { describeJob, findJob, foreground } from './jobs';

export type Builtin = (
  sh: Shell,
  args: string[],
  io: Io,
  job: Job,
  /** name=(...) among the arguments, by position. */
  given?: Map<number, Assign>
) => number | Promise<number>;

const whole = (text: string | undefined, fallback: number): number => {
  if (text === undefined) return fallback;
  if (!/^\s*[-+]?\d+\s*$/.test(text)) throw new Fatal(`${text}: numeric argument required`, 2);
  return Number(text);
};

async function changeDir(sh: Shell, target: string, physical = false): Promise<void> {
  const path = normalizePath(target, sh.cwd);
  const stat = await sh.fs.stat(path);
  if (!stat) throw new FsError('ENOENT', target);
  if (stat.type !== 'dir') throw new FsError('ENOTDIR', target);
  if (!(await sh.fs.may(path, 'x'))) throw new FsError('EACCES', target);
  if (sh.variable('PWD')?.readonly) throw new Fatal('PWD: readonly variable');
  sh.assignValue('OLDPWD', sh.cwd);
  sh.mark('OLDPWD', { exported: true });
  sh.cwd = physical ? sh.fs.real(path) : path;
  sh.assignValue('PWD', sh.cwd);
}

const tildeName = (sh: Shell, path: string): string => {
  const home = sh.get('HOME') ?? '/';
  return path === home || path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
};

const KEYWORDS = new Set(
  'if then else elif fi for while until do done case esac coproc in function time select [[ ]] { } !'.split(
    ' '
  )
);

type Kind = 'alias' | 'keyword' | 'function' | 'builtin' | 'file';
/** What a name means as a command, in the order the shell looks. */
async function meanings(
  sh: Shell,
  name: string,
  all: boolean,
  pathOnly: boolean
): Promise<{ kind: Kind; text: string }[]> {
  const out: { kind: Kind; text: string }[] = [];
  if (!pathOnly) {
    if (sh.shopt.expand_aliases && sh.aliases.has(name))
      out.push({ kind: 'alias', text: sh.aliases.get(name) as string });
    if (KEYWORDS.has(name)) out.push({ kind: 'keyword', text: name });
    if (sh.functions.has(name)) out.push({ kind: 'function', text: name });
    if (name in BUILTINS && !sh.disabled.has(name)) out.push({ kind: 'builtin', text: name });
  }
  if (all && !name.includes('/')) {
    for (const dir of (sh.get('PATH') ?? '').split(':')) {
      const path = await sh.which(name, dir);
      if (path) out.push({ kind: 'file', text: path });
    }
  } else if (all || !out.length) {
    const path = await sh.which(name);
    if (path && (!name.includes('/') || ((await sh.fs.stat(normalizePath(path, sh.cwd)))?.mode ?? 0) & 0o111))
      out.push({ kind: 'file', text: path });
  }
  return all ? out : out.slice(0, 1);
}
const describe = (sh: Shell, name: string, { kind, text }: { kind: Kind; text: string }): string =>
  kind === 'alias'
    ? `${name} is aliased to \`${text}'\n`
    : kind === 'keyword'
      ? `${name} is a shell keyword\n`
      : kind === 'function'
        ? `${name} is a function\n${sh.functionSource(name)}\n`
        : kind === 'builtin'
          ? `${name} is a ${SPECIAL.has(name) && sh.options.posix ? 'special ' : ''}shell builtin\n`
          : sh.hashed.has(name)
            ? `${name} is hashed (${text})\n`
            : `${name} is ${text}\n`;
const SPECIAL = new Set(
  'break : . source continue eval exec exit export readonly return set shift trap unset'.split(' ')
);

/** Unlimited, unless somebody lowered it: [letter, title, value]. */
const LIMITS: [letter: string, title: string, value: string][] = [
  ['R', 'real-time non-blocking time  (microseconds, -R)', 'unlimited'],
  ['c', 'core file size              (blocks, -c)', '0'],
  ['d', 'data seg size               (kbytes, -d)', 'unlimited'],
  ['e', 'scheduling priority                 (-e)', '0'],
  ['f', 'file size                   (blocks, -f)', 'unlimited'],
  ['i', 'pending signals                     (-i)', '4127155'],
  ['l', 'max locked memory           (kbytes, -l)', 'unlimited'],
  ['m', 'max memory size             (kbytes, -m)', 'unlimited'],
  ['n', 'open files                          (-n)', '1048576'],
  ['p', 'pipe size                (512 bytes, -p)', '8'],
  ['q', 'POSIX message queues         (bytes, -q)', '819200'],
  ['r', 'real-time priority                  (-r)', '0'],
  ['s', 'stack size                  (kbytes, -s)', '8192'],
  ['t', 'cpu time                   (seconds, -t)', 'unlimited'],
  ['u', 'max user processes                  (-u)', 'unlimited'],
  ['v', 'virtual memory              (kbytes, -v)', 'unlimited'],
  ['x', 'file locks                          (-x)', 'unlimited']
];

const symbolic = (mask: number): string =>
  ['u', 'g', 'o']
    .map((who, i) => {
      const bits = ~(mask >> (6 - 3 * i)) & 7;
      return `${who}=${bits & 4 ? 'r' : ''}${bits & 2 ? 'w' : ''}${bits & 1 ? 'x' : ''}`;
    })
    .join(',');

const OTHERS: Record<string, Builtin> = {
  ':': () => 0,
  true: () => 0,
  false: () => 1,

  async cd(sh, args, io) {
    let physical = sh.options.physical;
    let i = 0;
    for (; /^-[LPe@]+$/.test(args[i] ?? ''); i++) physical = args[i].includes('P');
    if (/^-[^-]/.test(args[i] ?? ''))
      throw new Fatal(`${args[i].slice(0, 2)}: invalid option\ncd: usage: cd [-L|[-P [-e]] [-@]] [dir]`, 2);
    if (args[i] === '--') i++;
    if (args.length - i > 1) throw new Fatal('too many arguments');
    let target = args[i];
    let show = false;
    if (target === undefined) {
      target = sh.get('HOME') ?? '';
      if (sh.get('HOME') === undefined) throw new Fatal('HOME not set');
    } else if (target === '-') {
      if (sh.get('OLDPWD') === undefined) throw new Fatal('OLDPWD not set');
      target = sh.get('OLDPWD') as string;
      show = true;
    }
    if (!target) return 0;
    if (!/^(\/|\.\.?(\/|$))/.test(target))
      for (const dir of (sh.get('CDPATH') ?? '').split(':')) {
        if (!dir || !(await sh.fs.isDir(normalizePath(`${dir}/${target}`, sh.cwd)))) continue;
        target = `${dir}/${target}`;
        show = true;
        break;
      }
    await changeDir(sh, target, physical);
    if (show) io.stdout.write(`${sh.cwd}\n`);
    return 0;
  },

  pwd(sh, args, io) {
    io.stdout.write(
      `${args.includes('-P') || (sh.options.physical && !args.includes('-L')) ? sh.fs.real(sh.cwd) : sh.cwd}\n`
    );
    return 0;
  },

  echo(sh, args, io) {
    let newline = true;
    let escapes = sh.shopt.xpg_echo;
    let i = 0;
    if (!(sh.options.posix && sh.shopt.xpg_echo))
      for (; i < args.length && /^-[neE]+$/.test(args[i]); i++)
        for (const letter of args[i].slice(1))
          if (letter === 'n') newline = false;
          else escapes = letter === 'e';
    let text = i === args.length - 1 ? args[i] : args.slice(i).join(' ');
    if (escapes && text.includes('\\')) {
      const { text: out, stop } = unescape(text, 'echo');
      text = out;
      if (stop) newline = false;
    }
    if (text || newline) io.stdout.write(newline ? `${text}\n` : text);
    return 0;
  },

  async printf(sh, args, io) {
    let target: string | null = null;
    if (/^-v/.test(args[0] ?? '')) {
      target = args[0].slice(2) || args[1];
      args = args.slice(args[0].length > 2 ? 1 : 2);
      if (!/^[A-Za-z_]\w*(\[[\s\S]+\])?$/.test(target ?? ''))
        throw new Fatal(`\`${target}': not a valid identifier`, 2);
    }
    if (args[0] === '--') args = args.slice(1);
    else if (/^-./.test(args[0] ?? ''))
      throw new Fatal(
        `${args[0].slice(0, 2)}: invalid option\nprintf: usage: printf [-v var] format [arguments]`,
        2
      );
    if (!args.length) throw new Fatal('printf: usage: printf [-v var] format [arguments]', 2, false);
    const { text, failed } = printf(args[0], args.slice(1), (message) =>
      sh.complain(io, `printf: ${message}`)
    );
    if (target) await sh.assignTo(target, text, 'printf');
    else if (text) io.stdout.write(text);
    return failed ? 1 : 0;
  },

  async test(sh, args, io) {
    return (await testCommand(args, sh, io)) ? 0 : 1;
  },
  async '['(sh, args, io) {
    if (args.at(-1) !== ']') throw new Fatal("missing `]'", 2);
    return (await testCommand(args.slice(0, -1), sh, io)) ? 0 : 1;
  },

  set(sh, args, io) {
    if (!args.length) {
      listAll(sh, io, !sh.options.posix);
      return 0;
    }
    const letters = new Map(
      Object.entries(OPTIONS)
        .filter(([, l]) => l)
        .map(([name, l]) => [l as string, name as OptionName])
    );
    let i = 0;
    const put = (name: OptionName, on: boolean): void => {
      sh.options[name] = on;
    };
    for (; i < args.length; i++) {
      const arg = args[i];
      if (arg === '--') {
        sh.positional = args.slice(i + 1);
        sh.resetPositional = true;
        return 0;
      }
      if (arg === '-') {
        put('xtrace', false);
        put('verbose', false);
        if (i + 1 < args.length) sh.positional = args.slice(i + 1);
        return 0;
      }
      if (!/^[-+]./.test(arg)) break;
      const on = arg[0] === '-';
      for (const letter of arg.slice(1))
        if (letter === 'o') {
          const name = args[i + 1];
          if (name === undefined || /^[-+]/.test(name)) {
            for (const [key, value] of Object.entries(sh.options))
              io.stdout.write(
                on ? `${key.padEnd(15)}\t${value ? 'on' : 'off'}\n` : `set ${value ? '-' : '+'}o ${key}\n`
              );
            continue;
          }
          i++;
          if (!(name in OPTIONS)) throw new Fatal(`${name}: invalid option name`, 2);
          put(name as OptionName, on);
        } else {
          const name = letters.get(letter);
          if (!name)
            throw new Fatal(
              `${arg[0]}${letter}: invalid option\nset: usage: set [-abefhkmnptuvxBCEHPT] [-o option-name] [--] [-] [arg ...]`,
              2
            );
          put(name, on);
        }
    }
    if (i < args.length) {
      sh.positional = args.slice(i);
      sh.resetPositional = true;
    }
    return 0;
  },

  shopt(sh, args, io) {
    let flags = '';
    let i = 0;
    for (; /^-[supqo]+$/.test(args[i] ?? ''); i++) flags += args[i].slice(1);
    const names = args.slice(i);
    const table = (flags.includes('o') ? sh.options : sh.shopt) as Record<string, boolean>;
    const change = flags.includes('s') || flags.includes('u');
    let status = 0;
    for (const name of names)
      if (!(name in table)) {
        sh.complain(io, `shopt: ${name}: invalid ${flags.includes('o') ? 'option' : 'shell option'} name`);
        status = 1;
      }
    const known = names.filter((n) => n in table);
    if (change && names.length) {
      for (const name of known) table[name] = flags.includes('s');
      return status;
    }
    const list = names.length
      ? known
      : Object.keys(table).filter((n) => !change || table[n] === flags.includes('s'));
    for (const name of list) {
      if (!flags.includes('q'))
        io.stdout.write(
          flags.includes('p')
            ? flags.includes('o')
              ? `set ${table[name] ? '-' : '+'}o ${name}\n`
              : `shopt -${table[name] ? 's' : 'u'} ${name}\n`
            : `${name.padEnd(15)}\t${table[name] ? 'on' : 'off'}\n`
        );
      if (names.length && !table[name]) status = 1;
    }
    return status;
  },

  async source(sh, args, io, job) {
    if (args[0] === '--') args = args.slice(1);
    if (!args.length)
      throw new Fatal('filename argument required\nsource: usage: source filename [arguments]', 2);
    const [name, ...rest] = args;
    let path = normalizePath(name, sh.cwd);
    if (!name.includes('/') && sh.shopt.sourcepath) {
      for (const dir of (sh.get('PATH') ?? '').split(':')) {
        const candidate = normalizePath(`${dir || '.'}/${name}`, sh.cwd);
        if ((await sh.fs.stat(candidate))?.type === 'file') {
          path = candidate;
          break;
        }
      }
    }
    let text: string;
    try {
      if (await sh.fs.isDir(path)) throw new FsError('EISDIR');
      text = await sh.textOf(name, path, io);
    } catch (error) {
      if (!(error instanceof FsError)) throw error;
      const message = reason(error);
      sh.complain(
        io,
        error.code === 'EISDIR'
          ? `source: ${name}: is a directory`.replace(/^source/, sh.sourceName)
          : `${name}: ${message}`
      );
      if (sh.options.posix && !sh.interactive) throw new ExitShell(1);
      return 1;
    }
    return sh.sourceFile(text, name, rest.length ? rest : null, io, job);
  },
  '.': (sh, args, io, job) => BUILTINS.source(sh, args, io, job),

  async eval(sh, args, io, job) {
    if (args[0] === '--') args = args.slice(1);
    if (!args.length) return 0;
    sh.nesting++;
    try {
      return await sh.runText(args.join(' '), io, job, { label: 'eval: ', line: sh.line });
    } finally {
      sh.nesting--;
    }
  },

  async exec(sh, args, io, job) {
    let i = 0;
    let env = sh.exported();
    let name: string | null = null;
    for (; /^-[cla]+$/.test(args[i] ?? ''); i++) {
      if (args[i].includes('c')) env = {};
      if (args[i].includes('a')) name = args[++i];
    }
    if (args[i] === '--') i++;
    void name;
    const list = args.slice(i);
    if (!(await sh.which(list[0])) && !sh.shopt.execfail && !sh.interactive) {
      sh.complain(
        io,
        list[0].includes('/') ? `${list[0]}: No such file or directory` : `exec: ${list[0]}: not found`
      );
      throw new ExitShell(127);
    }
    // The program takes the place of the shell: its number stays, its EXIT trap never runs.
    sh.traps.delete('EXIT');
    sh.replaced = true;
    throw new ExitShell(await sh.execute(list, io, job, { env }));
  },

  exit(sh, args, io) {
    if (sh.interactive) io.stderr.write(sh.login ? 'logout\n' : 'exit\n');
    if (args[0] !== undefined && !/^\s*[-+]?\d+\s*$/.test(args[0])) {
      sh.complain(io, `exit: ${args[0]}: numeric argument required`);
      throw new ExitShell(2);
    }
    if (args.length > 1) throw new Fatal('too many arguments');
    throw new ExitShell(args[0] === undefined ? sh.statusForExit : Number(BigInt(args[0]) & 255n));
  },
  logout(sh, args, io, job) {
    if (!sh.login) throw new Fatal("not login shell: use `exit'");
    return BUILTINS.exit(sh, args, io, job);
  },
  return(sh, args, io) {
    if (args[0] !== undefined && !/^\s*[-+]?\d+\s*$/.test(args[0])) {
      sh.complain(io, `return: ${args[0]}: numeric argument required`);
      if (!sh.canReturn) throw new Fatal(NO_RETURN, 2);
      throw new ReturnFrom(2);
    }
    if (!sh.canReturn) throw new Fatal(NO_RETURN, 2);
    throw new ReturnFrom(args[0] === undefined ? sh.statusForExit : Number(BigInt(args[0]) & 255n));
  },
  break: (sh, args, io) => leave(sh, args, io, 'break'),
  continue: (sh, args, io) => leave(sh, args, io, 'continue'),
  shift(sh, args) {
    if (args.length > 1) throw new Fatal('too many arguments');
    const count = whole(args[0], 1);
    if (count < 0) throw new Fatal(`${count}: shift count out of range`);
    if (count > sh.positional.length) {
      if (sh.shopt.shift_verbose) throw new Fatal(`${count}: shift count out of range`);
      return 1;
    }
    sh.positional = sh.positional.slice(count);
    return 0;
  },

  let(sh, args) {
    if (!args.length) throw new Fatal('expression expected');
    let value: number | bigint = 0;
    for (const arg of args) value = evaluateBig(arg, sh.arith);
    return value != 0 ? 0 : 1;
  },

  alias(sh, args, io) {
    const show = (name: string): void =>
      void io.stdout.write(`alias ${name}=${singleQuote(sh.aliases.get(name) ?? '')}\n`);
    if (args[0] === '-p') args = args.slice(1);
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
  unalias(sh, args, io) {
    if (args[0] === '-a') {
      sh.aliases.clear();
      return 0;
    }
    if (!args.length) throw new Fatal('unalias: usage: unalias [-a] name [name ...]', 2, false);
    let status = 0;
    for (const name of args)
      if (!sh.aliases.delete(name)) {
        sh.complain(io, `unalias: ${name}: not found`);
        status = 1;
      }
    return status;
  },

  async history(sh, args, io) {
    const file = args[1] ?? sh.get('HISTFILE');
    if (args[0] === '-c') {
      sh.history.length = 0;
      return 0;
    }
    if (args[0] === '-d') {
      const at = whole(args[1], 0);
      if (!at || Math.abs(at) > sh.history.length)
        throw new Fatal(`${args[1]}: history position out of range`);
      sh.history.splice(at < 0 ? sh.history.length + at : at - 1, 1);
      return 0;
    }
    if (args[0] === '-s') {
      sh.history.push(args.slice(1).join(' '));
      return 0;
    }
    if (args[0] === '-w' && file) {
      await sh.fs.write(normalizePath(file, sh.cwd), sh.history.map((h) => `${h}\n`).join(''));
      return 0;
    }
    if (args[0] === '-r' && file) {
      sh.history.push(...(await sh.fs.readText(normalizePath(file, sh.cwd))).split('\n').filter(Boolean));
      return 0;
    }
    if (/^-[an]$/.test(args[0] ?? '')) return 0;
    const count = whole(args[0], sh.history.length);
    let out = '';
    for (let i = Math.max(0, sh.history.length - count); i < sh.history.length; i++)
      out += `${String(i + 1).padStart(5)}  ${sh.history[i]}\n`;
    io.stdout.write(out);
    return 0;
  },
  async fc(sh, args, io, job) {
    if (args[0] === '-s') {
      const text = sh.history.findLast((h) => h !== 'fc -s' && h.startsWith(args[1] ?? '')) ?? '';
      io.stderr.write(`${text}\n`);
      return sh.runText(text, io, job);
    }
    const plain = args.some((a) => /^-\w*n/.test(a));
    const [from, to] = args.filter((a) => !/^-[a-z]+$/.test(a)).map(Number);
    const size = sh.history.length;
    const first = from === undefined ? size - 16 : from < 0 ? size + from : from - 1;
    const last = to === undefined ? size - 1 : to < 0 ? size + to : to - 1;
    for (let i = Math.max(0, first); i <= last && i < size; i++)
      io.stdout.write(`${plain ? '' : i + 1}\t ${sh.history[i]}\n`);
    return 0;
  },

  async type(sh, args, io) {
    let flags = '';
    let i = 0;
    for (; /^-[tpaPf]+$/.test(args[i] ?? ''); i++) flags += args[i].slice(1);
    let status = 0;
    for (const name of args.slice(i)) {
      const found = await meanings(sh, name, flags.includes('a'), flags.includes('P'));
      if (!found.length) {
        if (!/[tpP]/.test(flags)) sh.complain(io, `type: ${name}: not found`);
        status = 1;
      }
      for (const one of found)
        if (flags.includes('t')) io.stdout.write(`${one.kind}\n`);
        else if (/[pP]/.test(flags)) {
          if (one.kind === 'file') io.stdout.write(`${one.text}\n`);
        } else io.stdout.write(describe(sh, name, one));
    }
    return status;
  },
  async command(sh, args, io, job, given) {
    let i = 0;
    let flags = '';
    for (; /^-[pvV]+$/.test(args[i] ?? ''); i++) flags += args[i].slice(1);
    if (args[i] === '--') i++;
    const list = args.slice(i);
    if (/[vV]/.test(flags)) {
      let status = list.length ? 1 : 0;
      for (const name of list) {
        const [found] = await meanings(sh, name, false, false);
        if (!found) {
          if (flags.includes('V')) sh.complain(io, `command: ${name}: not found`);
          continue;
        }
        status = 0;
        io.stdout.write(
          flags.includes('V')
            ? describe(sh, name, found)
            : found.kind === 'alias'
              ? `alias ${name}=${singleQuote(found.text)}\n`
              : `${found.text}\n`
        );
      }
      return status;
    }
    if (!list.length) return 0;
    const builtin = sh.disabled.has(list[0]) ? undefined : BUILTINS[list[0]];
    if (builtin)
      return builtin(
        sh,
        list.slice(1),
        io,
        job,
        given && new Map([...given].map(([at, a]) => [at - i - 1, a]))
      );
    return sh.external(
      list,
      io,
      job,
      flags.includes('p') ? { PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin' } : {}
    );
  },
  builtin(sh, args, io, job, given) {
    if (args[0] === '--') args = args.slice(1);
    if (!args.length) return 0;
    const run = BUILTINS[args[0]];
    if (!run) throw new Fatal(`${args[0]}: not a shell builtin`);
    return run(sh, args.slice(1), io, job, given && new Map([...given].map(([at, a]) => [at - 1, a])));
  },
  enable(sh, args, io) {
    const off = args[0] === '-n';
    const names = args.filter((a) => !/^-[anps]+$/.test(a));
    if (!names.length) {
      for (const name of Object.keys(BUILTINS).sort())
        if (args.includes('-a') || sh.disabled.has(name) === off)
          io.stdout.write(`enable ${sh.disabled.has(name) ? '-n ' : ''}${name}\n`);
      return 0;
    }
    for (const name of names) {
      if (!(name in BUILTINS)) throw new Fatal(`${name}: not a shell builtin`);
      if (off) sh.disabled.add(name);
      else sh.disabled.delete(name);
    }
    return 0;
  },
  async hash(sh, args, io) {
    if (!args.length) {
      if (!sh.hashed.size) io.stdout.write('hash: hash table empty\n');
      else
        io.stdout.write(
          `hits\tcommand\n${[...sh.hashed].map(([, { path, hits }]) => `${String(hits).padStart(4)}\t${path}\n`).join('')}`
        );
      return 0;
    }
    if (args[0] === '-r') {
      sh.hashed.clear();
      return 0;
    }
    if (args[0] === '-p') {
      sh.hashed.set(args[2], { path: args[1], hits: 0 });
      return 0;
    }
    let status = 0;
    const flag = /^-/.test(args[0]) ? args[0] : '';
    for (const name of flag ? args.slice(1) : args) {
      if (flag === '-d') {
        sh.hashed.delete(name);
        continue;
      }
      if (name.includes('/') || (name in BUILTINS && !flag)) continue;
      const path = await sh.which(name);
      if (!path) {
        sh.complain(io, `hash: ${name}: not found`);
        status = 1;
      } else if (flag === '-t') io.stdout.write(`${path}\n`);
      else sh.hashed.set(name, { path, hits: 0 });
    }
    return status;
  },
  caller(sh, args, io) {
    const at = args[0] === undefined ? 0 : whole(args[0], 0);
    if (args[0] === undefined) {
      io.stdout.write(`${sh.frames[0]?.line ?? 0} ${sh.frames[1]?.source ?? 'NULL'}\n`);
      return 0;
    }
    const [frame, outer] = [sh.frames[at], sh.frames[at + 1]];
    if (!outer || !frame) return 1;
    io.stdout.write(`${frame.line} ${outer.name} ${outer.source}\n`);
    return 0;
  },

  async pushd(sh, args, io, job) {
    const quiet = args.includes('-n');
    const [target] = args.filter((a) => a !== '-n');
    const from = sh.cwd;
    if (target === undefined || /^[-+]\d+$/.test(target)) {
      const all = [sh.cwd, ...sh.directories.toReversed()];
      if (all.length < 2) throw new Fatal('no other directory');
      const by =
        target === undefined
          ? 1
          : target[0] === '+'
            ? Number(target.slice(1))
            : all.length - 1 - Number(target.slice(1));
      if (by >= all.length || by < 0) throw new Fatal(`${target}: directory stack index out of range`);
      const turned =
        target === undefined ? [all[1], all[0], ...all.slice(2)] : [...all.slice(by), ...all.slice(0, by)];
      await changeDir(sh, turned[0]);
      sh.directories = turned.slice(1).toReversed();
    } else if (quiet) sh.directories.push(normalizePath(target, sh.cwd));
    else {
      await changeDir(sh, target);
      sh.directories.push(from);
    }
    return BUILTINS.dirs(sh, [], io, job);
  },
  async popd(sh, args, io, job) {
    const spec = args.find((a) => /^[-+]\d+$/.test(a));
    const all = [sh.cwd, ...sh.directories.toReversed()];
    if (all.length < 2) throw new Fatal('directory stack empty');
    const at =
      spec === undefined
        ? 0
        : spec[0] === '+'
          ? Number(spec.slice(1))
          : all.length - 1 - Number(spec.slice(1));
    if (at >= all.length || at < 0) throw new Fatal(`${spec}: directory stack index out of range`);
    all.splice(at, 1);
    if (!at && !args.includes('-n')) await changeDir(sh, all[0]);
    sh.directories = all.slice(1).toReversed();
    return BUILTINS.dirs(sh, [], io, job);
  },
  dirs(sh, args, io) {
    if (args.includes('-c')) {
      sh.directories = [];
      return 0;
    }
    const long = args.some((a) => /^-\w*l/.test(a));
    const list = [sh.cwd, ...sh.directories.toReversed()].map((d) => (long ? d : tildeName(sh, d)));
    const spec = args.find((a) => /^[-+]\d+$/.test(a));
    if (spec) {
      const at = spec[0] === '+' ? Number(spec.slice(1)) : list.length - 1 - Number(spec.slice(1));
      if (list[at] === undefined) throw new Fatal(`${spec.slice(1)}: directory stack index out of range`);
      io.stdout.write(`${list[at]}\n`);
    } else if (args.some((a) => /^-\w*v/.test(a)))
      for (const [i, dir] of list.entries()) io.stdout.write(`${String(i).padStart(2)}  ${dir}\n`);
    else io.stdout.write(`${list.join(args.some((a) => /^-\w*p/.test(a)) ? '\n' : ' ')}\n`);
    return 0;
  },

  umask(sh, args, io) {
    const [value] = args.filter((a) => !/^-[Sp]+$/.test(a));
    if (value === undefined) {
      const text = args.some((a) => a.includes('S'))
        ? symbolic(sh.mask)
        : String(sh.mask.toString(8)).padStart(4, '0');
      io.stdout.write(
        args.some((a) => a.includes('p'))
          ? `umask ${args.some((a) => a.includes('S')) ? '-S ' : ''}${text}\n`
          : `${text}\n`
      );
      return 0;
    }
    if (/^\d+$/.test(value)) {
      if (!/^[0-7]{1,4}$/.test(value)) throw new Fatal(`${value}: octal number out of range`);
      sh.mask = parseInt(value, 8) & 0o777;
      return 0;
    }
    let mode = ~sh.mask & 0o777;
    for (const part of value.split(',')) {
      const found = /^([ugoa]*)([-+=])([rwx]*)$/.exec(part);
      if (!found) throw new Fatal(`\`${value[0]}': invalid symbolic mode operator`);
      const bits = [...found[3]].reduce((sum, c) => sum | { r: 4, w: 2, x: 1 }[c as 'r'], 0);
      for (const who of found[1] && !found[1].includes('a') ? found[1] : 'ugo') {
        const shift = { u: 6, g: 3, o: 0 }[who as 'u'];
        if (found[2] === '=') mode &= ~(7 << shift);
        if (found[2] === '-') mode &= ~(bits << shift);
        else mode |= bits << shift;
      }
    }
    sh.mask = ~mode & 0o777;
    return 0;
  },
  ulimit(sh, args, io) {
    let hard = false;
    let all = false;
    const wanted: string[] = [];
    let value: string | undefined;
    for (const arg of args)
      if (/^-[a-zA-Z]+$/.test(arg))
        for (const letter of arg.slice(1))
          if (letter === 'H') hard = true;
          else if (letter === 'a') all = true;
          else if (letter !== 'S') wanted.push(letter);
          else continue;
      else value = arg;
    const now = (letter: string): string =>
      sh.limits.get(letter) ?? LIMITS.find(([l]) => l === letter)?.[2] ?? 'unlimited';
    if (all) {
      for (const [letter, title] of LIMITS) io.stdout.write(`${title} ${now(letter)}\n`);
      return 0;
    }
    for (const letter of wanted.length ? wanted : ['f']) {
      const limit = LIMITS.find(([l]) => l === letter);
      if (!limit)
        throw new Fatal(
          `-${letter}: invalid option\nulimit: usage: ulimit [-SHabcdefiklmnpqrstuvxPRT] [limit]`,
          2
        );
      if (value === undefined) {
        const text = hard && letter === 's' ? 'unlimited' : now(letter);
        io.stdout.write(wanted.length > 1 ? `${limit[1]} ${text}\n` : `${text}\n`);
      } else if (/^(\d+|unlimited|hard|soft)$/.test(value)) {
        if (letter === 'n' && Number(value) > 1048576 && sh.uid)
          throw new Fatal('open files: cannot modify limit: Operation not permitted');
        if (/^(\d+|unlimited)$/.test(value)) sh.limits.set(letter, value);
      } else throw new Fatal(`${value}: invalid number`);
    }
    return 0;
  },
  async help(sh, args, io) {
    if (args.length) {
      const names = Object.keys(BUILTINS).filter((n) => args.includes(n));
      if (!names.length)
        throw new Fatal(
          `no help topics match \`${args[0]}'.  Try \`help help' or \`man -k ${args[0]}' or \`info ${args[0]}'.`
        );
      const { helpText } = await import('../programs/help');
      for (const name of names)
        io.stdout.write(
          helpText(name) ?? `${name}: ${name}\n    A command of the shell itself. See \`man bash'.\n`
        );
      return 0;
    }
    io.stdout.write(
      `GNU bash, version 5.2.21(1)-release (x86_64-pc-linux-gnu)\nThese shell commands are defined internally.  Type \`help' to see this list.\n\n${Object.keys(BUILTINS).sort().join('  ')}\n`
    );
    return 0;
  },
  times(_, __, io) {
    io.stdout.write('0m0.012s 0m0.004s\n0m0.043s 0m0.018s\n');
    return 0;
  }
};

function leave(sh: Shell, args: string[], io: Io, kind: 'break' | 'continue'): number {
  if (!sh.inLoop) {
    sh.complain(io, `${kind}: only meaningful in a \`for', \`while', or \`until' loop`);
    return 0;
  }
  if (args[0] !== undefined && !/^\s*[-+]?\d+\s*$/.test(args[0])) {
    sh.complain(io, `${kind}: ${args[0]}: numeric argument required`);
    throw new ExitShell(128);
  }
  const levels = Number(args[0] ?? 1);
  if (levels <= 0) {
    sh.complain(io, `${kind}: ${levels}: loop count out of range`);
    throw new LoopControl('break', Infinity, 1);
  }
  throw new LoopControl(kind, levels);
}

const NO_RETURN = "can only `return' from a function or sourced script";

export const BUILTINS: Record<string, Builtin> = Object.assign(
  Object.create(null) as Record<string, Builtin>,
  OTHERS,
  DECLARE,
  READING,
  JOBS,
  COMPLETION
);
