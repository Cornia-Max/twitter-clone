/** Apache's per-folder settings, as far as a shared server honours them. Pure: files are looked up through `Site`. */

export interface Request {
  method: string;
  host: string;
  https: boolean;
  /** Decoded path, '/blog/post'. */
  path: string;
  /** Without the question mark. */
  query: string;
  headers: Record<string, string>;
  ip: string;
}

export interface Site {
  isFile(path: string): Promise<boolean>;
  isDir(path: string): Promise<boolean>;
  documentRoot: string;
}

interface Condition {
  test: string;
  pattern: string;
  flags: string[];
}
interface Rule {
  pattern: string;
  target: string;
  flags: Record<string, string>;
  conditions: Condition[];
}

export interface Settings {
  /** Folder the file is in, '/' or '/blog'. */
  dir: string;
  engine: boolean;
  base: string;
  rules: Rule[];
  redirects: { from: RegExp | string; to: string; status: number }[];
  errors: Record<number, string>;
  index?: string[];
  listing?: boolean;
  headers: { name: string; value: string; files?: RegExp }[];
  types: Record<string, string>;
  denied: (RegExp | true)[];
  /** The first line the server does not understand: every page answers with error 500 then. */
  invalid?: string;
}

/** Known directives that change nothing a visitor could see here. */
const SILENT =
  /^(php_(value|flag|admin_value|admin_flag)|addhandler|sethandler|removehandler|addoutputfilterbytype|setoutputfilter|expires\w*|fileetag|addencoding|addcharset|adddefaultcharset|setenv\w*|browsermatch\w*|allowoverride|order|satisfy|authtype|authname|authuserfile|authgroupfile|serversignature|rewriteoptions|limitrequestbody|requestheader|allow|options|forcetype|defaulttype|ssloptions|sslrequiressl|cachelookup|cacheenable|expiresactive|passengerenabled|passengerapproot|passengerbaseuri|passengernodejs|passengerapptype|passengerstartupfile|passengerpython|action|addlanguage|languagepriority|contentdigest|header|modpagespeed)$/;

const CODES: Record<string, number> = { permanent: 301, temp: 302, seeother: 303, gone: 410 };

/** Splits like Apache does: quotes hold words together. */
function words(line: string): string[] {
  const out: string[] = [];
  for (const [, quoted, plain] of line.matchAll(/"((?:\\.|[^"\\])*)"|(\S+)/g))
    out.push(quoted !== undefined ? quoted.replace(/\\"/g, '"') : plain);
  return out;
}

const flagsOf = (text = ''): Record<string, string> =>
  Object.fromEntries(
    text
      .replace(/^\[|\]$/g, '')
      .split(',')
      .map((flag) => flag.trim())
      .filter(Boolean)
      .map((flag) => {
        const [name, ...value] = flag.split('=');
        const long: Record<string, string> = {
          nocase: 'NC',
          last: 'L',
          redirect: 'R',
          forbidden: 'F',
          gone: 'G',
          qsappend: 'QSA',
          qsdiscard: 'QSD',
          ornext: 'OR',
          noescape: 'NE',
          skip: 'S',
          chain: 'C'
        };
        return [long[name.toLowerCase()] ?? name.toUpperCase(), value.join('=')];
      })
  );

const glob = (pattern: string): RegExp =>
  new RegExp(
    `^${pattern
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*/g, '.*')
      .replace(/\?/g, '.')}$`,
    'i'
  );

export function parseHtaccess(text: string, dir: string): Settings {
  const out: Settings = {
    dir,
    engine: false,
    base: dir === '/' ? '/' : `${dir}/`,
    rules: [],
    redirects: [],
    errors: {},
    headers: [],
    types: {},
    denied: []
  };
  let conditions: Condition[] = [];
  /** Names of files the lines inside <Files> are about. */
  const files: (RegExp | undefined)[] = [];
  const skipping: boolean[] = [];
  const lines = text.replace(/\\\r?\n/g, ' ').split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const opening = /^<(\w+)\s*(.*?)>$/.exec(line);
    if (opening) {
      const [, kind, rest] = opening;
      const name = kind.toLowerCase();
      const argument = rest.replace(/^["']|["']$/g, '');
      if (name === 'files' || name === 'filesmatch') {
        const isRegex = name === 'filesmatch' || argument.startsWith('~');
        files.push(isRegex ? safeRegex(argument.replace(/^~\s*"?|"$/g, ''), 'i') : glob(argument));
        skipping.push(false);
      } else {
        files.push(files.at(-1));
        // The server has every usual module, so a block for its absence never counts.
        skipping.push(
          (skipping.at(-1) ?? false) ||
            (name.startsWith('if') && /^!/.test(argument)) ||
            name === 'limitexcept'
        );
      }
      continue;
    }
    if (/^<\/\w+>$/.test(line)) {
      files.pop();
      skipping.pop();
      continue;
    }
    if (skipping.at(-1)) continue;
    const [directive, ...args] = words(line);
    const name = directive.toLowerCase();
    const only = files.at(-1);
    if (name === 'rewriteengine') out.engine = /^on$/i.test(args[0] ?? '');
    else if (name === 'rewritebase') out.base = args[0] ?? '/';
    else if (name === 'rewritecond')
      conditions.push({
        test: args[0] ?? '',
        pattern: args[1] ?? '',
        flags: Object.keys(flagsOf(args[2]))
      });
    else if (name === 'rewriterule') {
      out.rules.push({ pattern: args[0] ?? '', target: args[1] ?? '-', flags: flagsOf(args[2]), conditions });
      conditions = [];
    } else if (name === 'redirect' || name === 'redirectpermanent' || name === 'redirecttemp') {
      const list = [...args];
      const status =
        name === 'redirectpermanent'
          ? 301
          : /^(\d{3}|permanent|temp|seeother|gone)$/i.test(list[0] ?? '')
            ? codeOf(list.shift()!)
            : 302;
      out.redirects.push({ from: list[0] ?? '/', to: list[1] ?? '', status });
    } else if (name === 'redirectmatch') {
      const list = [...args];
      const status = /^(\d{3}|permanent|temp|seeother|gone)$/i.test(list[0] ?? '')
        ? codeOf(list.shift()!)
        : 302;
      out.redirects.push({ from: safeRegex(list[0] ?? '$^'), to: list[1] ?? '', status });
    } else if (name === 'errordocument') out.errors[Number(args[0])] = args.slice(1).join(' ');
    else if (name === 'directoryindex') out.index = args;
    else if (name === 'options') {
      if (args.some((a) => /^-indexes$/i.test(a))) out.listing = false;
      if (args.some((a) => /^\+?indexes$/i.test(a))) out.listing = true;
    } else if (name === 'header' && /^(always|set|append|add|merge)$/i.test(args[0] ?? '')) {
      const list = /^always$/i.test(args[0]) ? args.slice(1) : args;
      if (/^(set|append|add|merge)$/i.test(list[0] ?? '') && list[1])
        out.headers.push({ name: list[1].toLowerCase(), value: list[2] ?? '', files: only });
    } else if (name === 'addtype')
      for (const ending of args.slice(1)) out.types[ending.replace(/^\./, '').toLowerCase()] = args[0];
    else if (name === 'deny' && /^from$/i.test(args[0] ?? '') && /^all$/i.test(args[1] ?? ''))
      out.denied.push(only ?? true);
    else if (name === 'require') {
      if (/^all$/i.test(args[0] ?? '') && /^denied$/i.test(args[1] ?? '')) out.denied.push(only ?? true);
    } else if (!SILENT.test(name)) out.invalid ??= directive;
  }
  return out;
}

const codeOf = (text: string): number => CODES[text.toLowerCase()] ?? Number(text);

function safeRegex(source: string, flags = ''): RegExp {
  try {
    return new RegExp(source, flags);
  } catch {
    return /$^/;
  }
}

export type Outcome =
  | { kind: 'serve'; path: string; query: string }
  | { kind: 'redirect'; to: string; status: number }
  | { kind: 'error'; status: number; why?: string };

const fill = (
  text: string,
  groups: string[] | null,
  conditions: string[] | null,
  vars: (n: string) => string
): string =>
  text
    .replace(/%\{([^}]+)\}/g, (_, name: string) => vars(name))
    .replace(/\$(\d)/g, (_, n: string) => groups?.[Number(n)] ?? '')
    .replace(/%(\d)/g, (_, n: string) => conditions?.[Number(n)] ?? '');

/** What one of these files makes of a request. */
export async function rewrite(settings: Settings, request: Request, site: Site): Promise<Outcome> {
  for (const { from, to, status } of settings.redirects) {
    const match =
      typeof from === 'string'
        ? request.path === from || request.path.startsWith(from.endsWith('/') ? from : `${from}/`)
          ? [request.path]
          : null
        : from.exec(request.path);
    if (!match) continue;
    if (status === 410 || !to) return { kind: 'error', status };
    const target =
      typeof from === 'string'
        ? to + request.path.slice(from.length)
        : to.replace(/\$(\d)/g, (_, n: string) => match[Number(n)] ?? '');
    return {
      kind: 'redirect',
      status,
      to: target + (request.query && !target.includes('?') ? `?${request.query}` : '')
    };
  }
  if (!settings.engine) return { kind: 'serve', path: request.path, query: request.query };

  const prefix = settings.dir === '/' ? '/' : `${settings.dir}/`;
  let { path, query } = request;
  for (let round = 0; ; round++) {
    // Apache gives up at the same number: two rules that undo each other would never end.
    if (round === 10)
      return {
        kind: 'error',
        status: 500,
        why: 'Request exceeded the limit of 10 internal redirects due to probable configuration error.'
      };
    const before = `${path}?${query}`;
    let skip = 0;
    let ended = false;
    for (const rule of settings.rules) {
      if (skip) {
        skip--;
        continue;
      }
      const vars = (name: string): string => variable(name, { ...request, path, query }, site);
      const negated = rule.pattern.startsWith('!');
      const regex = safeRegex(negated ? rule.pattern.slice(1) : rule.pattern, 'NC' in rule.flags ? 'i' : '');
      const found = regex.exec(path.startsWith(prefix) ? path.slice(prefix.length) : path.slice(1));
      if (negated ? found : !found) continue;
      const groups = found ? [...found] : [''];
      const conditions = await holds(rule.conditions, vars, groups, site);
      if (!conditions) {
        if ('S' in rule.flags) continue;
        continue;
      }
      if ('F' in rule.flags) return { kind: 'error', status: 403 };
      if ('G' in rule.flags) return { kind: 'error', status: 410 };
      if (rule.target !== '-') {
        let target = fill(rule.target, groups, conditions, vars);
        const mark = target.indexOf('?');
        let next = query;
        if (mark >= 0) {
          next = target.slice(mark + 1);
          target = target.slice(0, mark);
          if ('QSA' in rule.flags && query) next = next ? `${next}&${query}` : query;
        }
        if ('QSD' in rule.flags && mark < 0) next = '';
        const absolute = /^https?:\/\//i.test(target);
        const full = absolute || target.startsWith('/') ? target : settings.base + target;
        if ('R' in rule.flags || absolute)
          return {
            kind: 'redirect',
            status: codeOf(rule.flags.R || '302'),
            to: full + (next ? `?${next}` : '')
          };
        path = full.startsWith(site.documentRoot) ? full.slice(site.documentRoot.length) || '/' : full;
        query = next;
      }
      if ('S' in rule.flags) skip = Number(rule.flags.S) || 1;
      if ('END' in rule.flags) ended = true;
      if ('L' in rule.flags || ended) break;
    }
    if (ended || `${path}?${query}` === before) return { kind: 'serve', path, query };
  }
}

function variable(name: string, r: Request, site: Site): string {
  const header = /^HTTP:(.+)$/i.exec(name)?.[1];
  if (header) return r.headers[header.toLowerCase()] ?? '';
  switch (name.toUpperCase()) {
    case 'HTTPS':
      return r.https ? 'on' : 'off';
    case 'REQUEST_SCHEME':
      return r.https ? 'https' : 'http';
    case 'SERVER_PORT':
      return r.https ? '443' : '80';
    case 'HTTP_HOST':
    case 'SERVER_NAME':
      return r.host;
    case 'REQUEST_URI':
      return r.path;
    case 'REQUEST_FILENAME':
    case 'SCRIPT_FILENAME':
      return site.documentRoot + r.path;
    case 'DOCUMENT_ROOT':
      return site.documentRoot;
    case 'QUERY_STRING':
      return r.query;
    case 'REQUEST_METHOD':
      return r.method;
    case 'REMOTE_ADDR':
      return r.ip;
    case 'HTTP_USER_AGENT':
      return r.headers['user-agent'] ?? '';
    case 'HTTP_REFERER':
      return r.headers.referer ?? '';
    case 'HTTP_COOKIE':
      return r.headers.cookie ?? '';
    case 'HTTP_ACCEPT':
      return r.headers.accept ?? '';
    case 'THE_REQUEST':
      return `${r.method} ${r.path}${r.query ? `?${r.query}` : ''} HTTP/1.1`;
    default:
      return '';
  }
}

/** The groups of the last condition when all of them hold, else null. */
async function holds(
  conditions: Condition[],
  vars: (name: string) => string,
  groups: string[],
  site: Site
): Promise<string[] | null> {
  let last: string[] = [];
  let open = false;
  for (const [i, { test, pattern, flags }] of conditions.entries()) {
    const next = flags.includes('OR');
    // One of an [OR] chain was true already.
    if (open) {
      open = next;
      continue;
    }
    const text = fill(test, groups, last, vars);
    const negated = pattern.startsWith('!');
    const plain = negated ? pattern.slice(1) : pattern;
    const inside = text.startsWith(site.documentRoot) ? text.slice(site.documentRoot.length) || '/' : text;
    let ok: boolean;
    if (plain === '-f') ok = await site.isFile(inside);
    else if (plain === '-d') ok = await site.isDir(inside);
    else if (/^-[slxFU]$/.test(plain)) ok = await site.isFile(inside);
    else if (plain.startsWith('=')) ok = text === plain.slice(1).replace(/^""$/, '');
    else {
      const match = safeRegex(plain, flags.includes('NC') ? 'i' : '').exec(text);
      ok = !!match;
      if (match && !negated) last = [...match];
    }
    if (negated) ok = !ok;
    if (ok) open = next;
    else if (!next || i === conditions.length - 1) return null;
  }
  return last;
}
