import type { Assign, Command, Cond, Part, Pipeline, Redirect, Script, Statement, Word } from './ast';

export class SyntaxProblem extends Error {
  constructor(
    message: string,
    /** More input could complete it (open quote, `if` without `fi`): ask for another line. */
    readonly incomplete = false,
    readonly line = 1
  ) {
    super(message);
  }
}

const META = new Set([' ', '\t', '\n', ';', '&', '|', '<', '>', '(', ')']);
const RESERVED_END = new Set(['then', 'elif', 'else', 'fi', 'do', 'done', 'esac', '}', ';;', ')']);
export const lit = (v: string, q = false): Part => ({ t: 'lit', v, q });
export const wordOf = (v: string, q = true): Word => ({ parts: [lit(v, q)] });

/** The text of a word when it is made of nothing but unquoted literals (keywords, function names). */
function plain(word: Word): string | null {
  let out = '';
  for (const part of word.parts) {
    if (part.t !== 'lit' || part.q) return null;
    out += part.v;
  }
  return out;
}

export function parse(source: string): Script {
  return new Parser(source).program();
}

/** Text with $expansions but no word splitting: heredoc bodies, PS1. */
export function parseTemplate(source: string): Word {
  return new Parser(source).template();
}

class Parser {
  private at = 0;
  private heredocs: { redirect: Redirect; strip: boolean; quoted: boolean; end: string }[] = [];

  constructor(private readonly src: string) {}

  program(): Script {
    const script = this.script();
    this.blank(true);
    if (this.at < this.src.length) this.unexpected();
    this.readHeredocs();
    return script;
  }

  template(): Word {
    const parts: Part[] = [];
    let text = '';
    while (this.at < this.src.length) {
      const c = this.src[this.at];
      if (c === '\\' && /[$`\\\n]/.test(this.src[this.at + 1] ?? '')) {
        if (this.src[this.at + 1] !== '\n') text += this.src[this.at + 1];
        this.at += 2;
      } else if (c === '$' || c === '`') {
        const part = this.dollar(true);
        if (part) {
          if (text) parts.push(lit(text, true));
          text = '';
          parts.push(part);
        } else text += c;
      } else {
        text += c;
        this.at++;
      }
    }
    if (text) parts.push(lit(text, true));
    return { parts };
  }

  /* ----------------------------------------------------- helpers -------------------------------------------------- */

  private get line(): number {
    let n = 1;
    for (let i = 0; i < this.at && i < this.src.length; i++) if (this.src[i] === '\n') n++;
    return n;
  }
  private looking(text: string): boolean {
    return this.src.startsWith(text, this.at);
  }
  private more(what: string): never {
    throw new SyntaxProblem(what, true, this.line);
  }
  private unexpected(): never {
    if (this.at >= this.src.length) this.more('syntax error: unexpected end of file');
    const token =
      /^(;;|&&|\|\||[;&|()<>]|\n)/.exec(this.src.slice(this.at))?.[0] ??
      /^[^\s;&|()<>]+/.exec(this.src.slice(this.at))?.[0] ??
      this.src[this.at];
    throw new SyntaxProblem(
      `syntax error near unexpected token \`${token === '\n' ? 'newline' : token}'`,
      false,
      this.line
    );
  }

  /** Skips blanks, comments and line continuations; with `lines` also newlines. */
  private blank(lines = false): void {
    for (;;) {
      const c = this.src[this.at];
      if (c === ' ' || c === '\t' || c === '\r') this.at++;
      else if (c === '\\' && this.src[this.at + 1] === '\n') this.at += 2;
      else if (c === '#') while (this.at < this.src.length && this.src[this.at] !== '\n') this.at++;
      else if (c === '\n' && lines) {
        this.at++;
        this.readHeredocs();
      } else return;
    }
  }

  private readHeredocs(): void {
    const pending = this.heredocs;
    this.heredocs = [];
    for (const { redirect, strip, quoted, end } of pending) {
      let body = '';
      for (;;) {
        if (this.at >= this.src.length)
          this.more(`here-document delimited by end-of-file (wanted \`${end}')`);
        let stop = this.src.indexOf('\n', this.at);
        if (stop < 0) stop = this.src.length;
        let text = this.src.slice(this.at, stop);
        this.at = Math.min(stop + 1, this.src.length);
        if (strip) text = text.replace(/^\t+/, '');
        if (text === end) break;
        body += `${text}\n`;
      }
      redirect.target = quoted ? wordOf(body) : parseTemplate(body);
    }
  }

  /** The unquoted word at the cursor, without consuming it. */
  private peekWord(): string {
    return /^(?:;;|[^\s;&|()<>'"$`\\]+|\))/.exec(this.src.slice(this.at, this.at + 80))?.[0] ?? '';
  }
  private keyword(word: string): boolean {
    this.blank();
    if (this.peekWord() !== word) return false;
    this.at += word.length;
    return true;
  }
  private expect(word: string): void {
    this.blank(true);
    if (!this.keyword(word)) this.unexpected();
  }

  /* ---------------------------------------------------- statements ------------------------------------------------ */

  private script(): Script {
    const statements: Statement[] = [];
    for (;;) {
      this.blank(true);
      if (this.at >= this.src.length || RESERVED_END.has(this.peekWord())) return { statements };
      if (this.looking(';&')) return { statements };
      const start = this.at;
      const statement = this.statement();
      statement.source = this.src.slice(start, this.at).trim();
      statements.push(statement);
      this.blank();
      const c = this.src[this.at];
      if (c === '&' && !this.looking('&&')) {
        statement.background = true;
        this.at++;
      } else if (c === ';' && !this.looking(';;') && !this.looking(';&')) this.at++;
      else if (c !== '\n' && this.at < this.src.length) {
        if (RESERVED_END.has(this.peekWord()) && c !== ')' && !this.looking(';;') && !this.looking(';&'))
          this.unexpected();
        if (c !== ')' && !this.looking(';;') && !this.looking(';&')) this.unexpected();
        return { statements };
      }
    }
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
    let negate = false;
    let timed = false;
    for (;;) {
      this.blank();
      if (this.peekWord() === '!' && /\s/.test(this.src[this.at + 1] ?? ' ')) {
        negate = !negate;
        this.at++;
      } else if (this.peekWord() === 'time') {
        timed = true;
        this.at += 4;
        this.blank();
        if (this.looking('-p ')) this.at += 3;
      } else break;
    }
    const commands = [this.command()];
    const both: boolean[] = [];
    for (;;) {
      this.blank();
      if (!this.looking('|') || this.looking('||')) return { commands, negate, timed, both };
      both.push(this.looking('|&'));
      this.at += this.looking('|&') ? 2 : 1;
      this.blank(true);
      commands.push(this.command());
    }
  }

  private command(): Command {
    this.blank();
    if (this.at >= this.src.length) this.more('syntax error: unexpected end of file');
    if (this.looking('((')) {
      const arithmetic = this.tryArithCommand();
      if (arithmetic) return arithmetic;
    }
    if (this.src[this.at] === '(') {
      this.at++;
      const body = this.script();
      this.expect(')');
      return this.withRedirects({ t: 'subshell', body, redirects: [] });
    }
    const word = this.peekWord();
    if (word === '{') return (this.at++, this.group());
    if (word === 'if') return ((this.at += 2), this.conditional());
    if (word === 'while' || word === 'until') {
      this.at += 5;
      const test = this.nonEmpty();
      this.expect('do');
      const body = this.nonEmpty();
      this.expect('done');
      return this.withRedirects({ t: 'while', until: word === 'until', test, body, redirects: [] });
    }
    if (word === 'for') return ((this.at += 3), this.loop());
    if (word === 'case') return ((this.at += 4), this.caseOf());
    if (word === '[[') {
      this.at += 2;
      const expr = this.condOr();
      this.blank(true);
      if (!this.looking(']]')) this.unexpected();
      this.at += 2;
      return this.withRedirects({ t: 'cond', expr, redirects: [] });
    }
    if (word === 'function') {
      this.at += 8;
      this.blank();
      const name = this.peekWord();
      this.at += name.length;
      this.blank();
      if (this.looking('(')) this.at = this.src.indexOf(')', this.at) + 1;
      this.blank(true);
      return { t: 'function', name, body: this.command(), redirects: [] };
    }
    if (RESERVED_END.has(word)) this.unexpected();
    return this.simple();
  }

  private nonEmpty(): Script {
    const script = this.script();
    if (!script.statements.length) this.unexpected();
    return script;
  }

  private group(): Command {
    const body = this.nonEmpty();
    this.expect('}');
    return this.withRedirects({ t: 'group', body, redirects: [] });
  }

  private tryArithCommand(): Command | null {
    const start = this.at;
    this.at += 2;
    const expr = this.balanced('))', start);
    if (expr === null) {
      this.at = start;
      return null;
    }
    return this.withRedirects({ t: 'arith', expr: parseTemplate(expr), redirects: [] });
  }

  /** Raw text up to the closing `))` at depth zero. */
  private balanced(close: '))' | ']', restart: number): string | null {
    const start = this.at;
    let depth = 0;
    const [open, shut] = close === '))' ? ['(', ')'] : ['[', ']'];
    for (; this.at < this.src.length; this.at++) {
      const c = this.src[this.at];
      if (c === open) depth++;
      else if (c === shut) {
        if (depth === 0) {
          if (!this.looking(close)) return null;
          const text = this.src.slice(start, this.at);
          this.at += close.length;
          return text;
        }
        depth--;
      }
    }
    this.at = restart;
    return this.more("unexpected EOF while looking for matching `)'");
  }

  private conditional(): Command {
    const arms = [];
    let otherwise: Script | undefined;
    const test = this.nonEmpty();
    this.expect('then');
    arms.push({ test, body: this.nonEmpty() });
    for (;;) {
      this.blank(true);
      if (this.keyword('elif')) {
        const next = this.nonEmpty();
        this.expect('then');
        arms.push({ test: next, body: this.nonEmpty() });
      } else if (this.keyword('else')) otherwise = this.nonEmpty();
      else {
        this.expect('fi');
        return this.withRedirects({ t: 'if', arms, otherwise, redirects: [] });
      }
    }
  }

  private loop(): Command {
    this.blank();
    if (this.looking('((')) {
      const start = this.at;
      this.at += 2;
      const text = this.balanced('))', start);
      if (text === null) this.unexpected();
      const [init = '', test = '', step = ''] = text.split(';');
      this.blank();
      if (this.src[this.at] === ';') this.at++;
      this.expect('do');
      const body = this.nonEmpty();
      this.expect('done');
      return this.withRedirects({
        t: 'cfor',
        init: parseTemplate(init.trim()),
        test: parseTemplate(test.trim()),
        step: parseTemplate(step.trim()),
        body,
        redirects: []
      });
    }
    const name = this.peekWord();
    if (!/^[A-Za-z_]\w*$/.test(name)) {
      if (!name) this.unexpected();
      throw new SyntaxProblem(`\`${name}': not a valid identifier`, false, this.line);
    }
    this.at += name.length;
    this.blank(true);
    let words: Word[] | null = null;
    if (this.keyword('in')) {
      words = [];
      for (this.blank(); !/[;\n&]/.test(this.src[this.at] ?? '\n'); this.blank()) words.push(this.word());
    }
    this.blank();
    if (this.src[this.at] === ';') this.at++;
    this.expect('do');
    const body = this.nonEmpty();
    this.expect('done');
    return this.withRedirects({ t: 'for', name, words, body, redirects: [] });
  }

  private caseOf(): Command {
    this.blank();
    const subject = this.word();
    this.expect('in');
    const arms = [];
    for (;;) {
      this.blank(true);
      if (this.keyword('esac')) return this.withRedirects({ t: 'case', subject, arms, redirects: [] });
      if (this.at >= this.src.length) this.more('syntax error: unexpected end of file');
      if (this.src[this.at] === '(') this.at++;
      const patterns: Word[] = [];
      for (;;) {
        this.blank();
        patterns.push(this.word());
        this.blank();
        if (this.src[this.at] !== '|') break;
        this.at++;
      }
      if (this.src[this.at] !== ')') this.unexpected();
      this.at++;
      const body = this.script();
      this.blank(true);
      const end = [';;&', ';;', ';&'].find((s) => this.looking(s));
      if (end) this.at += end.length;
      arms.push({ patterns, body, end: end ?? ';;' });
    }
  }

  private withRedirects<T extends Command>(command: T): T {
    for (;;) {
      this.blank();
      const redirect = this.redirect();
      if (!redirect) return command;
      command.redirects.push(redirect);
    }
  }

  private redirect(): Redirect | null {
    const match = /^(\d+|&)?(<<<|<<-|<<|<>|<&|>>|>&|>\||<|>)/.exec(this.src.slice(this.at, this.at + 12));
    if (!match) return null;
    const [text, fd, raw] = match;
    if (fd === '&' && !raw.startsWith('>')) return null;
    if (/^[<>]$/.test(raw) && this.src[this.at + text.length] === '(' && !fd) return null;
    this.at += text.length;
    this.blank();
    if (
      this.at >= this.src.length ||
      (META.has(this.src[this.at]) && !/^[<>]\(/.test(this.src.slice(this.at, this.at + 2)))
    ) {
      if (this.at >= this.src.length)
        throw new SyntaxProblem("syntax error near unexpected token `newline'", false, this.line);
      this.unexpected();
    }
    if (raw === '<<' || raw === '<<-') {
      const start = this.at;
      const delimiter = this.word();
      const quoted = /['"\\]/.test(this.src.slice(start, this.at));
      const redirect: Redirect = { fd: fd ? Number(fd) : undefined, op: '<<', target: delimiter };
      const end = delimiter.parts.map((p) => (p.t === 'lit' ? p.v : '')).join('');
      this.heredocs.push({ redirect, strip: raw === '<<-', quoted, end });
      return redirect;
    }
    const target = this.word();
    return { fd: fd === '&' ? 'both' : fd ? Number(fd) : undefined, op: raw as Redirect['op'], target };
  }

  private simple(): Command {
    const assigns: Assign[] = [];
    const words: Word[] = [];
    const redirects: Redirect[] = [];
    const line = this.line;
    for (;;) {
      this.blank();
      const redirect = this.redirect();
      if (redirect) {
        redirects.push(redirect);
        continue;
      }
      const c = this.src[this.at];
      if (c === undefined || (META.has(c) && !/^[<>]\(/.test(this.src.slice(this.at, this.at + 2)))) {
        if (c === '(' && words.length === 1 && !assigns.length && !redirects.length) {
          const name = plain(words[0]);
          const close = /^\(\s*\)/.exec(this.src.slice(this.at))?.[0];
          if (!name || !close) this.unexpected();
          this.at += close.length;
          this.blank(true);
          return { t: 'function', name, body: this.command(), redirects: [] };
        }
        break;
      }
      // `declare -A m=(...)` and friends take assignments as arguments; keep arrays working there too.
      const declares =
        words.length > 0 && /^(declare|typeset|local|export|readonly)$/.test(plain(words[0]) ?? '');
      if (!words.length || declares) {
        const assign = this.assignment(declares);
        if (assign) {
          assigns.push(assign);
          continue;
        }
      }
      words.push(this.word());
    }
    if (!assigns.length && !words.length && !redirects.length) this.unexpected();
    return { t: 'simple', assigns, words, redirects, line };
  }

  private assignment(arraysOnly: boolean): Assign | null {
    const match = /^([A-Za-z_]\w*)(\[|\+?=)/.exec(this.src.slice(this.at, this.at + 200));
    if (!match) return null;
    const start = this.at;
    let index: Word | undefined;
    this.at += match[1].length;
    if (match[2] === '[') {
      this.at++;
      const text = this.balanced(']', start);
      if (text === null || !/^\+?=/.test(this.src.slice(this.at, this.at + 2))) {
        this.at = start;
        return null;
      }
      index = parseTemplate(text.replace(/^(['"])(.*)\1$/, '$2'));
    }
    const append = this.src[this.at] === '+';
    this.at += append ? 2 : 1;
    if (this.src[this.at] === '(') {
      this.at++;
      const items: Word[] = [];
      for (this.blank(true); this.src[this.at] !== ')'; this.blank(true)) {
        if (this.at >= this.src.length) this.more("unexpected EOF while looking for matching `)'");
        items.push(this.word());
      }
      this.at++;
      return { name: match[1], append, value: items };
    }
    if (arraysOnly) {
      this.at = start;
      return null;
    }
    const c = this.src[this.at];
    return {
      name: match[1],
      index,
      append,
      value: c === undefined || META.has(c) ? { parts: [] } : this.word()
    };
  }

  /* ------------------------------------------------------ [[ ]] --------------------------------------------------- */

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
    if (this.src[this.at] === '!' && /\s/.test(this.src[this.at + 1] ?? '')) {
      this.at++;
      return { t: 'not', a: this.condNot() };
    }
    if (this.src[this.at] === '(') {
      this.at++;
      const inner = this.condOr();
      this.blank(true);
      if (this.src[this.at] !== ')') this.unexpected();
      this.at++;
      return inner;
    }
    if (this.looking(']]')) this.unexpected();
    const unary = /^-([a-zA-Z])\s/.exec(this.src.slice(this.at, this.at + 3));
    if (unary) {
      this.at += 2;
      this.blank();
      return { t: 'unary', op: `-${unary[1]}`, a: this.word() };
    }
    const a = this.word();
    this.blank();
    const op = /^(==|=~|!=|=|<|>|-(?:eq|ne|lt|le|gt|ge|nt|ot|ef)(?=\s))/.exec(
      this.src.slice(this.at, this.at + 4)
    )?.[0];
    if (!op) return { t: 'unary', op: '-n', a };
    this.at += op.length;
    this.blank();
    return { t: 'binary', op, a, b: op === '=~' ? this.regexWord() : this.word() };
  }

  /** The right side of =~ may contain ( ) | unquoted. */
  private regexWord(): Word {
    const parts: Part[] = [];
    let text = '';
    let depth = 0;
    const flush = (): void => {
      if (text) parts.push(lit(text));
      text = '';
    };
    while (this.at < this.src.length) {
      const c = this.src[this.at];
      if (/\s/.test(c) && depth === 0) break;
      if (c === '(') depth++;
      if (c === ')') depth--;
      if (depth < 0) break;
      if (c === '\\') {
        text += c + (this.src[this.at + 1] ?? '');
        this.at += 2;
      } else if (c === "'" || c === '"') {
        flush();
        parts.push(...this.quoted());
      } else if (c === '$' && /[A-Za-z_{(]/.test(this.src[this.at + 1] ?? '')) {
        flush();
        const part = this.dollar(false);
        if (part) parts.push(part);
      } else {
        text += c;
        this.at++;
      }
    }
    flush();
    return { parts };
  }

  /* ------------------------------------------------------- words --------------------------------------------------- */

  word(): Word {
    const parts: Part[] = [];
    let text = '';
    /** Inside @(a|b) and its kin, where | and ( are part of the word. */
    let nested = 0;
    const flush = (): void => {
      if (text) parts.push(lit(text));
      text = '';
    };
    while (this.at < this.src.length) {
      const c = this.src[this.at];
      if (/[?*+@!]/.test(c) && this.src[this.at + 1] === '(') {
        nested++;
        text += `${c}(`;
        this.at += 2;
        continue;
      }
      if (nested && /[()|]/.test(c)) {
        nested += c === '(' ? 1 : c === ')' ? -1 : 0;
        text += c;
        this.at++;
        continue;
      }
      if ((c === '<' || c === '>') && this.src[this.at + 1] === '(' && !text && !parts.length) {
        this.at += 2;
        const body = this.script();
        this.expect(')');
        return { parts: [{ t: 'proc', dir: c, body, q: false }] };
      }
      if (META.has(c)) break;
      if (c === '\\') {
        const next = this.src[this.at + 1];
        if (next === undefined) this.more('syntax error: unexpected end of file');
        this.at += 2;
        if (next === '\n') continue;
        flush();
        parts.push(lit(next, true));
      } else if (c === "'" || c === '"') {
        flush();
        parts.push(...this.quoted());
      } else if (c === '$' && (this.src[this.at + 1] === "'" || this.src[this.at + 1] === '"')) {
        flush();
        this.at++;
        parts.push(...(this.src[this.at] === "'" ? [this.ansiQuoted()] : this.quoted()));
      } else if (c === '$' || c === '`') {
        flush();
        const part = this.dollar(false);
        if (part) parts.push(part);
        else text += c;
      } else {
        text += c;
        this.at++;
      }
    }
    flush();
    if (!parts.length) this.unexpected();
    return { parts };
  }

  private quoted(): Part[] {
    const quote = this.src[this.at++];
    if (quote === "'") {
      const end = this.src.indexOf("'", this.at);
      if (end < 0) this.more("unexpected EOF while looking for matching `''");
      const text = this.src.slice(this.at, end);
      this.at = end + 1;
      return [lit(text, true)];
    }
    const parts: Part[] = [];
    let text = '';
    for (;;) {
      const c = this.src[this.at];
      if (c === undefined) this.more('unexpected EOF while looking for matching `"\'');
      if (c === '"') break;
      if (c === '\\' && /[$`"\\\n]/.test(this.src[this.at + 1] ?? '')) {
        if (this.src[this.at + 1] !== '\n') text += this.src[this.at + 1];
        this.at += 2;
      } else if (c === '$' || c === '`') {
        const part = this.dollar(true);
        if (part) {
          if (text) parts.push(lit(text, true));
          text = '';
          parts.push(part);
        } else text += c;
      } else {
        text += c;
        this.at++;
      }
    }
    this.at++;
    if (text || !parts.length) parts.push(lit(text, true));
    return parts;
  }

  private ansiQuoted(): Part {
    let end = this.at + 1;
    while (end < this.src.length && this.src[end] !== "'") end += this.src[end] === '\\' ? 2 : 1;
    if (end >= this.src.length) this.more("unexpected EOF while looking for matching `''");
    const text = unescapeAnsi(this.src.slice(this.at + 1, end));
    this.at = end + 1;
    return lit(text, true);
  }

  /** At `$` or a backtick. Returns null (and consumes the `$`) when it is just a dollar sign. */
  private dollar(q: boolean): Part | null {
    if (this.src[this.at] === '`') {
      let end = this.at + 1;
      while (end < this.src.length && this.src[end] !== '`') end += this.src[end] === '\\' ? 2 : 1;
      if (end >= this.src.length) this.more("unexpected EOF while looking for matching ``'");
      const body = this.src.slice(this.at + 1, end).replace(/\\([$`\\])/g, '$1');
      this.at = end + 1;
      return { t: 'cmd', q, body: parse(body) };
    }
    if (this.looking('$((')) {
      const start = this.at;
      this.at += 3;
      const text = this.balanced('))', start);
      if (text !== null) return { t: 'arith', q, expr: parseTemplate(text) };
      this.at = start;
    }
    const next = this.src[this.at + 1];
    if (next === '(') {
      this.at += 2;
      const body = this.script();
      this.blank(true);
      if (this.src[this.at] !== ')') this.unexpected();
      this.at++;
      return { t: 'cmd', q, body };
    }
    if (next === '{') {
      this.at += 2;
      return this.braced(q);
    }
    this.at++;
    const name = /^(?:[A-Za-z_]\w*|[0-9@*#?$!_-])/.exec(this.src.slice(this.at, this.at + 100))?.[0];
    if (!name) return null;
    this.at += name.length;
    return { t: 'var', q, name };
  }

  private braced(q: boolean): Part {
    const open = this.at - 2;
    const bad = (): never => {
      const end = this.src.indexOf('}', this.at);
      throw new SyntaxProblem(
        `${this.src.slice(open, end < 0 ? undefined : end + 1)}: bad substitution`,
        false,
        this.line
      );
    };
    let length = false;
    let indirect = false;
    if (this.src[this.at] === '#' && this.src[this.at + 1] !== '}') {
      length = true;
      this.at++;
    } else if (this.src[this.at] === '!') {
      indirect = true;
      this.at++;
    }
    const name = /^(?:[A-Za-z_]\w*|\d+|[@*#?$!-])/.exec(this.src.slice(this.at, this.at + 100))?.[0];
    if (!name) return bad();
    this.at += name.length;
    const part: Part = { t: 'var', q, name, length, indirect };
    if (indirect && /^[@*]\}/.test(this.src.slice(this.at, this.at + 2))) {
      this.at += 2;
      return { ...part, op: 'names' };
    }
    if (this.src[this.at] === '[') {
      const start = this.at++;
      const text = this.balanced(']', start);
      part.index = parseTemplate((text ?? '').replace(/^(['"])(.*)\1$/, '$2'));
    }
    const op = /^(:[-=?+]|:|##?|%%?|\/\/|\/#|\/%|\/|\^\^?|,,?|[-=?+]|@[QULu])/.exec(
      this.src.slice(this.at, this.at + 2)
    )?.[0];
    if (op && this.src[this.at] !== '}') {
      this.at += op.length;
      part.op = op;
      if (op === ':') {
        const [offset, len] = this.operand(q, '').split;
        part.arg = offset;
        part.arg2 = len;
      } else if (op.startsWith('/')) {
        const { split } = this.operand(q, '/');
        part.arg = split[0];
        part.arg2 = split[1] ?? { parts: [] };
      } else part.arg = this.operand(q, null).split[0];
    }
    if (this.src[this.at] !== '}') {
      if (this.at >= this.src.length) this.more("unexpected EOF while looking for matching `}'");
      return bad();
    }
    this.at++;
    return part;
  }

  /** What follows the operator inside ${...}, up to the closing brace; '' splits at the first `:`, '/' at the first `/`. */
  private operand(q: boolean, separator: string | null): { split: Word[] } {
    const words: Word[] = [];
    let parts: Part[] = [];
    let text = '';
    const flush = (): void => {
      if (text) parts.push(lit(text, q && separator === null));
      text = '';
    };
    for (;;) {
      const c = this.src[this.at];
      if (c === undefined) this.more("unexpected EOF while looking for matching `}'");
      if (c === '}') break;
      if (separator !== null && !words.length && c === (separator || ':')) {
        flush();
        words.push({ parts });
        parts = [];
        this.at++;
      } else if (c === '\\') {
        flush();
        parts.push(lit(this.src[this.at + 1] ?? '', true));
        this.at += 2;
      } else if (c === '"' || (c === "'" && !q)) {
        flush();
        parts.push(...this.quoted());
      } else if (c === '$' || c === '`') {
        flush();
        const part = this.dollar(q);
        if (part) parts.push(part);
        else text += c;
      } else {
        text += c;
        this.at++;
      }
    }
    flush();
    words.push({ parts });
    return { split: words };
  }
}

const ESCAPES: Record<string, string> = {
  n: '\n',
  t: '\t',
  r: '\r',
  a: '\x07',
  b: '\b',
  e: '\x1b',
  E: '\x1b',
  f: '\f',
  v: '\v',
  '\\': '\\',
  "'": "'",
  '"': '"',
  '?': '?'
};

/** Escapes of $'...', echo -e and printf. */
export function unescapeAnsi(text: string): string {
  return text.replace(
    /\\(?:x([0-9a-fA-F]{1,2})|u([0-9a-fA-F]{1,4})|U([0-9a-fA-F]{1,8})|0?([0-7]{1,3})|([\s\S]))/g,
    (all, hex?: string, u4?: string, u8?: string, octal?: string, single?: string) => {
      const code = hex ?? u4 ?? u8;
      if (code) return String.fromCodePoint(parseInt(code, 16));
      if (octal) return String.fromCharCode(parseInt(octal, 8));
      return ESCAPES[single ?? ''] ?? all;
    }
  );
}
