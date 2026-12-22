/* Pages made with Next.js bring everything their scripts draw from as text: numbered rows of JSON, handed over in pieces
   (`self.__next_f.push([1,"…"])`). This reads the rows; none of the page's code runs. */

export type Value = string | number | boolean | null | undefined | Value[] | { [name: string]: Value };
export type Props = { [name: string]: Value };

/** A part of the page that a script of its own draws, with what it is given to draw. */
export interface Component {
  name: string;
  props: Props;
}
export interface Flight {
  /** The components at or below `from` in the order of the page; the whole page without it. */
  components: (from?: Value) => Component[];
  /** `value` with every reference in it followed. */
  read: (value: Value) => Value;
}

const PUSH = 'self.__next_f.push(';
const isObject = (value: Value): value is Props =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isElement = (value: Value): value is [string, string, Value, Props] =>
  Array.isArray(value) && value[0] === '$' && typeof value[1] === 'string' && isObject(value[3]);

function piecesOf(document: Document): string {
  let text = '';
  for (const { textContent } of document.querySelectorAll('script')) {
    const code = textContent?.trim() ?? '';
    if (!code.startsWith(PUSH)) continue;
    const [kind, piece] = JSON.parse(code.slice(PUSH.length, code.lastIndexOf(')'))) as Value[];
    if (kind === 1 && typeof piece === 'string') text += piece;
  }
  return text;
}

/** Rows end with a line break, except long texts: those say how many bytes they have. */
function rowsOf(text: string): Map<string, { body: string; isText: boolean }> {
  const bytes = Buffer.from(text);
  const rows = new Map<string, { body: string; isText: boolean }>();
  for (let at = 0; at < bytes.length;) {
    const colon = bytes.indexOf(':', at);
    if (colon < 0) break;
    const id = bytes.toString('utf8', at, colon);
    const isText = bytes.toString('utf8', colon + 1, colon + 2) === 'T';
    const comma = isText ? bytes.indexOf(',', colon) : colon;
    const line = bytes.indexOf('\n', colon);
    const end = isText
      ? comma + 1 + parseInt(bytes.toString('utf8', colon + 2, comma), 16)
      : line < 0
        ? bytes.length
        : line;
    rows.set(id, { body: bytes.toString('utf8', comma + 1, end), isText });
    at = isText ? end : end + 1;
  }
  return rows;
}

const WORDS: Record<string, Value> = {
  $undefined: undefined,
  $NaN: undefined,
  $Infinity: Infinity,
  '$-Infinity': -Infinity,
  '$-0': 0
};

export function readFlight(document: Document): Flight | undefined {
  const rows = rowsOf(piecesOf(document));
  if (!rows.size) return undefined;
  const parsed = new Map<string, Value>();
  const open = new Set<string>();

  const row = (id: string): Value => {
    if (!parsed.has(id)) {
      const { body, isText } = rows.get(id) ?? { body: 'null', isText: false };
      parsed.set(id, isText ? body : /^["[{\dtfn-]/.test(body) ? (JSON.parse(body) as Value) : undefined);
    }
    return parsed.get(id);
  };
  /** `$1f`, or `$1f:props:children:0` for something inside it. Letters in front say how the page waits for it. */
  const follow = (text: string): Value => {
    if (text in WORDS) return WORDS[text];
    if (text.startsWith('$$')) return text.slice(1);
    const [, id, path = ''] = /^\$[LWQ@]?([0-9a-f]+)((?::[^:]+)*)$/.exec(text) ?? [];
    if (!id || !rows.has(id)) return text.startsWith('$D') ? text.slice(2) : undefined;
    let value = row(id);
    for (const step of path.split(':').slice(1)) {
      if (typeof value === 'string' && value.startsWith('$')) value = follow(value);
      if (isElement(value)) value = step === 'props' ? value[3] : undefined;
      else if (Array.isArray(value)) value = value[Number(step)];
      else value = isObject(value) ? value[step] : undefined;
    }
    return value;
  };
  const read = (value: Value): Value => {
    if (typeof value === 'string') {
      if (!value.startsWith('$')) return value;
      const target = follow(value);
      if (value.startsWith('$$') || open.has(value)) return open.has(value) ? undefined : target;
      open.add(value);
      const result = typeof target === 'string' && !target.startsWith('$') ? target : read(target);
      open.delete(value);
      return result;
    }
    if (Array.isArray(value)) return value.map(read);
    if (isObject(value)) return Object.fromEntries(Object.entries(value).map(([name, v]) => [name, read(v)]));
    return value;
  };
  /** The name a component is exported under, for `$L1f` pointing at a row like `I["4f2",[…],"BarChart"]`. */
  const nameOf = (type: string): string | undefined => {
    const id = /^\$L?([0-9a-f]+)$/.exec(type)?.[1];
    const body = id && rows.get(id)?.body;
    if (!body?.startsWith('I[')) return undefined;
    const name = (JSON.parse(body.slice(1)) as Value[])[2];
    return typeof name === 'string' ? String(read(name)) : undefined;
  };

  return {
    read,
    components: (from = '$L0') => {
      const found: Component[] = [];
      const seen = new Set<string>();
      const walk = (value: Value): void => {
        if (typeof value === 'string') {
          // Longer references repeat something that has its own place in the page.
          if (!/^\$[LQ@]?[0-9a-f]+$/.test(value) || seen.has(value)) return;
          seen.add(value);
          walk(follow(value));
        } else if (isElement(value)) {
          const name = nameOf(value[1]);
          if (name) found.push({ name, props: value[3] });
          walk(value[3]);
        } else if (Array.isArray(value)) value.forEach(walk);
        else if (isObject(value)) Object.values(value).forEach(walk);
      };
      walk(from);
      return found;
    }
  };
}
