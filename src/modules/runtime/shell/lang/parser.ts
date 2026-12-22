import { unescape } from './escapes';
import type {
  Assign,
  Command,
  CompoundCommand,
  Cond,
  Item,
  Part,
  Pipeline,
  Redirect,
  Script,
  Statement,
  VarPart,
  Word
} from './ast';

export { unescapeAnsi } from './escapes';

export class SyntaxProblem extends Error {
  constructor(
    message: string,
    /** More input could complete it (open quote, `if` without `fi`): ask for another line. */
    readonly incomplete = false,
    readonly line = 1,
    /** What bash writes under the message: mostly the line it is about. */
    readonly notes: string[] = [],
    /** The line that would end the here-document being typed. */
    readonly waitsFor?: string
  ) {
    super(message);
  }
}

export interface ParseOptions {
  /** Line number of the first line. */
  line?: number;
  /** Names replaced where a command is expected. */
  aliases?: ReadonlyMap<string, string>;
  /** More lines may come: an unfinished here-document is a reason to ask, not to take what is there. */
  open?: boolean;
  /** Things bash only mentions: a here-document that ends with the file. */
  warn?: (message: string, line: number) => void;
}

const META = new Set([' ', '\t', '\n', ';', '&', '|', '<', '>', '(', ')']);
const ENDS = new Set(['then', 'elif', 'else', 'fi', 'do', 'done', 'esac', '}']);
const DECLARES = /^(declare|typeset|local|export|readonly|alias|eval|let)$/;
const PLAIN = /[^ \t\n;&|<>()\\'"$`?*+@!]+/y;
const INNER = /[^\\"$`]+/y;
const BARE = /[^ \t\n;&|<>()'"$`\\]+/y;
const NAME = /[A-Za-z_][A-Za-z0-9_]*/y;
const PARAM = /[A-Za-z_][A-Za-z0-9_]*|[0-9@*#?$!-]/y;
const BRACED = /[A-Za-z_][A-Za-z0-9_]*|[0-9]+|[@*#?$!-]/y;
const REDIRECT =
  /(?:([0-9]+)|\{([A-Za-z_][A-Za-z0-9_]*(?:\[[^\]\n]*\])?)\}|(&)(?=>))?(<<<|<<-|<<|<>|<&|>>|>&|>\||<|>)/y;
const OPERATOR = /:[-=?+]|:|##?|%%?|\/\/|\/#|\/%|\/|\^\^?|,,?|[-=?+]|@[UuLQEPAKak]/y;

export const lit = (v: string, q = false): Part => ({ t: 'lit', v, q });
export const wordOf = (v: string, q = true): Word => ({ parts: [lit(v, q)] });

/** The text of a word when it is made of nothing but unquoted literals (keywords, function names). */
export function plain(word: Word | undefined): string | null {
  if (!word) return null;
  let out = '';
  for (const part of word.parts) {
    if (part.t !== 'lit' || part.q) return null;
    out += part.v;
  }
  return out;
}

export function parse(source: string, options: ParseOptions = {}): Script {
  const parser = new Parser(source, options);
  const statements: Statement[] = [];
  for (let unit = parser.unit(); unit; unit = parser.unit()) statements.push(...unit.statements);
  return { statements };
}

/** Text with $expansions but no word splitting: heredoc bodies, PS1. */
export function parseTemplate(source: string, line = 1): Word {
  return new Parser(source, { line }).template(false);
}
/** What stands between [ and ] : quotes count, blanks do not. */
export function parseSubscript(source: string, line = 1): Word {
  return new Parser(source, { line }).template(true);
}

/**
 * Reads a script the way bash does: one complete command line at a time, so that what follows an `exit` is never
 * looked at and an alias works from the next line on.
 */
export class Parser {
  private at = 0;
  private heredocs: { redirect: Redirect; line: number }[] = [];
  private depth = 0;
  /** Where the line count was last needed; positions mostly move forward. */
  private counted = { at: 0, line: 1 };
  /** Alias text being read, and where it ends. */
  private expanding: { name: string; end: number }[] = [];
  /** The word after an alias that ends in a blank is checked for aliases too. */
  private aliasNext = -1;

  constructor(
    private src: string,
    private readonly options: ParseOptions = {}
  ) {
    this.counted.line = options.line ?? 1;
  }

  /** The next command line, or null at the end of the text. */
  unit(): Script | null {
    this.heredocs = [];
    this.blank(true);
    if (this.at >= this.src.length) return null;
    const statements: Statement[] = [];
    for (;;) {
      statements.push(this.separated());
      this.blank();
      const c = this.src[this.at];
      if (c === '\n') {
        this.at++;
        this.readHeredocs();
        return { statements };
      }
      if (c === undefined) {
        this.readHeredocs();
        return { statements };
      }
      if (c === ')' || c === ';' || c === '&' || ENDS.has(this.peekWord())) this.unexpected();
    }
  }

  /** Where the next command line starts. Whoever reads the script's text from the same input moves it. */
  get position(): number {
    return this.at;
  }
  set position(at: number) {
    this.at = at;
  }
  /** Nothing but blanks is left. */
  get done(): boolean {
    return !this.src.slice(this.at).trim();
  }

  template(quotes: boolean): Word {
    const parts: Part[] = [];
    let text = '';
    const flush = (): void => {
      if (text) parts.push(lit(text, true));
      text = '';
    };
    while (this.at < this.src.length) {
      const c = this.src[this.at];
      const next = this.src[this.at + 1];
      if (c === '\\' && next !== undefined && (quotes || '$`\\\n'.includes(next))) {
        if (next !== '\n') text += next;
        this.at += 2;
      } else if (c === '$' || c === '`') {
        if (quotes && c === '$' && (next === "'" || next === '"')) {
          flush();
          parts.push(...this.dollarQuoted());
          continue;
        }
        const part = this.dollar(true);
        if (part) {
          flush();
          parts.push(part);
        } else text += c;
      } else if (quotes && (c === '"' || c === "'")) {
        flush();
        parts.push(...this.quoted());
      } else if (c === '\\' || c === '"' || c === "'") {
        text += c;
        this.at++;
      } else {
        INNER.lastIndex = this.at;
        const run = quotes ? c : ((INNER.exec(this.src)?.[0] as string) ?? c);
        text += run;
        this.at += run.length;
      }
    }
    flush();
    return { parts, raw: this.src };
  }

  /* ----------------------------------------------------- helpers -------------------------------------------------- */

  private lineAt(at: number): number {
    const { counted, src } = this;
    if (at < counted.at) {
      for (let i = src.lastIndexOf('\n', counted.at - 1); i >= at; i = i ? src.lastIndexOf('\n', i - 1) : -1)
        counted.line--;
    } else
      for (let i = src.indexOf('\n', counted.at); i >= 0 && i < at; i = src.indexOf('\n', i + 1))
        counted.line++;
    counted.at = at;
    return counted.line;
  }
  private get line(): number {
    return this.lineAt(Math.min(this.at, this.src.length));
  }
  /** Bash counts the newline that ends the text, too, when it runs out of input. */
  private get lastLine(): number {
    const line = this.lineAt(this.src.length);
    return this.src.endsWith('\n') || !this.src ? line : line + 1;
  }
  private looking(text: string): boolean {
    return this.src.startsWith(text, this.at);
  }
  private endOfFile(): never {
    throw new SyntaxProblem('syntax error: unexpected end of file', true, this.lastLine);
  }
  private unmatched(quote: string, from: number): never {
    throw new SyntaxProblem(`unexpected EOF while looking for matching \`${quote}'`, true, this.lineAt(from));
  }
  private problem(message: string, notes: string[] = []): SyntaxProblem {
    const { line } = this;
    const start = this.src.lastIndexOf('\n', this.at - 1) + 1;
    const stop = this.src.indexOf('\n', this.at);
    return new SyntaxProblem(message, false, line, [
      ...notes,
      `\`${this.src.slice(start, stop < 0 ? undefined : stop)}'`
    ]);
  }
  private unexpected(): never {
    // Bash ends the text with a newline of its own.
    if (this.at >= this.src.length) throw this.problem("syntax error near unexpected token `newline'");
    let token = /^(;;&|;;|;&|&&|\|\||\|&|&>>|&>|<<<|<<-|<<|<>|<&|>>|>&|>\||[;&|()<>]|\n)/.exec(
      this.src.slice(this.at, this.at + 4)
    )?.[0];
    if (!token) {
      const start = this.at;
      try {
        this.word();
        token = this.src.slice(start, this.at);
      } catch {
        token = this.src[start];
      }
      this.at = start;
    }
    throw this.problem(`syntax error near unexpected token \`${token === '\n' ? 'newline' : token}'`);
  }

  /** Skips blanks, comments and line continuations; with `lines` also newlines. */
  private blank(lines = false): void {
    for (;;) {
      const c = this.src[this.at];
      if (c === ' ' || c === '\t') this.at++;
      else if (c === '\\' && this.src[this.at + 1] === '\n') this.at += 2;
      else if (c === '#') {
        const end = this.src.indexOf('\n', this.at);
        this.at = end < 0 ? this.src.length : end;
      } else if (c === '\n' && lines) {
        this.at++;
        if (this.heredocs.length) this.readHeredocs();
      } else return;
    }
  }

  private readHeredocs(): void {
    const pending = this.heredocs;
    this.heredocs = [];
    for (const { redirect } of pending) {
      const here = redirect.here as NonNullable<Redirect['here']>;
      const { src } = this;
      const start = this.at;
      const line = this.lineAt(start) - 1;
      let end = -1;
      for (let from = start; ;) {
        const found = src.indexOf(here.end, from);
        if (found < 0) break;
        let head = found;
        if (here.strip) while (head > start && src[head - 1] === '\t') head--;
        const after = src[found + here.end.length];
        if (
          (head === start || src[head - 1] === '\n') &&
          (after === '\n' || after === undefined) &&
          (here.quoted || !this.continued(head, start))
        ) {
          end = head;
          this.at = Math.min(found + here.end.length + 1, src.length);
          break;
        }
        from = here.end ? found + 1 : src.indexOf('\n', found) + 1 || src.length + 1;
        if (from > src.length) break;
      }
      if (end < 0) {
        if (this.options.open)
          throw new SyntaxProblem(
            `here-document at line ${line} delimited by end-of-file (wanted \`${here.end}')`,
            true,
            line,
            [],
            here.end
          );
        this.options.warn?.(
          `warning: here-document at line ${line} delimited by end-of-file (wanted \`${here.end}')`,
          this.lineAt(src.length) - (src.endsWith('\n') ? 1 : 0)
        );
        end = src.length;
        this.at = src.length;
      }
      let body = src.slice(start, end);
      if (here.strip) body = body.replace(/^\t+/gm, '');
      here.body = body;
    }
  }
  /** Whether the line that ends before `head` goes on there, because of a backslash at its end. */
  private continued(head: number, start: number): boolean {
    let slashes = 0;
    for (let i = head - 2; i >= start && this.src[i] === '\\'; i--) slashes++;
    return slashes % 2 === 1;
  }

  /** The unquoted word at the cursor when it is a word of its own, without consuming it. */
  private peekWord(): string {
    BARE.lastIndex = this.at;
    const word = BARE.exec(this.src)?.[0];
    if (!word) return '';
    const after = this.src[this.at + word.length];
    return after === undefined || META.has(after) ? word : '';
  }
  private keyword(word: string): boolean {
    this.blank();
    if (!this.looking(word) || this.peekWord() !== word) return false;
    this.at += word.length;
    return true;
  }
  private expect(word: string): void {
    this.blank(true);
    if (this.at >= this.src.length) this.endOfFile();
    if (!this.keyword(word)) this.unexpected();
  }
  private close(): void {
    this.blank(true);
    if (this.at >= this.src.length) this.endOfFile();
    if (this.src[this.at] !== ')') this.unexpected();
    this.at++;
  }

  /* ---------------------------------------------------- statements ------------------------------------------------ */

  /** Statements up to a word or sign that ends the list around them. */
  private script(): Script {
    const statements: Statement[] = [];
    for (;;) {
      this.blank(true);
      const c = this.src[this.at];
      if (c === undefined || c === ')') return { statements };
      if (c === ';' && (this.looking(';;') || this.looking(';&'))) return { statements };
      if (ENDS.has(this.peekWord())) return { statements };
      statements.push(this.separated());
      this.blank();
      const after = this.src[this.at];
      if (after === undefined || after === '\n' || after === ')') continue;
      // Straight after ( ) } fi done ]] another end may follow without a separator.
      if (after === ';' || after === '&') {
        if (!this.looking(';;') && !this.looking(';&')) this.unexpected();
      } else if (!this.separatedBefore() && !ENDS.has(this.peekWord())) this.unexpected();
    }
  }
  private ended = false;
  /** Whether the last statement was closed by ; or & */
  private separatedBefore(): boolean {
    return this.ended;
  }

  /** One statement and the ; or & behind it. */
  private separated(): Statement {
    this.blank();
    const start = this.at;
    const statement = this.statement();
    statement.source = this.src.slice(start, this.at).trim();
    this.blank();
    this.ended = false;
    const c = this.src[this.at];
    if (c === '&' && this.src[this.at + 1] !== '&') {
      statement.background = true;
      this.at++;
      this.ended = true;
    } else if (c === ';' && this.src[this.at + 1] !== ';' && this.src[this.at + 1] !== '&') {
      this.at++;
      this.ended = true;
    }
    return statement;
  }

  private statement(): Statement {
    const first = this.pipeline();
    const rest: Statement['rest'] = [];
    for (;;) {
      this.blank();
      const op = this.looking('&&') ? '&&' : this.looking('||') ? '||' : null;
      if (!op) return { first, rest, background: false, source: '' };
      this.at += 2;
      this.blank(true);
      rest.push({ op, pipeline: this.pipeline() });
    }
  }

  private pipeline(): Pipeline {
    const pipeline: Pipeline = { commands: [], negate: false, timed: false, both: [] };
    let bare = false;
    for (;;) {
      this.blank();
      const word = this.peekWord();
      if (word === '!') {
        pipeline.negate = !pipeline.negate;
        this.at++;
        bare = true;
      } else if (word === 'time') {
        pipeline.timed = true;
        bare = true;
        this.at += 4;
        this.blank();
        if (this.peekWord() === '-p') {
          pipeline.posix = true;
          this.at += 2;
        }
        this.blank();
        if (this.peekWord() === '--') this.at += 2;
      } else break;
    }
    const c = this.src[this.at];
    if (bare && (c === undefined || c === '\n' || c === ';')) return pipeline;
    pipeline.commands.push(this.command());
    for (;;) {
      this.blank();
      if (this.src[this.at] !== '|' || this.src[this.at + 1] === '|') return pipeline;
      const both = this.src[this.at + 1] === '&';
      pipeline.both.push(both);
      this.at += both ? 2 : 1;
      this.blank(true);
      pipeline.commands.push(this.command());
    }
  }

  private command(): Command {
    this.blank();
    if (this.at >= this.src.length) this.endOfFile();
    if (++this.depth > 1500) throw this.problem('maximum nesting level exceeded');
    try {
      return this.expandAlias() ? this.command() : this.oneCommand();
    } finally {
      this.depth--;
    }
  }

  private oneCommand(): Command {
    const { line } = this;
    if (this.src[this.at] === '(') {
      if (this.src[this.at + 1] === '(') {
        const start = this.at;
        this.at += 2;
        const text = this.arithmeticText(start);
        if (text !== null)
          return this.withRedirects({ t: 'arith', expr: parseTemplate(text, line), redirects: [], line });
        this.at = start;
      }
      this.at++;
      const body = this.filled();
      this.close();
      return this.withRedirects({ t: 'subshell', body, redirects: [], line });
    }
    const word = this.peekWord();
    switch (word) {
      case '{': {
        this.at++;
        const body = this.filled();
        this.expect('}');
        return this.withRedirects({ t: 'group', body, redirects: [], line });
      }
      case 'if':
        this.at += 2;
        return this.conditional(line);
      case 'while':
      case 'until': {
        this.at += 5;
        const test = this.filled();
        const body = this.loopBody();
        return this.withRedirects({ t: 'while', until: word === 'until', test, body, redirects: [], line });
      }
      case 'for':
        this.at += 3;
        return this.loop(line);
      case 'select':
        this.at += 6;
        return this.loop(line, 'select');
      case 'case':
        this.at += 4;
        return this.caseOf(line);
      case '[[': {
        this.at += 2;
        const expr = this.condOr();
        this.blank(true);
        if (this.peekWord() !== ']]') this.condProblem();
        this.at += 2;
        return this.withRedirects({ t: 'cond', expr, redirects: [], line });
      }
      case 'function': {
        this.at += 8;
        this.blank();
        const start = this.at;
        this.word();
        const name = this.src.slice(start, this.at);
        this.blank();
        const parentheses = /\([ \t]*\)/y;
        parentheses.lastIndex = this.at;
        this.at += parentheses.exec(this.src)?.[0].length ?? 0;
        return this.functionBody(name, line);
      }
      case 'coproc': {
        this.at += 6;
        this.blank();
        let name = 'COPROC';
        const start = this.at;
        const first = this.peekWord();
        if (/^[A-Za-z_]\w*$/.test(first) && !COMPOUND.has(first)) {
          this.at += first.length;
          this.blank();
          if (this.src[this.at] === '(' || COMPOUND.has(this.peekWord())) name = first;
          else this.at = start;
        }
        return { t: 'coproc', name, body: this.command(), redirects: [], line };
      }
    }
    if (ENDS.has(word) || word === 'in') this.unexpected();
    return this.simple(line);
  }

  private functionBody(name: string, line: number): Command {
    this.blank(true);
    if (this.at >= this.src.length) this.endOfFile();
    if (this.src[this.at] !== '(' && !COMPOUND.has(this.peekWord())) this.unexpected();
    // Redirections behind the body are done at every call.
    return { t: 'function', name, body: this.oneCommand(), redirects: [], line };
  }

  /** Puts the text of an alias in place of its name. */
  private expandAlias(): boolean {
    const { aliases } = this.options;
    if (!aliases?.size) return false;
    const name = this.peekWord();
    const text = name ? aliases.get(name) : undefined;
    this.expanding = this.expanding.filter((e) => e.end > this.at);
    if (text === undefined || this.expanding.some((e) => e.name === name)) return false;
    const before = this.at;
    this.src = this.src.slice(0, before) + text + this.src.slice(before + name.length);
    for (const e of this.expanding) e.end += text.length - name.length;
    this.expanding.push({ name, end: before + text.length + (/[ \t]$/.test(text) ? 0 : 1) });
    this.aliasNext = /[ \t]$/.test(text) ? before + text.length : -1;
    return true;
  }

  private filled(): Script {
    const script = this.script();
    if (!script.statements.length) {
      if (this.at >= this.src.length) this.endOfFile();
      this.unexpected();
    }
    return script;
  }

  private conditional(line: number): Command {
    const arms = [];
    let otherwise: Script | undefined;
    const test = this.filled();
    this.expect('then');
    arms.push({ test, body: this.filled() });
    for (;;) {
      this.blank(true);
      if (!otherwise && this.keyword('elif')) {
        const next = this.filled();
        this.expect('then');
        arms.push({ test: next, body: this.filled() });
      } else if (!otherwise && this.keyword('else')) otherwise = this.filled();
      else {
        this.expect('fi');
        return this.withRedirects({ t: 'if', arms, otherwise, redirects: [], line });
      }
    }
  }

  /** do ... done, or the braces that bash takes as well. */
  private loopBody(): Script {
    this.blank(true);
    const braces = this.keyword('{');
    if (!braces) this.expect('do');
    const body = this.filled();
    this.expect(braces ? '}' : 'done');
    return body;
  }

  private loop(line: number, t: 'for' | 'select' = 'for'): Command {
    this.blank();
    if (t === 'for' && this.looking('((')) {
      const start = this.at;
      this.at += 2;
      const text = this.arithmeticText(start);
      const pieces = (text ?? '').split(';');
      if (text === null || pieces.length !== 3)
        throw new SyntaxProblem(
          pieces.length > 3 ? "syntax error: `;' unexpected" : 'syntax error: arithmetic expression required',
          false,
          line,
          [`syntax error: \`((${text ?? ''}))'`]
        );
      this.blank();
      if (this.src[this.at] === ';') this.at++;
      const body = this.loopBody();
      const [init, test, step] = pieces.map((p) => parseTemplate(p.trim(), line));
      return this.withRedirects({ t: 'cfor', init, test, step, body, redirects: [], line });
    }
    if (META.has(this.src[this.at] ?? '\n')) this.unexpected();
    const start = this.at;
    this.word();
    const name = this.src.slice(start, this.at);
    this.blank();
    let words: Word[] | null = null;
    let closed = false;
    if (this.src[this.at] === ';') {
      this.at++;
      closed = true;
    }
    this.blank(true);
    if (!closed && this.keyword('in')) {
      words = [];
      for (this.blank(); ; this.blank()) {
        const c = this.src[this.at];
        if (c === ';' || c === '\n') {
          this.at++;
          if (c === '\n') this.readHeredocs();
          break;
        }
        if (c === undefined) this.endOfFile();
        if (META.has(c) && !/^[<>]\(/.test(this.src.slice(this.at, this.at + 2))) this.unexpected();
        words.push(this.word());
      }
    }
    const body = this.loopBody();
    return this.withRedirects({ t, name, words, body, redirects: [], line });
  }

  private caseOf(line: number): Command {
    this.blank();
    if (META.has(this.src[this.at] ?? '')) this.unexpected();
    const subject = this.word();
    this.expect('in');
    const arms: { patterns: Word[]; body: Script; end: string }[] = [];
    for (;;) {
      this.blank(true);
      if (this.keyword('esac')) return this.withRedirects({ t: 'case', subject, arms, redirects: [], line });
      if (this.at >= this.src.length) this.endOfFile();
      if (arms.length && !arms[arms.length - 1].end) this.unexpected();
      if (this.src[this.at] === '(') this.at++;
      const patterns: Word[] = [];
      for (;;) {
        this.blank();
        if (META.has(this.src[this.at] ?? '\n')) this.unexpected();
        patterns.push(this.word());
        this.blank();
        if (this.src[this.at] !== '|') break;
        this.at++;
      }
      if (this.src[this.at] !== ')') this.unexpected();
      this.at++;
      const body = this.script();
      this.blank(true);
      const end = this.looking(';;&') ? ';;&' : this.looking(';;') ? ';;' : this.looking(';&') ? ';&' : '';
      this.at += end.length;
      arms.push({ patterns, body, end });
    }
  }

  private withRedirects<T extends CompoundCommand>(command: T): T {
    for (;;) {
      this.blank();
      const redirect = this.redirect();
      if (!redirect) {
        // `fi` and friends may follow at once, any other word needs a separator first.
        const next = this.src[this.at];
        if (next !== undefined && !META.has(next) && !CLOSERS.has(this.peekWord())) this.unexpected();
        return command;
      }
      command.redirects.push(redirect);
    }
  }

  private redirect(): Redirect | null {
    const c = this.src.charCodeAt(this.at);
    // < > & { and digits are all a redirection can start with.
    if (c !== 60 && c !== 62 && c !== 38 && c !== 123 && !(c >= 48 && c <= 57)) return null;
    REDIRECT.lastIndex = this.at;
    const match = REDIRECT.exec(this.src);
    if (!match) return null;
    const [text, number, into, both] = match;
    const raw = match[4];
    if (both && raw !== '>' && raw !== '>>') return null;
    if ((raw === '<' || raw === '>') && this.src[this.at + text.length] === '(' && text === raw) return null;
    this.at += text.length;
    this.blank();
    const next = this.src[this.at];
    if (next === undefined) throw this.problem("syntax error near unexpected token `newline'");
    if (META.has(next) && !/^[<>]\(/.test(this.src.slice(this.at, this.at + 2))) this.unexpected();
    const fd = both ? 'both' : number ? Number(number) : undefined;
    if (raw === '<<' || raw === '<<-') {
      const { line } = this;
      const start = this.at;
      const target = this.word();
      const quoted = /['"\\]/.test(this.src.slice(start, this.at));
      // The delimiter is never expanded, only its quotes go: << "$x" ends at a line with $x.
      const written = this.src.slice(start, this.at);
      const end = quoted
        ? target.parts.every((p) => p.t === 'lit')
          ? target.parts.map((p) => (p.t === 'lit' ? p.v : '')).join('')
          : written.replace(/\\([\s\S])|['"]/g, '$1')
        : written;
      const redirect: Redirect = {
        fd,
        into,
        op: '<<',
        target,
        here: { body: '', quoted, end, strip: raw === '<<-' }
      };
      this.heredocs.push({ redirect, line });
      return redirect;
    }
    return { fd, into, op: raw as Redirect['op'], target: this.word() };
  }

  private simple(line: number): Command {
    const assigns: Assign[] = [];
    const words: Word[] = [];
    const redirects: Redirect[] = [];
    let declares = false;
    /** bash looks one word ahead before it notes the line a command is on. */
    let ahead = 0;
    const start = this.at;
    for (;;) {
      if (ahead < 2 && words.length + assigns.length + redirects.length > ahead && ++ahead === 2)
        for (let i = this.src.indexOf('\n', start); i >= 0 && i < this.at; i = this.src.indexOf('\n', i + 1))
          line++;
      this.blank();
      if (this.aliasNext >= 0 && this.at >= this.aliasNext && words.length) {
        this.aliasNext = -1;
        if (this.expandAlias()) continue;
      }
      const redirect = this.redirect();
      if (redirect) {
        redirects.push(redirect);
        continue;
      }
      const c = this.src[this.at];
      if (c === undefined || (META.has(c) && !this.processSubstitution())) {
        if (c === '(' && words.length === 1 && !assigns.length && !redirects.length) {
          this.at++;
          this.blank();
          if ((this.src[this.at] as string | undefined) !== ')') this.unexpected();
          this.at++;
          return this.functionBody(words[0].raw as string, line);
        }
        if (c === '(') this.unexpected();
        break;
      }
      if (!words.length || declares) {
        const start = this.at;
        const assign = this.assignment(declares);
        if (assign) {
          if (words.length) words.push({ parts: [], raw: this.src.slice(start, this.at), assign });
          else assigns.push(assign);
          continue;
        }
      }
      words.push(this.word());
      if (!declares) {
        const text = plain(words[words.length - 1]);
        if (
          text !== null &&
          DECLARES.test(text) &&
          words.every((w) => /^(command|builtin)$/.test(w.raw ?? '') || w === words[words.length - 1])
        )
          declares = true;
      }
    }
    if (!assigns.length && !words.length && !redirects.length) this.unexpected();
    return { t: 'simple', assigns, words, redirects, line };
  }
  private processSubstitution(): boolean {
    const c = this.src[this.at];
    return (c === '<' || c === '>') && this.src[this.at + 1] === '(';
  }

  private assignment(argument: boolean): Assign | null {
    NAME.lastIndex = this.at;
    const name = NAME.exec(this.src)?.[0];
    if (!name) return null;
    const start = this.at;
    let at = start + name.length;
    let index: Word | undefined;
    if (this.src[at] === '[') {
      const end = this.bracket(at + 1);
      if (end < 0) return null;
      const after = this.src[end + 1];
      if (after !== '=' && !(after === '+' && this.src[end + 2] === '=')) return null;
      index = parseSubscript(this.src.slice(at + 1, end), this.lineAt(start));
      at = end + 1;
    }
    const append = this.src[at] === '+';
    if (append) at++;
    if (this.src[at] !== '=') return null;
    this.at = at + 1;
    const c = this.src[this.at];
    if (c === '(' && !index) {
      this.at++;
      return { name, append, value: this.items() };
    }
    // Inside `export a=b` the word may still have brace expansion and the like; only its value is special.
    if (argument && index === undefined && c === undefined) return { name, append, value: { parts: [] } };
    return {
      name,
      index,
      append,
      value:
        c === undefined || (META.has(c) && !this.processSubstitution())
          ? { parts: [], raw: '' }
          : this.word(true)
    };
  }

  /** The elements between ( and ) */
  private items(): Item[] {
    const items: Item[] = [];
    const from = this.at;
    for (this.blank(true); this.src[this.at] !== ')'; this.blank(true)) {
      if (this.at >= this.src.length) this.unmatched(')', from);
      if (this.src[this.at] === '[') {
        const end = this.bracket(this.at + 1);
        const append = this.src[end + 1] === '+' && this.src[end + 2] === '=';
        if (end > 0 && (append || this.src[end + 1] === '=')) {
          const index = parseSubscript(this.src.slice(this.at + 1, end), this.line);
          this.at = end + (append ? 3 : 2);
          const c = this.src[this.at];
          items.push({
            index,
            append,
            value:
              c === undefined || (META.has(c) && !this.processSubstitution())
                ? { parts: [], raw: '' }
                : this.word(true)
          });
          continue;
        }
      }
      if (META.has(this.src[this.at]) && !this.processSubstitution()) this.unexpected();
      items.push({ value: this.word() });
    }
    this.at++;
    return items;
  }

  /* ------------------------------------------------- raw stretches ------------------------------------------------ */

  /** Position of the ] that closes a subscript opened before `from`, or -1. */
  private bracket(from: number): number {
    let depth = 0;
    for (let i = from; i < this.src.length; i++) {
      const c = this.src[i];
      if (c === '\\') i++;
      else if (c === "'" || c === '"') {
        i = this.skipQuote(i);
        if (i < 0) return -1;
      } else if (c === '$' || c === '`') {
        const next = this.skipDollar(i);
        if (next < 0) return -1;
        i = next;
      } else if (c === '[') depth++;
      else if (c === ']' && !depth--) return i;
      else if (c === '\n') return -1;
    }
    return -1;
  }
  /** Position of the quote that closes the one at `i`, or -1. */
  private skipQuote(i: number): number {
    const quote = this.src[i];
    if (quote === "'") return this.src.indexOf("'", i + 1);
    for (let k = i + 1; k < this.src.length; k++) {
      const c = this.src[k];
      if (c === '\\') k++;
      else if (c === '"') return k;
      else if (c === '$' || c === '`') {
        k = this.skipDollar(k);
        if (k < 0) return -1;
      }
    }
    return -1;
  }
  /** Position of the last character of the expansion at `i`; `i` itself when it is a mere $. */
  private skipDollar(i: number): number {
    if (this.src[i] === '`') {
      for (let k = i + 1; k < this.src.length; k++)
        if (this.src[k] === '\\') k++;
        else if (this.src[k] === '`') return k;
      return -1;
    }
    const open = this.src[i + 1];
    if (open !== '(' && open !== '{') return i;
    const close = open === '(' ? ')' : '}';
    let depth = 0;
    for (let k = i + 1; k < this.src.length; k++) {
      const c = this.src[k];
      if (c === '\\') k++;
      else if (c === "'" || c === '"') {
        k = this.skipQuote(k);
        if (k < 0) return -1;
      } else if (c === '`') {
        k = this.skipDollar(k);
        if (k < 0) return -1;
      } else if (c === open) depth++;
      else if (c === close && !--depth) return k;
    }
    return -1;
  }

  /** Raw text up to the closing )) at depth zero, or null when the parentheses close otherwise. */
  private arithmeticText(start: number): string | null {
    const from = this.at;
    let depth = 0;
    for (let i = from; i < this.src.length; i++) {
      const c = this.src[i];
      if (c === '\\') i++;
      else if (c === '(') depth++;
      else if (c === ')') {
        if (depth--) continue;
        if (this.src[i + 1] !== ')') return null;
        this.at = i + 2;
        return this.src.slice(from, i);
      } else if (
        c === '"' ||
        c === "'" ||
        c === '`' ||
        (c === '$' && '({'.includes(this.src[i + 1] ?? ' '))
      ) {
        const end = c === '"' || c === "'" ? this.skipQuote(i) : this.skipDollar(i);
        if (end < 0) {
          if (c === "'" || c === '"') return null;
          break;
        }
        i = end;
      }
    }
    return this.unmatched(')', start);
  }

  /* ------------------------------------------------------ [[ ]] --------------------------------------------------- */

  /** `message` is what went wrong before the token at the cursor. */
  private condProblem(message?: (token: string) => string): never {
    if (this.at >= this.src.length) {
      if (this.options.open) this.endOfFile();
      throw new SyntaxProblem("unexpected EOF while looking for `]]'", true, this.lastLine, [
        'syntax error: unexpected end of file'
      ]);
    }
    const start = this.at;
    let token = this.src[start];
    if (this.looking('&&') || this.looking('||')) token += token;
    else if (!META.has(token)) token = this.word().raw ?? token;
    this.at = start;
    if (token === '\n') token = 'newline';
    throw this.problem(
      message?.(token) ?? `syntax error in conditional expression: unexpected token \`${token}'`,
      [`syntax error near \`${token}'`]
    );
  }
  private condOr(): Cond {
    let a = this.condAnd();
    for (this.blank(true); this.looking('||'); this.blank(true)) {
      this.at += 2;
      a = { t: 'or', a, b: this.condAnd() };
    }
    return a;
  }
  private condAnd(): Cond {
    let a = this.condNot();
    for (this.blank(true); this.looking('&&'); this.blank(true)) {
      this.at += 2;
      a = { t: 'and', a, b: this.condNot() };
    }
    return a;
  }
  private condNot(): Cond {
    this.blank(true);
    const c = this.src[this.at];
    if (c === '!' && this.peekWord() === '!') {
      this.at++;
      return { t: 'not', a: this.condNot() };
    }
    if (c === '(') {
      this.at++;
      const inner = this.condOr();
      this.blank(true);
      if (this.src[this.at] !== ')') this.condProblem();
      this.at++;
      return { t: 'group', a: inner };
    }
    const first = this.peekWord();
    if (first === ']]' || c === undefined || (META.has(c) && !this.processSubstitution())) this.condProblem();
    if (/^-[a-zA-Z]$/.test(first)) {
      const start = this.at;
      this.at += 2;
      this.blank();
      const next = this.src[this.at];
      if (next !== undefined && !META.has(next) && this.peekWord() !== ']]') {
        const unary: Cond = { t: 'unary', op: first, a: this.word() };
        this.blank(true);
        if (
          this.peekWord() !== ']]' &&
          !this.looking('&&') &&
          !this.looking('||') &&
          this.src[this.at] !== ')'
        )
          this.condProblem(() => 'syntax error in conditional expression');
        return unary;
      }
      if (this.peekWord() === ']]' || next === ')')
        this.condProblem((token) => `unexpected argument \`${token}' to conditional unary operator`);
      this.at = start;
    }
    const a = this.word();
    this.blank(true);
    const word = this.peekWord();
    const op = /^(==?|=~|!=|-(eq|ne|lt|le|gt|ge|nt|ot|ef))$/.test(word)
      ? word
      : this.src[this.at] === '<' || this.src[this.at] === '>'
        ? this.src[this.at]
        : null;
    if (!op) {
      if (word !== ']]' && !this.looking('&&') && !this.looking('||') && this.src[this.at] !== ')')
        this.condProblem(
          META.has(this.src[this.at] ?? '') ? undefined : () => 'conditional binary operator expected'
        );
      return { t: 'unary', op: '-n', a };
    }
    this.at += op.length;
    this.blank();
    if (this.peekWord() === ']]' || this.src[this.at] === '\n')
      this.condProblem((token) => `unexpected argument \`${token}' to conditional binary operator`);
    return { t: 'binary', op, a, b: op === '=~' ? this.regexWord() : this.word() };
  }

  /** The right side of =~ may contain ( ) | unquoted. */
  private regexWord(): Word {
    const start = this.at;
    const parts: Part[] = [];
    let text = '';
    let depth = 0;
    const flush = (): void => {
      if (text) parts.push(lit(text));
      text = '';
    };
    while (this.at < this.src.length) {
      const c = this.src[this.at];
      if ((c === ' ' || c === '\t' || c === '\n') && depth <= 0) break;
      if (c === '(') depth++;
      if (c === ')' && --depth < 0) break;
      if (c === '\\') {
        flush();
        const next = this.src[this.at + 1] ?? '';
        if (next !== '\n') parts.push(lit(next, true));
        this.at += 2;
      } else if (c === "'" || c === '"') {
        flush();
        parts.push(...this.quoted());
      } else if (c === '$' && (this.src[this.at + 1] === "'" || this.src[this.at + 1] === '"')) {
        flush();
        parts.push(...this.dollarQuoted());
      } else if (c === '$' || c === '`') {
        const part = this.dollar(false);
        if (part) {
          flush();
          parts.push(part);
        } else text += c;
      } else if (c === '[') {
        // A bracket expression may hold blanks and parentheses.
        const end = /\[\^?\]?(?:\[[:.=][^\]]*[:.=]\]|[^\]\\$'"` \t\n]|\\.)*\]/y;
        end.lastIndex = this.at;
        const found = end.exec(this.src)?.[0] ?? c;
        text += found;
        this.at += found.length;
      } else {
        text += c;
        this.at++;
      }
    }
    flush();
    if (!parts.length) this.condProblem();
    return { parts, raw: this.src.slice(start, this.at) };
  }

  /* ------------------------------------------------------- words --------------------------------------------------- */

  /** A word. `value`: the right side of an assignment, where a parenthesis cannot start. */
  word(_value = false): Word {
    const start = this.at;
    const parts: Part[] = [];
    let text = '';
    /** Inside @(a|b) and its kin, where | and ( are part of the word. */
    let nested = 0;
    const flush = (): void => {
      if (text) parts.push(lit(text));
      text = '';
    };
    while (this.at < this.src.length) {
      PLAIN.lastIndex = this.at;
      const run = PLAIN.exec(this.src)?.[0];
      if (run) {
        text += run;
        this.at += run.length;
        if (this.at >= this.src.length) break;
      }
      const c = this.src[this.at];
      const next = this.src[this.at + 1];
      if (c === '?' || c === '*' || c === '+' || c === '@' || c === '!') {
        if (next === '(') {
          nested++;
          text += `${c}(`;
          this.at += 2;
        } else {
          text += c;
          this.at++;
        }
        continue;
      }
      if (nested && c !== '\\' && META.has(c)) {
        nested += c === '(' ? 1 : c === ')' ? -1 : 0;
        text += c;
        this.at++;
        continue;
      }
      if ((c === '<' || c === '>') && next === '(') {
        // >( after some text is a redirection of its own only in front of a blank; <( joins the word.
        flush();
        this.at += 2;
        parts.push({ t: 'proc', dir: c, body: this.inner(), q: false });
        continue;
      }
      if (META.has(c)) break;
      if (c === '\\') {
        if (next === undefined) {
          if (this.options.open) this.endOfFile();
          text += '\\';
          this.at++;
          continue;
        }
        this.at += 2;
        if (next === '\n') continue;
        flush();
        parts.push(lit(next, true));
      } else if (c === "'" || c === '"') {
        flush();
        parts.push(...this.quoted());
      } else if (c === '$' && (next === "'" || next === '"')) {
        flush();
        parts.push(...this.dollarQuoted());
      } else {
        const part = this.dollar(false);
        if (part) {
          flush();
          parts.push(part);
        } else text += c;
      }
    }
    if (nested) this.unmatched(')', start);
    flush();
    if (!parts.length && this.at === start) this.unexpected();
    return { parts, raw: this.src.slice(start, this.at) };
  }

  /** Commands up to a closing parenthesis, with here-documents of their own. */
  private inner(): Script {
    const outside = this.heredocs;
    const { ended } = this;
    this.heredocs = [];
    try {
      const body = this.script();
      if (this.at >= this.src.length)
        throw new SyntaxProblem("unexpected EOF while looking for matching `)'", true, this.lastLine);
      if (this.src[this.at] !== ')') this.unexpected();
      this.at++;
      return body;
    } finally {
      this.heredocs = [...outside, ...this.heredocs];
      this.ended = ended;
    }
  }

  private dollarQuoted(): Part[] {
    this.at++;
    if (this.src[this.at] === '"') return this.quoted();
    const start = this.at;
    let end = start + 1;
    while (end < this.src.length && this.src[end] !== "'") end += this.src[end] === '\\' ? 2 : 1;
    if (end >= this.src.length) this.unmatched("'", start);
    const { text } = unescape(this.src.slice(start + 1, end), 'ansi');
    this.at = end + 1;
    const zero = text.indexOf('\0');
    return [lit(zero < 0 ? text : text.slice(0, zero), true)];
  }

  private quoted(): Part[] {
    const start = this.at;
    if (this.src[this.at++] === "'") {
      const end = this.src.indexOf("'", this.at);
      if (end < 0) this.unmatched("'", start);
      const text = this.src.slice(this.at, end);
      this.at = end + 1;
      return [lit(text, true)];
    }
    const parts: Part[] = [];
    let text = '';
    for (;;) {
      INNER.lastIndex = this.at;
      const run = INNER.exec(this.src)?.[0];
      if (run) {
        text += run;
        this.at += run.length;
      }
      const c = this.src[this.at];
      if (c === undefined) this.unmatched('"', start);
      if (c === '"') break;
      if (c === '\\') {
        const next = this.src[this.at + 1];
        if (next === undefined) this.unmatched('"', start);
        if (next !== '\n') text += '$`"\\'.includes(next) ? next : c + next;
        this.at += 2;
      } else {
        const part = this.dollar(true);
        if (part) {
          if (text) parts.push(lit(text, true));
          text = '';
          parts.push(part);
        } else text += c;
      }
    }
    this.at++;
    if (text || !parts.length) parts.push(lit(text, true));
    return parts;
  }

  /** At `$` or a backtick. Returns null (and consumes the `$`) when it is just a dollar sign. */
  private dollar(q: boolean): Part | null {
    const start = this.at;
    if (this.src[start] === '`') {
      const end = this.skipDollar(start);
      if (end < 0) this.unmatched('`', start);
      const text = this.src.slice(start + 1, end).replace(q ? /\\([$`\\"])/g : /\\([$`\\])/g, '$1');
      const line = this.lineAt(start);
      this.at = end + 1;
      return { t: 'cmd', q, body: parse(text, { ...this.options, open: false, line }) };
    }
    const next = this.src[start + 1];
    if (next === '(') {
      if (this.src[start + 2] === '(') {
        this.at += 3;
        const text = this.arithmeticText(start + 2);
        if (text !== null) return { t: 'arith', q, expr: parseTemplate(text, this.lineAt(start)) };
        this.at = start;
      }
      this.at += 2;
      return { t: 'cmd', q, body: this.inner() };
    }
    if (next === '[') {
      const end = this.bracket(start + 2);
      if (end > 0) {
        this.at = end + 1;
        return { t: 'arith', q, expr: parseTemplate(this.src.slice(start + 2, end), this.lineAt(start)) };
      }
    }
    if (next === '{') {
      this.at += 2;
      return this.braced(q, start);
    }
    this.at++;
    PARAM.lastIndex = this.at;
    const name = PARAM.exec(this.src)?.[0];
    if (!name) return null;
    this.at += name.length;
    return { t: 'var', q, name };
  }

  private braced(q: boolean, open: number): Part {
    /** Such a thing is read to its end and only complained about when it is reached. */
    const bad = (): Part => {
      const end = this.skipDollar(open);
      if (end < 0) this.unmatched('}', open);
      this.at = end + 1;
      return { t: 'var', q, name: '', bad: this.src.slice(open, end + 1) };
    };
    const { src } = this;
    let length = false;
    let indirect = false;
    if (src[this.at] === '#' && !/[}:%\-=?+/^,@#]/.test(src[this.at + 1] ?? '}')) {
      length = true;
      this.at++;
    } else if (src[this.at] === '#' && /^#[@#?-]\}/.test(src.slice(this.at, this.at + 3))) {
      length = true;
      this.at++;
    } else if (src[this.at] === '!' && !/[}:%=+/^,-]/.test(src[this.at + 1] ?? '}')) {
      indirect = true;
      this.at++;
    }
    BRACED.lastIndex = this.at;
    const name = BRACED.exec(src)?.[0];
    if (!name) {
      if (this.at >= src.length) this.unmatched('}', open);
      return bad();
    }
    this.at += name.length;
    const part: VarPart = { t: 'var', q, name, length, indirect };
    if (indirect && /^[@*]\}/.test(src.slice(this.at, this.at + 2))) {
      part.op = src[this.at] === '*' ? 'names*' : 'names';
      this.at += 2;
      return part;
    }
    if (src[this.at] === '[') {
      const end = this.bracket(this.at + 1);
      if (end < 0) return bad();
      part.index = parseSubscript(src.slice(this.at + 1, end), this.lineAt(open));
      this.at = end + 1;
    }
    if (src[this.at] !== '}' && !length) {
      OPERATOR.lastIndex = this.at;
      const op = OPERATOR.exec(src)?.[0];
      if (!op) return this.at >= src.length ? this.unmatched('}', open) : bad();
      if (/[\^,]/.test(op) && /^[#?$!-]$/.test(name)) return bad();
      this.at += op.length;
      part.op = op;
      if (op === ':') [part.arg, part.arg2] = this.operand(q, open, ':', true);
      else if (op[0] === '/') {
        const [pattern, replacement] = this.operand(q, open, '/', true);
        part.arg = pattern;
        part.arg2 = replacement ?? { parts: [] };
      } else if (op[0] !== '@') [part.arg] = this.operand(q, open, null, /^[#%^,]/.test(op));
    }
    if (src[this.at] !== '}') return this.at >= src.length ? this.unmatched('}', open) : bad();
    this.at++;
    return part;
  }

  /**
   * What follows the operator inside ${...}, up to the closing brace, cut in two at the first `separator`.
   * `own`: quotes inside count even when the whole is quoted (patterns); otherwise '…' is plain text in "${x:-'…'}".
   */
  private operand(q: boolean, open: number, separator: string | null, own: boolean): Word[] {
    const words: Word[] = [];
    let parts: Part[] = [];
    let text = '';
    /** Parentheses and ? : of an offset like ${x:(a?1:2):3}. */
    let depth = 0;
    let choices = 0;
    let start = this.at;
    const plainQuoted = q && !own;
    const flush = (): void => {
      if (text) parts.push(lit(text, plainQuoted));
      text = '';
    };
    for (;;) {
      const c = this.src[this.at];
      if (c === undefined) this.unmatched('}', open);
      if (c === '}') break;
      if (separator === ':') {
        if (c === '(') depth++;
        else if (c === ')') depth--;
        else if (c === '?' && !depth) choices++;
      }
      if (
        separator !== null &&
        !words.length &&
        c === separator &&
        !depth &&
        !(this.at === start && c === '/' && this.src[start - 1] === '/')
      ) {
        if (choices) choices--;
        else {
          flush();
          words.push({ parts, raw: this.src.slice(start, this.at) });
          parts = [];
          this.at++;
          start = this.at;
          continue;
        }
      }
      if (c === '\\') {
        const next = this.src[this.at + 1] ?? '';
        this.at += 2;
        if (next === '\n') continue;
        flush();
        if (plainQuoted && !'$`"\\}'.includes(next)) parts.push(lit(`\\${next}`, true));
        else parts.push(lit(next, true));
      } else if (c === '"' || (c === "'" && !plainQuoted)) {
        flush();
        parts.push(...this.quoted());
      } else if (c === '$' && this.src[this.at + 1] === "'" && !plainQuoted) {
        flush();
        parts.push(...this.dollarQuoted());
      } else if (c === '$' || c === '`') {
        const part = this.dollar(plainQuoted);
        if (part) {
          flush();
          parts.push(part);
        } else text += c;
      } else {
        text += c;
        this.at++;
      }
    }
    flush();
    words.push({ parts, raw: this.src.slice(start, this.at) });
    return words;
  }
}

const CLOSERS = new Set(['then', 'do', 'done', 'fi', 'else', 'elif', 'esac', '}', '{', '!', 'in']);
const COMPOUND = new Set(['{', '[[', 'if', 'while', 'until', 'for', 'case', 'select', '(', 'function']);
