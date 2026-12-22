import { normalizePath } from '@/kernel/vfs';
import { Fatal } from '../host/proc';
import type { Shell } from './shell';

/** test -x VALUE */
export async function unaryTest(op: string, value: string, shell: Shell): Promise<boolean> {
  const path = normalizePath(value, shell.cwd);
  const stat = (follow = true): ReturnType<Shell['fs']['stat']> =>
    value ? shell.fs.stat(path, { follow }).catch(() => null) : Promise.resolve(null);
  switch (op) {
    case '-n':
      return value !== '';
    case '-z':
      return value === '';
    case '-e':
    case '-a':
    case '-r':
      return (await stat()) !== null;
    case '-w':
      return !/^\/(proc|sys)\//.test(path) && (await stat()) !== null;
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
      return !!found && (found.type === 'dir' || (found.mode & 0o111) !== 0);
    }
    case '-c':
      return (await stat())?.type === 'char';
    case '-b':
      return (await stat())?.type === 'block';
    case '-t':
      return shell.tty !== null;
    case '-v':
      return shell.param(value) !== undefined;
    case '-o':
      return !!(shell.options as Record<string, boolean>)[value];
    default:
      return false;
  }
}

export async function compare(op: string, a: string, b: string, shell: Shell): Promise<boolean> {
  const number = (text: string): number => {
    if (!/^\s*[+-]?\d+\s*$/.test(text)) throw new Fatal(`${text}: integer expression expected`, 2);
    return Number(text);
  };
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
    case '-eq':
      return number(a) === number(b);
    case '-ne':
      return number(a) !== number(b);
    case '-lt':
      return number(a) < number(b);
    case '-le':
      return number(a) <= number(b);
    case '-gt':
      return number(a) > number(b);
    case '-ge':
      return number(a) >= number(b);
  }
  const [x, y] = await Promise.all([a, b].map((p) => shell.fs.stat(normalizePath(p, shell.cwd))));
  if (op === '-nt') return !!x && (!y || x.mtime > y.mtime);
  if (op === '-ot') return !!y && (!x || x.mtime < y.mtime);
  return !!x && !!y && x.path === y.path;
}

/** The test and [ commands. */
export async function testCommand(args: string[], shell: Shell): Promise<boolean> {
  let at = 0;
  const binary = /^(=|==|!=|<|>|-(eq|ne|lt|le|gt|ge|nt|ot|ef))$/;
  const or = async (): Promise<boolean> => {
    let left = await and();
    while (args[at] === '-o') {
      at++;
      const right = await and();
      left ||= right;
    }
    return left;
  };
  const and = async (): Promise<boolean> => {
    let left = await not();
    while (args[at] === '-a') {
      at++;
      const right = await not();
      left &&= right;
    }
    return left;
  };
  const not = async (): Promise<boolean> => {
    if (args[at] === '!' && at + 1 < args.length && !binary.test(args[at + 1])) {
      at++;
      return !(await not());
    }
    return primary();
  };
  const primary = async (): Promise<boolean> => {
    const left = args.length - at;
    if (left >= 3 && binary.test(args[at + 1])) {
      const [a, op, b] = args.slice(at, at + 3);
      at += 3;
      return compare(op, a, b, shell);
    }
    if (args[at] === '(') {
      at++;
      const value = await or();
      if (args[at] !== ')') throw new Fatal("`)' expected", 2);
      at++;
      return value;
    }
    if (left >= 2 && /^-[a-zA-Z]$/.test(args[at])) {
      const [op, value] = args.slice(at, at + 2);
      at += 2;
      return unaryTest(op, value, shell);
    }
    return (args[at++] ?? '') !== '';
  };
  if (!args.length) return false;
  const result = await or();
  if (at < args.length)
    throw new Fatal(
      args.length === 2
        ? `${args[0]}: unary operator expected`
        : args.length === 3
          ? `${args[1]}: binary operator expected`
          : 'too many arguments',
      2
    );
  return result;
}
