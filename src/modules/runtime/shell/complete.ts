import { normalizePath } from '@/kernel/vfs';
import { BUILTINS } from './lang/builtins';
import { optionNames, SUBCOMMANDS } from './programs/help';
import { PROGRAM_NAMES } from './programs/registry';
import type { Shell } from './lang/shell';
import type { Completion } from './tty/readline';

const SPECIAL = /[\s!"$&'()*;<>?[\\\]`{|}#]/g;

interface Current {
  /** Word being typed without its quotes. */
  word: string;
  /** Where it starts in the line, opening quote included. */
  start: number;
  quote: '' | '"' | "'";
  /** Words of the same simple command before it. */
  before: string[];
  redirect: boolean;
}

/** Finds the word at the end of an unfinished command line. */
function current(line: string): Current {
  let words: string[] = [];
  let word = '';
  let start = line.length;
  let quote: Current['quote'] = '';
  let inWord = false;
  let redirect = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === quote) quote = '';
      else if (c === '\\' && quote === '"') word += line[++i] ?? '';
      else word += c;
      continue;
    }
    if (/\s/.test(c)) {
      if (inWord) {
        if (!redirect) words.push(word);
        redirect = false;
      }
      word = '';
      inWord = false;
      continue;
    }
    if (/[|&;(<>]/.test(c) || c === '`' || (c === '$' && line[i + 1] === '(')) {
      if (c === '<' || c === '>') redirect = true;
      else {
        words = [];
        redirect = false;
        if (c === '$') i++;
      }
      word = '';
      inWord = false;
      continue;
    }
    if (!inWord) start = i;
    inWord = true;
    if (c === '"' || c === "'") quote = c;
    else if (c === '\\') word += line[++i] ?? '';
    else word += c;
  }
  if (!inWord) start = line.length;
  return { word, start, quote: inWord ? quote : '', before: words, redirect };
}

const quoted = (text: string, quote: Current['quote']): string =>
  quote ? quote + text : text.replace(SPECIAL, '\\$&');

/** What Tab offers: commands, options, subcommands, variables, branches, package names, paths. */
export async function complete(sh: Shell, line: string): Promise<Completion | null> {
  const { word, start, quote, before, redirect } = current(line);
  const names = before.filter((w, i) => i > 0 || !/^\w+=/.test(w));
  while (
    /^(sudo|nohup|time|exec|command|env|watch|xargs|then|do|else|if|while|!)$/.test(names[0] ?? '') ||
    /^\w+=/.test(names[0] ?? '')
  )
    names.shift();
  const [command] = names;

  const plain = (list: Iterable<string>, suffix = ' '): Completion | null => {
    const options = [...new Set(list)].filter((n) => n.startsWith(word)).sort();
    return options.length
      ? { start, options: options.map((o) => quoted(o, quote)), labels: options, suffix: () => suffix }
      : null;
  };

  const variable = /^(.*)\$(\{?)(\w*)$/.exec(word);
  if (variable && quote !== "'") {
    const [, head, brace, typed] = variable;
    const options = sh.names().filter((n) => n.startsWith(typed));
    if (options.length)
      return {
        start,
        options: options.map((n) => `${quote}${head}$${brace}${n}${brace ? '}' : ''}`),
        labels: options,
        suffix: () => ' '
      };
  }

  if (!redirect && !command && !word.includes('/')) {
    const found = [
      ...Object.keys(BUILTINS),
      ...sh.functions.keys(),
      ...sh.aliases.keys(),
      ...PROGRAM_NAMES
    ].filter((n) => n.startsWith(word) && word);
    const usable: string[] = [];
    for (const n of new Set(found))
      if (BUILTINS[n] || sh.functions.has(n) || sh.aliases.has(n) || (await sh.which(n))) usable.push(n);
    if (usable.length || !word) return plain(usable);
  }

  if (!redirect && command) {
    const last = names.at(-1);
    if (word.startsWith('-')) {
      const list = plain(optionNames(command));
      if (list) return list;
    }
    if (names.length === 1 && SUBCOMMANDS[command]) {
      const list = plain(SUBCOMMANDS[command]);
      if (list) return list;
    }
    if (
      command === 'git' &&
      /^(checkout|switch|merge|branch|rebase|diff|log|push|pull)$/.test(names[1] ?? '')
    ) {
      const { branchNames } = await import('./git/repo');
      const list = plain([
        ...(await branchNames(sh.fs, sh.cwd)),
        ...(/^(push|pull)$/.test(names[1]) ? ['origin'] : [])
      ]);
      if (list) return list;
    }
    if (
      /^(apt|apt-get|pkg)$/.test(command) &&
      /^(install|remove|purge|show|reinstall)$/.test(names[1] ?? '')
    ) {
      const { APT } = await import('./host/packages');
      return plain(Object.keys(APT));
    }
    if (/^(ssh|scp|ping)$/.test(command) && !word.includes('/')) {
      const hosts = (await sh.fs.readText(`${sh.host.home}/.ssh/known_hosts`).catch(() => ''))
        .split('\n')
        .map((l) => l.split(/[ ,]/)[0].replace(/^\[(.*)\]:\d+$/, '$1'));
      const at = word.lastIndexOf('@') + 1;
      const list = plain(hosts.filter(Boolean).map((h) => word.slice(0, at) + h));
      if (list) return list;
    }
    if (/^(kill|fg|bg)$/.test(command) && word.startsWith('%'))
      return plain(sh.jobs.filter((j) => j.state !== 'done').map((j) => `%${j.number}`));
    if (command === 'man' || command === 'which' || command === 'type') return plain(PROGRAM_NAMES);
    if (last === 'tmux' || (names[0] === 'tmux' && last === '-t'))
      return plain(sh.host.record.mux.map((m) => m.name));
  }

  // Paths.
  const slash = word.lastIndexOf('/') + 1;
  const typedDir = word.slice(0, slash);
  const prefix = word.slice(slash);
  const home = sh.host.home;
  const dir = normalizePath(typedDir.replace(/^~(?=\/|$)/, home) || '.', sh.cwd);
  const entries = (await sh.fs.list(dir).catch(() => [])).filter(
    (e) => e.name.startsWith(prefix) && (prefix.startsWith('.') || !e.name.startsWith('.'))
  );
  const wanted = entries.filter((e) =>
    command === 'cd' || command === 'rmdir' || command === 'pushd'
      ? e.type === 'dir'
      : !command && !redirect && !word.includes('/')
        ? false
        : true
  );
  if (!wanted.length) return null;
  wanted.sort((a, b) => (a.name < b.name ? -1 : 1));
  const show = wanted.map(
    (e) =>
      `${typedDir.startsWith('~') ? '~/' + typedDir.slice(2).replace(SPECIAL, '\\$&') : quoted(typedDir, quote)}${quote ? e.name : e.name.replace(SPECIAL, '\\$&')}${e.type === 'dir' ? '/' : ''}`
  );
  return {
    start,
    options: show,
    labels: wanted.map((e) => e.name + (e.type === 'dir' ? '/' : '')),
    suffix: (option) => (option.endsWith('/') ? '' : `${quote} `)
  };
}
