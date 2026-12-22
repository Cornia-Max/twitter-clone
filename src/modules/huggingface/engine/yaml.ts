/**
 * The part of YAML people write at the top of a README: maps, lists, quoted and plain scalars, block text. Enough to
 * read what is there and forgiving with the rest; the text itself is never rewritten through it.
 */
export type Yaml = string | number | boolean | null | Yaml[] | { [key: string]: Yaml };

interface Line {
  indent: number;
  text: string;
  raw: string;
}

const isMap = (value: Yaml | undefined): value is { [key: string]: Yaml } =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
export { isMap };

function withoutComment(text: string): string {
  let quote = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === quote) quote = '';
    } else if ((c === '"' || c === "'") && (i === 0 || /[\s[{,:]/.test(text[i - 1]))) quote = c;
    else if (c === '#' && (i === 0 || /\s/.test(text[i - 1]))) return text.slice(0, i).trimEnd();
  }
  return text.trimEnd();
}

function scalar(text: string): Yaml {
  const t = text.trim();
  if (t === '' || t === '~' || t === 'null') return null;
  if (/^".*"$/s.test(t)) {
    try {
      return JSON.parse(t) as string;
    } catch {
      return t.slice(1, -1);
    }
  }
  if (/^'.*'$/s.test(t)) return t.slice(1, -1).replace(/''/g, "'");
  if (t === 'true' || t === 'false') return t === 'true';
  // Versions and ids such as 1.10 or 007 keep their spelling.
  if (/^-?(0|[1-9]\d*)(\.\d+)?(e[+-]?\d+)?$/i.test(t) && String(Number(t)) === t) return Number(t);
  if (t.startsWith('[') || t.startsWith('{')) return flow(t);
  return t;
}

/** `[a, "b, c"]` and `{a: 1}`. */
function flow(text: string): Yaml {
  const list = text[0] === '[';
  const parts: string[] = [];
  let depth = 0;
  let quote = '';
  let part = '';
  for (const c of text.slice(1, text.endsWith(list ? ']' : '}') ? -1 : undefined)) {
    if (quote) quote = c === quote ? '' : quote;
    else if (c === '"' || c === "'") quote = c;
    else if (c === '[' || c === '{') depth++;
    else if (c === ']' || c === '}') depth--;
    else if (c === ',' && !depth) {
      parts.push(part);
      part = '';
      continue;
    }
    part += c;
  }
  if (part.trim()) parts.push(part);
  if (list) return parts.map(scalar);
  return Object.fromEntries(
    parts.map((entry) => {
      const at = entry.indexOf(':');
      return at < 0
        ? [entry.trim(), null]
        : [String(scalar(entry.slice(0, at))), scalar(entry.slice(at + 1))];
    })
  );
}

const KEY = /^("[^"]*"|'[^']*'|[^\s#:[{"'-][^:#]*?|[^\s#:[{"'][^\s:]*)\s*:(?:\s+(.*)|$)/;

class Reader {
  private at = 0;
  constructor(private readonly lines: Line[]) {}

  private peek(): Line | undefined {
    while (this.at < this.lines.length && !this.lines[this.at].text) this.at++;
    return this.lines[this.at];
  }

  block(indent: number): Yaml {
    const line = this.peek();
    if (!line || line.indent < indent) return null;
    return /^-(\s|$)/.test(line.text) ? this.list(line.indent) : this.map(line.indent);
  }

  private list(indent: number): Yaml[] {
    const out: Yaml[] = [];
    for (
      let line = this.peek();
      line && line.indent === indent && /^-(\s|$)/.test(line.text);
      line = this.peek()
    ) {
      const rest = line.text.slice(1).trimStart();
      if (!rest) {
        this.at++;
        const next = this.peek();
        out.push(next && next.indent > indent ? this.block(next.indent) : null);
      } else if (KEY.test(rest) && !/^["'[{]/.test(rest)) {
        // `- name: x` opens a map whose other keys are indented as deep as this one.
        const inner = indent + line.text.length - rest.length;
        this.lines[this.at] = { indent: inner, text: rest, raw: line.raw };
        out.push(this.map(inner));
      } else {
        this.at++;
        out.push(scalar(rest));
      }
    }
    return out;
  }

  private map(indent: number): Yaml {
    const out: { [key: string]: Yaml } = {};
    for (let line = this.peek(); line && line.indent === indent; line = this.peek()) {
      const match = KEY.exec(line.text);
      if (!match) {
        this.at++;
        continue;
      }
      const key = String(scalar(match[1]));
      const value = match[2]?.trim() ?? '';
      this.at++;
      if (/^[|>][+-]?\d*$/.test(value)) out[key] = this.text(indent, value[0] === '>');
      else if (value) out[key] = scalar(this.unfinished(value, indent));
      else {
        const next = this.peek();
        const deeper =
          next && (next.indent > indent || (next.indent === indent && /^-(\s|$)/.test(next.text)));
        out[key] = deeper ? this.block(next.indent) : null;
      }
    }
    // A stray line that is less indented than expected must not stop the caller.
    return out;
  }

  /** Flow lists and quotes that run over several lines. */
  private unfinished(value: string, indent: number): string {
    const open = value[0];
    const close = { '[': ']', '{': '}', '"': '"', "'": "'" }[open];
    let text = value;
    while (close && !(text.length > 1 && text.trimEnd().endsWith(close)) && this.at < this.lines.length) {
      const next = this.lines[this.at];
      if (next.text && next.indent <= indent && !/^[\]}]/.test(next.text)) break;
      text += ` ${next.text}`;
      this.at++;
    }
    return text;
  }

  private text(indent: number, folded: boolean): string {
    const taken: string[] = [];
    while (this.at < this.lines.length) {
      const { indent: own, raw } = this.lines[this.at];
      if (raw.trim() && own <= indent) break;
      taken.push(raw);
      this.at++;
    }
    const depth = Math.min(...taken.filter((raw) => raw.trim()).map((raw) => raw.search(/\S/)));
    const lines = taken.map((raw) => raw.slice(depth));
    return (folded ? lines.join(' ').replace(/ {2,}/g, '\n') : lines.join('\n')).trimEnd();
  }
}

export function parseYaml(text: string): { [key: string]: Yaml } {
  const lines = text.split(/\r?\n/).map((raw) => {
    const clean = withoutComment(raw);
    return { indent: raw.search(/\S|$/), text: clean.trim(), raw };
  });
  const value = new Reader(lines).block(0);
  return isMap(value) ? value : {};
}

const plain = (value: string): string =>
  value === '' || /^[\s\-?:,[\]{}#&*!|>'"%@`]|: |\s#|:$|\s$|^(true|false|null|~|-?\d[\d.e]*)$/i.test(value)
    ? JSON.stringify(value)
    : value;

/** One top-level entry, the way the Hub's metadata editor writes it. */
export function yamlEntry(key: string, value: string | string[] | boolean): string {
  if (Array.isArray(value)) return `${key}:\n${value.map((item) => `- ${plain(item)}`).join('\n')}`;
  return `${key}: ${typeof value === 'boolean' ? value : plain(value)}`;
}
