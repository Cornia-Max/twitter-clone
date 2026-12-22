import { Fatal, options } from '../host/proc';
import { CallbackWriter, TextReader } from '../host/streams';
import { matchPaths } from '../lang/expand';
import type { Proc, Program } from '../host/proc';

interface Rule {
  needs: string[];
  after: string[];
  recipe: string[];
  /** Line of the Makefile, for the messages. */
  line: number;
  double?: boolean;
}
interface Variable {
  value: string;
  simple: boolean;
}

/** Matching bracket of $( at `from`, which stands on the bracket itself. */
function closing(text: string, from: number): number {
  const open = text[from];
  const close = open === '(' ? ')' : '}';
  let depth = 0;
  for (let i = from; i < text.length; i++) {
    if (text[i] === open) depth++;
    else if (text[i] === close && --depth === 0) return i;
  }
  return -1;
}
const words = (text: string): string[] => text.trim().split(/\s+/).filter(Boolean);
const like = (pattern: string, name: string): string | null => {
  const at = pattern.indexOf('%');
  if (at < 0) return pattern === name ? '' : null;
  const [head, tail] = [pattern.slice(0, at), pattern.slice(at + 1)];
  return name.length >= head.length + tail.length && name.startsWith(head) && name.endsWith(tail)
    ? name.slice(head.length, name.length - tail.length)
    : null;
};

/** Reads a Makefile and does what it says: variables, functions, conditions, explicit and pattern rules, time stamps. */
class Make {
  private readonly variables = new Map<string, Variable>();
  private readonly rules = new Map<string, Rule>();
  private readonly patterns: (Rule & { targets: string[] })[] = [];
  private readonly phony = new Set<string>();
  private readonly done = new Map<string, Promise<boolean>>();
  /** Targets some rule has commands for. */
  private readonly made = new Set<string>();
  /** Commands run so far. */
  private runs = 0;
  private first: string | null = null;
  private silent = false;
  file = 'Makefile';
  constructor(
    private readonly p: Proc,
    private readonly dir: string,
    private readonly flags: { dry: boolean; quiet: boolean; keep: boolean; always: boolean; level: number },
    private readonly fixed: Record<string, string>
  ) {
    const defaults: Record<string, string> = {
      MAKE: 'make',
      SHELL: '/bin/sh',
      CC: 'cc',
      CXX: 'g++',
      AR: 'ar',
      RM: 'rm -f',
      CURDIR: dir,
      MAKEFLAGS: '',
      MAKELEVEL: String(flags.level),
      'COMPILE.c': '$(CC) $(CFLAGS) $(CPPFLAGS) $(TARGET_ARCH) -c',
      'COMPILE.cc': '$(CXX) $(CXXFLAGS) $(CPPFLAGS) $(TARGET_ARCH) -c',
      'LINK.o': '$(CC) $(LDFLAGS) $(TARGET_ARCH)'
    };
    for (const [k, v] of Object.entries(defaults)) this.variables.set(k, { value: v, simple: false });
    for (const [k, v] of Object.entries(p.env))
      if (k !== 'SHELL') this.variables.set(k, { value: v.replace(/\$/g, '$$$$'), simple: false });
    for (const [k, v] of Object.entries(fixed)) this.variables.set(k, { value: v, simple: false });
  }
  private get(name: string): string | undefined {
    return this.variables.get(name)?.value;
  }

  async expand(text: string, local: Record<string, string> = {}): Promise<string> {
    let out = '';
    for (let i = 0; i < text.length; i++) {
      if (text[i] !== '$') {
        out += text[i];
        continue;
      }
      const next = text[++i];
      if (next === '$' || next === undefined) {
        out += '$';
        continue;
      }
      if (next !== '(' && next !== '{') {
        out += await this.value(next, local);
        continue;
      }
      const end = closing(text, i);
      if (end < 0) throw new Fatal(`${this.file}: *** unterminated variable reference.  Stop.`, 2, false);
      out += await this.reference(text.slice(i + 1, end), local);
      i = end;
    }
    return out;
  }
  private async value(name: string, local: Record<string, string>): Promise<string> {
    if (name in local) return local[name];
    const variable = this.variables.get(name);
    return !variable ? '' : variable.simple ? variable.value : this.expand(variable.value, local);
  }
  private async reference(inner: string, local: Record<string, string>): Promise<string> {
    const call = /^([a-z][a-z-]*)\s+([\s\S]*)$/.exec(inner);
    if (call) {
      const args: string[] = [''];
      let depth = 0;
      for (const c of call[2]) {
        if (c === '(' || c === '{') depth++;
        if (c === ')' || c === '}') depth--;
        if (c === ',' && !depth) args.push('');
        else args[args.length - 1] += c;
      }
      const got = await this.call(call[1], args, local);
      if (got !== null) return got;
    }
    const name = await this.expand(inner, local);
    const change = /^([^:]+):([^=]*)=(.*)$/.exec(name);
    if (change) {
      const [from, to] = change[2].includes('%')
        ? [change[2], change[3]]
        : [`%${change[2]}`, `%${change[3]}`];
      return this.patsubst(from, to, await this.value(change[1], local));
    }
    const auto = /^([@<^+*?%])([DF])$/.exec(name);
    if (auto)
      return words(local[auto[1]] ?? '')
        .map((w) =>
          auto[2] === 'F' ? w.replace(/^.*\//, '') : w.includes('/') ? w.replace(/\/[^/]*$/, '') : '.'
        )
        .join(' ');
    return this.value(name, local);
  }
  private patsubst(from: string, to: string, text: string): string {
    return words(text)
      .map((w) => {
        const stem = like(from, w);
        return stem === null ? w : from.includes('%') ? to.replace('%', stem) : to;
      })
      .join(' ');
  }
  private async call(name: string, raw: string[], local: Record<string, string>): Promise<string | null> {
    const arg = async (i: number): Promise<string> => this.expand(raw[i] ?? '', local);
    const rest = async (i: number): Promise<string> => this.expand(raw.slice(i).join(','), local);
    const each = async (i: number, f: (w: string) => string): Promise<string> =>
      words(await rest(i))
        .map(f)
        .join(' ');
    switch (name) {
      case 'shell': {
        let text = '';
        const status = await this.p.exec([await this.value('SHELL', local), '-c', await rest(0)], {
          cwd: this.dir,
          stdin: new TextReader(''),
          stdout: new CallbackWriter((t) => void (text += t))
        });
        this.variables.set('.SHELLSTATUS', { value: String(status), simple: true });
        return text.replace(/\n+$/, '').replace(/\n/g, ' ');
      }
      case 'wildcard': {
        return (await Promise.all(words(await rest(0)).map((w) => matchPaths(w, this.p.fs, this.dir))))
          .flat()
          .join(' ');
      }
      case 'subst':
        return (await rest(2)).split(await arg(0)).join(await arg(1));
      case 'patsubst':
        return this.patsubst((await arg(0)).trim(), (await arg(1)).trim(), await rest(2));
      case 'strip':
        return words(await rest(0)).join(' ');
      case 'findstring':
        return (await rest(1)).includes(await arg(0)) ? await arg(0) : '';
      case 'filter':
      case 'filter-out': {
        const patterns = words(await arg(0));
        return words(await rest(1))
          .filter((w) => patterns.some((t) => like(t, w) !== null) === (name === 'filter'))
          .join(' ');
      }
      case 'sort':
        return [...new Set(words(await rest(0)))].sort().join(' ');
      case 'word':
        return words(await rest(1))[Number(await arg(0)) - 1] ?? '';
      case 'wordlist':
        return words(await rest(2))
          .slice(Number(await arg(0)) - 1, Number(await arg(1)))
          .join(' ');
      case 'words':
        return String(words(await rest(0)).length);
      case 'firstword':
        return words(await rest(0))[0] ?? '';
      case 'lastword':
        return words(await rest(0)).at(-1) ?? '';
      case 'dir':
        return each(0, (w) => (w.includes('/') ? w.replace(/[^/]*$/, '') : './'));
      case 'notdir':
        return each(0, (w) => w.replace(/^.*\//, ''));
      case 'suffix':
        return each(0, (w) => /\.[^./]*$/.exec(w)?.[0] ?? '');
      case 'basename':
        return each(0, (w) => w.replace(/\.[^./]*$/, ''));
      case 'addsuffix': {
        const add = await arg(0);
        return each(1, (w) => w + add);
      }
      case 'addprefix': {
        const add = await arg(0);
        return each(1, (w) => add + w);
      }
      case 'join': {
        const [a, b] = [words(await arg(0)), words(await arg(1))];
        return Array.from(
          { length: Math.max(a.length, b.length) },
          (_, i) => (a[i] ?? '') + (b[i] ?? '')
        ).join(' ');
      }
      case 'abspath':
      case 'realpath':
        return each(0, (w) => (w.startsWith('/') ? w : `${this.dir}/${w}`).replace(/\/\.(?=\/|$)/g, ''));
      case 'if':
        return (await arg(0)).trim() ? arg(1) : rest(2);
      case 'or':
        for (let i = 0; i < raw.length; i++) if ((await arg(i)).trim()) return arg(i);
        return '';
      case 'and':
        for (let i = 0; i < raw.length; i++) if (!(await arg(i)).trim()) return '';
        return arg(raw.length - 1);
      case 'foreach': {
        const [variable, list] = [(await arg(0)).trim(), words(await arg(1))];
        const out: string[] = [];
        for (const w of list)
          out.push(await this.expand(raw.slice(2).join(','), { ...local, [variable]: w }));
        return out.join(' ');
      }
      case 'call': {
        const [which] = [(await arg(0)).trim()];
        const args: Record<string, string> = { ...local, '0': which };
        for (let i = 1; i < raw.length; i++) args[String(i)] = await arg(i);
        return this.expand(this.get(which) ?? '', args);
      }
      case 'value':
        return this.get((await arg(0)).trim()) ?? '';
      case 'origin':
        return this.variables.has((await arg(0)).trim()) ? 'file' : 'undefined';
      case 'eval':
        await this.read(await rest(0));
        return '';
      case 'info':
        this.p.line(await rest(0));
        return '';
      case 'warning':
        this.p.err(`${this.file}: ${await rest(0)}\n`);
        return '';
      case 'error':
        throw new Fatal(`${this.file}: *** ${await rest(0)}.  Stop.`, 2, false);
      default:
        return null;
    }
  }

  async read(text: string): Promise<void> {
    const lines = text.split('\n');
    const conditions: { on: boolean; was: boolean; outer: boolean }[] = [];
    const on = (): boolean => conditions.every((c) => c.on);
    let current: Rule[] = [];
    for (let i = 0; i < lines.length; i++) {
      const number = i + 1;
      let line = lines[i].replace(/\r$/, '');
      if (line.startsWith('\t') && current.length) {
        while (line.endsWith('\\') && i + 1 < lines.length) line += `\n${lines[++i].replace(/^\t/, '')}`;
        if (on()) for (const rule of current) rule.recipe.push(line.slice(1));
        continue;
      }
      while (/(^|[^\\])\\$/.test(line) && i + 1 < lines.length)
        line = `${line.slice(0, -1).trimEnd()} ${lines[++i].trim()}`;
      const bare = line
        .replace(/(^|[^\\])#.*$/, '$1')
        .replace(/\\#/g, '#')
        .trim();
      if (!bare) continue;
      const word = /^(\S+)\s*([\s\S]*)$/.exec(bare) as RegExpExecArray;
      const test = async (kind: string, rest: string): Promise<boolean> => {
        if (kind === 'ifdef' || kind === 'ifndef')
          return !!this.get(await this.expand(rest)) === (kind === 'ifdef');
        const pair = /^\((.*)\)$/.exec(rest.trim());
        let sides: string[];
        if (pair) {
          let depth = 0;
          const at = [...pair[1]].findIndex((c) =>
            c === '(' ? (depth++, false) : c === ')' ? (depth--, false) : c === ',' && !depth
          );
          sides = [pair[1].slice(0, at), pair[1].slice(at + 1)];
        } else sides = [...rest.matchAll(/"([^"]*)"|'([^']*)'/g)].map((m) => m[1] ?? m[2]);
        const [a, b] = [
          (await this.expand(sides[0] ?? '')).trim(),
          (await this.expand(sides[1] ?? '')).trim()
        ];
        return (a === b) === (kind === 'ifeq');
      };
      if (/^if(n?eq|n?def)$/.test(word[1])) {
        const outer = on();
        const yes = outer && (await test(word[1], word[2]));
        conditions.push({ on: yes, was: yes, outer });
        continue;
      }
      if (word[1] === 'else') {
        const top = conditions.at(-1);
        if (!top) throw new Fatal(`${this.file}:${number}: *** extraneous 'else'.  Stop.`, 2, false);
        const more = /^(if\S+)\s*([\s\S]*)$/.exec(word[2]);
        top.on = false;
        top.on = top.outer && !top.was && (!more || (await test(more[1], more[2])));
        top.was ||= top.on;
        continue;
      }
      if (word[1] === 'endif') {
        if (!conditions.pop())
          throw new Fatal(`${this.file}:${number}: *** extraneous 'endif'.  Stop.`, 2, false);
        continue;
      }
      if (!on()) continue;
      const define = /^(?:export\s+|override\s+)?define\s+(\S+)/.exec(bare);
      if (define) {
        const body: string[] = [];
        while (++i < lines.length && !/^\s*endef\b/.test(lines[i])) body.push(lines[i]);
        this.variables.set(define[1], { value: body.join('\n'), simple: false });
        continue;
      }
      const include = /^(-|s)?include\s+([\s\S]+)$/.exec(bare);
      if (include) {
        for (const name of words(await this.expand(include[2]))) {
          const path = name.startsWith('/') ? name : `${this.dir}/${name}`;
          const more = await this.p.fs.readText(path).catch(() => null);
          if (more !== null) await this.read(more);
          else if (!include[1])
            throw new Fatal(
              `${this.file}:${number}: ${name}: No such file or directory\nmake: *** No rule to make target '${name}'.  Stop.`,
              2,
              false
            );
        }
        continue;
      }
      const set =
        /^(?:(export|override|private)\s+)*([\w.%/${}()-]+)\s*(:::=|::=|:=|\?=|\+=|!=|=)\s*([\s\S]*)$/.exec(
          bare
        );
      if (set && !/^[^=]*:[^=:]/.test(bare)) {
        current = [];
        await this.assign(await this.expand(set[2]), set[3], set[4]);
        continue;
      }
      if (/^(export|unexport|vpath|\.EXPORT_ALL_VARIABLES)\b/.test(bare)) continue;
      const full = await this.expand(bare.split(/;(.*)/s)[0]);
      const rule = /^([^:]+?)\s*(::?)\s*([\s\S]*)$/.exec(full);
      if (!rule) {
        if (!full.trim()) continue;
        throw new Fatal(`${this.file}:${number}: *** missing separator.  Stop.`, 2, false);
      }
      const inline = bare.split(/;(.*)/s)[1];
      const own = /^([\w.-]+)\s*(::?=|\+=|\?=|=)\s*([\s\S]*)$/.exec(rule[3]);
      if (own) {
        await this.assign(own[1], own[2], own[3]);
        continue;
      }
      const [before, after = ''] = rule[3].split('|');
      const targets = words(rule[1]);
      const needs = words(before);
      if (targets[0] === '.PHONY') {
        for (const n of needs) this.phony.add(n);
        current = [];
        continue;
      }
      if (targets[0] === '.SILENT') this.silent = true;
      if (targets.some((t) => t.includes('%'))) {
        const made = {
          targets,
          needs,
          after: words(after),
          recipe: inline?.trim() ? [inline.trim()] : [],
          line: number
        };
        this.patterns.unshift(made);
        current = [made];
        continue;
      }
      current = targets.map((target) => {
        const old = this.rules.get(target);
        const made: Rule = old ?? { needs: [], after: [], recipe: [], line: number };
        made.needs.push(...needs);
        made.after.push(...words(after));
        if (inline?.trim()) made.recipe = [inline.trim()];
        // A second recipe takes the place of the first.
        else if (old?.recipe.length && lines[i + 1]?.startsWith('\t')) {
          this.p.err(
            `${this.file}:${number}: warning: overriding recipe for target '${target}'\n${this.file}:${old.line}: warning: ignoring old recipe for target '${target}'\n`
          );
          made.recipe = [];
        }
        this.rules.set(target, made);
        if (!this.first && !/^\.[A-Z]/.test(target)) this.first = target;
        return made;
      });
    }
    if (conditions.length)
      throw new Fatal(`${this.file}:${lines.length}: *** missing 'endif'.  Stop.`, 2, false);
  }
  private async assign(name: string, how: string, value: string): Promise<void> {
    if (name in this.fixed) return;
    const old = this.variables.get(name);
    if (how === '?=' && old) return;
    if (how === '+=')
      this.variables.set(name, {
        value: `${old?.value ? `${old.value} ` : ''}${old?.simple ? await this.expand(value) : value}`,
        simple: !!old?.simple
      });
    else if (how === '!=')
      this.variables.set(name, { value: (await this.call('shell', [value], {})) ?? '', simple: true });
    else
      this.variables.set(name, {
        value: how.startsWith(':') ? await this.expand(value) : value,
        simple: how.startsWith(':')
      });
  }

  private async time(name: string): Promise<number | null> {
    return (
      (await this.p.fs.stat(name.startsWith('/') ? name : `${this.dir}/${name}`).catch(() => null))?.mtime ??
      null
    );
  }
  /** true when something was run for it. */
  build(target: string, from?: string): Promise<boolean> {
    let work = this.done.get(target);
    if (!work) {
      work = this.make(target, from);
      this.done.set(target, work);
      work.catch(() => undefined);
    }
    return work;
  }
  private async make(target: string, from?: string): Promise<boolean> {
    let rule: Rule | undefined = this.rules.get(target);
    let stem = '';
    if (!rule?.recipe.length && !this.phony.has(target))
      for (const pattern of this.patterns) {
        const hit = pattern.targets.map((t) => like(t, target)).find((s) => s !== null);
        if (hit === undefined || hit === null) continue;
        const needs = pattern.needs.map((n) => n.replace('%', hit));
        const fits = await Promise.all(
          needs.map(async (n) => this.rules.has(n) || (await this.time(n)) !== null)
        );
        if (!pattern.recipe.length || fits.includes(false)) continue;
        rule = { ...pattern, needs: [...needs, ...(rule?.needs ?? [])] };
        stem = hit;
        break;
      }
    if (!rule?.recipe.length && !this.phony.has(target)) {
      // What make knows by itself: objects and programs from C and C++.
      const base = target.replace(/\.o$/, '');
      for (const [ending, command] of [
        ['c', '$(COMPILE.c) -o $@ $<'],
        ['cc', '$(COMPILE.cc) -o $@ $<'],
        ['cpp', '$(COMPILE.cc) -o $@ $<']
      ])
        if (target.endsWith('.o') && (await this.time(`${base}.${ending}`)) !== null)
          rule = {
            needs: [`${base}.${ending}`, ...(rule?.needs ?? [])],
            after: [],
            recipe: [command],
            line: 0
          };
      if (!target.includes('.') && !rule?.recipe.length)
        for (const [ending, tool] of [
          ['c', '$(CC) $(CFLAGS) $(LDFLAGS)'],
          ['cc', '$(CXX) $(CXXFLAGS) $(LDFLAGS)'],
          ['cpp', '$(CXX) $(CXXFLAGS) $(LDFLAGS)']
        ])
          if ((await this.time(`${target}.${ending}`)) !== null)
            rule = {
              needs: [`${target}.${ending}`, ...(rule?.needs ?? [])],
              after: [],
              recipe: [`${tool} $^ $(LDLIBS) -o $@`],
              line: 0
            };
    }
    const old = this.phony.has(target) ? null : await this.time(target);
    if (!rule) {
      if (old !== null || this.phony.has(target)) return false;
      throw new Fatal(
        `make: *** No rule to make target '${target}'${from ? `, needed by '${from}'` : ''}.  Stop.`,
        2,
        false
      );
    }
    if (rule.recipe.length) this.made.add(target);
    const needs = [...new Set(rule.needs)];
    let stale = old === null || this.flags.always;
    const newer: string[] = [];
    for (const need of needs) {
      const ran = await this.build(need, target);
      const at = await this.time(need);
      if (ran || at === null || (old !== null && at > old)) {
        stale = true;
        newer.push(need);
      }
    }
    for (const need of rule.after) await this.build(need, target);
    if (!stale || !rule.recipe.length) return stale && (this.phony.has(target) || old === null);
    const local = {
      '@': target,
      '<': needs[0] ?? '',
      '^': needs.join(' '),
      '+': rule.needs.join(' '),
      '?': newer.join(' '),
      '*': stem,
      '|': rule.after.join(' ')
    };
    for (const [i, raw] of rule.recipe.entries()) {
      for (const command of (await this.expand(raw, local)).split(/(?<!\\)\n/)) {
        const prefix = /^[\s@+-]*/.exec(command)?.[0] ?? '';
        const text = command.slice(prefix.length);
        if (!text.trim()) continue;
        this.runs++;
        if (this.flags.dry || (!prefix.includes('@') && !this.silent && !this.flags.quiet)) this.p.line(text);
        if (this.flags.dry && !/\$\(MAKE\)|\$\{MAKE\}/.test(raw)) continue;
        const status = await this.p.exec([await this.expand('$(SHELL)'), '-c', text], {
          cwd: this.dir,
          env: { ...this.p.env, MAKELEVEL: String(this.flags.level + 1), MAKEFLAGS: '' }
        });
        if (!status) continue;
        if (prefix.includes('-'))
          this.p.err(
            `make${this.flags.level ? `[${this.flags.level}]` : ''}: [${this.file}:${rule.line + i + 1}: ${target}] Error ${status} (ignored)\n`
          );
        else
          throw new Fatal(
            `make${this.flags.level ? `[${this.flags.level}]` : ''}: *** [${this.file}:${rule.line + i + 1}: ${target}] Error ${status}`,
            2,
            false
          );
      }
    }
    return true;
  }

  async run(targets: string[]): Promise<number> {
    const wanted = targets.length ? targets : this.first ? [this.first] : [];
    if (!wanted.length) throw new Fatal('make: *** No targets.  Stop.', 2, false);
    let status = 0;
    for (const target of wanted) {
      try {
        const before = this.runs;
        await this.build(target);
        if (this.runs === before)
          this.p.line(
            `make: ${this.made.has(target) || !this.rules.has(target) ? `'${target}' is up to date` : `Nothing to be done for '${target}'`}.`
          );
      } catch (error) {
        if (!this.flags.keep) throw error;
        if (error instanceof Fatal) this.p.err(`${error.message}\n`);
        status = 2;
      }
    }
    return status;
  }
}

export const make: Program = async (p) => {
  const { opts, all, rest } = options(
    p,
    'C:f:j::l::nskBiwpqtve',
    {
      'directory:': 'C',
      'file:': 'f',
      'makefile:': 'f',
      'jobs?': 'j',
      'dry-run': 'n',
      'just-print': 'n',
      silent: 's',
      quiet: 's',
      'keep-going': 'k',
      'always-make': 'B',
      'ignore-errors': 'i',
      version: 'v',
      'no-print-directory': 'npd',
      'print-directory': 'w',
      'load-average?': 'l',
      'output-sync?': 'x'
    },
    { status: 2 }
  );
  if (opts.v)
    return p.line(
      'GNU Make 4.3\nBuilt for x86_64-pc-linux-gnu\nCopyright (C) 1988-2020 Free Software Foundation, Inc.\nLicense GPLv3+: GNU GPL version 3 or later <http://gnu.org/licenses/gpl.html>\nThis is free software: you are free to change and redistribute it.\nThere is NO WARRANTY, to the extent permitted by law.'
    );
  let dir = p.cwd;
  for (const into of all.C ?? [])
    dir = into.startsWith('/') ? into : `${dir}/${into}`.replace(/\/\.(?=\/|$)/g, '');
  if (opts.C && !(await p.fs.isDir(p.path(dir))))
    throw new Fatal(`make: *** ${String(opts.C)}: No such file or directory.  Stop.`, 2, false);
  dir = p.path(dir);
  const fixed: Record<string, string> = {};
  // `make -j 8 all`: a number behind -j is the number of jobs.
  const words = rest.filter((w, i) => !(opts.j === true && i === 0 && /^\d+$/.test(w)));
  const targets = words.filter((w) => {
    const set = /^([\w.-]+)(:?=)(.*)$/.exec(w);
    if (set) fixed[set[1]] = set[3];
    return !set;
  });
  const level = Number(p.env.MAKELEVEL ?? 0);
  const make = new Make(
    p,
    dir,
    { dry: !!opts.n, quiet: !!opts.s, keep: !!opts.k, always: !!opts.B, level },
    fixed
  );
  let text: string | null = null;
  for (const name of typeof opts.f === 'string' ? [opts.f] : ['GNUmakefile', 'makefile', 'Makefile']) {
    text =
      name === '-'
        ? await p.stdin.text()
        : await p.fs.readText(name.startsWith('/') ? name : `${dir}/${name}`).catch(() => null);
    make.file = name;
    if (text !== null) break;
  }
  if (text === null)
    throw new Fatal(
      typeof opts.f === 'string'
        ? `make: ${opts.f}: No such file or directory\nmake: *** No rule to make target '${opts.f}'.  Stop.`
        : targets.length
          ? `make: *** No rule to make target '${targets[0]}'.  Stop.`
          : 'make: *** No targets specified and no makefile found.  Stop.',
      2,
      false
    );
  const announce = (!!opts.C || level > 0 || !!opts.w) && !opts.npd && !opts.s;
  const me = level ? `make[${level}]` : 'make';
  if (announce) p.line(`${me}: Entering directory '${dir}'`);
  try {
    await make.read(text);
    return await make.run(targets);
  } finally {
    if (announce) p.line(`${me}: Leaving directory '${dir}'`);
  }
};
