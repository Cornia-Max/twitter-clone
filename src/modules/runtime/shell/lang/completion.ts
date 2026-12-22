import { Fatal } from '../host/proc';
import { matchPaths } from './expand';
import { escapeGlob, matches } from './glob';
import type { Builtin } from './builtins';
import type { Io, Shell } from './shell';
import type { Job } from '../host/job';

/** How a command wants its arguments completed: complete -F _git git */
export interface CompletionRule {
  options: string[];
  actions: string[];
  words?: string;
  fn?: string;
  command?: string;
  glob?: string;
  filter?: string;
  prefix?: string;
  suffix?: string;
}

const ACTIONS: Record<string, string> = {
  a: 'alias',
  b: 'builtin',
  c: 'command',
  d: 'directory',
  e: 'export',
  f: 'file',
  g: 'group',
  j: 'job',
  k: 'keyword',
  s: 'service',
  u: 'user',
  v: 'variable'
};

function rule(args: string[]): { rule: CompletionRule; rest: string[]; flags: Set<string> } {
  const out: CompletionRule = { options: [], actions: [] };
  const flags = new Set<string>();
  let i = 0;
  for (; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--') {
      i++;
      break;
    }
    if (!/^[-+]./.test(arg)) break;
    for (let k = 1; k < arg.length; k++) {
      const letter = arg[k];
      const value = (): string => {
        const text = arg.slice(k + 1) || (args[++i] ?? '');
        k = arg.length;
        return text;
      };
      if (letter === 'o') out.options.push((arg[0] === '+' ? '+' : '') + value());
      else if (letter === 'A') out.actions.push(value());
      else if (letter === 'W') out.words = value();
      else if (letter === 'F') out.fn = value();
      else if (letter === 'C') out.command = value();
      else if (letter === 'G') out.glob = value();
      else if (letter === 'X') out.filter = value();
      else if (letter === 'P') out.prefix = value();
      else if (letter === 'S') out.suffix = value();
      else if (ACTIONS[letter]) out.actions.push(ACTIONS[letter]);
      else if (/[prDEI]/.test(letter)) flags.add(letter);
      else throw new Fatal(`-${letter}: invalid option`, 2);
    }
  }
  return { rule: out, rest: args.slice(i), flags };
}

/** The words a rule offers for what is typed. */
export async function candidates(
  sh: Shell,
  spec: CompletionRule,
  word: string,
  io: Io,
  job: Job,
  context?: { words: string[]; line: string }
): Promise<string[]> {
  const out: string[] = [];
  const keep = (list: Iterable<string>): void => {
    for (const text of list) if (text.startsWith(word)) out.push(text);
  };
  if (spec.words !== undefined) keep(await sh.wordsOf(spec.words, io, job));
  if (spec.fn && context && sh.functions.has(spec.fn)) {
    const { words, line } = context;
    sh.assignValue('COMP_WORDS', words);
    sh.assign('COMP_CWORD', String(words.length - 1));
    sh.assign('COMP_LINE', line);
    sh.assign('COMP_POINT', String(line.length));
    sh.assignValue('COMPREPLY', []);
    await sh.runCommand([spec.fn, words[0], word, words.at(-2) ?? ''], io, job);
    out.push(...(sh.array('COMPREPLY') ?? []));
  }
  for (const action of spec.actions) {
    if (action === 'alias') keep(sh.aliases.keys());
    else if (action === 'function') keep([...sh.functions.keys()].sort());
    else if (action === 'variable' || action === 'arrayvar' || action === 'export')
      keep(
        sh
          .names()
          .filter((n) => action === 'variable' || sh.attributes(n).includes(action === 'export' ? 'x' : 'a'))
      );
    else if (action === 'builtin' || action === 'command') {
      const { BUILTINS } = await import('./builtins');
      if (action === 'command') {
        keep([
          ...sh.aliases.keys(),
          ...sh.functions.keys(),
          ...'if then else elif fi case esac for select while until do done in function time { } ! [[ ]] coproc'.split(
            ' '
          )
        ]);
        for (const dir of (sh.get('PATH') ?? '').split(':')) {
          const files = await sh.fs.list(dir).catch(() => []);
          keep(files.filter((f) => f.type !== 'dir' && f.mode & 0o111).map((f) => f.name));
        }
      }
      keep(Object.keys(BUILTINS).sort());
    } else if (action === 'keyword')
      keep(
        'if then else elif fi case esac for select while until do done in function time { } ! [[ ]] coproc'.split(
          ' '
        )
      );
    else if (action === 'job' || action === 'running')
      keep(sh.jobs.filter((j) => j.state !== 'done').map((j) => j.command.split(' ')[0]));
    else if (action === 'user') keep([sh.user, 'root'].filter((u, i, l) => l.indexOf(u) === i));
    else if (action === 'hostname') keep([sh.host.name, 'localhost']);
    else if (action === 'setopt') keep(Object.keys(sh.options));
    else if (action === 'shopt') keep(Object.keys(sh.shopt));
    else if (action === 'file' || action === 'directory') {
      const found = await matchPaths(`${escapeGlob(word)}*`, sh.fs, sh.cwd, {
        dotglob: /(^|\/)\.[^/]*$/.test(word)
      });
      for (const path of found ?? [])
        if (action === 'file' || (await sh.fs.isDir(sh.path(path)))) out.push(path);
    }
  }
  if (spec.glob) out.push(...((await matchPaths(spec.glob, sh.fs, sh.cwd, {})) ?? []));
  let list = out;
  if (spec.filter) {
    const negate = spec.filter.startsWith('!');
    const pattern = (negate ? spec.filter.slice(1) : spec.filter).replaceAll('&', escapeGlob(word));
    list = list.filter((text) => matches(pattern, text) === negate);
  }
  return list.map((text) => (spec.prefix ?? '') + text + (spec.suffix ?? ''));
}

export const COMPLETION: Record<string, Builtin> = {
  async compgen(sh, args, io, job) {
    const { rule: spec, rest } = rule(args);
    const list = await candidates(sh, spec, rest[0] ?? '', io, job);
    if (list.length) io.stdout.write(`${list.join('\n')}\n`);
    return list.length ? 0 : 1;
  },
  complete(sh, args, io) {
    const { rule: spec, rest, flags } = rule(args);
    if (flags.has('r')) {
      if (rest.length) for (const name of rest) sh.completions.delete(name);
      else sh.completions.clear();
      return 0;
    }
    if (flags.has('p') || !args.length) {
      let status = 0;
      for (const name of rest.length ? rest : sh.completions.keys()) {
        const found = sh.completions.get(name);
        if (!found) {
          sh.complain(io, `complete: ${name}: no completion specification`);
          status = 1;
          continue;
        }
        const { options, actions, words, fn } = found;
        io.stdout.write(
          `complete ${options.map((o) => `-o ${o} `).join('')}${actions.map((a) => `-A ${a} `).join('')}${words === undefined ? '' : `-W '${words}' `}${fn ? `-F ${fn} ` : ''}${name}\n`
        );
      }
      return status;
    }
    for (const name of flags.has('D') ? [''] : rest) sh.completions.set(name, spec);
    return 0;
  },
  compopt: () => 0,
  bind: () => 0
};
