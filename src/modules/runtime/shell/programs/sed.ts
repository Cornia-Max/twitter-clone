import { Fatal, options } from '../host/proc';
import { toText } from '../host/streams';
import { toRegex } from './search';
import type { Program } from '../host/proc';

type Address =
  | { t: 'line'; n: number }
  | { t: 'last' }
  | { t: 'regex'; r: RegExp }
  | { t: 'step'; from: number; by: number }
  | { t: 'plus'; n: number };
interface Command {
  from?: Address;
  to?: Address;
  not: boolean;
  name: string;
  text?: string;
  regex?: RegExp;
  replacement?: string;
  flags?: { global: boolean; print: boolean; nth: number; file?: string };
  map?: Map<string, string>;
  label?: string;
  body?: Command[];
  /** Inside a range that started on an earlier line. */
  active?: boolean;
  until?: number;
}

export function parseSed(script: string, extended: boolean): Command[] {
  let at = 0;
  let last = /(?:)/;
  const fail = (text: string): never => {
    throw new Fatal(`-e expression #1, char ${at}: ${text}`);
  };
  const regex = (source: string, flags = ''): RegExp =>
    source === '' ? last : (last = toRegex(source, extended ? 'extended' : 'basic', flags));
  /** Text up to an unescaped delimiter; the delimiter itself loses its backslash. */
  const until = (delimiter: string, keepClasses: boolean): string => {
    let out = '';
    let inClass = false;
    for (;;) {
      const c = script[at++];
      if (c === undefined) return fail("unterminated `s' command");
      if (c === '\\') {
        const next = script[at++] ?? '';
        out += next === delimiter ? next : `\\${next}`;
      } else if (keepClasses && c === '[' && !inClass) {
        inClass = true;
        out += c;
      } else if (c === ']' && inClass) {
        inClass = false;
        out += c;
      } else if (c === delimiter && !inClass) return out;
      else out += c;
    }
  };
  const address = (): Address | undefined => {
    const number = /^(\d+)(?:~(\d+))?/.exec(script.slice(at));
    if (number) {
      at += number[0].length;
      return number[2]
        ? { t: 'step', from: Number(number[1]), by: Number(number[2]) }
        : { t: 'line', n: Number(number[1]) };
    }
    if (script[at] === '$') return (at++, { t: 'last' });
    if (script[at] === '/' || script[at] === '\\') {
      if (script[at] === '\\') at++;
      const source = until(script[at++], true);
      const insensitive = script[at] === 'I';
      if (insensitive) at++;
      return { t: 'regex', r: regex(source, insensitive ? 'i' : '') };
    }
    return undefined;
  };
  const list = (nested: boolean): Command[] => {
    const out: Command[] = [];
    for (;;) {
      while (/[\s;]/.test(script[at] ?? '')) at++;
      if (at >= script.length) return nested ? fail("unmatched `{'") : out;
      if (script[at] === '}') {
        if (!nested) return fail("unexpected `}'");
        at++;
        return out;
      }
      if (script[at] === '#') {
        while (at < script.length && script[at] !== '\n') at++;
        continue;
      }
      const command: Command = { not: false, name: '' };
      command.from = address();
      if (command.from && script[at] === ',') {
        at++;
        while (script[at] === ' ') at++;
        const plus = /^\+(\d+)/.exec(script.slice(at));
        if (plus) {
          at += plus[0].length;
          command.to = { t: 'plus', n: Number(plus[1]) };
        } else command.to = address() ?? fail("unexpected `,'");
      }
      while (script[at] === ' ') at++;
      while (script[at] === '!' || script[at] === ' ') if (script[at++] === '!') command.not = true;
      const name = script[at++];
      if (!name) return fail('missing command');
      command.name = name;
      if (name === '{') command.body = list(true);
      else if (name === 's') {
        const delimiter = script[at++];
        const source = until(delimiter, true);
        const replacement = until(delimiter, false);
        const flags = /^[gpiIme0-9]*/.exec(script.slice(at))?.[0] ?? '';
        at += flags.length;
        const file = /^\s*w\s+(\S+)/.exec(script.slice(at));
        if (file) at += file[0].length;
        if (/^[^\s;}#]/.test(script.slice(at))) return fail("unknown option to `s'");
        command.regex = regex(source, `${/i/i.test(flags) ? 'i' : ''}${/m/.test(flags) ? 'm' : ''}`);
        command.replacement = replacement;
        command.flags = {
          global: flags.includes('g'),
          print: flags.includes('p'),
          nth: Number(/\d+/.exec(flags)?.[0] ?? 1),
          file: file?.[1]
        };
      } else if (name === 'y') {
        const delimiter = script[at++];
        const [from, to] = [
          [...until(delimiter, false).replace(/\\n/g, '\n')],
          [...until(delimiter, false).replace(/\\n/g, '\n')]
        ];
        if (from.length !== to.length) return fail("strings for `y' command are different lengths");
        command.map = new Map(from.map((c, i) => [c, to[i]]));
      } else if (/[aic]/.test(name)) {
        while (script[at] === ' ') at++;
        if (script[at] === '\\') {
          at++;
          while (script[at] === ' ' || script[at] === '\n') at++;
        }
        let text = '';
        while (at < script.length && script[at] !== '\n') {
          if (script[at] === '\\' && script[at + 1] === '\n') at++;
          text += script[at++];
        }
        command.text = text.replace(/\\t/g, '\t').replace(/\\(.)/g, '$1');
      } else if (/[btTrwRW:]/.test(name)) {
        const label = /^[ \t]*([^\n;}]*)/.exec(script.slice(at)) as RegExpExecArray;
        at += label[0].length;
        command.label = label[1].trim();
      } else if (/[qQlL]/.test(name)) {
        const code = /^\s*(\d+)/.exec(script.slice(at));
        if (code) at += code[0].length;
        command.text = code?.[1];
      } else if (!/[dDgGhHnNpPx=z]/.test(name)) return fail(`unknown command: \`${name}'`);
      while (script[at] === ' ' || script[at] === '\t') at++;
      if (at < script.length && !/[\s;}#]/.test(script[at])) return fail('extra characters after command');
      out.push(command);
    }
  };
  return list(false);
}

function replaceWith(template: string, match: RegExpMatchArray): string {
  let out = '';
  let mode: '' | 'U' | 'L' = '';
  let once: '' | 'u' | 'l' = '';
  const push = (text: string): void => {
    if (!text) return;
    let next = mode === 'U' ? text.toUpperCase() : mode === 'L' ? text.toLowerCase() : text;
    if (once) next = (once === 'u' ? next[0].toUpperCase() : next[0].toLowerCase()) + next.slice(1);
    once = '';
    out += next;
  };
  for (let i = 0; i < template.length; i++) {
    const c = template[i];
    if (c === '&') push(match[0]);
    else if (c === '\\') {
      const next = template[++i] ?? '';
      if (/\d/.test(next)) push(match[Number(next)] ?? '');
      else if (next === 'U' || next === 'L') mode = next;
      else if (next === 'E') mode = '';
      else if (next === 'u' || next === 'l') once = next;
      else push(next === 'n' ? '\n' : next === 't' ? '\t' : next);
    } else push(c);
  }
  return out;
}

export interface SedIo {
  append: (file: string, text: string) => void;
  read: (file: string) => Promise<string | null>;
}

export async function runSed(
  commands: Command[],
  input: string,
  quiet: boolean,
  io: SedIo
): Promise<{ out: string; status: number }> {
  const ended = input.endsWith('\n') || input === '';
  const lines = (ended ? input.slice(0, -1) : input).split('\n');
  if (input === '') return { out: '', status: 0 };
  const out: string[] = [];
  let hold = '';
  let pattern = '';
  let number = 0;
  let quit: number | null = null;
  let after: string[] = [];
  const hit = (a: Address): boolean => {
    switch (a.t) {
      case 'line':
        return number === a.n;
      case 'last':
        return number === lines.length;
      case 'step':
        return a.by ? number >= a.from && (number - a.from) % a.by === 0 : number === a.from;
      case 'regex':
        a.r.lastIndex = 0;
        return a.r.test(pattern);
      case 'plus':
        return false;
    }
  };
  const selected = (c: Command): boolean => {
    if (!c.from) return !c.not;
    let yes: boolean;
    if (!c.to) yes = hit(c.from);
    else if (c.active) {
      yes = true;
      if (c.to.t === 'line' && number > c.to.n) {
        c.active = false;
        yes = hit(c.from);
      } else if (c.until !== undefined ? number >= c.until : hit(c.to)) c.active = false;
    } else {
      yes = hit(c.from);
      if (yes) {
        c.until = c.to.t === 'plus' ? number + c.to.n : undefined;
        c.active =
          c.to.t === 'line'
            ? c.to.n > number
            : c.until !== undefined
              ? c.until > number
              : !(c.to.t === 'last' && number === lines.length);
      }
    }
    return yes !== c.not;
  };
  type Outcome = 'next' | 'restart' | 'delete' | { jump: string } | null;
  const run = async (list: Command[], start = 0): Promise<Outcome> => {
    for (let i = start; i < list.length; i++) {
      const c = list[i];
      if (c.name === ':' || !selected(c)) continue;
      switch (c.name) {
        case '{': {
          const outcome = await run(c.body ?? []);
          if (outcome) return outcome;
          break;
        }
        case 's': {
          const { global, print, nth, file } = c.flags as NonNullable<Command['flags']>;
          let count = 0;
          let changed = false;
          const source = c.regex as RegExp;
          pattern = pattern.replace(
            new RegExp(source.source, `${source.flags.replace('g', '')}g`),
            (...args) => {
              count++;
              if (count < nth || (count > nth && !global)) return args[0] as string;
              changed = true;
              const groups = args.slice(
                0,
                args.findIndex((a, k) => k > 0 && typeof a === 'number')
              ) as string[];
              return replaceWith(c.replacement ?? '', groups as unknown as RegExpMatchArray);
            }
          );
          if (changed) {
            substituted = true;
            if (print) out.push(pattern);
            if (file) io.append(file, `${pattern}\n`);
          }
          break;
        }
        case 'y':
          pattern = [...pattern].map((ch) => c.map?.get(ch) ?? ch).join('');
          break;
        case 'd':
          return 'delete';
        case 'D':
          if (!pattern.includes('\n')) return 'delete';
          pattern = pattern.slice(pattern.indexOf('\n') + 1);
          return 'restart';
        case 'p':
          out.push(pattern);
          break;
        case 'P':
          out.push(pattern.split('\n')[0]);
          break;
        case '=':
          out.push(String(number));
          break;
        case 'a':
          after.push(c.text ?? '');
          break;
        case 'i':
          out.push(c.text ?? '');
          break;
        case 'c':
          if (!c.to || !c.active) out.push(c.text ?? '');
          return 'delete';
        case 'n':
          if (!quiet) out.push(pattern);
          if (number >= lines.length) {
            quit = 0;
            return 'delete';
          }
          pattern = lines[number++];
          break;
        case 'N':
          if (number >= lines.length) return 'next';
          pattern += `\n${lines[number++]}`;
          break;
        case 'h':
          hold = pattern;
          break;
        case 'H':
          hold += `\n${pattern}`;
          break;
        case 'g':
          pattern = hold;
          break;
        case 'G':
          pattern += `\n${hold}`;
          break;
        case 'x':
          [pattern, hold] = [hold, pattern];
          break;
        case 'z':
          pattern = '';
          break;
        case 'l':
          out.push(`${JSON.stringify(pattern).slice(1, -1)}$`);
          break;
        case 'r': {
          const text = await io.read(c.label ?? '');
          if (text) after.push(text.replace(/\n$/, ''));
          break;
        }
        case 'w':
          io.append(c.label ?? '', `${pattern}\n`);
          break;
        case 'b':
          return { jump: c.label ?? '' };
        case 't':
          if (substituted) {
            substituted = false;
            return { jump: c.label ?? '' };
          }
          break;
        case 'T':
          if (!substituted) return { jump: c.label ?? '' };
          substituted = false;
          break;
        case 'q':
          quit = Number(c.text ?? 0);
          return 'next';
        case 'Q':
          quit = Number(c.text ?? 0);
          return 'delete';
      }
    }
    return null;
  };
  let substituted = false;
  while (number < lines.length && quit === null) {
    pattern = lines[number++];
    substituted = false;
    after = [];
    let from = 0;
    let outcome = await run(commands);
    let jumps = 0;
    while (typeof outcome === 'object' && outcome !== null) {
      const { jump } = outcome;
      if (!jump) break;
      from = commands.findIndex((c) => c.name === ':' && c.label === jump);
      if (from < 0) throw new Fatal(`-e expression #1, char 0: can't find label for jump to \`${jump}'`);
      if (++jumps > 100_000) break;
      outcome = await run(commands, from);
    }
    if (outcome !== 'delete' && !quiet) out.push(pattern);
    out.push(...after);
  }
  return {
    out: out.length ? out.join('\n') + (ended || quit !== null || out.length > lines.length ? '\n' : '') : '',
    status: quit ?? 0
  };
}

export const sed: Program = async (p) => {
  // -i takes an optional suffix glued to it, which getopt cannot express.
  let inPlace: string | null = null;
  const args = p.args.filter((a) => {
    const match = /^(?:-i|--in-place=?)(.*)$/.exec(a) ?? /^-([nErs]+)i$/.exec(a);
    if (!match || a === '--') return true;
    inPlace = /^-[nErs]+i$/.test(a) ? '' : match[1];
    return false;
  });
  const glued = p.args.find((a) => /^-[nErs]+i$/.test(a));
  if (glued) args.unshift(glued.slice(0, -1));
  const { opts, all, rest } = options(
    p,
    'nrEse:f:uz',
    { quiet: 'n', silent: 'n', 'regexp-extended': 'E', 'expression:': 'e', 'file:': 'f', separate: 's' },
    { args }
  );
  const files = [...rest];
  const scripts = [...(all.e ?? [])];
  if (typeof opts.f === 'string') scripts.push(await p.textOf(opts.f));
  if (!scripts.length) {
    const script = files.shift();
    if (script === undefined)
      throw new Fatal('Usage: sed [OPTION]... {script-only-if-no-other-script} [input-file]...', 1, false);
    scripts.push(script);
  }
  const text = scripts.join('\n');
  const extended = !!(opts.r || opts.E);
  const quiet = !!opts.n || text.startsWith('#n\n');
  const written = new Map<string, string>();
  const io: SedIo = {
    append: (file, line) =>
      file === '/dev/stdout' ? p.out(line) : void written.set(file, (written.get(file) ?? '') + line),
    read: (file) => p.fs.readText(p.path(file)).catch(() => null)
  };
  let status = 0;
  if (inPlace !== null) {
    for (const name of files) {
      const before = await p.textOf(name).catch(() => null);
      if (before === null) {
        p.err(`sed: can't read ${name}: No such file or directory\n`);
        status = 2;
        continue;
      }
      const { out } = await runSed(parseSed(text, extended), before, quiet, io);
      if (inPlace)
        await p.fs.write(
          p.path((inPlace as string).includes('*') ? (inPlace as string).replace('*', name) : name + inPlace),
          before
        );
      await p.fs.write(p.path(name), out);
    }
  } else if (!files.length && !/\$|N|D/.test(text)) {
    // A stream: answer line by line.
    const commands = parseSed(text, extended);
    const simple = commands.every((c) => !c.from && !c.to);
    if (simple)
      for await (const line of p.stdin.lines()) p.out((await runSed(commands, `${line}\n`, quiet, io)).out);
    else {
      const result = await runSed(commands, await p.race(p.stdin.text()), quiet, io);
      p.out(result.out);
      status = result.status;
    }
  } else {
    let input = '';
    for (const name of files.length ? files : ['-']) {
      if (name === '-') input += await p.race(p.stdin.text());
      else {
        const data = await p.fs.read(p.path(name)).catch(() => null);
        if (data === null) {
          p.err(`sed: can't read ${name}: No such file or directory\n`);
          status = 2;
        } else input += toText(data);
      }
    }
    const result = await runSed(parseSed(text, extended), input, quiet, io);
    p.out(result.out);
    status ||= result.status;
  }
  for (const [file, content] of written) await p.fs.write(p.path(file), content);
  return status;
};
