import { reason } from '../host/errors';
import { Fatal } from '../host/proc';
import { Toolbox } from './tools';
import type { Proc, Program } from '../host/proc';
import type { Cell, Ran, Rows } from './tools';

/* sqlite3: the real SQLite in a worker. What is here is its command line: splitting input, modes, dot commands. */

const VERSION =
  '3.45.1 2024-01-30 16:01:20 e876e51a0ed5c5b3126f52e532044363a014bc594cfefa87ffb5b82257ccalt1 (64-bit)';
const HELP = `.backup FILE             Save the database to FILE
.changes on|off          Show number of rows changed by SQL
.databases               List names and files of attached databases
.dump ?TABLE?            Render database content as SQL
.echo on|off             Turn command echo on or off
.exit                    Exit this program
.headers on|off          Turn display of headers on or off
.help                    Show help text
.import FILE TABLE       Import data from FILE into TABLE
.indexes ?TABLE?         Show names of indexes
.mode MODE               Set output mode: box column csv html insert json line list markdown quote table tabs
.nullvalue STRING        Use STRING in place of NULL values
.once FILE               Output for the next SQL command only to FILE
.open FILE               Close existing database and reopen FILE
.output ?FILE?           Send output to FILE or stdout if FILE is omitted
.print STRING...         Print literal STRING
.quit                    Stop interpreting input stream, exit if primary.
.read FILE               Read input from FILE
.schema ?PATTERN?        Show the CREATE statements matching PATTERN
.separator COL ?ROW?     Change the column separators
.show                    Show the current values for various settings
.tables ?TABLE?          List names of tables matching LIKE pattern TABLE
.timer on|off            Turn SQL timer on or off`;

/** One statement after the other. The last part is what still misses its semicolon. */
export function splitSql(text: string): { statements: string[]; open: string } {
  const statements: string[] = [];
  let from = 0;
  let trigger = false;
  const token =
    /'(?:[^']|'')*'|"(?:[^"]|"")*"|`[^`]*`|\[[^\]]*\]|--[^\n]*|\/\*[\s\S]*?\*\/|['"`[]|\/\*|;|[A-Za-z_]\w*/g;
  let before = '';
  let depth = 0;
  for (let m = token.exec(text); m; m = token.exec(text)) {
    const word = m[0].toUpperCase();
    if (/^(['"`[]|\/\*)$/.test(word)) break;
    if (/^(--|\/\*)/.test(word)) continue;
    if (word === 'TRIGGER' && /^\s*(--.*\n\s*)*CREATE\b/i.test(text.slice(from))) trigger = true;
    if (word === 'CASE') depth++;
    if (word === 'END' && depth) [depth, before] = [depth - 1, ''];
    else if (word === ';' && (!trigger || before === 'END')) {
      statements.push(text.slice(from, m.index + 1).trim());
      from = m.index + 1;
      trigger = false;
      before = '';
    } else before = word;
  }
  return { statements: statements.filter((s) => s !== ';'), open: text.slice(from) };
}

export const shown = (value: Cell, missing = ''): string => {
  if (value === null) return missing;
  if (value instanceof Uint8Array) return new TextDecoder().decode(value);
  if (typeof value !== 'number') return String(value);
  if (!Number.isFinite(value)) return value > 0 ? 'Inf' : '-Inf';
  const text = String(Number(value.toPrecision(15)));
  return /^-?\d+$/.test(text) ? `${text}.0` : text;
};
const quoted = (value: Cell): string => {
  if (value === null) return 'NULL';
  if (typeof value === 'string') return `'${value.replaceAll("'", "''")}'`;
  if (value instanceof Uint8Array)
    return `X'${Array.from(value, (b) => b.toString(16).padStart(2, '0')).join('')}'`;
  return shown(value);
};
const nameOf = (text: string): string => `"${text.replaceAll('"', '""')}"`;

interface Settings {
  mode: string;
  header: boolean;
  separator: string;
  missing: string;
  table: string;
}
export function table(rows: Rows, { mode, header, separator, missing, table: into }: Settings): string {
  const { columns, values } = rows;
  if (!values.length && mode !== 'json') return '';
  const cells = values.map((row) => row.map((v) => shown(v, missing)));
  if (mode === 'line') {
    const width = Math.max(5, ...columns.map((c) => c.length));
    return cells
      .map((row) => row.map((v, i) => `${columns[i].padStart(width)} = ${v}\n`).join(''))
      .join('\n');
  }
  if (mode === 'json') {
    if (!values.length) return '';
    const one = (v: Cell): string => {
      if (v === null) return 'null';
      return typeof v === 'string' || v instanceof Uint8Array ? JSON.stringify(shown(v)) : shown(v);
    };
    return `[${values.map((row) => `{${row.map((v, i) => `${JSON.stringify(columns[i])}:${one(v)}`).join(',')}}`).join(',\n')}]\n`;
  }
  if (mode === 'insert')
    return values.map((row) => `INSERT INTO ${into} VALUES(${row.map(quoted).join(',')});\n`).join('');
  if (mode === 'quote')
    return [...(header ? [columns.map((c) => quoted(c))] : []), ...values.map((row) => row.map(quoted))]
      .map((row) => `${row.join(',')}\n`)
      .join('');
  if (mode === 'html') {
    const row = (tag: string, all: string[]): string =>
      `<TR>${all.map((v) => `<${tag}>${v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</${tag}>\n`).join('')}</TR>\n`;
    return (header ? row('TH', columns) : '') + cells.map((c) => row('TD', c)).join('');
  }
  if (/^(column|table|box|markdown)$/.test(mode)) {
    const widths = columns.map((c, i) => Math.max(c.length, ...cells.map((row) => row[i].length)));
    const pad = (row: string[]): string[] => row.map((v, i) => v.padEnd(widths[i]));
    if (mode === 'column')
      return `${header ? `${pad(columns).join('  ')}\n${widths.map((w) => '-'.repeat(w)).join('  ')}\n` : ''}${cells.map((c) => `${pad(c).join('  ')}\n`).join('')}`;
    const bars = mode === 'box' ? '│' : '|';
    const line = ([left, middle, right]: string, dash: string): string =>
      `${left}${widths.map((w) => dash.repeat(w + 2)).join(middle)}${right}\n`;
    const row = (c: string[]): string => `${bars} ${pad(c).join(` ${bars} `)} ${bars}\n`;
    const body = cells.map(row).join('');
    if (mode === 'markdown') return row(columns) + line('|||', '-') + body;
    return mode === 'box'
      ? line('┌┬┐', '─') + row(columns) + line('├┼┤', '─') + body + line('└┴┘', '─')
      : line('+++', '-') + row(columns) + line('+++', '-') + body + line('+++', '-');
  }
  const csv = (v: string): string =>
    mode === 'csv' && /[",\n\r ]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v;
  return [...(header ? [columns] : []), ...cells].map((row) => `${row.map(csv).join(separator)}\n`).join('');
}

/** Fields of a CSV or another separated text. */
function fields(text: string, separator: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let at = 0;
  while (at < text.length) {
    let value = '';
    if (text[at] === '"') {
      for (at++; at < text.length; at++) {
        if (text[at] !== '"') value += text[at];
        else if (text[at + 1] === '"') value += text[at++];
        else break;
      }
      at++;
    } else
      while (at < text.length && text[at] !== '\n' && !text.startsWith(separator, at)) value += text[at++];
    row.push(value.replace(/\r$/, ''));
    if (text.startsWith(separator, at)) {
      at += separator.length;
      if (at >= text.length) row.push('');
      continue;
    }
    if (text[at] === '\r') at++;
    at++;
    rows.push(row);
    row = [];
  }
  if (row.length) rows.push(row);
  return rows;
}

/** What may have changed the file. Everything else leaves it alone. */
const WRITES = /\b(INSERT|UPDATE|DELETE|REPLACE|CREATE|DROP|ALTER|VACUUM|REINDEX|PRAGMA|COMMIT|END)\b/i;

class Session {
  readonly settings: Settings = { mode: 'list', header: false, separator: '|', missing: '', table: 'table' };
  bail = false;
  readonly = false;
  echo = false;
  changes = false;
  timer = false;
  failed = false;
  private into: { path: string; once: boolean } | null = null;
  private inside = false;
  private readonly tools: Toolbox;

  constructor(
    private readonly p: Proc,
    private file: string
  ) {
    this.tools = new Toolbox(p);
  }
  close(): void {
    this.tools.close();
  }
  async open(file = this.file): Promise<void> {
    this.file = file;
    const path = this.p.path(file);
    let open: Uint8Array | null = null;
    if (file !== ':memory:' && file && (await this.p.fs.exists(path))) {
      if ((await this.p.fs.stat(`${path}-wal`))?.size)
        throw new Fatal('Error: database is locked by the program that is writing to it', 5, false);
      open = await this.p.fs.read(path).catch((error: unknown) => {
        throw new Fatal(`Error: unable to open database "${file}": ${reason(error)}`, 1, false);
      });
      // A database in WAL mode whose log is empty is complete, but only a real file system may open it as one.
      if (open.length > 19 && open[18] === 2) {
        open = open.slice();
        open[18] = open[19] = 1;
      }
      if (!open.length) open = null;
    }
    try {
      await this.tools.run('sqlite', { open });
    } catch (error) {
      if (error instanceof Fatal) throw error;
      throw new Fatal(
        `Error: ${/not a database/.test(String(error)) ? 'in prepare, file is not a database (26)' : `unable to open database "${file}": ${(error as Error).message}`}`,
        1,
        false
      );
    }
  }
  private async ask(statements: string[], bail = this.bail): Promise<Ran[]> {
    if (this.readonly && statements.some((s) => WRITES.test(s) && !/^\s*(SELECT|PRAGMA)/i.test(s)))
      return [{ problem: 'attempt to write a readonly database (8)', stepping: true }];
    return (await this.tools.run('sqlite', { statements, bail })).ran;
  }
  async rows(sql: string): Promise<Rows> {
    const [{ rows, problem }] = await this.ask([sql]);
    if (problem) throw new Fatal(`Error: ${problem}`, 1, false);
    return rows ?? { columns: [], values: [] };
  }
  /** Writes the file as it is after these statements, unless a transaction is still open. */
  private async keep(statements: string[]): Promise<void> {
    for (const one of statements) {
      if (/^\s*(BEGIN|SAVEPOINT)\b/i.test(one)) this.inside = true;
      if (/^\s*(COMMIT|END|ROLLBACK|RELEASE)\b/i.test(one)) this.inside = false;
    }
    if (this.inside || !this.file || this.file === ':memory:' || this.readonly) return;
    if (!statements.some((s) => WRITES.test(s))) return;
    const { bytes } = await this.tools.run('sqlite', { save: true });
    if (bytes) await this.p.fs.write(this.p.path(this.file), bytes);
  }
  private async print(text: string): Promise<void> {
    if (!this.into) return this.p.out(text);
    if (text) await this.p.fs.append(this.into.path, text);
  }
  /** `where`: how the program says that a statement of an argument, or of a line of a script, is wrong. */
  async execute(
    statements: string[],
    where: (problem: string, stepping: boolean) => string
  ): Promise<boolean> {
    if (!statements.length) return true;
    const start = performance.now();
    if (this.echo) this.p.line(statements.join('\n'));
    const ran = await this.ask(statements);
    let good = true;
    for (const { rows, problem, stepping, changed } of ran) {
      if (rows) await this.print(table(rows, this.settings));
      if (problem !== undefined) {
        this.p.err(`${where(problem, !!stepping)}\n`);
        good = false;
        this.failed = true;
      } else if (this.changes) await this.print(`changes: ${changed ?? 0}\n`);
    }
    if (this.into?.once) this.into = null;
    await this.keep(statements);
    if (this.timer)
      this.p.line(
        `Run Time: real ${((performance.now() - start) / 1000).toFixed(3)} user 0.000000 sys 0.000000`
      );
    return good;
  }

  /** A line that starts with a dot. False ends the program. */
  async dot(line: string): Promise<boolean> {
    const words = [...line.slice(1).matchAll(/"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+)/g)].map(
      ([, double, single, plain]) =>
        double?.replace(/\\(.)/g, (_, c: string) => ({ t: '\t', n: '\n' })[c] ?? c) ??
        single ??
        plain.replace(/^\\t$/, '\t')
    );
    const [verb = '', ...args] = words;
    const { settings, p } = this;
    const on = /^(on|yes|1|true)$/i.test(args[0] ?? '');
    const like = args[0] ? ` AND name LIKE ${quoted(args[0])}` : '';
    const verbs: Record<string, () => Promise<void> | void> = {
      help: () => this.print(`${HELP}\n`),
      headers: () => void (settings.header = on),
      echo: () => void (this.echo = on),
      bail: () => void (this.bail = on),
      changes: () => void (this.changes = on),
      timer: () => void (this.timer = on),
      nullvalue: () => void (settings.missing = args[0] ?? ''),
      separator: () => void (settings.separator = args[0] ?? '|'),
      width: () => undefined,
      print: () => this.print(`${args.join(' ')}\n`),
      mode: () => this.mode(args[0] ?? 'list', args[1]),
      show: () =>
        this.print(
          `        echo: ${this.echo ? 'on' : 'off'}\n     headers: ${settings.header ? 'on' : 'off'}\n        mode: ${settings.mode}\n   nullvalue: "${settings.missing}"\ncolseparator: ${JSON.stringify(settings.separator)}\n    filename: ${this.file || ':memory:'}\n`
        ),
      databases: () =>
        this.print(
          `main: ${this.file && this.file !== ':memory:' ? p.path(this.file) : '""'} ${this.readonly ? 'r/o' : 'r/w'}\n`
        ),
      tables: async () => {
        const { values } = await this.rows(
          `SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%'${like} ORDER BY 1`
        );
        const names = values.map(([v]) => shown(v));
        const width = Math.max(0, ...names.map((n) => n.length)) + 2;
        const across = Math.max(1, Math.floor(80 / width));
        const down = Math.ceil(names.length / across);
        for (let i = 0; i < down; i++)
          await this.print(
            `${Array.from({ length: across }, (_, k) => names[i + k * down] ?? '')
              .map((n) => n.padEnd(width))
              .join('')
              .trimEnd()}\n`
          );
      },
      indexes: async () => {
        const { values } = await this.rows(
          `SELECT name FROM sqlite_master WHERE type='index'${args[0] ? ` AND tbl_name LIKE ${quoted(args[0])}` : ''} ORDER BY 1`
        );
        await this.print(values.map(([v]) => `${shown(v)}\n`).join(''));
      },
      schema: async () => {
        const { values } = await this.rows(
          `SELECT sql FROM sqlite_master WHERE sql IS NOT NULL${args[0] ? ` AND tbl_name LIKE ${quoted(args[0])}` : ''} ORDER BY tbl_name, type DESC, name`
        );
        await this.print(values.map(([v]) => `${shown(v)};\n`).join(''));
      },
      dump: async () => {
        await this.print('PRAGMA foreign_keys=OFF;\nBEGIN TRANSACTION;\n');
        const { values } = await this.rows(
          `SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'${like} ORDER BY rowid`
        );
        for (const [name, sql] of values.map((row) => row.map((v) => shown(v)))) {
          await this.print(`${sql};\n`);
          const { values: rows } = await this.rows(`SELECT * FROM ${nameOf(name)}`);
          const plain = /^[A-Za-z_]\w*$/.test(name) ? name : nameOf(name);
          await this.print(
            rows.map((r) => `INSERT INTO ${plain} VALUES(${r.map(quoted).join(',')});\n`).join('')
          );
        }
        const rest = await this.rows(
          `SELECT sql FROM sqlite_master WHERE type IN ('index','trigger','view') AND sql IS NOT NULL${args[0] ? ` AND tbl_name LIKE ${quoted(args[0])}` : ''}`
        );
        await this.print(`${rest.values.map(([v]) => `${shown(v)};\n`).join('')}COMMIT;\n`);
      },
      read: async () => {
        await this.script(
          await p.fs.readText(p.path(args[0] ?? '')).catch((error: unknown) => {
            throw new Fatal(`Error: cannot open "${args[0]}": ${reason(error)}`, 1, false);
          })
        );
      },
      output: async () => {
        this.into = args[0] && args[0] !== 'stdout' ? { path: p.path(args[0]), once: false } : null;
        if (this.into) await p.fs.write(this.into.path, '');
      },
      once: async () => {
        this.into = { path: p.path(args[0] ?? ''), once: true };
        await p.fs.write(this.into.path, '');
      },
      open: () => this.open(args.at(-1) ?? ''),
      backup: async () => {
        const { bytes } = await this.tools.run('sqlite', { save: true });
        if (bytes) await p.fs.write(p.path(args.at(-1) ?? ''), bytes);
      },
      import: () => this.import(args)
    };
    if (/^(quit|exit|q)$/.test(verb)) return false;
    const names = Object.keys(verbs).filter((v) => v === verb || (verb.length > 1 && v.startsWith(verb)));
    const run =
      verbs[
        names.includes(verb) ? verb : verb === 'save' ? 'backup' : verb === 'header' ? 'headers' : names[0]
      ];
    if (!run) {
      p.err(`Error: unknown command or invalid arguments:  "${verb}". Enter ".help" for help\n`);
      this.failed = true;
    } else
      try {
        await run();
      } catch (error) {
        if (!(error instanceof Fatal)) throw error;
        p.err(`${error.message}\n`);
        this.failed = true;
      }
    return true;
  }
  mode(name: string, into?: string): void {
    const full = [
      'box',
      'column',
      'csv',
      'html',
      'insert',
      'json',
      'line',
      'list',
      'markdown',
      'quote',
      'table',
      'tabs'
    ].find((m) => m === name || (name.length > 2 && m.startsWith(name.replace(/s$/, ''))));
    if (!full)
      throw new Fatal(
        'Error: mode should be one of: ascii box column csv html insert json line list markdown qbox quote table tabs tcl',
        1,
        false
      );
    const { settings } = this;
    settings.mode = full === 'tabs' ? 'list' : full;
    settings.separator =
      full === 'csv' ? ',' : full === 'tabs' ? '\t' : full === 'list' ? '|' : settings.separator;
    if (/^(column|table|box|markdown)$/.test(full)) settings.header = true;
    settings.table = into ?? 'table';
  }
  private async import(args: string[]): Promise<void> {
    const words = args.filter((a) => !/^-?-(csv|ascii|v)$/.test(a));
    const skip = words[0] === '--skip' ? Number(words.splice(0, 2)[1]) : 0;
    const [file, name] = words;
    if (!name) throw new Fatal('ERROR: missing TABLE argument. Usage:\n.import FILE TABLE', 1, false);
    const text = await this.p.fs.readText(this.p.path(file)).catch(() => {
      throw new Fatal(`Error: cannot open "${file}"`, 1, false);
    });
    const comma = args.length > words.length + (skip ? 2 : 0) || this.settings.mode === 'csv';
    const rows = fields(text, comma ? ',' : this.settings.separator).slice(skip);
    const { values } = await this.rows(`SELECT count(*) FROM pragma_table_info(${quoted(name)})`);
    const statements = ['BEGIN'];
    let width = Number(values[0][0]);
    if (!width) {
      const columns = rows.shift() ?? [];
      width = columns.length;
      statements.push(
        `CREATE TABLE ${nameOf(name)}(\n${columns.map((c) => `${nameOf(c)} TEXT`).join(', ')})`
      );
    }
    for (const row of rows)
      statements.push(
        `INSERT INTO ${nameOf(name)} VALUES(${Array.from({ length: width }, (_, i) => (row[i] === undefined ? 'NULL' : quoted(row[i]))).join(',')})`
      );
    await this.execute([...statements, 'COMMIT'], (problem) => `${file}: INSERT failed: ${problem}`);
  }
  /** False when the script ended the program. */
  async script(text: string): Promise<boolean> {
    let open = '';
    let ready: string[] = [];
    let line = 0;
    let began = 1;
    const flush = async (): Promise<boolean> => {
      const good = await this.execute(
        ready,
        (problem, stepping) => `${stepping ? 'Runtime' : 'Parse'} error near line ${began}: ${problem}`
      );
      ready = [];
      return good || !this.bail;
    };
    for (const raw of text.split('\n')) {
      line++;
      if (!open.trim() && raw.startsWith('.')) {
        if (!(await flush()) || !(await this.dot(raw))) return false;
        continue;
      }
      if (!open.trim()) began = line;
      open += `${raw}\n`;
      if (!raw.includes(';')) continue;
      const parts = splitSql(open);
      ready.push(...parts.statements);
      open = parts.open;
      // Many small ones go together; one at a time only where the number of the line matters.
      if (ready.length > 500 && !(await flush())) return false;
    }
    if (splitSql(`${open};`).statements.some((s) => s.replace(/--.*|\/\*[\s\S]*?\*\/|[;\s]/g, '')))
      ready.push(open);
    return flush();
  }
  async talk(): Promise<void> {
    const { p } = this;
    p.line(
      `SQLite version ${VERSION.slice(0, 26)}\nEnter ".help" for usage hints.${this.file ? '' : '\nConnected to a transient in-memory database.\nUse ".open FILENAME" to reopen on a persistent database.'}`
    );
    let open = '';
    for (;;) {
      const line = await p.ask(open ? '   ...> ' : 'sqlite> ');
      if (line === null) return;
      if (!open && line.startsWith('.')) {
        if (!(await this.dot(line))) return;
        continue;
      }
      open += `${line}\n`;
      const parts = splitSql(open);
      open = parts.open.trim() ? parts.open : '';
      await this.execute(
        parts.statements,
        (problem, stepping) => `${stepping ? 'Runtime' : 'Parse'} error: ${problem}`
      );
    }
  }
}

export const sqlite3: Program = async (p) => {
  const words: string[] = [];
  const first: ((s: Session) => Promise<unknown> | void)[] = [];
  for (let i = 0; i < p.args.length; i++) {
    const flag = p.args[i].startsWith('-') ? p.args[i].replace(/^--?/, '') : '';
    if (!flag) words.push(p.args[i]);
    else if (flag === 'version') return p.line(VERSION);
    else if (/^(csv|json|column|line|list|box|table|markdown|html|quote|tabs)$/.test(flag))
      first.push((s) => s.mode(flag));
    else if (flag === 'header') first.push((s) => void (s.settings.header = true));
    else if (flag === 'noheader') first.push((s) => void (s.settings.header = false));
    else if (flag === 'bail') first.push((s) => void (s.bail = true));
    else if (flag === 'echo') first.push((s) => void (s.echo = true));
    else if (flag === 'readonly') first.push((s) => void (s.readonly = true));
    else if (/^(batch|interactive|safe|nofollow)$/.test(flag)) continue;
    else if (/^(separator|nullvalue|cmd|init)$/.test(flag)) {
      const value = p.args[++i] ?? '';
      if (flag === 'separator') first.push((s) => void (s.settings.separator = value));
      if (flag === 'nullvalue') first.push((s) => void (s.settings.missing = value));
      if (flag === 'cmd') first.push((s) => s.script(value));
      if (flag === 'init') first.push(async (s) => s.script(await p.textOf(value)));
    } else throw new Fatal(`Error: unknown option: ${p.args[i]}\nUse -help for a list of options.`, 1, false);
  }
  const [file = '', ...commands] = words;
  const session = new Session(p, file);
  try {
    await session.open();
    for (const step of first) await step(session);
    for (const command of commands) {
      if (command.trimStart().startsWith('.')) {
        if (!(await session.dot(command.trim()))) return session.failed ? 1 : 0;
        if (session.failed) return 1;
        continue;
      }
      const { statements, open } = splitSql(command);
      const good = await session.execute(
        open.trim() ? [...statements, open] : statements,
        (problem, stepping) => `Error: ${stepping ? 'stepping' : 'in prepare'}, ${problem}`
      );
      if (!good) return 1;
    }
    if (commands.length) return 0;
    if (p.stdin.isTty) return await session.talk();
    await session.script(await p.race(p.stdin.text()));
    return session.failed ? 1 : 0;
  } finally {
    session.close();
  }
};
