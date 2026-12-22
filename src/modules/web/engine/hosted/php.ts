import { clock } from '@/kernel/clock';
import { dirname, vfs } from '@/kernel/vfs';
import { PHP_FRAME } from './php-worker';
import { logError } from './serve';
import type { HostedDomain, HostingAccount } from './state';
import type { SimRequest, SimResponse } from '@/contracts/web';

/** Runs the player's .php files on a real PHP interpreter in the browser, one request at a time. */

export interface PhpCall {
  account: HostingAccount;
  site: HostedDomain;
  request: SimRequest;
  url: URL;
  /** Below the site's root. */
  path: string;
  query: string;
  root: string;
  ip: string;
  extra: Record<string, string>;
  fail: (status: number, why?: string) => Promise<SimResponse>;
}

interface Answer {
  id?: number;
  ready?: true;
  failed?: string;
  answer?: {
    status: number;
    headers: string[];
    error: { type?: number; message: string; file?: string; line?: number } | null;
  };
  body?: Uint8Array;
  printed?: string;
  changed?: { path: string; data: Uint8Array | null }[];
  removed?: string[];
  /** The interpreter starts anew and has no files. */
  again?: boolean;
}

/** LiteSpeed gives a script this long. The first one also waits for the interpreter to be loaded. */
const LIMIT_MS = 30_000;
const LOAD_MS = 60_000;
/** More than a script's files is not copied to the interpreter. */
const MOST_BYTES = 20_000_000;

let frame: Promise<Window> | undefined;
let warm = false;
let counter = 0;
let queue: Promise<unknown> = Promise.resolve();
/** What the interpreter has of an account: path to modification time. */
let sent: { id: string; files: Map<string, number> } = { id: '', files: new Map() };
const LEVELS: Record<number, string> = {
  1: 'Fatal error',
  4: 'Parse error',
  64: 'Fatal error',
  8: 'Notice',
  8192: 'Deprecated'
};
const waiting = new Map<number, (answer: Answer) => void>();

function host(): Promise<Window> {
  frame ??= new Promise((resolve) => {
    const element = document.createElement('iframe');
    element.setAttribute('sandbox', 'allow-scripts');
    element.setAttribute('aria-hidden', 'true');
    element.title = '';
    element.style.display = 'none';
    element.srcdoc = PHP_FRAME;
    addEventListener('message', ({ source, data }: MessageEvent<Answer>) => {
      if (source !== element.contentWindow) return;
      if (data.ready) return resolve(element.contentWindow!);
      if (data.id !== undefined) waiting.get(data.id)?.(data);
      else for (const answer of waiting.values()) answer(data);
    });
    document.body.append(element);
  });
  return frame;
}

const bytesOf = (body: string | null, encoding?: string): Uint8Array =>
  body === null
    ? new Uint8Array()
    : encoding === 'base64'
      ? Uint8Array.from(atob(body), (c) => c.charCodeAt(0))
      : new TextEncoder().encode(body);

const base64 = (bytes: Uint8Array): string => {
  let text = '';
  for (let i = 0; i < bytes.length; i += 32_768)
    text += String.fromCharCode(...bytes.subarray(i, i + 32_768));
  return btoa(text);
};

const cookies = (header = ''): Record<string, string> =>
  Object.fromEntries(
    header
      .split(/;\s*/)
      .filter((pair) => pair.includes('='))
      .map((pair) => {
        const at = pair.indexOf('=');
        const value = pair.slice(at + 1);
        try {
          return [pair.slice(0, at), decodeURIComponent(value)];
        } catch {
          return [pair.slice(0, at), value];
        }
      })
  );

interface Upload {
  path: string;
  data: Uint8Array;
}

/** Fields and files of a form that was sent as multipart/form-data. */
async function multipart(
  body: Uint8Array,
  type: string
): Promise<{ post: Record<string, unknown>; files: Record<string, unknown>; uploads: Upload[] }> {
  const post: Record<string, unknown> = {};
  const files: Record<string, unknown> = {};
  const uploads: Upload[] = [];
  const form = await new Response(body as BodyInit, { headers: { 'content-type': type } })
    .formData()
    .catch(() => null);
  for (const [name, value] of form?.entries() ?? []) {
    const list = name.endsWith('[]');
    const field = list ? name.slice(0, -2) : name;
    if (typeof value === 'string') {
      post[field] = list ? [...((post[field] as string[]) ?? []), value] : value;
      continue;
    }
    const path = `/tmp/php${++counter}`;
    uploads.push({ path, data: new Uint8Array(await value.arrayBuffer()) });
    files[field] = {
      name: value.name,
      full_path: value.name,
      type: value.type,
      tmp_name: path,
      error: 0,
      size: value.size
    };
  }
  return { post, files, uploads };
}

/** Files that changed since the last request of this account, and those that went. */
async function changes(
  account: HostingAccount,
  home: string
): Promise<{ files: { path: string; data: Uint8Array | null }[]; gone: string[]; fresh: boolean }> {
  const fresh = sent.id !== account.id;
  if (fresh) sent = { id: account.id, files: new Map() };
  const tree = (await vfs.tree(account.volume)).filter(
    ({ path, size }) => !/^\/(\.trash|backup-|\.cpanel)/.test(path) && size < MOST_BYTES
  );
  const files: { path: string; data: Uint8Array | null }[] = [];
  for (const entry of tree) {
    if (sent.files.get(entry.path) === entry.mtime) continue;
    files.push({
      path: home + entry.path,
      data: entry.type === 'dir' ? null : await vfs.read(account.volume, entry.path)
    });
    sent.files.set(entry.path, entry.mtime);
  }
  const there = new Set(tree.map(({ path }) => path));
  const gone = [...sent.files.keys()].filter((path) => !there.has(path)).sort((a, b) => b.length - a.length);
  for (const path of gone) sent.files.delete(path);
  return { files, gone: gone.map((path) => home + path), fresh };
}

function kill(window: Window): void {
  window.postMessage({ kill: true }, '*');
  sent = { id: '', files: new Map() };
  warm = false;
}

async function run(call: PhpCall): Promise<SimResponse> {
  const { account, request, url, path, query, root, ip, extra, fail } = call;
  const home = `/home/${account.username}`;
  const script = `${home}${root === '/' ? '' : root}${path}`;
  const headers = Object.fromEntries(Object.entries(request.headers).map(([k, v]) => [k.toLowerCase(), v]));
  const type = headers['content-type'] ?? '';
  const body = bytesOf(request.body, request.encoding);
  const form = /^multipart\/form-data/i.test(type)
    ? await multipart(body, type)
    : { post: {}, files: {}, uploads: [] };
  const ini = await vfs.readText(account.volume, `${root}/.user.ini`).catch(() => '');
  const window = await host();
  // Another account's files must not be there: it gets an interpreter of its own.
  if (sent.id && sent.id !== account.id) kill(window);
  const { files, gone } = await changes(account, home);
  const id = ++counter;
  const answer = await new Promise<Answer | null>((resolve) => {
    const timer = setTimeout(() => done(null), warm ? LIMIT_MS : LOAD_MS);
    const done = (value: Answer | null): void => {
      clearTimeout(timer);
      waiting.delete(id);
      resolve(value);
    };
    waiting.set(id, done);
    window.postMessage(
      {
        id,
        home,
        files,
        gone,
        body,
        request: {
          form: /^application\/x-www-form-urlencoded/i.test(type) ? (request.body ?? '') : null,
          post: form.post,
          files: form.files,
          uploads: form.uploads,
          cookies: cookies(headers.cookie),
          display: /^\s*display_errors\s*=\s*(on|1|true)/im.test(ini),
          server: {
            ...Object.fromEntries(
              Object.entries(headers).map(([k, v]) => [`HTTP_${k.toUpperCase().replace(/-/g, '_')}`, v])
            ),
            CONTENT_TYPE: type,
            CONTENT_LENGTH: String(body.length),
            DOCUMENT_ROOT: `${home}${root}`,
            GATEWAY_INTERFACE: 'CGI/1.1',
            HTTP_HOST: url.host,
            HTTPS: url.protocol === 'https:' ? 'on' : '',
            PHP_SELF: path,
            QUERY_STRING: query.replace(/^\?/, ''),
            REMOTE_ADDR: ip,
            REQUEST_METHOD: request.method,
            REQUEST_SCHEME: url.protocol.slice(0, -1),
            REQUEST_URI: url.pathname + url.search,
            SCRIPT_FILENAME: script,
            SCRIPT_NAME: path,
            SERVER_ADDR: account.ip,
            SERVER_NAME: url.hostname,
            SERVER_PORT: url.protocol === 'https:' ? '443' : '80',
            SERVER_PROTOCOL: 'HTTP/1.1',
            SERVER_SOFTWARE: 'LiteSpeed'
          }
        }
      },
      '*'
    );
  });
  if (!answer) {
    kill(window);
    return fail(500, `PHP Fatal error: Maximum execution time of 30 seconds exceeded in ${script}`);
  }
  if (answer.failed || !answer.answer) {
    kill(window);
    return fail(503, `PHP could not be started: ${answer.failed ?? 'no answer'}`);
  }
  warm = true;
  for (const file of answer.changed ?? []) {
    const own = file.path.slice(home.length);
    if (file.data) await vfs.write(account.volume, own, file.data);
    else await vfs.mkdir(account.volume, own).catch(() => undefined);
    sent.files.set(own, (await vfs.stat(account.volume, own))?.mtime ?? 0);
  }
  for (const gonePath of (answer.removed ?? []).sort((a, b) => b.length - a.length)) {
    const own = gonePath.slice(home.length);
    await vfs.rm(account.volume, own).catch(() => undefined);
    sent.files.delete(own);
  }
  if (answer.again) sent = { id: account.id, files: new Map() };
  const { status, headers: lines, error } = answer.answer;
  if (error) {
    const message = error.message.replace(/^PHP Request Startup: /, '');
    const text = `PHP ${LEVELS[error.type ?? 1] ?? 'Warning'}:  ${message}${error.file ? ` in ${error.file} on line ${error.line}` : ''}`;
    logError(account, url.hostname, text);
    // PHP keeps its own log next to the script.
    const log = `${dirname(`${root === '/' ? '' : root}${path}`)}/error_log`.replace(/\/+/g, '/');
    await vfs
      .append(account.volume, log, `[${new Date(clock.now()).toUTCString()}] ${text.split('\n')[0]}\n`)
      .catch(() => undefined);
    sent.files.set(log, (await vfs.stat(account.volume, log))?.mtime ?? 0);
  }
  const out: Record<string, string> = {
    server: 'LiteSpeed',
    'content-type': 'text/html; charset=UTF-8',
    ...extra
  };
  for (const line of lines) {
    const at = line.indexOf(':');
    const name = line.slice(0, at).trim().toLowerCase();
    const value = line.slice(at + 1).trim();
    out[name] = name === 'set-cookie' && out[name] ? `${out[name]}\n${value}` : value;
  }
  const page = answer.body ?? new Uint8Array();
  const fatal = error && [1, 4, 64, undefined].includes(error.type);
  if (fatal && !page.length) return fail(500);
  const text = /text|json|javascript|xml/i.test(out['content-type']);
  return {
    status: fatal && status === 200 ? 500 : status,
    headers: out,
    body: text ? new TextDecoder().decode(page) : base64(page),
    encoding: text ? 'utf8' : 'base64'
  };
}

export function runPhp(call: PhpCall): Promise<SimResponse> {
  const turn = queue.then(() => run(call));
  queue = turn.catch(() => undefined);
  return turn;
}
