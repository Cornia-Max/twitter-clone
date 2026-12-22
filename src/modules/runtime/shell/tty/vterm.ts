import { charWidth } from './width';

interface Cell {
  ch: string;
  style: string;
}
const EMPTY: Cell = { ch: ' ', style: '' };

/** What a pane's programs drew: enough of a VT220/xterm for full-screen programs, colours and scrolling regions. */
export class VTerm {
  private screen: Cell[][];
  private other: Cell[][] | null = null;
  /** Lines that scrolled off the top, already rendered. */
  readonly history: string[] = [];
  x = 0;
  y = 0;
  cursorVisible = true;
  /** Modes a program asked for, to pass on to the real terminal. */
  bracketedPaste = false;
  title = '';
  bell = false;
  private style = new Map<string, string>();
  private styleText = '';
  private saved = { x: 0, y: 0, style: new Map<string, string>() };
  private mainCursor = { x: 0, y: 0 };
  private top = 0;
  private bottom: number;
  private wrapNext = false;
  private pending = '';

  constructor(
    public cols: number,
    public rows: number
  ) {
    this.screen = this.blank(rows);
    this.bottom = rows - 1;
  }
  get alternate(): boolean {
    return this.other !== null;
  }
  private blank(rows: number): Cell[][] {
    return Array.from({ length: rows }, () => this.blankLine());
  }
  private blankLine = (): Cell[] => new Array<Cell>(this.cols).fill(EMPTY);

  resize(cols: number, rows: number): void {
    const fit = (screen: Cell[][]): Cell[][] =>
      screen.map((line) =>
        line.length > cols
          ? line.slice(0, cols)
          : [...line, ...new Array<Cell>(cols - line.length).fill(EMPTY)]
      );
    this.cols = cols;
    this.screen = fit(this.screen);
    if (this.other) this.other = fit(this.other);
    while (this.screen.length > rows) {
      // Empty lines below the cursor go first.
      if (this.y < this.screen.length - 1 && this.screen[this.screen.length - 1].every((c) => c.ch === ' '))
        this.screen.pop();
      else {
        const gone = this.screen.shift();
        if (gone && !this.other) this.history.push(renderCells(gone));
        this.y = Math.max(0, this.y - 1);
      }
    }
    while (this.screen.length < rows) this.screen.push(this.blankLine());
    if (this.other) {
      while (this.other.length > rows) this.other.pop();
      while (this.other.length < rows) this.other.push(this.blankLine());
    }
    this.rows = rows;
    this.top = 0;
    this.bottom = rows - 1;
    this.x = Math.min(this.x, cols - 1);
    this.y = Math.min(this.y, rows - 1);
  }

  /** Rows as text with escape sequences, without trailing blanks. */
  lines(): string[] {
    return this.screen.map(renderCells);
  }
  plain(): string[] {
    return this.screen.map((line) =>
      line
        .map((c) => c.ch)
        .join('')
        .trimEnd()
    );
  }

  write(data: string): void {
    const text = this.pending + data;
    this.pending = '';
    for (let i = 0; i < text.length;) {
      const code = text.charCodeAt(i);
      if (code === 0x1b) {
        const match =
          /^\x1b(?:\[([0-9;?<>=! ]*)([@-~])|\]([^\x07\x1b]*)(?:\x07|\x1b\\)|([()#%])(.)|([^[\]()#%]))/.exec(
            text.slice(i, i + 4096)
          );
        if (!match) {
          if (text.length - i < 4096) {
            this.pending = text.slice(i);
            return;
          }
          i++;
          continue;
        }
        i += match[0].length;
        if (match[2]) this.csi(match[1], match[2]);
        else if (match[3] !== undefined) this.osc(match[3]);
        else if (match[6]) this.escape(match[6]);
        continue;
      }
      if (code < 32 || code === 127) {
        this.control(code);
        i++;
        continue;
      }
      const ch = String.fromCodePoint(text.codePointAt(i) ?? 32);
      i += ch.length;
      this.put(ch);
    }
  }

  private put(ch: string): void {
    const width = charWidth(ch);
    if (!width) {
      const line = this.screen[this.y];
      const at = Math.max(0, this.x - 1);
      line[at] = { ch: line[at].ch + ch, style: line[at].style };
      return;
    }
    if (this.wrapNext || this.x + width > this.cols) {
      this.x = 0;
      this.newline();
      this.wrapNext = false;
    }
    const line = this.screen[this.y];
    line[this.x] = { ch, style: this.styleText };
    if (width === 2 && this.x + 1 < this.cols) line[this.x + 1] = { ch: '', style: this.styleText };
    this.x += width;
    if (this.x >= this.cols) {
      this.x = this.cols - 1;
      this.wrapNext = true;
    }
  }
  private control(code: number): void {
    this.wrapNext = this.wrapNext && code === 7;
    if (code === 13) this.x = 0;
    else if (code === 10 || code === 11 || code === 12) this.newline();
    else if (code === 8) this.x = Math.max(0, this.x - 1);
    else if (code === 9) this.x = Math.min(this.cols - 1, (Math.floor(this.x / 8) + 1) * 8);
    else if (code === 7) this.bell = true;
  }
  private newline(): void {
    if (this.y === this.bottom) this.scrollUp(1);
    else if (this.y < this.rows - 1) this.y++;
  }
  private scrollUp(n: number): void {
    for (let i = 0; i < Math.min(n, this.bottom - this.top + 1); i++) {
      const [gone] = this.screen.splice(this.top, 1);
      if (this.top === 0 && !this.other) {
        this.history.push(renderCells(gone));
        if (this.history.length > 2000) this.history.splice(0, 200);
      }
      this.screen.splice(this.bottom, 0, this.blankLine());
    }
  }
  private scrollDown(n: number): void {
    for (let i = 0; i < Math.min(n, this.bottom - this.top + 1); i++) {
      this.screen.splice(this.bottom, 1);
      this.screen.splice(this.top, 0, this.blankLine());
    }
  }
  private escape(ch: string): void {
    if (ch === '7') this.saved = { x: this.x, y: this.y, style: new Map(this.style) };
    else if (ch === '8') this.restore();
    else if (ch === 'M') {
      if (this.y === this.top) this.scrollDown(1);
      else this.y = Math.max(0, this.y - 1);
    } else if (ch === 'D') this.newline();
    else if (ch === 'E') {
      this.x = 0;
      this.newline();
    } else if (ch === 'c') {
      this.screen = this.blank(this.rows);
      this.x = this.y = 0;
      this.setStyle(new Map());
    }
  }
  private restore(): void {
    this.x = Math.min(this.saved.x, this.cols - 1);
    this.y = Math.min(this.saved.y, this.rows - 1);
    this.setStyle(new Map(this.saved.style));
  }
  private osc(text: string): void {
    const match = /^[02];(.*)$/.exec(text);
    if (match) this.title = match[1];
  }
  private setStyle(style: Map<string, string>): void {
    this.style = style;
    this.styleText = [...style.values()].join(';');
  }

  private csi(params: string, final: string): void {
    const numbers = params
      .replace(/^[?<>=!]/, '')
      .split(';')
      .map((n) => (n === '' ? NaN : parseInt(n, 10)));
    const arg = (i = 0, fallback = 1): number => (Number.isNaN(numbers[i] ?? NaN) ? fallback : numbers[i]);
    const n = Math.max(1, arg());
    if (params.startsWith('?')) {
      for (const mode of numbers) this.privateMode(mode, final === 'h');
      return;
    }
    if (/^[<>=!]/.test(params) || / $/.test(params)) return;
    this.wrapNext = false;
    const line = this.screen[this.y];
    switch (final) {
      case 'A':
        this.y = Math.max(this.y < this.top ? 0 : this.top, this.y - n);
        break;
      case 'B':
      case 'e':
        this.y = Math.min(this.y > this.bottom ? this.rows - 1 : this.bottom, this.y + n);
        break;
      case 'C':
      case 'a':
        this.x = Math.min(this.cols - 1, this.x + n);
        break;
      case 'D':
        this.x = Math.max(0, this.x - n);
        break;
      case 'E':
        this.x = 0;
        this.y = Math.min(this.bottom, this.y + n);
        break;
      case 'F':
        this.x = 0;
        this.y = Math.max(this.top, this.y - n);
        break;
      case 'G':
      case '`':
        this.x = Math.min(this.cols, n) - 1;
        break;
      case 'd':
        this.y = Math.min(this.rows, n) - 1;
        break;
      case 'H':
      case 'f':
        this.y = Math.max(0, Math.min(this.rows, arg()) - 1);
        this.x = Math.max(0, Math.min(this.cols, arg(1)) - 1);
        break;
      case 'J': {
        const how = arg(0, 0);
        if (how === 0) {
          line.fill(EMPTY, this.x);
          for (let r = this.y + 1; r < this.rows; r++) this.screen[r] = this.blankLine();
        } else if (how === 1) {
          line.fill(EMPTY, 0, this.x + 1);
          for (let r = 0; r < this.y; r++) this.screen[r] = this.blankLine();
        } else if (how === 2) this.screen = this.blank(this.rows);
        else this.history.length = 0;
        break;
      }
      case 'K': {
        const how = arg(0, 0);
        line.fill(this.background(), how === 0 ? this.x : 0, how === 1 ? this.x + 1 : this.cols);
        break;
      }
      case 'L':
      case 'M':
        if (this.y < this.top || this.y > this.bottom) break;
        for (let i = 0; i < Math.min(n, this.bottom - this.y + 1); i++)
          if (final === 'L') {
            this.screen.splice(this.bottom, 1);
            this.screen.splice(this.y, 0, this.blankLine());
          } else {
            this.screen.splice(this.y, 1);
            this.screen.splice(this.bottom, 0, this.blankLine());
          }
        break;
      case 'P':
        line.splice(this.x, n);
        while (line.length < this.cols) line.push(EMPTY);
        break;
      case '@':
        line.splice(this.x, 0, ...new Array<Cell>(Math.min(n, this.cols)).fill(EMPTY));
        line.length = this.cols;
        break;
      case 'X':
        line.fill(EMPTY, this.x, Math.min(this.cols, this.x + n));
        break;
      case 'S':
        this.scrollUp(n);
        break;
      case 'T':
        this.scrollDown(n);
        break;
      case 'r':
        this.top = Math.max(0, arg() - 1);
        this.bottom = Math.min(this.rows, arg(1, this.rows)) - 1;
        this.x = this.y = 0;
        break;
      case 's':
        this.saved = { x: this.x, y: this.y, style: new Map(this.style) };
        break;
      case 'u':
        this.restore();
        break;
      case 'm':
        this.sgr(numbers);
    }
  }
  /** Erasing paints with the current background. */
  private background(): Cell {
    const color = this.style.get('bg');
    return color ? { ch: ' ', style: color } : EMPTY;
  }
  private sgr(numbers: number[]): void {
    const style = new Map(this.style);
    for (let i = 0; i < numbers.length; i++) {
      const n = Number.isNaN(numbers[i]) ? 0 : numbers[i];
      if (n === 0) style.clear();
      else if (n >= 1 && n <= 9) style.set(n <= 2 ? `w${n}` : `a${n}`, String(n));
      else if (n === 22) {
        style.delete('w1');
        style.delete('w2');
      } else if (n >= 23 && n <= 29) style.delete(`a${n - 20}`);
      else if (n === 38 || n === 48) {
        const length = numbers[i + 1] === 5 ? 2 : 4;
        style.set(n === 38 ? 'fg' : 'bg', numbers.slice(i, i + length + 1).join(';'));
        i += length;
      } else if (n === 39) style.delete('fg');
      else if (n === 49) style.delete('bg');
      else if ((n >= 30 && n <= 37) || (n >= 90 && n <= 97)) style.set('fg', String(n));
      else if ((n >= 40 && n <= 47) || (n >= 100 && n <= 107)) style.set('bg', String(n));
    }
    this.setStyle(style);
  }
  private privateMode(mode: number, on: boolean): void {
    if (mode === 25) this.cursorVisible = on;
    else if (mode === 2004) this.bracketedPaste = on;
    else if (mode === 1049 || mode === 47 || mode === 1047) {
      if (on === this.alternate) return;
      if (on) {
        this.other = this.screen;
        this.mainCursor = { x: this.x, y: this.y };
        this.screen = this.blank(this.rows);
        this.x = this.y = 0;
      } else {
        this.screen = this.other as Cell[][];
        this.other = null;
        this.x = Math.min(this.mainCursor.x, this.cols - 1);
        this.y = Math.min(this.mainCursor.y, this.rows - 1);
        this.setStyle(new Map());
      }
      this.top = 0;
      this.bottom = this.rows - 1;
    }
  }
}

function renderCells(line: Cell[]): string {
  let end = line.length;
  while (end > 0 && line[end - 1].ch === ' ' && !line[end - 1].style) end--;
  let out = '';
  let style = '';
  for (let i = 0; i < end; i++) {
    const cell = line[i];
    if (cell.style !== style) {
      out += cell.style ? `\x1b[0;${cell.style}m` : '\x1b[0m';
      ({ style } = cell);
    }
    out += cell.ch;
  }
  return style ? `${out}\x1b[0m` : out;
}
