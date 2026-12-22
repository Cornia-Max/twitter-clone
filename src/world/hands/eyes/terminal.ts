import { VSCODE_DARK, VSCODE_LIGHT, CONSOLE_DARK } from '@/ui/terminal/themes';
import { canvasOf } from '@/world/pictures/files';
import { SHARP } from './paint';
import type { IBufferCell } from '@xterm/xterm';
import type { TerminalTheme } from '@/ui/terminal/themes';
import type { Device } from './device';

/* A terminal window, painted cell by cell from what its programs printed. xterm.js reads the colours and the moves of the
   cursor, so a vim that is open looks like one. */

/** What their programs were told when they ran (../desk.ts). */
const cols = 110;

interface Look {
  theme: TerminalTheme;
  font: string;
  size: number;
  /** Height of a line in font sizes. */
  leading: number;
  pad: [x: number, y: number];
  /** Height of what the window has above it. */
  bar: number;
  radius: number;
}

const CAMPBELL: TerminalTheme = {
  foreground: '#cccccc',
  background: '#0c0c0c',
  cursor: '#ffffff',
  black: '#0c0c0c',
  red: '#c50f1f',
  green: '#13a10e',
  yellow: '#c19c00',
  blue: '#0037da',
  magenta: '#881798',
  cyan: '#3a96dd',
  white: '#cccccc',
  brightBlack: '#767676',
  brightRed: '#e74856',
  brightGreen: '#16c60c',
  brightYellow: '#f9f1a5',
  brightBlue: '#3b78ff',
  brightMagenta: '#b4009e',
  brightCyan: '#61d6d6',
  brightWhite: '#f2f2f2'
};

const lookOf = ({ terminal, dark }: Pick<Device, 'terminal' | 'dark'>): Look => {
  switch (terminal) {
    case 'windows':
      return {
        theme: CAMPBELL,
        font: 'Cascadia Mono',
        size: 14,
        leading: 1.2,
        pad: [8, 8],
        bar: 40,
        radius: 8
      };
    case 'gnome':
      return {
        theme: { ...CONSOLE_DARK, background: '#300a24', cursor: '#ffffff' },
        font: 'Ubuntu Mono',
        size: 16,
        leading: 1.12,
        pad: [4, 3],
        bar: 38,
        radius: 12
      };
    case 'vscode':
      return {
        theme: dark ? VSCODE_DARK : VSCODE_LIGHT,
        font: 'DejaVu Mono',
        size: 12,
        leading: 1.4,
        pad: [20, 8],
        bar: 35,
        radius: 0
      };
  }
};

/* The typefaces these systems bring along. */
const FONT_FILES: Record<string, string> = {
  'DejaVu Mono': 'dejavu-mono',
  'Cascadia Mono': 'cascadia-mono',
  'Ubuntu Mono': 'ubuntu-mono'
};
const SUBSETS: Record<string, string> = {
  latin: 'U+0-24F,U+2000-206F,U+20A0-20CF,U+2100-21FF,U+2200-22FF,U+2500-25FF,U+2600-27BF,U+E0A0-E0D4',
  cyrillic: 'U+400-45F,U+490-491,U+4B0-4B1',
  greek: 'U+370-3FF'
};
const fonts = new Map<string, Promise<void>>();
function loadFont(family: string, text: string): Promise<void> {
  const wanted = Object.keys(SUBSETS).filter(
    (name) => name === 'latin' || (name === 'greek' ? /[\u0370-\u03ff]/ : /[\u0400-\u04ff]/).test(text)
  );
  return Promise.all(
    wanted.flatMap((subset) =>
      [400, 700].map((weight) => {
        const key = `${family} ${subset} ${weight}`;
        let font = fonts.get(key);
        if (!font) {
          const name = FONT_FILES[family];
          font = new FontFace(
            `mw ${family}`,
            `url(https://cdn.jsdelivr.net/npm/@fontsource/${name}@5.3.1/files/${name}-${subset}-${weight}-normal.woff2) format("woff2")`,
            { weight: String(weight), unicodeRange: SUBSETS[subset] }
          )
            .load()
            .then((face) => void document.fonts.add(face))
            // Without it the letters of the next typeface in the list stand in.
            .catch(() => void fonts.delete(key));
          fonts.set(key, font);
        }
        return font;
      })
    )
  ).then(() => undefined);
}

const PALETTE = [
  'black',
  'red',
  'green',
  'yellow',
  'blue',
  'magenta',
  'cyan',
  'white',
  'brightBlack',
  'brightRed',
  'brightGreen',
  'brightYellow',
  'brightBlue',
  'brightMagenta',
  'brightCyan',
  'brightWhite'
] as const;
const LEVELS = [0, 95, 135, 175, 215, 255];
function indexed(n: number, theme: TerminalTheme): string {
  if (n < 16) return theme[PALETTE[n]] ?? '#888888';
  if (n > 231) {
    const grey = 8 + (n - 232) * 10;
    return `rgb(${grey},${grey},${grey})`;
  }
  const at = n - 16;
  return `rgb(${LEVELS[Math.floor(at / 36)]},${LEVELS[Math.floor(at / 6) % 6]},${LEVELS[at % 6]})`;
}
const rgb = (n: number): string => `rgb(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255})`;

export interface TerminalShot {
  /** The lines are cut to those around these words; without them, the last ones are shown as in the window. */
  at?: string;
  /** Only so many lines, without the window around them. */
  lines?: number;
  title: string;
}

export async function paintTerminal(
  screen: string,
  device: Pick<Device, 'terminal' | 'dark' | 'rows'>,
  { at, lines, title }: TerminalShot
): Promise<{ canvas: HTMLCanvasElement; found: boolean }> {
  const { rows } = device;
  const look = lookOf(device);
  const [{ Terminal }] = await Promise.all([import('@xterm/xterm'), loadFont(look.font, screen)]);
  const term = new Terminal({ cols, rows, scrollback: 5000, allowProposedApi: true, convertEol: true });
  try {
    await new Promise<void>((done) => term.write(screen.slice(-400_000), done));
    const buffer = term.buffer.active;
    const last = Math.min(buffer.length - 1, buffer.baseY + buffer.cursorY);
    const textOf = (y: number): string => buffer.getLine(y)?.translateToString(true) ?? '';
    let end = buffer.type === 'alternate' ? buffer.length - 1 : last;
    let found = !at;
    const wanted = at?.replace(/\s+/g, ' ').trim().toLowerCase();
    if (wanted)
      for (let y = last; y >= 0; y--)
        if (textOf(y).replace(/\s+/g, ' ').toLowerCase().includes(wanted)) {
          found = true;
          end = Math.min(last, y + Math.floor((lines ?? rows) / 2));
          break;
        }
    const cut = !!lines && lines < rows;
    const count = cut ? lines : rows;
    const start = buffer.type === 'alternate' && !cut ? 0 : Math.max(0, end - count + 1);
    return { canvas: draw(), found };

    function draw(): HTMLCanvasElement {
      const { theme, size, leading, pad } = look;
      const bar = cut ? 0 : look.bar;
      const family = `"mw ${look.font}", "JetBrains Mono Variable", "Droid Sans Mono", Menlo, Consolas, monospace`;
      const { context: ruler } = canvasOf(1, 1);
      ruler.font = `${size}px ${family}`;
      const cell = ruler.measureText('MMMMMMMMMM').width / 10;
      const high = Math.round(size * leading);
      // A part is as wide as what stands in it, like a rectangle somebody pulls open with the mouse.
      const shown = cut ? Math.min(count, end - start + 1) : count;
      const longest = Math.max(...Array.from({ length: shown }, (_, i) => textOf(start + i).length), 24);
      const across = cut ? Math.min(cols, longest + 2) : cols;
      const width = Math.ceil(across * cell + pad[0] * 2);
      const height = Math.ceil(shown * high + pad[1] * 2 + bar);
      const { canvas, context: c } = canvasOf(width * SHARP, height * SHARP);
      c.scale(SHARP, SHARP);
      const ground = theme.background ?? '#000000';
      c.fillStyle = ground;
      c.fillRect(0, 0, width, height);
      if (bar) windowBar(c, device, { width, height: bar, title, ground });
      c.textBaseline = 'alphabetic';
      const probe = buffer.getNullCell();
      for (let i = 0; i < shown; i++) {
        const line = buffer.getLine(start + i);
        if (!line) continue;
        const y = bar + pad[1] + i * high;
        const base = y + high / 2 + size * 0.36;
        // Grounds first: a letter may reach into the next cell.
        for (const pass of ['ground', 'ink'] as const)
          for (let x = 0; x < across; x++) {
            const one = line.getCell(x, probe);
            if (!one?.getWidth()) continue;
            const { ink, back } = coloursOf(one, theme);
            const left = pad[0] + x * cell;
            const wide = one.getWidth() * cell;
            if (pass === 'ground') {
              if (!back) continue;
              c.fillStyle = back;
              c.fillRect(left, y, wide + 0.4, high);
              continue;
            }
            const letter = one.getChars();
            if (!letter || letter === ' ' || one.isInvisible()) continue;
            c.fillStyle = ink;
            c.globalAlpha = one.isDim() ? 0.6 : 1;
            if (!block(c, letter, left, y, wide, high)) {
              c.font = `${one.isItalic() ? 'italic ' : ''}${one.isBold() ? 'bold ' : ''}${size}px ${family}`;
              c.fillText(letter, left, base);
            }
            if (one.isUnderline()) c.fillRect(left, base + 2, wide, 1);
            if (one.isStrikethrough()) c.fillRect(left, y + high / 2, wide, 1);
            c.globalAlpha = 1;
          }
        if (start + i === buffer.baseY + buffer.cursorY && !cut) {
          c.fillStyle = theme.cursor ?? '#ffffff';
          const left = pad[0] + buffer.cursorX * cell;
          if (device.terminal === 'windows') c.fillRect(left, y + 1, 1, high - 2);
          else {
            c.globalAlpha = 0.75;
            c.fillRect(left, y + 1, cell, high - 2);
            c.globalAlpha = 1;
          }
        }
      }
      return bar && look.radius ? rounded(canvas, look.radius * SHARP) : canvas;
    }
  } finally {
    term.dispose();
  }
}

function coloursOf(cell: IBufferCell, theme: TerminalTheme): { ink: string; back: string | null } {
  let ink = cell.isFgDefault()
    ? (theme.foreground ?? '#ffffff')
    : cell.isFgRGB()
      ? rgb(cell.getFgColor())
      : indexed(cell.getFgColor() + (cell.isBold() && cell.getFgColor() < 8 ? 8 : 0), theme);
  let back = cell.isBgDefault()
    ? null
    : cell.isBgRGB()
      ? rgb(cell.getBgColor())
      : indexed(cell.getBgColor(), theme);
  if (cell.isInverse()) [ink, back] = [back ?? theme.background ?? '#000000', ink];
  return { ink, back };
}

/** Bars and lines have to meet at the edges of their cells, which no typeface manages at every size. */
function block(
  c: CanvasRenderingContext2D,
  letter: string,
  x: number,
  y: number,
  width: number,
  height: number
): boolean {
  const code = letter.codePointAt(0)!;
  const fill = (l: number, t: number, w: number, h: number): boolean => {
    c.fillRect(x + l * width, y + t * height, w * width + (l + w === 1 ? 0.4 : 0), h * height);
    return true;
  };
  if (code === 0x2588) return fill(0, 0, 1, 1);
  if (code === 0x2580) return fill(0, 0, 1, 0.5);
  if (code >= 0x2581 && code <= 0x2587) return fill(0, 1 - (code - 0x2580) / 8, 1, (code - 0x2580) / 8);
  if (code >= 0x2589 && code <= 0x258f) return fill(0, 0, (0x2590 - code) / 8, 1);
  if (code === 0x2590) return fill(0.5, 0, 0.5, 1);
  const thick = code === 0x2501 || code === 0x2503 || code === 0x2578 || code === 0x257a ? 2.4 : 1;
  const across = thick / height;
  const down = thick / width;
  const arms: Record<number, [left: boolean, right: boolean, up: boolean, down: boolean]> = {
    0x2500: [true, true, false, false],
    0x2501: [true, true, false, false],
    0x2502: [false, false, true, true],
    0x2503: [false, false, true, true],
    0x250c: [false, true, false, true],
    0x2510: [true, false, false, true],
    0x2514: [false, true, true, false],
    0x2518: [true, false, true, false],
    0x251c: [false, true, true, true],
    0x2524: [true, false, true, true],
    0x252c: [true, true, false, true],
    0x2534: [true, true, true, false],
    0x253c: [true, true, true, true],
    0x256d: [false, true, false, true],
    0x256e: [true, false, false, true],
    0x256f: [true, false, true, false],
    0x2570: [false, true, true, false],
    0x2578: [true, false, false, false],
    0x257a: [false, true, false, false]
  };
  const arm = arms[code];
  if (!arm) return false;
  const [middleX, middleY] = [0.5 - down / 2, 0.5 - across / 2];
  if (arm[0]) fill(0, middleY, 0.5 + down / 2, across);
  if (arm[1]) fill(middleX, middleY, 1 - middleX, across);
  if (arm[2]) fill(middleX, 0, down, 0.5);
  if (arm[3]) fill(middleX, 0.5, down, 0.5);
  return true;
}

function windowBar(
  c: CanvasRenderingContext2D,
  { terminal, dark }: Pick<Device, 'terminal' | 'dark'>,
  bar: { width: number; height: number; title: string; ground: string }
): void {
  const { width, height, title, ground } = bar;
  const face = '"Inter Variable", system-ui, sans-serif';
  const middle = height / 2;
  const write = (
    text: string,
    x: number,
    font: string,
    colour: string,
    align: CanvasTextAlign = 'left'
  ): void => {
    c.font = font;
    c.fillStyle = colour;
    c.textAlign = align;
    c.textBaseline = 'middle';
    c.fillText(text, x, middle + 0.5);
    c.textAlign = 'left';
  };
  const line = (points: [number, number][], colour: string, thick = 1): void => {
    c.strokeStyle = colour;
    c.lineWidth = thick;
    c.beginPath();
    points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.stroke();
  };
  if (terminal === 'windows') {
    c.fillStyle = '#202020';
    c.fillRect(0, 0, width, height);
    c.fillStyle = ground;
    c.beginPath();
    c.roundRect(8, 8, Math.min(236, width - 200), height - 8, [8, 8, 0, 0]);
    c.fill();
    const text = title.length > 24 ? `${title.slice(0, 23)}\u2026` : title;
    write(text, 20, `400 12px ${face}`, '#ffffff');
    const edge = Math.min(236, width - 200) + 8;
    line(
      [
        [edge - 22, middle - 1],
        [edge - 14, middle + 7]
      ],
      '#cccccc'
    );
    line(
      [
        [edge - 14, middle - 1],
        [edge - 22, middle + 7]
      ],
      '#cccccc'
    );
    line(
      [
        [edge + 16, middle + 2],
        [edge + 26, middle + 2]
      ],
      '#cccccc'
    );
    line(
      [
        [edge + 21, middle - 3],
        [edge + 21, middle + 7]
      ],
      '#cccccc'
    );
    line(
      [
        [width - 119, middle],
        [width - 109, middle]
      ],
      '#ffffff'
    );
    c.strokeRect(width - 73.5, middle - 5, 10, 10);
    line(
      [
        [width - 28, middle - 5],
        [width - 18, middle + 5]
      ],
      '#ffffff'
    );
    line(
      [
        [width - 18, middle - 5],
        [width - 28, middle + 5]
      ],
      '#ffffff'
    );
    return;
  }
  if (terminal === 'gnome') {
    c.fillStyle = '#303030';
    c.fillRect(0, 0, width, height);
    write(title, width / 2, `700 13px ${face}`, '#ffffff', 'center');
    [82, 50, 18].forEach((right, i) => {
      const x = width - right;
      c.fillStyle = '#454545';
      c.beginPath();
      c.arc(x, middle, 12, 0, Math.PI * 2);
      c.fill();
      if (i === 0)
        line(
          [
            [x - 4, middle + 3],
            [x + 4, middle + 3]
          ],
          '#ffffff',
          1.4
        );
      if (i === 1) c.strokeRect(x - 4, middle - 4, 8, 8);
      if (i === 2) {
        line(
          [
            [x - 4, middle - 4],
            [x + 4, middle + 4]
          ],
          '#ffffff',
          1.4
        );
        line(
          [
            [x + 4, middle - 4],
            [x - 4, middle + 4]
          ],
          '#ffffff',
          1.4
        );
      }
    });
    return;
  }
  const [quiet, strong] = dark ? ['#9d9d9d', '#e7e7e7'] : ['#6b6b6b', '#3b3b3b'];
  line(
    [
      [0, 0.5],
      [width, 0.5]
    ],
    dark ? '#2b2b2b' : '#e5e5e5'
  );
  let x = 20;
  for (const tab of ['PROBLEMS', 'OUTPUT', 'DEBUG CONSOLE', 'TERMINAL', 'PORTS']) {
    const on = tab === 'TERMINAL';
    write(tab, x, `400 11px ${face}`, on ? strong : quiet);
    const wide = c.measureText(tab).width;
    if (on)
      line(
        [
          [x, height - 5],
          [x + wide, height - 5]
        ],
        dark ? '#0078d4' : '#005fb8'
      );
    x += wide + 20;
  }
  write('bash', width - 52, `400 12px ${face}`, strong, 'right');
  line(
    [
      [width - 38, middle],
      [width - 28, middle]
    ],
    quiet,
    1.2
  );
  line(
    [
      [width - 33, middle - 5],
      [width - 33, middle + 5]
    ],
    quiet,
    1.2
  );
}

/** The corners of a window are cut out: whoever takes a picture of one gets no desktop with it. */
function rounded(canvas: HTMLCanvasElement, radius: number): HTMLCanvasElement {
  const { canvas: out, context: c } = canvasOf(canvas.width, canvas.height);
  c.beginPath();
  c.roundRect(0, 0, canvas.width, canvas.height, radius);
  c.clip();
  c.drawImage(canvas, 0, 0);
  return out;
}
