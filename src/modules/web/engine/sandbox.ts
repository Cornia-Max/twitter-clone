import { sandboxDate } from '@/kernel/sandbox-date';
import { clock } from '@/kernel/clock';
import type { SimRequest, SimResponse } from '@/contracts/web';

/**
 * Runs the player's serverless functions. A hidden frame with an opaque origin and no network access starts one worker
 * per function; the only way out of there is a message to this page, which goes through the simulated network. The code
 * can neither read the world's storage nor reach the real internet by itself.
 */

export interface Invocation {
  /** Same key, same warm instance: module state survives between calls, as on a real host. */
  instance: string;
  code: string;
  env: Record<string, string>;
  request: SimRequest;
  /** Values of [dynamic] route segments. */
  params: Record<string, string>;
  timeoutMs: number;
  /** What errors call the file. */
  file: string;
  onLog(level: 'info' | 'warning' | 'error', text: string): void;
  onFetch(request: Partial<SimRequest> & { url: string }): Promise<SimResponse>;
}

export type InvocationResult =
  | { kind: 'response'; response: SimResponse; cold: boolean }
  | { kind: 'timeout' }
  | { kind: 'crash'; message: string };

/** Runs inside the worker. Plain JavaScript on purpose: it is shipped as text. */
export const WORKER = String.raw`
const nativePost = self.postMessage.bind(self);
const MAX_LINES = 256;
let handler, loadError, fetches = 0, logged = 0;
const waiting = new Map();
const home = self.location?.href || 'none';
/** The lines of the player's own files only. Safari leaves out what went wrong. */
const trace = (error) => {
  const lines = String(error.stack || '').split('\n').filter((line) => line.trim() && !line.includes(home));
  return (lines.join('\n').includes(error.message) ? [] : [String(error)]).concat(lines).join('\n');
};
const show = (v) => { if (typeof v === 'string') return v; if (v instanceof Error) return trace(v); try { return typeof v === 'object' && v ? JSON.stringify(v, (k, x) => (typeof x === 'bigint' ? String(x) : x), 2) : String(v); } catch { return String(v); } };
for (const [name, level] of [['log', 'info'], ['info', 'info'], ['debug', 'info'], ['warn', 'warning'], ['error', 'error']])
  console[name] = (...args) => {
    if (logged > MAX_LINES) return;
    const text = logged++ < MAX_LINES ? args.map(show).join(' ').slice(0, 4000) : 'Log limit of ' + MAX_LINES + ' lines per request reached. The rest is not shown.';
    nativePost({ type: 'log', level, text });
  };
// Missing outside of secure addresses, there on every real host.
crypto.randomUUID ??= () => { const b = crypto.getRandomValues(new Uint8Array(16)); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128; return [...b].map((x) => x.toString(16).padStart(2, '0')).join('').replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-'); };
const b64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(s); };
const unb64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const isText = (type) => !type || /text|json|javascript|xml|urlencoded|event-stream|svg/.test(type);
const pack = (bytes, type) => (isText(type) ? { body: new TextDecoder().decode(bytes), encoding: 'utf8' } : { body: b64(bytes), encoding: 'base64' });
const open = (body, encoding) => (body == null ? null : encoding === 'base64' ? unb64(body) : new TextEncoder().encode(body));

// A browser strips cookies from requests and answers without a word. On a server both are there, and sessions live on it.
const onServer = (Native) => class extends Native {
  #all;
  constructor(input, init) {
    super(input, init);
    const all = new Headers(init?.headers ?? (Native === NativeRequest && input instanceof Native ? input.headers : undefined));
    super.headers.forEach((v, k) => { if (!all.has(k)) all.set(k, v); });
    this.#all = all;
  }
  get headers() { return this.#all ?? super.headers; }
  clone() { return Object.defineProperty(super.clone(), 'headers', { value: new Headers(this.headers) }); }
};
const NativeRequest = Request, NativeResponse = Response;
self.Request = onServer(NativeRequest);
self.Response = class Response extends onServer(NativeResponse) {
  static json(data, init = {}) { const headers = new Headers(init.headers); if (!headers.has('content-type')) headers.set('content-type', 'application/json'); return new this(JSON.stringify(data), { ...init, headers }); }
  static redirect(url, status = 302) { return new this(null, { status, headers: { location: String(url) } }); }
};

self.fetch = async (input, init) => {
  const request = new self.Request(input, init);
  const bytes = new Uint8Array(await request.arrayBuffer());
  const id = ++fetches;
  const answer = await new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    request.signal?.addEventListener('abort', () => reject(request.signal.reason));
    nativePost({ type: 'fetch', id, request: { url: request.url, method: request.method, headers: Object.fromEntries(request.headers), ...(bytes.length ? pack(bytes, request.headers.get('content-type')) : { body: null }) } });
  });
  const stream = answer.streaming ? new ReadableStream({ start(controller) { waiting.set(id, { controller }); } }) : open(answer.body, answer.encoding);
  const response = new Response([204, 205, 304].includes(answer.status) ? null : stream, { status: answer.status, headers: answer.headers });
  Object.defineProperty(response, 'url', { value: request.url });
  return response;
};
for (const name of ['XMLHttpRequest', 'WebSocket', 'EventSource', 'importScripts', 'indexedDB', 'caches', 'Worker', 'BroadcastChannel']) try { Object.defineProperty(self, name, { value: undefined }); } catch {}

function load(code, env) {
  const started = Date.now();
  self.process = { env: { ...env, NODE_ENV: 'production', VERCEL: '1', VERCEL_REGION: 'iad1', NOW_REGION: 'iad1' }, version: 'v22.18.0', versions: { node: '22.18.0' }, platform: 'linux', arch: 'x64', argv: [], pid: 4, browser: false, cwd: () => '/var/task', uptime: () => (Date.now() - started) / 1000, hrtime: Object.assign(() => [0, 0], { bigint: () => 0n }), memoryUsage: () => ({ rss: 9e7, heapUsed: 4e7, heapTotal: 6e7 }), nextTick: (f, ...a) => queueMicrotask(() => f(...a)), on() {}, once() {}, off() {}, emit() {}, exit(code) { throw new Error('Process exited with ' + code); }, stdout: { write: (t) => console.log(String(t).replace(/\n$/, '')) }, stderr: { write: (t) => console.error(String(t).replace(/\n$/, '')) } };
  self.global = self;
  self.setImmediate ??= (f, ...a) => setTimeout(f, 0, ...a);
  if (!self.Buffer) {
    class Buffer extends Uint8Array {
      static from(v, enc) { const raw = typeof v === 'string' ? (enc === 'base64' || enc === 'base64url' ? unb64(v.replace(/-/g, '+').replace(/_/g, '/')) : enc === 'hex' ? Uint8Array.from(v.match(/../g) ?? [], (h) => parseInt(h, 16)) : new TextEncoder().encode(v)) : new Uint8Array(v instanceof ArrayBuffer ? v : [...v]); const out = new Buffer(raw.length); out.set(raw); return out; }
      static alloc(n) { return new Buffer(n); }
      static isBuffer(v) { return v instanceof Buffer; }
      static byteLength(v) { return typeof v === 'string' ? new TextEncoder().encode(v).length : v.byteLength; }
      static concat(list) { const out = new Buffer(list.reduce((n, b) => n + b.length, 0)); let at = 0; for (const b of list) { out.set(b, at); at += b.length; } return out; }
      toString(enc) { return enc === 'base64' ? b64(this) : enc === 'base64url' ? b64(this).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : enc === 'hex' ? [...this].map((b) => b.toString(16).padStart(2, '0')).join('') : new TextDecoder().decode(this); }
      equals(o) { return this.length === o.length && this.every((b, i) => b === o[i]); }
    }
    self.Buffer = Buffer;
  }
  handler = import(URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))).catch((error) => { loadError = error; });
}

// Pieces written in quick succession travel together: a page cannot take a message per byte.
const streamTo = (send) => {
  let text = '', sentAt = 0, planned;
  const flush = () => { clearTimeout(planned); planned = undefined; sentAt = Date.now(); if (text) send({ type: 'chunk', text }); text = ''; };
  return { write(more) { text += more; if (Date.now() - sentAt > 20) flush(); else planned ??= setTimeout(flush, 20); }, end() { flush(); send({ type: 'end' }); } };
};
const cookiesOf = (header) => Object.fromEntries((header ?? '').split(/;\s*/).filter(Boolean).map((p) => { const i = p.indexOf('='); return [p.slice(0, i), decodeURIComponent(p.slice(i + 1))]; }));
function parseBody(text, type) {
  if (!text) return type?.includes('json') ? undefined : text ?? undefined;
  if (type?.includes('application/json')) { try { return JSON.parse(text); } catch { throw Object.assign(new Error('Invalid JSON'), { statusCode: 400 }); } }
  if (type?.includes('urlencoded')) return Object.fromEntries(new URLSearchParams(text));
  return text;
}

async function run(id, req, params) {
  const send = (message) => nativePost({ id, ...message });
  await handler;
  if (loadError) throw loadError;
  const url = new URL(req.url);
  const bytes = open(req.body, req.encoding);
  const query = {};
  for (const [k, v] of url.searchParams) query[k] = k in query ? [query[k], v].flat() : v;
  Object.assign(query, params);
  const m = handler ? await handler : {};
  const hasBody = !['GET', 'HEAD'].includes(req.method);
  const webRequest = () => { const r = new self.Request(req.url, { method: req.method, headers: req.headers, body: hasBody ? bytes : undefined }); const all = cookiesOf(req.headers.cookie); const jar = { get: (n) => (n in all ? { name: n, value: all[n] } : undefined), getAll: () => Object.entries(all).map(([name, value]) => ({ name, value })), has: (n) => n in all }; Object.defineProperties(r, { nextUrl: { configurable: true, get: () => new URL(r.url) }, cookies: { configurable: true, value: jar }, __mwSet: { value: set } }); self.__mwRequest = r; return r; };
  // What cookies().set() of next/headers left behind travels with whatever the function answers.
  const set = [];
  const context = { params: Object.defineProperties(Promise.resolve(params), Object.getOwnPropertyDescriptors(params)), waitUntil: (p) => void Promise.resolve(p).catch(console.error) };
  const respond = async (response) => {
    const headers = {};
    response.headers.forEach((v, k) => { headers[k] = k === 'set-cookie' && headers[k] ? headers[k] + '\n' + v : v; });
    if (set.length) headers['set-cookie'] = [headers['set-cookie'], ...set].filter(Boolean).join('\n');
    const type = response.headers.get('content-type') ?? '';
    if (response.body && /event-stream|x-ndjson/.test(type)) {
      send({ type: 'head', status: response.status, headers });
      const reader = response.body.getReader(); const decoder = new TextDecoder(); const out = streamTo(send);
      for (;;) { const { done, value } = await reader.read(); if (done) break; out.write(decoder.decode(value, { stream: true })); }
      return out.end();
    }
    send({ type: 'done', response: { status: response.status, headers, ...pack(new Uint8Array(await response.arrayBuffer()), type) } });
  };

  const main = m.default?.default ?? m.default;
  const verb = m[req.method] ?? (req.method === 'HEAD' ? m.GET : undefined);
  if (verb) {
    let answer;
    try { answer = await verb(webRequest(), context); }
    catch (error) {
      // redirect() and notFound() of next/navigation are thrown, not returned.
      const digest = String(error?.digest ?? '');
      if (digest.startsWith('NEXT_REDIRECT;')) answer = new Response(null, { status: 307, headers: { location: digest.slice(14) } });
      else if (digest === 'NEXT_NOT_FOUND') answer = new Response('', { status: 404 });
      else throw error;
    }
    return respond(answer);
  }
  if (typeof main?.fetch === 'function') return respond(await main.fetch(webRequest(), context));
  if (typeof main !== 'function') {
    if (['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].some((v) => m[v])) return send({ type: 'done', response: { status: 405, headers: {}, body: '' } });
    throw new Error('No exports found in module. Did you forget to export a function or a server?');
  }
  if (m.config?.runtime === 'edge' || m.runtime === 'edge') return respond(await main(webRequest(), context));

  const type = req.headers['content-type'];
  const listeners = {};
  let body, bodyRead = false;
  const nodeRequest = {
    method: req.method, url: url.pathname + url.search, headers: req.headers, httpVersion: '1.1', query, cookies: cookiesOf(req.headers.cookie), socket: { remoteAddress: req.headers['x-forwarded-for'] },
    get body() { if (!bodyRead) { bodyRead = true; body = parseBody(bytes && isText(type) ? new TextDecoder().decode(bytes) : bytes, type); } return body; },
    set body(v) { bodyRead = true; body = v; },
    on(event, f) { (listeners[event] ??= []).push(f); if (event === 'end') queueMicrotask(() => { if (bytes?.length) for (const d of listeners.data ?? []) d(self.Buffer.from(bytes)); for (const e of listeners.end) e(); }); return this; },
    once(event, f) { return this.on(event, f); }, off() { return this; }, setEncoding() {}, resume() { return this; },
    async *[Symbol.asyncIterator]() { if (bytes?.length) yield self.Buffer.from(bytes); }
  };
  if (main.length < 2) { const web = webRequest(); for (const key of ['query', 'cookies']) try { Object.defineProperty(web, key, { value: nodeRequest[key] }); } catch {} const out = await main(web, context); if (out instanceof Response) return respond(out); if (out === undefined) throw new Error('The function returned nothing. Return a Response, or use the (req, res) signature and end the response.'); return respond(Response.json(out)); }

  await new Promise((resolve, reject) => {
    let status = 200, streaming, ended = false;
    const headers = {}, parts = [];
    const toBytes = (d) => (d == null ? new Uint8Array() : typeof d === 'string' ? new TextEncoder().encode(d) : d instanceof Uint8Array ? d : new TextEncoder().encode(String(d)));
    const finish = (d) => {
      if (ended) { console.error('Error [ERR_HTTP_HEADERS_SENT]: Cannot set headers after they are sent to the client'); return res; }
      if (d != null) res.write(d);
      ended = res.writableEnded = res.headersSent = true;
      if (streaming) streaming.end();
      else { const all = self.Buffer.concat(parts); send({ type: 'done', response: { status, headers, ...pack(all, headers['content-type'] ?? 'text/plain') } }); }
      resolve(); return res;
    };
    const res = {
      headersSent: false, writableEnded: false, finished: false,
      get statusCode() { return status; }, set statusCode(v) { status = v; },
      status(v) { status = v; return res; },
      setHeader(k, v) { headers[k.toLowerCase()] = Array.isArray(v) ? v.join('\n') : String(v); return res; }, getHeader: (k) => headers[k.toLowerCase()], removeHeader(k) { delete headers[k.toLowerCase()]; }, getHeaders: () => headers, hasHeader: (k) => k.toLowerCase() in headers, appendHeader(k, v) { const n = k.toLowerCase(); headers[n] = headers[n] ? headers[n] + '\n' + v : v; return res; },
      set(k, v) { if (typeof k === 'object') for (const [a, b] of Object.entries(k)) res.setHeader(a, b); else res.setHeader(k, v); return res; },
      writeHead(v, a, b) { status = v; for (const [k, x] of Object.entries((typeof a === 'object' ? a : b) ?? {})) res.setHeader(k, x); return res; },
      flushHeaders() {}, flush() {}, on() { return res; }, once() { return res; }, emit() {},
      write(d) { const bytes = toBytes(d); if (/event-stream|x-ndjson/.test(headers['content-type'] ?? '')) { if (!streaming) { streaming = streamTo(send); res.headersSent = true; send({ type: 'head', status, headers }); } streaming.write(new TextDecoder().decode(bytes)); } else parts.push(bytes); return true; },
      end: finish,
      json(v) { headers['content-type'] ??= 'application/json; charset=utf-8'; return finish(JSON.stringify(v)); },
      send(v) { if (v == null) return finish(); if (typeof v === 'object' && !(v instanceof Uint8Array)) return res.json(v); headers['content-type'] ??= typeof v === 'string' ? 'text/html; charset=utf-8' : 'application/octet-stream'; return finish(typeof v === 'number' ? String(v) : v); },
      redirect(a, b) { status = b ? a : 307; headers.location = b ?? a; return finish(); }
    };
    Promise.resolve().then(() => main(nodeRequest, res)).then((out) => { if (out instanceof Response && !ended) respond(out).then(resolve, reject); }, reject);
  });
}

self.onmessage = async ({ data }) => {
  if (data.type === 'load') return load(data.code, data.env);
  if (data.type === 'ping') return nativePost({ type: 'pong', id: data.id });
  if (data.type === 'invoke') {
    logged = 0;
    try { await run(data.id, data.request, data.params); }
    catch (error) { if (error?.statusCode === 400) nativePost({ id: data.id, type: 'done', response: { status: 400, headers: { 'content-type': 'text/plain' }, body: error.message } }); else nativePost({ id: data.id, type: 'crash', message: error instanceof Error ? trace(error) : String(error) }); }
    return;
  }
  const call = waiting.get(data.id);
  if (data.type === 'fetched') { waiting.delete(data.id); call?.resolve(data.response); }
  else if (data.type === 'fetchFailed') { waiting.delete(data.id); call?.reject(Object.assign(new TypeError('fetch failed'), { cause: { code: data.code, message: data.message } })); }
  else if (data.type === 'fetchChunk') call?.controller?.enqueue(new TextEncoder().encode(data.text));
  else if (data.type === 'fetchEnd') { waiting.delete(data.id); call?.controller?.close(); }
};
self.addEventListener('unhandledrejection', (event) => { console.error('Unhandled Rejection:', event.reason); event.preventDefault(); });
`;

const FRAME = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:">
<script>
const workers = new Map();
const source = URL.createObjectURL(new Blob([${JSON.stringify(WORKER).replace(/</g, '\\u003c')}], { type: 'text/javascript' }));
addEventListener('message', ({ data }) => {
  if (data.kill) { workers.get(data.key)?.terminate(); workers.delete(data.key); return; }
  let worker = workers.get(data.key);
  if (!worker) {
    worker = new Worker(source);
    worker.onmessage = (event) => parent.postMessage({ key: data.key, message: event.data }, '*');
    workers.set(data.key, worker);
  }
  worker.postMessage(data.message);
});
parent.postMessage({ ready: true }, '*');
</script>`;

type Message = Record<string, unknown> & { type: string; id?: number };

interface Instance {
  key: string;
  usedAt: number;
  calls: Map<number, (message: Message) => void>;
  busy: Invocation;
}

const instances = new Map<string, Instance>();
const WARM_MS = 5 * 60_000;
/** A function that gives no sign for so long hangs in a loop: it would burn the player's battery until its limit. */
const SIGN_MS = 20_000;
let host: Promise<Window> | undefined;
let nextCall = 1;

/** The frame every function runs in, created on first use. */
function frame(): Promise<Window> {
  host ??= new Promise((resolve) => {
    const element = document.createElement('iframe');
    element.setAttribute('sandbox', 'allow-scripts');
    element.setAttribute('aria-hidden', 'true');
    element.title = 'functions';
    element.style.display = 'none';
    window.addEventListener(
      'message',
      (event: MessageEvent<{ ready?: boolean; key?: string; message?: Message }>) => {
        if (event.source !== element.contentWindow) return;
        if (event.data.ready) return resolve(element.contentWindow!);
        const { key, message } = event.data;
        if (key && message) receive(key, message);
      }
    );
    element.srcdoc = FRAME;
    document.body.append(element);
  });
  return host;
}

const post = async (key: string, message: unknown): Promise<void> =>
  (await frame()).postMessage({ key, message }, '*');

export async function stopInstance(key: string): Promise<void> {
  if (!instances.delete(key)) return;
  (await frame()).postMessage({ key, kill: true }, '*');
}

function receive(key: string, message: Message): void {
  const instance = instances.get(key);
  if (!instance) return;
  if (message.type === 'log')
    instance.busy.onLog(
      message.level as 'info' | 'warning' | 'error',
      named(String(message.text), instance.busy.file)
    );
  else if (message.type === 'fetch') void relayFetch(instance, message.id!, message.request as SimRequest);
  else instance.calls.get(message.id!)?.(message);
}

async function relayFetch(instance: Instance, id: number, request: SimRequest): Promise<void> {
  try {
    const { stream, ...response } = await instance.busy.onFetch({ ...request, origin: 'function' });
    await post(instance.key, { type: 'fetched', id, response: { ...response, streaming: !!stream } });
    if (stream) {
      for await (const text of stream) await post(instance.key, { type: 'fetchChunk', id, text });
      await post(instance.key, { type: 'fetchEnd', id });
    }
  } catch (error) {
    const { code, message } = error as { code?: string; message?: string };
    await post(instance.key, { type: 'fetchFailed', id, code: code ?? 'ECONNRESET', message });
  }
}

/** Errors name the file the way the host does, not the place this machine keeps the code in. */
const named = (text: string, file: string): string => text.replace(/blob:[\w:/.-]*?[\da-f-]{36}/g, file);

export async function invoke(call: Invocation): Promise<InvocationResult> {
  const now = clock.now();
  for (const [key, { usedAt, calls }] of instances)
    if (now - usedAt > WARM_MS && !calls.size) void stopInstance(key);
  let instance = instances.get(call.instance);
  const cold = !instance;
  if (!instance) {
    instance = { key: call.instance, usedAt: now, calls: new Map(), busy: call };
    instances.set(call.instance, instance);
    await post(call.instance, { type: 'load', code: sandboxDate() + call.code, env: call.env });
  }
  instance.usedAt = now;
  instance.busy = call;
  const id = nextCall++;
  const { calls } = instance;

  return new Promise((resolve) => {
    const chunks: string[] = [];
    let wake: (() => void) | undefined;
    let ended = false;
    let streaming: SimResponse | undefined;
    const finish = (result: InvocationResult): void => {
      stop();
      calls.delete(id);
      resolve(result);
    };
    const giveUp = (): void => {
      void stopInstance(call.instance);
      ended = true;
      wake?.();
      finish({ kind: 'timeout' });
    };
    let missed = 0;
    const timer = setTimeout(giveUp, call.timeoutMs);
    const pulse = setInterval(() => {
      if (missed++ > 2) return giveUp();
      void post(call.instance, { type: 'ping', id });
    }, SIGN_MS);
    const stop = (): void => {
      clearTimeout(timer);
      clearInterval(pulse);
    };
    calls.set(id, (message) => {
      if (message.type === 'pong') missed = 0;
      else if (message.type === 'done')
        finish({ kind: 'response', response: message.response as SimResponse, cold });
      else if (message.type === 'crash') {
        ended = true;
        wake?.();
        finish({ kind: 'crash', message: named(String(message.message), call.file) });
      } else if (message.type === 'head') {
        const all: string[] = [];
        streaming = {
          status: message.status as number,
          headers: message.headers as Record<string, string>,
          body: '',
          stream: (async function* () {
            for (;;) {
              while (chunks.length) {
                const text = chunks.shift()!;
                all.push(text);
                yield text;
              }
              if (ended) break;
              await new Promise<void>((next) => (wake = next));
            }
            if (streaming) streaming.body = all.join('');
          })()
        };
        resolve({ kind: 'response', response: streaming, cold });
      } else if (message.type === 'chunk') {
        chunks.push(String(message.text));
        wake?.();
      } else if (message.type === 'end') {
        ended = true;
        stop();
        calls.delete(id);
        wake?.();
      }
    });
    void post(call.instance, { type: 'invoke', id, request: call.request, params: call.params });
  });
}
