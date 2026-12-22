/** The part of YAML that workflow files are written in: maps, lists, block and flow style, quotes, comments. */
export type Yaml = string | number | boolean | null | Yaml[] | { [key: string]: Yaml };

export class YamlError extends Error {}

interface Line {
  indent: number;
  text: string;
  number: number;
}

const withoutComment = (line: string): string => {
  let quote = '';
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === '\\' && quote === '"') i++;
      else if (c === quote) quote = '';
    } else if ((c === '"' || c === "'") && !/\w/.test(line[i - 1] ?? '')) quote = c;
    else if (c === '#' && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i).trimEnd();
  }
  return line.trimEnd();
};

function scalar(raw: string): Yaml {
  const text = raw.trim();
  if (text === '' || text === '~' || text === 'null') return null;
  if (/^".*"$/s.test(text)) {
    try {
      return JSON.parse(text) as string;
    } catch {
      return text.slice(1, -1);
    }
  }
  if (/^'.*'$/s.test(text)) return text.slice(1, -1).replace(/''/g, "'");
  if (text === 'true' || text === 'false') return text === 'true';
  if (/^-?\d+(\.\d+)?$/.test(text)) return Number(text);
  if (/^[[{]/.test(text)) return flow(text);
  return text;
}

/** `[a, "b"]` and `{ a: 1 }`. */
function flow(text: string): Yaml {
  let at = 0;
  const skip = (): void => {
    while (/\s/.test(text[at] ?? '')) at++;
  };
  const word = (stop: RegExp): string => {
    skip();
    const from = at;
    if (text[at] === '"' || text[at] === "'") {
      const quote = text[at++];
      while (at < text.length && text[at] !== quote) at += text[at] === '\\' && quote === '"' ? 2 : 1;
      at++;
    } else while (at < text.length && !stop.test(text[at])) at++;
    return text.slice(from, at);
  };
  const value = (): Yaml => {
    skip();
    if (text[at] === '[') {
      const list: Yaml[] = [];
      for (at++, skip(); at < text.length && text[at] !== ']'; skip()) {
        list.push(value());
        skip();
        if (text[at] === ',') at++;
      }
      at++;
      return list;
    }
    if (text[at] === '{') {
      const map: Record<string, Yaml> = {};
      for (at++, skip(); at < text.length && text[at] !== '}'; skip()) {
        const key = String(scalar(word(/[:,}]/)));
        skip();
        if (text[at] === ':') {
          at++;
          map[key] = value();
        } else map[key] = null;
        skip();
        if (text[at] === ',') at++;
      }
      at++;
      return map;
    }
    return scalar(word(/[,\]}]/));
  };
  return value();
}

const KEY = /^("(?:[^"\\]|\\.)*"|'[^']*'|[^\s:#"'[{][^:#]*?|[^\s:]+)\s*:(?:\s+(.*))?$/;

export function parseYaml(source: string): Yaml {
  const raw = source.replace(/\r\n?/g, '\n').split('\n');
  const lines: Line[] = [];
  raw.forEach((line, i) => {
    if (/^\s*\t/.test(line)) throw new YamlError(`line ${i + 1}: tabs cannot be used to indent`);
    const text = withoutComment(line);
    if (text.trim() && !/^(---|\.\.\.)\s*$/.test(text))
      lines.push({ indent: text.search(/\S/), text: text.trim(), number: i });
  });
  let at = 0;

  /** `|` and `>`: everything deeper than the key, as it was written. */
  const block = (style: string, parent: number, start: number): string => {
    const taken: string[] = [];
    let end = start;
    let depth = -1;
    for (; end < raw.length; end++) {
      const line = raw[end];
      if (!line.trim()) {
        taken.push('');
        continue;
      }
      const indent = line.search(/\S/);
      if (depth < 0) depth = indent;
      if (indent <= parent || indent < depth) break;
      taken.push(line.slice(depth));
    }
    while (at < lines.length && lines[at].number < end) at++;
    while (taken.at(-1) === '') taken.pop();
    const text =
      style[0] === '>' ? taken.join('\n').replace(/([^\n])\n(?=[^\n\s])/g, '$1 ') : taken.join('\n');
    return style.includes('-') ? text : `${text}\n`;
  };
  const inline = (text: string | undefined, indent: number, line: Line): Yaml => {
    if (text === undefined || text === '') {
      const next = lines[at];
      if (!next || next.indent < indent || (next.indent === indent && !next.text.startsWith('-')))
        return null;
      return node(next.indent);
    }
    if (/^[|>][+-]?\d*$/.test(text)) return block(text, indent, line.number + 1);
    return scalar(text);
  };
  const node = (indent: number): Yaml => (/^-(\s|$)/.test(lines[at].text) ? list(indent) : map(indent));
  const list = (indent: number): Yaml[] => {
    const out: Yaml[] = [];
    while (at < lines.length && lines[at].indent === indent && /^-(\s|$)/.test(lines[at].text)) {
      const line = lines[at];
      const rest = line.text.slice(1).trimStart();
      if (rest && KEY.test(rest) && !/^["'].*["']$/.test(rest)) {
        // "- name: x" opens a map whose keys stand where "name" does.
        const inner = indent + line.text.length - rest.length;
        lines[at] = { ...line, indent: inner, text: rest };
        out.push(map(inner));
      } else {
        at++;
        out.push(inline(rest, indent, line));
      }
    }
    return out;
  };
  const map = (indent: number): Record<string, Yaml> => {
    const out: Record<string, Yaml> = {};
    while (at < lines.length && lines[at].indent === indent) {
      const line = lines[at];
      const match = KEY.exec(line.text);
      if (!match) throw new YamlError(`line ${line.number + 1}: expected "key: value"`);
      at++;
      out[String(scalar(match[1]) ?? '')] = inline(match[2], indent, line);
    }
    if (at < lines.length && lines[at].indent > indent)
      throw new YamlError(`line ${lines[at].number + 1}: this line is indented too far`);
    return out;
  };
  if (!lines.length) return null;
  const out = node(lines[0].indent);
  if (at < lines.length) throw new YamlError(`line ${lines[at].number + 1}: unexpected indentation`);
  return out;
}
