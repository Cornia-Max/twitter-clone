import { charWidth, textWidth } from '../../tty/width';
import { decodeKeys, press } from '../../tty/keys';
import type { Proc } from '../../host/proc';

const cut = (text: string, width: number): string => {
  let out = '';
  let used = 0;
  for (const ch of text) {
    if (used + charWidth(ch) > width) break;
    out += ch;
    used += charWidth(ch);
  }
  return out + ' '.repeat(width - used);
};

/** A menu as dialog(1) draws it. Resolves with the index, or null for Cancel and Esc. */
export async function chooseFrom(
  p: Proc,
  title: string,
  question: string,
  items: [name: string, about: string][]
): Promise<number | null> {
  const { tty } = p;
  if (!tty) return null;
  const input = tty.raw(p.job);
  const off = tty.onResize(() => input.poke());
  let chosen = 0;
  let top = 0;
  let cancel = false;
  const draw = (): void => {
    const { cols, rows } = tty;
    const names = Math.max(...items.map(([name]) => textWidth(name)));
    const wanted = Math.max(
      textWidth(question) + 4,
      ...items.map(([, about]) => names + textWidth(about) + 10)
    );
    const width = Math.min(cols - 2, wanted);
    const inner = width - 4;
    const lines: string[] = [];
    let line = '';
    for (const word of question.split(' ')) {
      if (line && textWidth(`${line} ${word}`) > inner) {
        lines.push(line);
        line = word;
      } else line = line ? `${line} ${word}` : word;
    }
    lines.push(line);
    const shown = Math.max(1, Math.min(items.length, rows - lines.length - 8));
    top = Math.max(Math.min(top, chosen), chosen - shown + 1);
    const height = lines.length + shown + 6;
    // dialog keeps two columns and a row free for the shadow.
    const left = Math.max(0, Math.floor((cols - 2 - width) / 2));
    const above = Math.max(0, Math.floor((rows - 1 - height) / 2));
    const [light, dark, box] = ['\x1b[0;1;37;47m', '\x1b[0;30;47m', '\x1b[0;30;47m'];
    const out: string[] = [];
    const put = (row: number, text: string): void =>
      void out.push(`\x1b[${above + row + 1};${left + 1}H${text}`);
    const head = cut(title, Math.min(textWidth(title), width - 4));
    const side = Math.floor((width - 2 - textWidth(head)) / 2);
    put(
      0,
      `${light}┌${'─'.repeat(side)}\x1b[0;1;34;47m${head}${light}${'─'.repeat(width - 2 - side - textWidth(head))}${dark}┐`
    );
    const row = (at: number, content: string): void =>
      put(at, `${light}│${box}${content}${dark}│\x1b[0;40m  `);
    lines.forEach((text, i) => row(i + 1, ` ${cut(text, inner)} `));
    const list = inner - 2;
    const first = lines.length + 1;
    row(first, ` ${dark}┌${top ? '─^(-)' : '─────'}${'─'.repeat(Math.max(0, list - 5))}${light}┐${box} `);
    for (let i = 0; i < shown; i++) {
      const [name, about] = items[top + i];
      const active = top + i === chosen;
      const label = cut(name, Math.min(names, list));
      const rest = cut(`  ${about}`, Math.max(0, list - textWidth(label) - 1));
      row(
        first + 1 + i,
        ` ${dark}│ ${active ? '\x1b[0;1;37;44m' : '\x1b[0;1;34;47m'}${label}${active ? '\x1b[0;1;37;44m' : box}${rest}${light}│${box} `
      );
    }
    const more = top + shown < items.length ? '─v(+)' : '─────';
    row(first + shown + 1, ` ${dark}└${light}${more}${'─'.repeat(Math.max(0, list - 5))}┘${box} `);
    put(first + shown + 2, `${light}├${dark}${'─'.repeat(width - 2)}┤\x1b[0;40m  `);
    const button = (text: string, active: boolean): string =>
      active ? `\x1b[0;1;37;44m<${text}>${box}` : `${box}<${text}>`;
    const buttons = Math.max(0, Math.floor((width - 2 - 22) / 2));
    row(
      first + shown + 3,
      `${' '.repeat(buttons)}${button('  OK  ', !cancel)}      ${button('Cancel', cancel)}${' '.repeat(Math.max(0, width - 2 - buttons - 22))}`
    );
    put(first + shown + 4, `${light}└${dark}${'─'.repeat(width - 2)}┘\x1b[0;40m  `);
    put(first + shown + 5, `\x1b[2C\x1b[0;40m${' '.repeat(width)}\x1b[0m`);
    tty.write(`\x1b[?25l\x1b[0;44m\x1b[2J${out.join('')}\x1b[0m`);
  };
  try {
    for (;;) {
      draw();
      const data = await input.read();
      if (data === null) return null;
      for (const key of decodeKeys(data)) {
        const name = press(key);
        const page = Math.max(1, tty.rows - 10);
        if (name === 'up' || name === '-') chosen = Math.max(0, chosen - 1);
        else if (name === 'down' || name === '+') chosen = Math.min(items.length - 1, chosen + 1);
        else if (name === 'pageup') chosen = Math.max(0, chosen - page);
        else if (name === 'pagedown') chosen = Math.min(items.length - 1, chosen + page);
        else if (name === 'home') chosen = 0;
        else if (name === 'end') chosen = items.length - 1;
        else if (name === 'tab' || name === 'left' || name === 'right' || name === 'backtab')
          cancel = !cancel;
        else if (name === 'escape' || name === '^c') return null;
        else if (name === 'enter' || name === ' ') return cancel ? null : chosen;
        else if (key.name === 'char' && !key.ctrl && !key.alt) {
          const from = [...items.keys()].map((i) => (chosen + 1 + i) % items.length);
          chosen = from.find((i) => items[i][0].toLowerCase().startsWith(key.ch.toLowerCase())) ?? chosen;
        }
      }
    }
  } finally {
    off();
    input.close();
    tty.write('\x1b[0m\x1b[?25h\x1b[H\x1b[2J');
  }
}
