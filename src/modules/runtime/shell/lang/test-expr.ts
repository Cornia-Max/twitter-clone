import { normalizePath } from '@/kernel/vfs';
import { Fatal } from '../host/proc';
import { Pipe } from '../host/streams';
import { evaluate } from './arith';
import { subscriptOf } from './expand';
import { parseSubscript } from './parser';
import type { Stat } from '../host/fs';
import type { Fd } from './redirect';
import type { Io, OptionName, Shell } from './shell';

const descriptor = (io: Io, number: number): Fd | undefined =>
  number === 0 ? io.stdin : number === 1 ? io.stdout : number === 2 ? io.stderr : io.extra?.get(number);

/** Whether a variable, an element or a positional parameter has a value: test -v, [[ -v ]]. */
async function isSet(name: string, shell: Shell): Promise<boolean> {
  const found = /^([A-Za-z_]\w*)(?:\[([\s\S]+)\])?$/.exec(name);
  if (!found) return /^\d+$/.test(name) && shell.param(name) !== undefined;
  const [, base, index] = found;
  if (index === undefined) return shell.param(base) !== undefined;
  if (index === '@' || index === '*')
    return shell.keyed(base) ? shell.element(base, index) !== undefined : !!shell.array(base)?.length;
  return shell.element(base, await subscriptOf(base, parseSubscript(index), shell)) !== undefined;
}

/** test -x VALUE */
export async function unaryTest(op: string, value: string, shell: Shell, io: Io): Promise<boolean> {
  const path = normalizePath(value, shell.cwd);
  const own = /^\/(?:dev|proc\/self)\/fd\/(\d+)$|^\/dev\/std(in|out|err)$/.exec(path);
  const stat = async (follow = true): Promise<Stat | null> => {
    if (!value) return null;
    if (own && follow) {
      const fd = descriptor(io, own[1] ? Number(own[1]) : ['in', 'out', 'err'].indexOf(own[2]));
      return fd || shell.fs.streams.has(path)
        ? ({ ...(await shell.fs.stat('/dev/null')), path } as Stat)
        : null;
    }
    try {
      return await shell.fs.stat(
        value.endsWith('/') && (await shell.fs.stat(path))?.type !== 'dir' ? `${path}/.` : path,
        { follow }
      );
    } catch {
      return null;
    }
  };
  switch (op) {
    case '-n':
      return value !== '';
    case '-z':
      return value === '';
    case '-e':
    case '-a':
      return (await stat()) !== null;
    case '-r': {
      const found = await stat();
      return found !== null && (!!own || (await shell.fs.may(path, 'r')));
    }
    case '-w':
      return (
        !/^\/(proc|sys)\/(?!sys\/)/.test(path) &&
        (await stat()) !== null &&
        (!!own || (await shell.fs.may(path, 'w')))
      );
    case '-f':
      return (await stat())?.type === 'file';
    case '-d':
      return (await stat())?.type === 'dir';
    case '-L':
    case '-h':
      return (await stat(false))?.type === 'link';
    case '-s':
      return ((await stat())?.size ?? 0) > 0;
    case '-x': {
      const found = await stat();
      return (
        !!found && (found.type === 'dir' || (found.mode & 0o111) !== 0) && (await shell.fs.may(path, 'x'))
      );
    }
    case '-c':
      return (await stat())?.type === 'char' && !shell.fs.streams.has(path);
    case '-b':
      return (await stat())?.type === 'block';
    case '-p': {
      if ((await stat())?.type === 'fifo') return true;
      const fd = own && descriptor(io, own[1] ? Number(own[1]) : ['in', 'out', 'err'].indexOf(own[2]));
      return fd instanceof Pipe || shell.fs.streams.has(path);
    }
    case '-O':
      return (await stat())?.owner === shell.user;
    case '-G':
      return (await stat())?.group === shell.user;
    case '-u':
      return !!(((await stat())?.mode ?? 0) & 0o4000);
    case '-g':
      return !!(((await stat())?.mode ?? 0) & 0o2000);
    case '-k':
      return !!(((await stat())?.mode ?? 0) & 0o1000);
    case '-N':
    case '-S':
      return false;
    case '-t': {
      if (!/^\s*\d+\s*$/.test(value)) return false;
      const fd = descriptor(io, Number(value));
      return !!fd && 'isTty' in fd && fd.isTty;
    }
    case '-v':
      return isSet(value, shell);
    case '-R':
      return shell.isRef(value);
    case '-o':
      return !!shell.options[value as OptionName];
    default:
      throw new Fatal(`${op}: unary operator expected`, 2);
  }
}

/** Two operands. In [[ ]] numbers are expressions, for test they are digits. */
export async function compare(
  op: string,
  a: string,
  b: string,
  shell: Shell,
  expressions = false
): Promise<boolean> {
  switch (op) {
    case '=':
    case '==':
      return a === b;
    case '!=':
      return a !== b;
    case '<':
      return a < b;
    case '>':
      return a > b;
  }
  if (/^-(eq|ne|lt|le|gt|ge)$/.test(op)) {
    const number = (text: string): number => {
      if (expressions) return evaluate(text, shell.arith);
      if (!/^\s*[+-]?\d+\s*$/.test(text)) throw new Fatal(`${text}: integer expression expected`, 2);
      return Number(text);
    };
    const [x, y] = [number(a), number(b)];
    // Equal only as far as a double can tell? Then the digits decide.
    const order =
      x === y && !Number.isSafeInteger(x) && !expressions
        ? Number(BigInt.asIntN(64, BigInt(a.trim()) - BigInt(b.trim())))
        : x - y;
    return op === '-eq'
      ? order === 0
      : op === '-ne'
        ? order !== 0
        : op === '-lt'
          ? order < 0
          : op === '-le'
            ? order <= 0
            : op === '-gt'
              ? order > 0
              : order >= 0;
  }
  const [x, y] = await Promise.all(
    [a, b].map((p) => (p ? shell.fs.stat(normalizePath(p, shell.cwd)).catch(() => null) : null))
  );
  if (op === '-nt') return !!x && (!y || x.mtime > y.mtime);
  if (op === '-ot') return !!y && (!x || x.mtime < y.mtime);
  return !!x && !!y && x.path === y.path;
}

const BINARY = /^(=|==|!=|<|>|-(eq|ne|lt|le|gt|ge|nt|ot|ef))$/;
const UNARY = /^-[abcdefghknoprstuvwxzGLNORS]$/;

/** The test and [ commands. How many arguments there are decides what they mean, as POSIX wants it. */
export async function testCommand(args: string[], shell: Shell, io: Io): Promise<boolean> {
  const unary = async (list: string[]): Promise<boolean> => {
    if (!UNARY.test(list[0])) throw new Fatal(`${list[0]}: unary operator expected`, 2);
    return unaryTest(list[0], list[1], shell, io);
  };
  const by = async (list: string[]): Promise<boolean> => {
    switch (list.length) {
      case 0:
        return false;
      case 1:
        return list[0] !== '';
      case 2:
        return list[0] === '!' ? list[1] === '' : unary(list);
      case 3:
        if (BINARY.test(list[1])) return compare(list[1], list[0], list[2], shell);
        if (list[1] === '-a') return list[0] !== '' && list[2] !== '';
        if (list[1] === '-o') return list[0] !== '' || list[2] !== '';
        if (list[0] === '!') return !(await by(list.slice(1)));
        if (list[0] === '(' && list[2] === ')') return list[1] !== '';
        throw new Fatal(`${list[1]}: binary operator expected`, 2);
      case 4:
        if (list[0] === '!') return !(await by(list.slice(1)));
        if (list[0] === '(' && list[3] === ')') return by(list.slice(1, 3));
    }
    return long(list);
  };
  const long = async (list: string[]): Promise<boolean> => {
    let at = 0;
    const or = async (): Promise<boolean> => {
      let left = await and();
      while (list[at] === '-o') {
        at++;
        const right = await and();
        left ||= right;
      }
      return left;
    };
    const and = async (): Promise<boolean> => {
      let left = await not();
      while (list[at] === '-a') {
        at++;
        const right = await not();
        left &&= right;
      }
      return left;
    };
    const not = async (): Promise<boolean> => {
      if (list[at] === '!') {
        at++;
        return !(await not());
      }
      return primary();
    };
    const primary = async (): Promise<boolean> => {
      if (at >= list.length) throw new Fatal('argument expected', 2);
      if (list[at] === '(') {
        at++;
        const value = await or();
        if (list[at] !== ')')
          throw new Fatal(at < list.length ? `\`)' expected, found ${list[at]}` : "`)' expected", 2);
        at++;
        return value;
      }
      if (list.length - at >= 3 && BINARY.test(list[at + 1])) {
        at += 3;
        return compare(list[at - 2], list[at - 3], list[at - 1], shell);
      }
      if (list.length - at >= 2 && UNARY.test(list[at])) {
        at += 2;
        return unaryTest(list[at - 2], list[at - 1], shell, io);
      }
      if (/^-[a-zA-Z]$/.test(list[at]) && at + 1 < list.length && !/^-[ao]$/.test(list[at + 1]))
        throw new Fatal(`${list[at]}: unary operator expected`, 2);
      return list[at++] !== '';
    };
    const result = await or();
    if (at < list.length) throw new Fatal('too many arguments', 2);
    return result;
  };
  return by(args);
}
