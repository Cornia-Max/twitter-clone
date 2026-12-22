export interface AnsiSpan {
  text: string;
  /** 0..15 of the theme's palette, or a CSS colour. */
  color?: number | string;
  background?: number | string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  dim?: boolean;
}

function extended(codes: number[], at: number): { color?: number | string; used: number } {
  if (codes[at + 1] === 2)
    return { color: `rgb(${codes[at + 2] ?? 0} ${codes[at + 3] ?? 0} ${codes[at + 4] ?? 0})`, used: 4 };
  if (codes[at + 1] !== 5) return { used: 0 };
  const n = codes[at + 2] ?? 0;
  if (n < 16) return { color: n, used: 2 };
  if (n > 231)
    return {
      color: `rgb(${Array(3)
        .fill(8 + (n - 232) * 10)
        .join(' ')})`,
      used: 2
    };
  const level = (v: number): number => (v ? 55 + v * 40 : 0);
  const c = n - 16;
  return {
    color: `rgb(${level(Math.floor(c / 36))} ${level(Math.floor(c / 6) % 6)} ${level(c % 6)})`,
    used: 2
  };
}

/** Text with colour codes, as runs of one style. Other escape sequences are dropped. */
export function parseAnsi(text: string): AnsiSpan[] {
  if (!text.includes('\x1b')) return text ? [{ text }] : [];
  const out: AnsiSpan[] = [];
  let style: Omit<AnsiSpan, 'text'> = {};
  for (const part of text.split(/(\x1b\[[\d;:?]*[A-Za-z]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\))/)) {
    if (!part) continue;
    if (!part.startsWith('\x1b')) {
      out.push({ text: part, ...style });
      continue;
    }
    const codes = /^\x1b\[([\d;]*)m$/.exec(part);
    if (!codes) continue;
    const list = codes[1].split(';').map(Number);
    for (let i = 0; i < list.length; i++) {
      const code = list[i];
      if (code === 0) style = {};
      else if (code === 1) style = { ...style, bold: true };
      else if (code === 2) style = { ...style, dim: true };
      else if (code === 3) style = { ...style, italic: true };
      else if (code === 4) style = { ...style, underline: true };
      else if (code === 22) style = { ...style, bold: undefined, dim: undefined };
      else if (code === 23) style = { ...style, italic: undefined };
      else if (code === 24) style = { ...style, underline: undefined };
      else if (code >= 30 && code <= 37) style = { ...style, color: code - 30 };
      else if (code >= 90 && code <= 97) style = { ...style, color: code - 82 };
      else if (code === 39) style = { ...style, color: undefined };
      else if (code >= 40 && code <= 47) style = { ...style, background: code - 40 };
      else if (code >= 100 && code <= 107) style = { ...style, background: code - 92 };
      else if (code === 49) style = { ...style, background: undefined };
      else if (code === 38 || code === 48) {
        const { color, used } = extended(list, i);
        style = { ...style, [code === 38 ? 'color' : 'background']: color };
        i += used;
      }
    }
  }
  return out;
}
