/** The slice of path-to-regexp that vercel.json and file-system routes use. */
export interface Pattern {
  regex: RegExp;
  keys: string[];
}

export function compilePattern(source: string): Pattern {
  const keys: string[] = [];
  let out = '';
  for (let i = 0; i < source.length;) {
    const param = /^\/?:([A-Za-z_]\w*)(\([^)]*\))?([*+?])?/.exec(source.slice(i));
    if (param) {
      const [whole, name, custom, repeat] = param;
      const slash = whole.startsWith('/') ? '/' : '';
      const unit = custom ? custom.slice(1, -1) : '[^/]+';
      keys.push(name);
      if (repeat === '*') out += `(?:${slash}(${custom ? unit : '.*'}))?`;
      else if (repeat === '+') out += `${slash}(${custom ? unit : '.+'})`;
      else if (repeat === '?') out += `(?:${slash}(${unit}))?`;
      else out += `${slash}(${unit})`;
      i += whole.length;
    } else if (source[i] === '(') {
      // A regular expression group: positional parameter.
      let depth = 0;
      let end = i;
      do {
        if (source[end] === '(') depth++;
        if (source[end] === ')') depth--;
        end++;
      } while (depth && end < source.length);
      const group = source.slice(i, end);
      if (!group.startsWith('(?')) keys.push(String(keys.filter((k) => /^\d+$/.test(k)).length + 1));
      out += group;
      i = end;
    } else {
      out += source[i].replace(/[.*+?^${}|[\]\\]/g, '\\$&');
      i++;
    }
  }
  return { regex: new RegExp(`^${out}/?$`), keys };
}

export function matchPattern(pattern: Pattern, path: string): Record<string, string> | null {
  const found = pattern.regex.exec(path);
  return found && Object.fromEntries(pattern.keys.map((key, i) => [key, found[i + 1] ?? '']));
}

/** Fills ':slug', ':path*' and '$1' in a destination. */
export const fillPattern = (destination: string, params: Record<string, string>): string =>
  destination
    .replace(/:([A-Za-z_]\w*)[*+?]?/g, (whole, name: string) => params[name] ?? whole)
    .replace(/\$(\d+)/g, (whole, n: string) => params[n] ?? whole);

/** '/blog/[slug]' and '/docs/[...path]' to patterns. */
export const filePattern = (route: string): Pattern =>
  compilePattern(
    route
      .replace(/\/\[\[\.\.\.(\w+)\]\]/g, '/:$1*')
      .replace(/\[\.\.\.(\w+)\]/g, ':$1+')
      .replace(/\[(\w+)\]/g, ':$1')
  );

/** Static segments before dynamic ones, dynamic before catch-all. */
export const bySpecificity = (a: string, b: string): number => {
  const weight = (route: string): string =>
    route
      .split('/')
      .map((part) =>
        part.startsWith('[[') ? '3' : part.startsWith('[...') ? '2' : part.startsWith('[') ? '1' : `0${part}`
      )
      .join('/');
  return weight(a) < weight(b) ? -1 : 1;
};
