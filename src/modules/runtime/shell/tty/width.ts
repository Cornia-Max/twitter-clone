/** Columns a character takes: 0 for combining marks, 2 for CJK and emoji. */
export function charWidth(ch: string): number {
  const code = ch.codePointAt(0) ?? 0;
  if (code < 0x300) return 1;
  if (code <= 0x36f || (code >= 0x200b && code <= 0x200f) || (code >= 0xfe00 && code <= 0xfe0f)) return 0;
  if (
    (code >= 0x1100 && code <= 0x115f) ||
    (code >= 0x2e80 && code <= 0xa4cf) ||
    (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe30 && code <= 0xfe6f) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0x1f300 && code <= 0x1faff) ||
    (code >= 0x20000 && code <= 0x3fffd)
  )
    return 2;
  return 1;
}

export const stripAnsi = (text: string): string =>
  text.replace(/\x1b(?:\[[0-9;?<>]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[@-Z\\-_()][0-9A-Za-z]?)/g, '');

export function textWidth(text: string): number {
  let width = 0;
  for (const ch of stripAnsi(text)) width += charWidth(ch);
  return width;
}

export const padEnd = (text: string, width: number): string =>
  text + ' '.repeat(Math.max(0, width - textWidth(text)));
export const padStart = (text: string, width: number): string =>
  ' '.repeat(Math.max(0, width - textWidth(text))) + text;

/** Cuts to a number of columns, leaving escape sequences intact. */
export function clip(text: string, columns: number): string {
  let out = '';
  let width = 0;

  for (const token of text.match(/\x1b\[[0-9;?]*[ -/]*[@-~]|[\s\S]/gu) ?? []) {
    if (token.length > 2 && token.startsWith('\x1b')) {
      out += token;
      continue;
    }
    const w = charWidth(token);
    if (width + w > columns) continue;
    out += token;
    width += w;
  }
  return out;
}
