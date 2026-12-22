const ESCAPES: Record<string, string> = { t: '\t', n: '\n', r: '\r', f: '\f' };

/** A .properties file as Java reads it: comments, continued lines, escapes, `=`, `:` or a space after the key. */
export function parseProperties(text: string): Record<string, string> {
  const lines: string[] = [];
  let open = '';
  let continued = false;
  for (const raw of text.split(/\r\n|\r|\n/)) {
    const line = raw.replace(/^[ \t\f]+/, '');
    if (!continued && (!line || /^[#!]/.test(line))) continue;
    const slashes = /\\*$/.exec(line)?.[0].length ?? 0;
    continued = slashes % 2 === 1;
    open += continued ? line.slice(0, -1) : line;
    if (continued) continue;
    lines.push(open);
    open = '';
  }
  if (open) lines.push(open);

  const out: Record<string, string> = {};
  for (const line of lines) {
    const [, key, value] = /^((?:\\.|[^\\=:\s])*)[ \t\f]*[=:]?[ \t\f]*([\s\S]*)$/.exec(line) ?? [];
    if (key) out[unescape(key)] = unescape(value);
  }
  return out;
}

const unescape = (text: string): string =>
  text.replace(/\\(?:u([0-9a-fA-F]{4})|([\s\S]))/g, (_all, unicode: string | undefined, ch: string) =>
    unicode ? String.fromCharCode(parseInt(unicode, 16)) : (ESCAPES[ch] ?? ch)
  );
