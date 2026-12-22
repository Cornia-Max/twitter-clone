import { Fatal } from '../host/proc';
import { singleQuote } from './escapes';
import { ClosedFd, isReader } from './redirect';
import type { Builtin } from './builtins';
import type { Reader } from '../host/streams';
import type { Io } from './shell';

const NAME = /^[A-Za-z_]\w*(\[[\s\S]+\])?$/;

/** The input with this number. */
function inputOf(io: Io, number: string): Reader {
  const fd = number === '0' ? io.stdin : io.extra?.get(Number(number));
  if (!/^\d+$/.test(number)) throw new Fatal(`${number}: invalid file descriptor specification`);
  if (!isReader(fd) || fd instanceof ClosedFd)
    throw new Fatal(`${number}: invalid file descriptor: Bad file descriptor`);
  return fd;
}

/** A character of the text; `q` when a backslash protected it. */
interface Marked {
  text: string;
  quoted: boolean[] | null;
}

/** Splits a line for `read`: the last name gets the rest. */
export function splitLine({ text, quoted }: Marked, ifs: string, limit: number): string[] {
  const white = (i: number): boolean => !quoted?.[i] && ifs.includes(text[i]) && /[ \t\n]/.test(text[i]);
  const separates = (i: number): boolean => !quoted?.[i] && ifs.includes(text[i]);
  const out: string[] = [];
  let at = 0;
  const { length } = text;
  while (at < length && white(at)) at++;
  while (at < length && out.length < limit - 1) {
    const from = at;
    while (at < length && !separates(at)) at++;
    out.push(text.slice(from, at));
    while (at < length && white(at)) at++;
    if (at < length && separates(at)) {
      // One separator that is no blank, unless blanks alone separated these two.
      const only = !/[ \t\n]/.test(text[at]);
      if (only) at++;
    }
    while (at < length && white(at)) at++;
  }
  if (at < length) {
    let end = length;
    while (end > at && white(end - 1)) end--;
    // "a:b:" for one name: a single separator at the very end does not belong to it.
    let rest = text.slice(at, end);
    if (limit !== Infinity && end > at && separates(end - 1)) {
      let other = false;
      for (let i = at; i < end - 1; i++) if (separates(i) && !white(i)) other = true;
      if (!other && !hasBlankInside(at, end - 1, white)) {
        rest = text.slice(at, end - 1);
        while (rest && white(at + rest.length - 1)) rest = rest.slice(0, -1);
      }
    }
    out.push(rest);
  }
  return out;
}
const hasBlankInside = (from: number, to: number, white: (i: number) => boolean): boolean => {
  let end = to;
  while (end > from && white(end - 1)) end--;
  for (let i = from; i < end; i++) if (white(i)) return true;
  return false;
};

export const READING: Record<string, Builtin> = {
  async read(sh, args, io, job) {
    let raw = false;
    let prompt = '';
    let secret = false;
    let into: string | null = null;
    let count: number | null = null;
    let exact = false;
    let timeout: number | null = null;
    let stop = '\n';
    let input: Reader = io.stdin;
    const names: string[] = [];
    let i = 0;
    for (; i < args.length; i++) {
      const arg = args[i];
      if (arg === '--') {
        i++;
        break;
      }
      if (!/^-./.test(arg)) break;
      for (let k = 1; k < arg.length; k++) {
        const letter = arg[k];
        const value = (): string => {
          const text = arg.slice(k + 1) || args[++i];
          k = arg.length;
          if (text === undefined) throw new Fatal(`-${letter}: option requires an argument`, 2);
          return text;
        };
        const number = (what: string): number => {
          const text = value();
          if (!/^\d*\.?\d*$/.test(text) || !text) throw new Fatal(`${text}: invalid ${what}`);
          return Number(text);
        };
        if (letter === 'r') raw = true;
        else if (letter === 's') secret = true;
        else if (letter === 'p') prompt = value();
        else if (letter === 'i') value();
        else if (letter === 'a') into = value();
        else if (letter === 'n' || letter === 'N') {
          exact = letter === 'N';
          count = number('number');
        } else if (letter === 't') timeout = number('timeout specification');
        else if (letter === 'd')
          stop = k + 1 < arg.length || args[i + 1] !== '' ? value().slice(0, 1) : (value(), '\0');
        else if (letter === 'u') input = inputOf(io, value());
        else if (letter !== 'e')
          throw new Fatal(
            `-${letter}: invalid option\nread: usage: read [-ers] [-a array] [-d delim] [-i text] [-n nchars] [-N nchars] [-p prompt] [-t timeout] [-u fd] [name ...]`,
            2
          );
      }
    }
    names.push(...args.slice(i));
    for (const name of names) if (!NAME.test(name)) throw new Fatal(`\`${name}': not a valid identifier`);
    if (timeout === 0) return input.isTty || !input.ready ? 1 : 0;

    let status = 0;
    const once = async (): Promise<Marked> => {
      if (input.isTty) {
        if (count !== null && sh.tty) {
          sh.tty.write(prompt);
          const keys = sh.tty.raw(job);
          let text = '';
          try {
            while (text.length < count) {
              const more = await keys.read();
              if (more === null) break;
              const end = exact
                ? -1
                : more.search(
                    stop === '\n'
                      ? /[\r\n]/
                      : new RegExp(`[\\x${stop.charCodeAt(0).toString(16).padStart(2, '0')}]`)
                  );
              text += end < 0 ? more : more.slice(0, end);
              if (end >= 0) break;
            }
          } finally {
            keys.close();
          }
          text = text.slice(0, count);
          if (!secret) sh.tty.write(text);
          return { text, quoted: null };
        }
        let line = await sh.ask(prompt, { secret }, job, input, io);
        if (line === null) status = 1;
        while (!raw && line && /(^|[^\\])(\\\\)*\\$/.test(line))
          line = line.slice(0, -1) + ((await sh.ask('> ', { secret }, job, input, io)) ?? '');
        return raw ? { text: line ?? '', quoted: null } : unquote(line ?? '');
      }
      if (exact) {
        const { text, ended } = await input.readUntil('', count ?? 0);
        if (ended) status = 1;
        return raw ? { text, quoted: null } : unquote(text);
      }
      let text = '';
      for (;;) {
        const part = await input.readUntil(stop, count === null ? Infinity : count - text.length);
        text += part.text;
        if (part.ended) status = 1;
        // A backslash at the end joins the next line to this one.
        if (
          raw ||
          part.ended ||
          stop !== '\n' ||
          !/(^|[^\\])(\\\\)*\\$/.test(text) ||
          (count !== null && text.length >= count)
        )
          break;
        text = text.slice(0, -1);
      }
      if (text.includes('\0')) text = text.replaceAll('\0', '');
      return raw || !text.includes('\\') ? { text, quoted: null } : unquote(text);
    };
    const waiting = once();
    const heard = await sh.listen(
      timeout === null
        ? waiting
        : Promise.race([waiting, job.sleep(timeout * 1000).then(() => ({ late: true as const }))]),
      job
    );
    let line: Marked = { text: '', quoted: null };
    if ('signal' in heard) return 128 + heard.signal;
    if ('late' in heard) {
      status = 142;
      waiting.catch(() => undefined);
    } else line = heard;

    const ifs = sh.get('IFS') ?? ' \t\n';
    if (into !== null) sh.assignValue(into, line.text ? splitLine(line, ifs, Infinity) : []);
    else if (!names.length) sh.assign('REPLY', line.text);
    else if (exact)
      for (const [k, name] of names.entries()) await sh.assignTo(name, k ? '' : line.text, 'read');
    else {
      const values = splitLine(line, ifs, names.length);
      for (const [k, name] of names.entries()) await sh.assignTo(name, values[k] ?? '', 'read');
    }
    return status;
  },

  async mapfile(sh, args, io, job) {
    let trim = false;
    let stop = '\n';
    let most = 0;
    let origin: number | null = null;
    let skip = 0;
    let callback: string | null = null;
    let every = 5000;
    let input: Reader = io.stdin;
    let i = 0;
    for (; i < args.length && /^-./.test(args[i]); i++) {
      if (args[i] === '--') {
        i++;
        break;
      }
      const arg = args[i];
      for (let k = 1; k < arg.length; k++) {
        const letter = arg[k];
        const value = (): string => {
          const text = arg.slice(k + 1) || args[++i];
          k = arg.length;
          if (text === undefined) throw new Fatal(`-${letter}: option requires an argument`, 2);
          return text;
        };
        const number = (): number => {
          const text = value();
          if (!/^\d+$/.test(text))
            throw new Fatal(
              `${text}: invalid ${letter === 'O' ? 'array origin' : letter === 'c' ? 'callback quantum' : 'line count'}`
            );
          return Number(text);
        };
        if (letter === 't') trim = true;
        else if (letter === 'd') stop = value()[0] ?? '\0';
        else if (letter === 'n') most = number();
        else if (letter === 'O') origin = number();
        else if (letter === 's') skip = number();
        else if (letter === 'u') input = inputOf(io, value());
        else if (letter === 'C') callback = value();
        else if (letter === 'c') every = number();
        else throw new Fatal(`-${letter}: invalid option`, 2);
      }
    }
    const name = args[i] ?? 'MAPFILE';
    if (!NAME.test(name)) throw new Fatal(`\`${name}': not a valid identifier`);
    const old = sh.variable(name)?.value;
    const list = origin !== null && Array.isArray(old) ? old.slice() : [];
    const from = origin ?? 0;
    const put = async (line: string, count: number): Promise<void> => {
      if (callback !== null && count % every === 0) {
        sh.assignValue(name, list);
        await sh.runText(`${callback} ${from + count - 1} ${singleQuote(line)}`, io, job);
      }
      list[from + count - 1] = line;
    };
    let count = 0;
    if (!most && !callback) {
      // Everything at once: files of many thousand lines are read this way.
      const text = await job.race(input.text());
      const parts = text.split(stop);
      if (parts.at(-1) === '') parts.pop();
      const ended = text.endsWith(stop);
      parts.splice(0, skip);
      for (const [k, part] of parts.entries())
        list[from + k] = trim || (k === parts.length - 1 && !ended) ? part : part + stop;
    } else
      for (;;) {
        if (most && count >= most) break;
        const { text, ended } = await job.race(input.readUntil(stop));
        if (ended && !text) break;
        if (skip-- > 0) continue;
        await put(trim || ended ? text : text + stop, ++count);
        if (ended) break;
      }
    sh.assignValue(name, list);
    return 0;
  },

  async getopts(sh, args, io) {
    if (args.length < 2) throw new Fatal('usage: getopts optstring name [arg ...]', 2);
    const [spec, name, ...given] = args;
    if (!NAME.test(name)) throw new Fatal(`\`${name}': not a valid identifier`);
    const list = args.length > 2 ? given : sh.positional;
    const quiet = spec.startsWith(':');
    const letters = quiet ? spec.slice(1) : spec;
    let index = Number(sh.get('OPTIND') ?? '1') || 1;
    let at = sh.optionAt || 1;
    const done = (value: string, rest: { arg?: string; index: number; at?: number }): void => {
      sh.assign('OPTIND', String(rest.index));
      sh.optionAt = rest.at ?? 0;
      if (rest.arg === undefined) sh.unset('OPTARG');
      else sh.assign('OPTARG', rest.arg);
      sh.assign(name, value);
    };
    let current = list[index - 1];
    if (at > 1 && (current === undefined || at >= current.length)) {
      at = 1;
      current = list[++index - 1];
    }
    if (at === 1 && (current === undefined || !/^-./.test(current) || current === '--')) {
      done('?', { index: current === '--' ? index + 1 : index });
      return 1;
    }
    const letter = current[at];
    const known = letter === ':' ? -1 : letters.indexOf(letter);
    const next = at + 1 < current.length ? { index, at: at + 1 } : { index: index + 1 };
    const say = (text: string): void => {
      if (!quiet && sh.get('OPTERR') !== '0') io.stderr.write(`${sh.scriptName}: ${text} -- ${letter}\n`);
    };
    if (known < 0) {
      say('illegal option');
      done('?', { ...next, arg: quiet ? letter : undefined });
    } else if (letters[known + 1] !== ':') done(letter, next);
    else {
      const inline = current.slice(at + 1);
      const value = inline || list[index];
      if (value === undefined) {
        say('option requires an argument');
        done(quiet ? ':' : '?', { index: index + 1, arg: quiet ? letter : undefined });
      } else done(letter, { index: inline ? index + 1 : index + 2, arg: value });
    }
    return 0;
  }
};
READING.readarray = READING.mapfile;

/** Takes the backslashes out of a line and remembers what they protected. */
function unquote(line: string): Marked {
  if (!line.includes('\\')) return { text: line, quoted: null };
  let text = '';
  const quoted: boolean[] = [];
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '\\') {
      if (++i >= line.length) break;
      quoted[text.length] = true;
    }
    text += line[i];
  }
  return { text, quoted };
}
