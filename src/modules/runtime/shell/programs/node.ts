import { sandboxDate } from '@/kernel/sandbox-date';
import { request } from '../host/network';
import { Fatal } from '../host/proc';
import { reason } from '../host/errors';
import { readline } from '../tty/readline';
import type { Proc } from '../host/proc';

const VERSION = 'v22.21.1';

/**
 * JavaScript runs for real, in a worker of its own without access to the page, storage or network: files and requests
 * go through the machine.
 */
const WORKER = `
const post = self.postMessage.bind(self);
let calls = 0;
const waiting = new Map();
const ask = (kind, args) => new Promise((resolve, reject) => { waiting.set(++calls, { resolve, reject }); post({ call: calls, kind, args }); });
for (const name of ['fetch','XMLHttpRequest','WebSocket','EventSource','indexedDB','caches','importScripts','BroadcastChannel','Worker','navigator','WebTransport','postMessage'])
  try { Object.defineProperty(self, name, { value: undefined, configurable: true, writable: true }); } catch {}
const show = (v, depth = 0, quoted = depth > 0) => {
  if (typeof v === 'string') return quoted ? "'" + v.replace(/\\\\/g, '\\\\\\\\').replace(/'/g, "\\\\'").replace(/\\n/g, '\\\\n') + "'" : v;
  if (typeof v === 'bigint') return v + 'n';
  if (typeof v === 'function') return v.name ? '[Function: ' + v.name + ']' : '[Function (anonymous)]';
  if (v === null || typeof v !== 'object') return Object.is(v, -0) ? '-0' : String(v);
  if (v instanceof Error) return v.stack || String(v);
  if (v instanceof Date) return v.toISOString();
  if (v instanceof RegExp) return String(v);
  if (v instanceof Promise) return 'Promise { <pending> }';
  if (depth > 2) return Array.isArray(v) ? '[Array]' : '[Object]';
  const wrap = (open, items, close) => { if (!items.length) return open + close; const one = open + ' ' + items.join(', ') + ' ' + close; return one.length < 74 && !one.includes('\\n') ? one : open + '\\n' + items.map((i) => '  '.repeat(depth + 1) + i).join(',\\n') + '\\n' + '  '.repeat(depth) + close; };
  if (Array.isArray(v)) return wrap('[', v.slice(0, 100).map((i) => show(i, depth + 1)), ']');
  if (v instanceof Map) return 'Map(' + v.size + ') ' + wrap('{', [...v].map(([k, i]) => show(k, depth + 1) + ' => ' + show(i, depth + 1)), '}');
  if (v instanceof Set) return 'Set(' + v.size + ') ' + wrap('{', [...v].map((i) => show(i, depth + 1)), '}');
  const name = v.constructor && v.constructor !== Object ? v.constructor.name + ' ' : '';
  return name + wrap('{', Object.keys(v).map((k) => (/^[A-Za-z_$][\\w$]*$/.test(k) ? k : show(k, 1)) + ': ' + show(v[k], depth + 1)), '}');
};
const format = (args) => { if (typeof args[0] === 'string' && /%[sdifjoO%]/.test(args[0])) { let i = 1; const head = args[0].replace(/%([sdifjoO%])/g, (m, c) => c === '%' ? '%' : i >= args.length ? m : c === 'd' || c === 'i' ? String(c === 'i' ? parseInt(args[i++]) : Number(args[i++])) : c === 'f' ? String(parseFloat(args[i++])) : c === 'j' ? JSON.stringify(args[i++]) : show(args[i++])); return [head, ...args.slice(i).map((a) => show(a))].join(' '); } return args.map((a) => show(a)).join(' '); };
const out = (...a) => post({ out: format(a) + '\\n' });
const err = (...a) => post({ err: format(a) + '\\n' });
const timers = {};
self.console = { log: out, info: out, debug: out, error: err, warn: err, dir: out, trace: err, table: out, time: (l = 'default') => { timers[l] = performance.now(); }, timeEnd: (l = 'default') => out(l + ': ' + (performance.now() - timers[l]).toFixed(3) + 'ms'), assert: (c, ...a) => { if (!c) err('Assertion failed:', ...a); } };
class Exit { constructor(code) { this.code = code; } }
let pending = 0;
let main = false;
const settle = () => { if (main && !pending) post({ exit: self.process ? self.process.exitCode || 0 : 0 }); };
const track = (promise) => { pending++; return promise.finally(() => { pending--; setTimeout0(settle, 0); }); };
const setTimeout0 = self.setTimeout.bind(self), clearTimeout0 = self.clearTimeout.bind(self), setInterval0 = self.setInterval.bind(self), clearInterval0 = self.clearInterval.bind(self);
const live = new Set();
self.setTimeout = (f, ms, ...a) => { const id = setTimeout0(() => { live.delete(id); try { f(...a); } catch (e) { fail(e); } pending--; settle(); }, ms); live.add(id); pending++; return id; };
self.clearTimeout = (id) => { if (live.delete(id)) { clearTimeout0(id); pending--; settle(); } };
self.setInterval = (f, ms, ...a) => { const id = setInterval0(() => { try { f(...a); } catch (e) { fail(e); } }, ms); live.add(id); pending++; return id; };
self.clearInterval = (id) => { if (live.delete(id)) { clearInterval0(id); pending--; settle(); } };
self.setImmediate = (f, ...a) => self.setTimeout(f, 0, ...a);
self.fetch = async (url, init = {}) => track(ask('fetch', { url: String(url && url.url || url), method: init.method, headers: init.headers instanceof Headers ? Object.fromEntries(init.headers) : init.headers, body: init.body === undefined ? null : String(init.body) }).then((r) => new Response(r.status === 204 ? null : r.body, { status: r.status, headers: r.headers })));
let sources = {};
const ours = (stack) => stack.replace(/\\(((?:\\/|\\[eval)[^():]*):(\\d+):(\\d+)\\)/g, (_, f, l, c) => '(' + f + ':' + Math.max(1, l - 2) + ':' + c + ')').split('\\n').filter((l) => !/\\((?:blob:|<anonymous>)/.test(l) && !/^ +at (?:async )?(?:blob:|new AsyncFunction)/.test(l)).map((l) => l.replace(/^( +at )(?:async )?eval \\(/, '$1Object.<anonymous> (')).join('\\n');
const fail = (e) => {
  if (e instanceof Exit) return post({ exit: e.code });
  const text = e instanceof Error ? ours(show(e)) : show(e, 0, true);
  const at = e instanceof Error && /\\((.+):(\\d+):(\\d+)\\)/.exec(text);
  const line = at && (sources[at[1]] || '').split('\\n')[at[2] - 1];
  const place = line ? at[1] + ':' + at[2] + '\\n' + line + '\\n' + ' '.repeat(Math.max(0, at[3] - 1)) + '^\\n\\n' : e instanceof Error ? '' : 'Uncaught:\\n';
  post({ err: place + text + (e instanceof Error ? '' : '\\n(Use \`node --trace-uncaught ...\` to show where the exception was thrown)') + '\\n\\nNode.js ${VERSION}\\n' });
  post({ exit: 1 });
};
self.addEventListener('unhandledrejection', (e) => { e.preventDefault(); fail(e.reason); });
let ready;
self.onmessage = ({ data }) => {
  if (data.reply) { const w = waiting.get(data.reply); waiting.delete(data.reply); return data.error ? w.reject(Object.assign(new Error(data.error), { code: data.code })) : w.resolve(data.value); }
  if (data.start) {
    const { files, argv, env, cwd } = data.start;
    const join = (base, path) => { const parts = []; for (const s of (path.startsWith('/') ? path : base + '/' + path).split('/')) if (s === '..') parts.pop(); else if (s && s !== '.') parts.push(s); return '/' + parts.join('/'); };
    self.global = self;
    sources = files;
    self.process = { argv, env, cwd: () => cwd, version: '${VERSION}', versions: { node: '${VERSION.slice(1)}' }, platform: 'linux', arch: 'x64', pid: data.start.pid, exitCode: 0, exit: (code) => { throw new Exit(code ?? self.process.exitCode ?? 0); }, stdout: { write: (t) => (post({ out: String(t) }), true), isTTY: false, columns: 80 }, stderr: { write: (t) => (post({ err: String(t) }), true) }, on: () => self.process, uptime: () => performance.now() / 1000, hrtime: Object.assign(() => [Math.floor(performance.now() / 1000), 0], { bigint: () => BigInt(Math.round(performance.now() * 1e6)) }), memoryUsage: () => ({ rss: 45e6, heapTotal: 6e6, heapUsed: 4e6 }), nextTick: (f, ...a) => queueMicrotask(() => f(...a)) };
    const enoent = (path) => Object.assign(new Error("ENOENT: no such file or directory, open '" + path + "'"), { errno: -2, code: 'ENOENT', syscall: 'open', path });
    const read = (path, enc) => { const full = join(cwd, String(path)); if (!(full in files)) throw enoent(path); return enc ? files[full] : Object.assign(new TextEncoder().encode(files[full]), { toString: () => files[full] }); };
    const write = (path, text) => { const full = join(cwd, String(path)); files[full] = typeof text === 'string' ? text : new TextDecoder().decode(text); track(ask('write', { path: full, text: files[full] })); };
    const fs = { readFileSync: read, writeFileSync: write, appendFileSync: (path, t) => write(path, (files[join(cwd, path)] ?? '') + t), existsSync: (path) => { const full = join(cwd, String(path)); return full in files || Object.keys(files).some((f) => f.startsWith(full + '/')); }, readdirSync: (path = '.') => { const dir = join(cwd, path); const at = dir === '/' ? '/' : dir + '/'; return [...new Set(Object.keys(files).filter((f) => f.startsWith(at)).map((f) => f.slice(at.length).split('/')[0]))].sort(); }, mkdirSync: (path) => void track(ask('mkdir', { path: join(cwd, path) })), unlinkSync: (path) => { const full = join(cwd, path); if (!(full in files)) throw enoent(path); delete files[full]; track(ask('rm', { path: full })); } };
    fs.promises = Object.fromEntries(Object.entries(fs).map(([n, f]) => [n.replace('Sync', ''), async (...a) => f(...a)]));
    fs.readFile = (path, enc, cb) => { const done = cb ?? enc; try { const v = read(path, cb ? enc : undefined); queueMicrotask(() => done(null, v)); } catch (e) { queueMicrotask(() => done(e)); } };
    fs.writeFile = (path, t, enc, cb) => { write(path, t); queueMicrotask(() => (cb ?? enc)(null)); };
    const path = { join: (...a) => { const p = join('/', a.join('/')); return a[0]?.startsWith('/') ? p : p.slice(1) || '.'; }, resolve: (...a) => a.reduce((b, p) => join(b, p), cwd), basename: (p, ext = '') => { const b = p.split('/').pop(); return ext && b.endsWith(ext) ? b.slice(0, -ext.length) : b; }, dirname: (p) => p.split('/').slice(0, -1).join('/') || (p.startsWith('/') ? '/' : '.'), extname: (p) => /\\.[^./]+$/.exec(p.split('/').pop().slice(1))?.[0] ?? '', sep: '/', isAbsolute: (p) => p.startsWith('/') };
    path.posix = path;
    const os = { EOL: '\\n', platform: () => 'linux', hostname: () => data.start.host, homedir: () => env.HOME, tmpdir: () => '/tmp', cpus: () => Array.from({ length: data.start.cpus }, () => ({ model: '', speed: 0 })), type: () => 'Linux', arch: () => 'x64' };
    const assert = Object.assign((v, m) => { if (!v) throw new Error(m || 'The expression evaluated to a falsy value'); }, { equal: (a, b) => assert(a == b, show(a) + ' == ' + show(b)), strictEqual: (a, b) => assert(Object.is(a, b), 'Expected values to be strictly equal:\\n\\n' + show(a, 1) + ' !== ' + show(b, 1)), deepStrictEqual: (a, b) => assert(show(a) === show(b), 'Expected values to be strictly deep-equal') });
    const builtin = { fs, 'fs/promises': fs.promises, path, os, assert, util: { inspect: (v) => show(v, 0, true), format: (...a) => format(a), promisify: (f) => (...a) => new Promise((r, j) => f(...a, (e, v) => e ? j(e) : r(v))) }, crypto: { randomUUID: () => crypto.randomUUID(), randomBytes: (n) => { const b = crypto.getRandomValues(new Uint8Array(n)); b.toString = () => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(''); return b; }, webcrypto: crypto }, 'timers/promises': { setTimeout: (ms, v) => new Promise((r) => self.setTimeout(r, ms, v)) }, url: { URL, URLSearchParams, fileURLToPath: (u) => new URL(u).pathname }, process: self.process, perf_hooks: { performance } };
    const cache = {};
    const load = (from) => (name) => {
      const plain = name.replace(/^node:/, '');
      if (builtin[plain]) return builtin[plain];
      const base = /^[./]/.test(name) ? join(from, name) : null;
      const hit = base && [base, base + '.js', base + '.cjs', base + '.mjs', base + '.json', base + '/index.js'].find((f) => f in files);
      if (!hit) throw Object.assign(new Error("Cannot find module '" + name + "'\\nRequire stack:\\n- " + argv[1]), { code: 'MODULE_NOT_FOUND' });
      if (cache[hit]) return cache[hit].exports;
      if (hit.endsWith('.json')) return JSON.parse(files[hit]);
      const module = (cache[hit] = { exports: {} });
      new Function('module', 'exports', 'require', '__filename', '__dirname', convert(files[hit]) + '\\n//# sourceURL=' + hit)(module, module.exports, load(path.dirname(hit)), hit, path.dirname(hit));
      return module.exports;
    };
    const names = (list) => list.replace(/\\bas\\b/g, ':').replace(/\\s+/g, ' ');
    const convert = (code) => code.replace(/^#!.*/, '')
      .replace(/^\\s*import\\s+([\\w$]+)\\s*,\\s*(\\{[^}]*\\})\\s*from\\s*(['"][^'"]+['"]);?/gm, (_, d, n, m) => 'const ' + d + ' = __default(require(' + m + ')); const ' + names(n) + ' = require(' + m + ');')
      .replace(/^\\s*import\\s+\\*\\s*as\\s+([\\w$]+)\\s*from\\s*(['"][^'"]+['"]);?/gm, 'const $1 = require($2);')
      .replace(/^\\s*import\\s+([\\w$]+)\\s*from\\s*(['"][^'"]+['"]);?/gm, 'const $1 = __default(require($2));')
      .replace(/^\\s*import\\s*(\\{[^}]*\\})\\s*from\\s*(['"][^'"]+['"]);?/gm, (_, n, m) => 'const ' + names(n) + ' = require(' + m + ');')
      .replace(/^\\s*import\\s*(['"][^'"]+['"]);?/gm, 'require($1);')
      .replace(/^\\s*export\\s+default\\s+/gm, 'exports.default = ')
      .replace(/^\\s*export\\s+(async\\s+function|function|class)\\s+([\\w$]+)/gm, 'exports.$2 = $2; $1 $2')
      .replace(/^\\s*export\\s+(const|let|var)\\s+([\\w$]+)\\s*=/gm, '$1 $2 = exports.$2 =')
      .replace(/^\\s*export\\s*\\{([^}]*)\\};?/gm, (_, n) => n.split(',').filter((x) => x.trim()).map((x) => { const [a, b = a] = x.trim().split(/\\s+as\\s+/); return 'exports.' + b + ' = ' + a + ';'; }).join(' '))
      .replace(/\\bimport\\.meta\\.url\\b/g, '("file://" + __filename)')
      .replace(/(^|[^.\\w$])import\\s*\\(/g, '$1__import(require, ');
    self.__default = (m) => (m && m.default !== undefined ? m.default : m);
    self.__import = async (from, name) => { const m = from(name); return m && m.default !== undefined ? m : Object.assign({ default: m }, m); };
    self.require = load(cwd);
    ready = { load, convert, path };
  }
  if (data.run) {
    const { code, file, print } = data.run;
    sources[file] = code;
    main = false;
    try {
      const AsyncFunction = (async () => {}).constructor;
      if (print) {
        let value;
        try { value = (0, eval)(ready.convert(code)); } catch (e) { if (!(e instanceof SyntaxError)) throw e; value = (0, eval)('(' + ready.convert(code) + ')'); }
        post({ value: show(value, 0, true) });
        return;
      }
      const module = { exports: {} };
      const dir = ready.path.dirname(file);
      const run = new AsyncFunction('module', 'exports', 'require', '__filename', '__dirname', ready.convert(code) + '\\n//# sourceURL=' + file);
      track(run(module, module.exports, ready.load(dir), file, dir)).then(() => { main = true; settle(); }, fail);
    } catch (e) { if (print) post({ value: 'Uncaught ' + show(e).split('\\n')[0] }); else fail(e); }
  }
};
post({ ready: true });
`;

interface Message {
  ready?: true;
  out?: string;
  err?: string;
  exit?: number;
  value?: string;
  call?: number;
  kind?: string;
  args?: Record<string, string | null | undefined> & { headers?: Record<string, string> };
}

export async function runScript(p: Proc): Promise<number> {
  const [first, ...more] = p.args;
  if (first === '-v' || first === '--version') {
    p.line(VERSION);
    return 0;
  }
  if (typeof Worker === 'undefined') throw new Fatal('this environment cannot start JavaScript', 1);
  const inline = /^(-e|--eval|-p|--print)$/.test(first ?? '');
  const repl = !first && p.stdin.isTty && !!p.tty;
  const file = inline || repl || !first ? `${p.cwd}/[eval]` : p.path(first);
  let code = '';
  if (inline) code = first === '-p' || first === '--print' ? `console.log(${more[0]})` : (more[0] ?? '');
  else if (!repl && first) {
    const found = [file, `${file}.js`, `${file}/index.js`];
    let path: string | null = null;
    for (const candidate of found)
      if (!path && (await p.fs.stat(candidate))?.type === 'file') path = candidate;
    if (!path)
      throw new Fatal(
        `node:internal/modules/cjs/loader:1228\n  throw err;\n  ^\n\nError: Cannot find module '${file}'\n    at Module._resolveFilename (node:internal/modules/cjs/loader:1225:15) {\n  code: 'MODULE_NOT_FOUND',\n  requireStack: []\n}\n\nNode.js ${VERSION}`,
        1,
        false
      );
    code = await p.fs.readText(path);
  } else if (!repl) code = await p.race(p.stdin.text());

  const files: Record<string, string> = {};
  let total = 0;
  for await (const { stat } of p.fs.walk(p.cwd)) {
    if (/\/(node_modules|\.git|\.venv)(\/|$)/.test(stat.path) || stat.type !== 'file' || stat.size > 400_000)
      continue;
    if ((total += stat.size) > 8e6) break;
    files[stat.path] = await p.fs.readText(stat.path).catch(() => '');
  }

  const url = URL.createObjectURL(new Blob([sandboxDate(), WORKER], { type: 'text/javascript' }));
  const worker = new Worker(url);
  const listeners = new Set<(m: Message) => void>();
  const saving = new Set<Promise<unknown>>();
  worker.onmessage = ({ data }: MessageEvent<Message>) => {
    if (data.out !== undefined) p.job.whenRunning(() => p.stdout.write(data.out as string));
    if (data.err !== undefined) p.job.whenRunning(() => p.stderr.write(data.err as string));
    if (data.call) {
      const done = answer(p, data).then((reply) => {
        saving.delete(done);
        worker.postMessage({ reply: data.call, ...reply });
      });
      if (data.kind !== 'fetch') saving.add(done);
    }
    for (const listener of [...listeners]) listener(data);
  };
  const until = <T>(pick: (m: Message) => T | undefined): Promise<T> =>
    p.race(
      new Promise<T>((resolve) => {
        const listener = (m: Message): void => {
          const value = pick(m);
          if (value === undefined) return;
          listeners.delete(listener);
          resolve(value);
        };
        listeners.add(listener);
      })
    );
  try {
    await until((m) => m.ready);
    worker.postMessage({
      start: {
        files,
        argv: ['/usr/bin/node', file, ...(inline ? more.slice(1) : more)],
        env: p.env,
        cwd: p.cwd,
        pid: p.pid,
        host: p.host.name,
        cpus: p.host.vcpus
      }
    });
    if (!repl || !p.tty) {
      const done = until((m) => m.exit);
      worker.postMessage({ run: { code, file } });
      const status = await done;
      await Promise.all(saving);
      return status;
    }
    p.line(`Welcome to Node.js ${VERSION}.\nType ".help" for more information.`);
    const history: string[] = [];
    for (;;) {
      const line = await readline(p.tty, '> ', {
        history,
        complete: () => Promise.resolve(null),
        job: p.job
      });
      if (line === null) return 0;
      if (typeof line !== 'string') continue;
      if (line.trim() === '.exit') return 0;
      if (line.trim() === '.help') p.line('.exit    Exit the REPL\n.help    Print this help message');
      if (!line.trim() || line.trim().startsWith('.')) continue;
      history.push(line);
      const value = until((m) => m.value);
      worker.postMessage({ run: { code: line.replace(/^\s*(const|let)\s/, 'var '), file, print: true } });
      p.line(await value);
    }
  } finally {
    worker.terminate();
    URL.revokeObjectURL(url);
  }
}

async function answer(
  p: Proc,
  { kind, args }: Message
): Promise<{ value?: unknown; error?: string; code?: string }> {
  try {
    const path = args?.path ?? '';
    if (kind === 'write') await p.fs.write(path, args?.text ?? '');
    else if (kind === 'mkdir') await p.fs.mkdir(path, { parents: true });
    else if (kind === 'rm') await p.fs.rm(path);
    else if (kind === 'fetch') {
      const response = await request(p.host, {
        url: args?.url ?? '',
        method: args?.method ?? 'GET',
        headers: args?.headers ?? {},
        body: args?.body ?? null
      });
      let { body } = response;
      if (response.stream) for await (const part of response.stream) body += part;
      return { value: { status: response.status, headers: response.headers, body } };
    }
    return {};
  } catch (error) {
    return { error: kind === 'fetch' ? 'fetch failed' : reason(error), code: 'ERR' };
  }
}
