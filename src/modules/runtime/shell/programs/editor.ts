import { charWidth } from '../tty/width';

export interface Place {
  row: number;
  col: number;
}
export const before = (a: Place, b: Place): boolean => a.row < b.row || (a.row === b.row && a.col < b.col);

/** Text with a cursor, undo and a scrolled view: what nano and vim have in common. */
export class TextBuffer {
  lines: string[];
  row = 0;
  col = 0;
  top = 0;
  left = 0;
  /** Column the cursor wants to be in while moving over shorter lines. */
  want = 0;
  dirty = false;
  private past: { lines: string[]; row: number; col: number; tag: string }[] = [];
  private future: { lines: string[]; row: number; col: number; tag: string }[] = [];
  private saved: string[];

  constructor(text: string) {
    this.lines = text.replace(/\n$/, '').split('\n');
    this.saved = this.lines;
  }
  get line(): string {
    return this.lines[this.row] ?? '';
  }
  get text(): string {
    return this.lines.length === 1 && !this.lines[0] ? '' : `${this.lines.join('\n')}\n`;
  }
  markSaved(): void {
    this.saved = [...this.lines];
    this.dirty = false;
  }

  /** Call before a change. Changes with the same tag in a row undo together. */
  checkpoint(tag = ''): void {
    if (tag && this.past.at(-1)?.tag === tag && !this.future.length) return;
    this.past.push({ lines: [...this.lines], row: this.row, col: this.col, tag });
    if (this.past.length > 400) this.past.shift();
    this.future = [];
  }
  /** The next change starts a new undo step. */
  settle(): void {
    const last = this.past.at(-1);
    if (last) last.tag = '';
  }
  private travel(from: typeof this.past, to: typeof this.past): boolean {
    const state = from.pop();
    if (!state) return false;
    to.push({ lines: [...this.lines], row: this.row, col: this.col, tag: '' });
    Object.assign(this, { lines: state.lines, row: state.row, col: state.col });
    this.dirty = this.lines.length !== this.saved.length || this.lines.some((l, i) => l !== this.saved[i]);
    return true;
  }
  undo = (): boolean => this.travel(this.past, this.future);
  redo = (): boolean => this.travel(this.future, this.past);

  clamp(most = this.line.length): void {
    this.row = Math.max(0, Math.min(this.lines.length - 1, this.row));
    this.col = Math.max(0, Math.min(most, this.col));
  }
  vertical(by: number): void {
    this.row = Math.max(0, Math.min(this.lines.length - 1, this.row + by));
    this.col = Math.min(this.line.length, this.want);
  }
  to(place: Place): void {
    this.row = place.row;
    this.col = place.col;
    this.want = place.col;
  }

  insert(text: string): void {
    const parts = text.split('\n');
    const { line } = this;
    const tail = line.slice(this.col);
    if (parts.length === 1) this.lines[this.row] = line.slice(0, this.col) + text + tail;
    else
      this.lines.splice(
        this.row,
        1,
        line.slice(0, this.col) + parts[0],
        ...parts.slice(1, -1),
        parts[parts.length - 1] + tail
      );
    this.row += parts.length - 1;
    this.col = parts.length === 1 ? this.col + text.length : parts[parts.length - 1].length;
    this.want = this.col;
    this.dirty = true;
  }
  between(a: Place, b: Place): string {
    const [from, to] = before(a, b) ? [a, b] : [b, a];
    if (from.row === to.row) return this.lines[from.row].slice(from.col, to.col);
    return [
      this.lines[from.row].slice(from.col),
      ...this.lines.slice(from.row + 1, to.row),
      this.lines[to.row].slice(0, to.col)
    ].join('\n');
  }
  remove(a: Place, b: Place): string {
    const [from, to] = before(a, b) ? [a, b] : [b, a];
    const text = this.between(from, to);
    this.lines.splice(
      from.row,
      to.row - from.row + 1,
      this.lines[from.row].slice(0, from.col) + this.lines[to.row].slice(to.col)
    );
    this.to(from);
    if (text) this.dirty = true;
    return text;
  }
  backspace(): void {
    if (this.col > 0)
      this.remove(
        { row: this.row, col: this.col - ([...this.line.slice(0, this.col)].at(-1)?.length ?? 1) },
        { row: this.row, col: this.col }
      );
    else if (this.row > 0)
      this.remove({ row: this.row - 1, col: this.lines[this.row - 1].length }, { row: this.row, col: 0 });
  }
  deleteForward(): void {
    if (this.col < this.line.length)
      this.remove(
        { row: this.row, col: this.col },
        { row: this.row, col: this.col + ([...this.line.slice(this.col)][0]?.length ?? 1) }
      );
    else if (this.row < this.lines.length - 1)
      this.remove({ row: this.row, col: this.col }, { row: this.row + 1, col: 0 });
  }

  /** Next match after (or before) the cursor, wrapping around. */
  find(
    pattern: RegExp,
    backwards = false,
    from: Place = this
  ): (Place & { length: number; wrapped: boolean }) | null {
    const global = new RegExp(
      pattern.source,
      pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`
    );
    const n = this.lines.length;
    for (let i = 0; i <= n; i++) {
      const row = (((backwards ? from.row - i : from.row + i) % n) + n) % n;
      const hits = [...this.lines[row].matchAll(global)].map((m) => ({
        row,
        col: m.index,
        length: m[0].length
      }));
      const fits = hits.filter((h) =>
        i === 0
          ? backwards
            ? h.col < from.col
            : h.col > from.col
          : i === n
            ? backwards
              ? h.col >= from.col
              : h.col <= from.col
            : true
      );
      const hit = backwards ? fits.at(-1) : fits[0];
      if (hit) return { ...hit, wrapped: backwards ? row > from.row || i === n : row < from.row || i === n };
    }
    return null;
  }

  /** Moves the view so the cursor is on screen. */
  scroll(height: number, width: number, tab: number, centre = false): void {
    if (this.row < this.top || this.row >= this.top + height)
      this.top =
        centre || Math.abs(this.row - this.top) > height * 2
          ? Math.max(0, this.row - Math.floor(height / 2))
          : this.row < this.top
            ? this.row
            : this.row - height + 1;
    const x = columnOf(this.line, this.col, tab);
    if (x < width - 1) this.left = 0;
    else if (x < this.left || x >= this.left + width - 1) this.left = Math.max(0, x - Math.floor(width / 2));
  }
}

/** Screen column of a position in a line. */
export function columnOf(line: string, col: number, tab: number): number {
  let x = 0;
  for (const ch of line.slice(0, col)) x += ch === '\t' ? tab - (x % tab) : charWidth(ch);
  return x;
}

const COMMENT = 36;
const RULES: Record<string, [RegExp, number][]> = {
  py: [
    [/#.*/y, COMMENT],
    [/"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)|[rfbu]*"(?:\\.|[^"\\])*"?|[rfbu]*'(?:\\.|[^'\\])*'?/iy, 32],
    [
      /\b(?:and|as|assert|async|await|break|class|continue|def|del|elif|else|except|finally|for|from|global|if|import|in|is|lambda|nonlocal|not|or|pass|raise|return|try|while|with|yield)\b/y,
      33
    ],
    [/\b(?:True|False|None|self|print|len|range|open|int|str|float|list|dict|super)\b/y, 35],
    [/@[\w.]+/y, 35],
    [/\b\d[\w.]*/y, 31]
  ],
  js: [
    [/\/\/.*|\/\*.*?(?:\*\/|$)/y, COMMENT],
    [/"(?:\\.|[^"\\])*"?|'(?:\\.|[^'\\])*'?|`(?:\\.|[^`\\])*`?/y, 32],
    [
      /\b(?:async|await|break|case|catch|class|const|continue|default|delete|do|else|export|extends|finally|for|from|function|if|import|in|instanceof|let|new|of|return|switch|throw|try|typeof|var|void|while|yield)\b/y,
      33
    ],
    [/\b(?:true|false|null|undefined|this|console|document|window)\b/y, 35],
    [/\b\d[\w.]*/y, 31]
  ],
  sh: [
    [/#.*/y, COMMENT],
    [/"(?:\\.|[^"\\])*"?|'[^']*'?/y, 32],
    [/\$(?:\w+|\{[^}]*\}|[@#?*$!])/y, 35],
    [
      /\b(?:if|then|else|elif|fi|for|while|until|do|done|case|esac|in|function|return|export|local|exit|echo|cd|set|source)\b/y,
      33
    ]
  ],
  json: [
    [/"(?:\\.|[^"\\])*"(?=\s*:)/y, 36],
    [/"(?:\\.|[^"\\])*"?/y, 32],
    [/\b(?:true|false|null)\b/y, 35],
    [/-?\b\d[\d.eE+-]*/y, 31]
  ],
  yaml: [
    [/#.*/y, COMMENT],
    [/[\w.-]+(?=:(?:\s|$))/y, 33],
    [/"[^"]*"?|'[^']*'?/y, 32],
    [/\b(?:true|false|null|\d[\d.]*)\b/y, 31]
  ],
  html: [
    [/<!--.*?(?:-->|$)/y, COMMENT],
    [/<\/?[\w-]+|\/?>/y, 33],
    [/"[^"]*"?/y, 32],
    [/[\w-]+(?==)/y, 35]
  ],
  md: [
    [/^#+ .*/y, 33],
    [/`[^`]+`/y, 32],
    [/\*\*[^*]+\*\*/y, 35]
  ]
};
export function language(file: string, first: string): string {
  const extension = /\.(\w+)$/.exec(file)?.[1]?.toLowerCase() ?? '';
  const name = {
    py: 'py',
    js: 'js',
    mjs: 'js',
    ts: 'js',
    jsx: 'js',
    tsx: 'js',
    css: 'js',
    c: 'js',
    cpp: 'js',
    sh: 'sh',
    bash: 'sh',
    bashrc: 'sh',
    profile: 'sh',
    env: 'sh',
    json: 'json',
    yml: 'yaml',
    yaml: 'yaml',
    toml: 'yaml',
    html: 'html',
    xml: 'html',
    svg: 'html',
    md: 'md'
  }[extension];
  return name ?? (/^#!.*python/.test(first) ? 'py' : /^#!.*sh/.test(first) ? 'sh' : '');
}

/**
 * One line as it appears on screen: tabs expanded, syntax coloured, cut to the visible columns. `marks` are ranges of
 * the line shown inverted (selection, search hits).
 */
export function renderLine(
  line: string,
  view: { left: number; width: number; tab: number; language: string; marks?: [from: number, to: number][] }
): string {
  const { left, width, tab, marks = [] } = view;
  const colors = new Uint8Array(line.length);
  const rules = line.length < 2000 ? (RULES[view.language] ?? []) : [];
  for (let i = 0; i < line.length && rules.length;) {
    let hit = 0;
    for (const [pattern, color] of rules) {
      pattern.lastIndex = i;
      const match = pattern.exec(line);
      if (!match?.[0]) continue;
      hit = match[0].length;
      colors.fill(color, i, i + hit);
      break;
    }
    i += hit || 1;
  }
  let out = '';
  let x = 0;
  let style = '';
  let at = 0;
  for (const ch of line) {
    const w = ch === '\t' ? tab - (x % tab) : charWidth(ch);
    if (x >= left + width) break;
    if (x >= left) {
      const marked = marks.some(([a, b]) => at >= a && at < b);
      const next = `${colors[at] ? `\x1b[${colors[at]}m` : ''}${marked ? '\x1b[7m' : ''}`;
      if (next !== style) out += `\x1b[0m${next}`;
      style = next;
      out +=
        ch === '\t'
          ? ' '.repeat(Math.min(w, left + width - x))
          : ch < ' '
            ? '^'
            : x + w > left + width
              ? ''
              : ch;
    }
    x += w;
    at += ch.length;
  }
  return out + (style ? '\x1b[0m' : '');
}
