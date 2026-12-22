/** YAML as people write it in cloud-configs and settings files: block and flow style, block text, quotes, comments, anchors. */
export type Yaml = string | number | boolean | null | Yaml[] | { [key: string]: Yaml };

export class YamlError extends Error {}

interface Line {
  indent: number;
  text: string;
  number: number;
}
export const isMap = (value: Yaml | undefined): value is { [key: string]: Yaml } =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function withoutComment(line: string): string {
  let quote = '';
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === '\\' && quote === '"') i++;
      else if (c === quote) quote = '';
    } else if ((c === '"' || c === "'") && !/[\w)\]]/.test(line[i - 1] ?? '')) quote = c;
    else if (c === '#' && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i).trimEnd();
  }
  return line.trimEnd();
}

const ESCAPES: Record<string, string> = {
  n: '\n',
  t: '\t',
  r: '\r',
  '0': '\0',
  e: '\x1b',
  a: '\x07',
  b: '\b',
  f: '\f',
  v: '\v',
  ' ': ' ',
  '/': '/',
  '\\': '\\',
  '"': '"'
};
const doubled = (text: string): string =>
  text.replace(
    /\\(?:x([0-9a-fA-F]{2})|u([0-9a-fA-F]{4})|U([0-9a-fA-F]{8})|([\s\S]))/g,
    (_, x, u, U, c: string) =>
      c === undefined ? String.fromCodePoint(Number.parseInt((x ?? u ?? U) as string, 16)) : (ESCAPES[c] ?? c)
  );

function plain(raw: string): Yaml {
  const text = raw.trim();
  if (text === '' || text === '~' || /^null$/i.test(text)) return null;
  if (text.length > 1 && text.startsWith('"') && text.endsWith('"')) return doubled(text.slice(1, -1));
  if (text.length > 1 && text.startsWith("'") && text.endsWith("'"))
    return text.slice(1, -1).replace(/''/g, "'");
  // YAML 1.1, which PyYAML reads: yes and on are true.
  if (/^(true|yes|on)$/i.test(text)) return true;
  if (/^(false|no|off)$/i.test(text)) return false;
  if (/^0[0-7]+$/.test(text)) return Number.parseInt(text, 8);
  if (/^[-+]?(\d[\d_]*)$/.test(text)) return Number(text.replace(/_/g, ''));
  if (/^[-+]?(\d+\.\d*|\.\d+)([eE][-+]?\d+)?$/.test(text)) return Number(text);
  return text;
}

/** Octal permissions stay readable: write_files wants '0644', and people forget the quotes. */
class Flow {
  private at = 0;
  constructor(
    private readonly text: string,
    private readonly line: number
  ) {}
  private skip(): void {
    while (/\s/.test(this.text[this.at] ?? '')) this.at++;
  }
  value(): Yaml {
    this.skip();
    const c = this.text[this.at];
    if (c === '[') {
      const out: Yaml[] = [];
      this.at++;
      for (;;) {
        this.skip();
        if (this.text[this.at] === ']') {
          this.at++;
          return out;
        }
        out.push(this.value());
        this.skip();
        if (this.text[this.at] === ',') this.at++;
        else if (this.text[this.at] !== ']') throw new YamlError(`line ${this.line}: expected ',' or ']'`);
      }
    }
    if (c === '{') {
      const out: Record<string, Yaml> = {};
      this.at++;
      for (;;) {
        this.skip();
        if (this.text[this.at] === '}') {
          this.at++;
          return out;
        }
        const key = String(this.word(true));
        this.skip();
        if (this.text[this.at] === ':') {
          this.at++;
          out[key] = this.value();
        } else out[key] = null;
        this.skip();
        if (this.text[this.at] === ',') this.at++;
        else if (this.text[this.at] !== '}') throw new YamlError(`line ${this.line}: expected ',' or '}'`);
      }
    }
    return this.word(false);
  }
  private word(key: boolean): Yaml {
    const quoted = /^("(?:[^"\\]|\\[\s\S])*"|'(?:[^']|'')*')/.exec(this.text.slice(this.at));
    if (quoted) {
      this.at += quoted[0].length;
      return plain(quoted[0]);
    }
    const from = this.at;
    while (
      this.at < this.text.length &&
      !/[,\]}]/.test(this.text[this.at]) &&
      !(this.text[this.at] === ':' && (key || /\s/.test(this.text[this.at + 1] ?? ' ')))
    )
      this.at++;
    return plain(this.text.slice(from, this.at));
  }
  get done(): boolean {
    this.skip();
    return this.at >= this.text.length;
  }
}

/** 'key: rest' without being fooled by quotes and by urls. */
function splitKey(text: string): [key: string, rest: string] | null {
  const quoted = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*')\s*:(?:\s+([\s\S]*)|$)/.exec(text);
  if (quoted) return [String(plain(quoted[1])), quoted[2] ?? ''];
  if (/^[[{&*!|>%@`]/.test(text)) return null;
  const found = /^([^\s].*?)\s*:(?:\s+([\s\S]*)|$)/.exec(text);
  return found ? [found[1], found[2] ?? ''] : null;
}

export function parseYaml(source: string): Yaml {
  const raw = source.replace(/\r\n?/g, '\n').split('\n');
  const anchors = new Map<string, Yaml>();
  let at = 0;
  const peek = (): Line | null => {
    for (; at < raw.length; at++) {
      const text = withoutComment(raw[at]);
      const bare = text.trimStart();
      if (!bare || bare === '---' || bare.startsWith('%')) continue;
      if (bare === '...') return null;
      const tabs = /^ *\t/.exec(text);
      if (tabs) throw new YamlError(`line ${at + 1}: found character '\\t' that cannot start any token`);
      return { indent: text.length - bare.length, text: bare, number: at + 1 };
    }
    return null;
  };
  const block = (head: string, parent: number): string => {
    const [, style, extra] = /^([|>])([-+\d]*)/.exec(head) as RegExpExecArray;
    const fixed = /\d/.exec(extra)?.[0];
    let indent = fixed ? Math.max(0, parent) + Number(fixed) : -1;
    const lines: string[] = [];
    for (; at < raw.length; at++) {
      const line = raw[at];
      if (!line.trim()) {
        lines.push(indent >= 0 ? line.slice(indent) : '');
        continue;
      }
      const own = line.length - line.trimStart().length;
      if (indent < 0) {
        if (own <= parent) break;
        indent = own;
      }
      if (own < indent) break;
      lines.push(line.slice(indent));
    }
    let text = lines.join('\n');
    if (style === '>')
      text = lines.reduce((out, line, i) => {
        if (i === 0) return line;
        const before = lines[i - 1];
        const verbatim = /^\s/.test(line) || /^\s/.test(before);
        return !line
          ? `${out}\n`
          : !before
            ? out + (verbatim ? '\n' : '') + line
            : out + (verbatim ? '\n' : ' ') + line;
      }, '');
    const body = text.replace(/\n+$/, '');
    return extra.includes('+') ? `${text}\n` : extra.includes('-') || !body ? body : `${body}\n`;
  };
  /** What stands after a key or a dash, or below it. */
  const value = (text: string, parent: number, number: number, list = false): Yaml => {
    const tagged = /^(?:(&\S+|!\S*)\s*)+/.exec(text);
    const anchor = tagged && /&(\S+)/.exec(tagged[0])?.[1];
    const rest = tagged ? text.slice(tagged[0].length) : text;
    const result = inner(rest, parent, number, list);
    if (anchor) anchors.set(anchor, result);
    return result;
  };
  const inner = (text: string, parent: number, number: number, list: boolean): Yaml => {
    if (!text) {
      const next = peek();
      // A list may stand at the same column as the key it belongs to.
      if (next && (next.indent > parent || (!list && next.indent === parent && /^-(\s|$)/.test(next.text))))
        return node(next.indent);
      return null;
    }
    if (/^[|>][-+\d]*$/.test(text)) return block(text, parent);
    if (text.startsWith('*')) {
      if (!anchors.has(text.slice(1)))
        throw new YamlError(`line ${number}: found undefined alias '${text.slice(1)}'`);
      return anchors.get(text.slice(1)) as Yaml;
    }
    if (/^[[{]/.test(text)) {
      let full = text;
      const open = (t: string): number =>
        (t.replace(/"(?:[^"\\]|\\.)*"|'[^']*'/g, '').match(/[[{]/g)?.length ?? 0) -
        (t.replace(/"(?:[^"\\]|\\.)*"|'[^']*'/g, '').match(/[\]}]/g)?.length ?? 0);
      while (open(full) > 0) {
        const next = peek();
        if (!next) throw new YamlError(`line ${number}: unexpected end of the document`);
        full += ` ${next.text}`;
        at++;
      }
      const flow = new Flow(full, number);
      const out = flow.value();
      if (!flow.done) throw new YamlError(`line ${number}: expected <block end>, but found something else`);
      return out;
    }
    if (/^["']/.test(text)) {
      // Quoted text over several lines.
      const quote = text[0];
      const ended = (t: string): boolean =>
        (quote === '"' ? /^"(?:[^"\\]|\\[\s\S])*"$/ : /^'(?:[^']|'')*'$/).test(t);
      let full = text;
      while (!ended(full)) {
        if (at >= raw.length) throw new YamlError(`line ${number}: found unexpected end of stream`);
        const line = raw[at++].trim();
        full = line ? `${full}${full.endsWith('\n') ? '' : ' '}${line}` : `${full}\n`;
      }
      return plain(full);
    }
    // Plain text goes on while the lines are further in.
    let full = text;
    for (
      let next = peek();
      next && next.indent > parent && !splitKey(next.text) && !/^-\s/.test(next.text);
      next = peek()
    ) {
      full += ` ${next.text}`;
      at++;
    }
    return plain(full);
  };
  const node = (indent: number): Yaml => {
    const first = peek();
    if (!first) return null;
    if (/^-(\s|$)/.test(first.text)) {
      const out: Yaml[] = [];
      for (let line = peek(); line && line.indent === indent && /^-(\s|$)/.test(line.text); line = peek()) {
        const rest = line.text.slice(1).trimStart();
        const column = indent + (line.text.length - rest.length);
        if (rest && (splitKey(rest) || /^-\s/.test(rest)) && !/^["'[{].*["'\]}]$/.test(rest)) {
          // The entry is a map or list of its own that begins behind the dash.
          raw[at] = `${' '.repeat(column)}${raw[at].slice(column)}`;
          out.push(node(column));
        } else {
          at++;
          out.push(value(rest, indent, line.number, true));
        }
      }
      return out;
    }
    if (!splitKey(first.text)) {
      at++;
      return value(first.text, indent - 1, first.number);
    }
    const out: Record<string, Yaml> = {};
    for (let line = peek(); line && line.indent === indent; line = peek()) {
      const pair = splitKey(line.text);
      if (!pair) throw new YamlError(`line ${line.number}: could not find expected ':'`);
      at++;
      const got = value(pair[1], indent, line.number);
      if (pair[0] === '<<' && isMap(got)) Object.assign(out, { ...got, ...out });
      else out[pair[0]] = got;
    }
    return out;
  };
  const start = peek();
  if (!start) return null;
  const out = node(start.indent);
  const left = peek();
  if (left)
    throw new YamlError(`line ${left.number}: expected <block end>, but found '${left.text.slice(0, 20)}'`);
  return out;
}
