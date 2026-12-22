/**
 * Runs first inside every page of the player's sites. The page lives in a frame with an opaque origin, so everything a
 * site expects from its own origin is provided here: its address, history, storage, cookies, requests, and files. The
 * only channel out is postMessage to the page view. Plain JavaScript on purpose: it is shipped as text.
 */
export interface ShimConfig {
  url: string;
  referrer: string;
  storage: Record<string, string>;
  session: Record<string, string>;
  cookies: string;
  /** Site path to data URL, for images and fonts that scripts refer to. */
  assets: Record<string, string>;
  /** Hosts (besides the site's own) answered inside the world; scripts from them go through the bridge. */
  hosts: string[];
  /** History state of this entry when it is reached with Back. */
  state: unknown;
  refresh?: { after: number; url: string };
  /** Only measure the page: no visitor is looking. */
  probe?: boolean;
  /** With `probe`: fill in the first form that asks for an email address, and submit it. */
  form?: VisitorForm;
  /** With `probe`: type this into the thing the page is for, and press its button. */
  trial?: string;
  /** With `probe`: somebody who came to buy presses the button for it. */
  shopper?: Shopper;
}

export interface VisitorForm {
  name: string;
  email: string;
  message: string;
  /** Writes into the form with room for words, whether or not it asks for an address. */
  comment?: boolean;
}

export interface Shopper extends VisitorForm {
  /** Which of the page's offers, from the top. */
  nth: number;
  /** A card for a form on the page itself, as Stripe's own field would hand it over. */
  card?: string;
}

const SHIM = String.raw`(() => {
const cfg = __CONFIG__;
const host = window.parent;
const post = (type, data) => host.postMessage({ mw: 1, type, ...data }, '*');
const define = (o, k, d) => { try { Object.defineProperty(o, k, { configurable: true, ...d }); } catch {} };
try { define(window, 'parent', { get: () => window }); } catch {}
const show = (v) => { if (typeof v === 'string') return v; if (v instanceof Error) return v.stack && v.stack.includes(v.message) ? v.stack : String(v); if (v instanceof Element) return '<' + v.tagName.toLowerCase() + '>'; try { return typeof v === 'object' && v ? JSON.stringify(v) : String(v); } catch { return String(v); } };
const fmt = (args) => { args = [...args]; if (typeof args[0] === 'string' && /%[sdifoOc]/.test(args[0])) { let t = args.shift(); t = t.replace(/%[sdifoOc]/g, (m) => (m === '%c' ? (args.shift(), '') : args.length ? show(args.shift()) : m)); args.unshift(t); } return args.map(show).join(' ').slice(0, 3000); };
/* A script that logs in a loop must not drown whoever listens. */
const second = { at: 0, lines: 0 };
const line = (level, text) => { const at = performance.now(); if (at - second.at > 1000) { second.at = at; second.lines = 0; } if (++second.lines <= 200) post('log', { level, text: text() }); };
for (const [name, level] of [['log', 'info'], ['info', 'info'], ['debug', 'info'], ['warn', 'warning'], ['error', 'error']]) { const own = console[name].bind(console); console[name] = (...a) => { line(level, () => fmt(a)); if (name !== 'error' && name !== 'warn') own(...a); }; }
// Lines of this script, and of one before it, in front of the page's own.
const extra = [...document.scripts].reduce((n, s) => n + s.textContent.split('\n').length - 1, 0);
// Missing outside of secure addresses, there on every real site.
crypto.randomUUID ??= () => { const b = crypto.getRandomValues(new Uint8Array(16)); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128; return [...b].map((x) => x.toString(16).padStart(2, '0')).join('').replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-'); };
const clean = (s) => String(s).replace(/data:text\/javascript[^\s):]*/g, 'module').replace(/about:srcdoc:(\d+)/g, (m, line) => cfg.url + ':' + Math.max(1, line - extra)).replace(/about:srcdoc/g, cfg.url).slice(0, 2000);
addEventListener('error', (e) => { if (e.message) { line('error', () => clean('Uncaught ' + (e.error?.stack ?? e.message))); e.preventDefault(); } });
addEventListener('unhandledrejection', (e) => { line('error', () => clean('Uncaught (in promise) ' + show(e.reason))); e.preventDefault(); });

/* Every round of every loop comes by here (see adaptScript). 'since' is when the running task was first seen; the message arrives once it is over. */
let rounds = 0, since = 0, patience = cfg.probe ? 2000 : 10000;
const now = performance.now.bind(performance); const turn = new MessageChannel(); turn.port1.onmessage = () => { since = 0; };
define(window, '__mwLoop', { value: () => {
  if (++rounds & 63) return;
  if (!since) { since = now(); turn.port2.postMessage(0); return; }
  if (now() - since < patience) return;
  patience = 1000; throw new Error('Script stopped: a loop kept the page from responding');
} });

/* address and history */
let here = new URL(cfg.url);
const abs = (u) => new URL(String(u), document.baseURI && document.baseURI !== 'about:srcdoc' ? document.baseURI : here.href);
const setHere = (u) => { here = u; const base = document.querySelector('base[data-mw]'); if (base) base.href = u.href; };
const go = (to, replace) => { const u = abs(to); if (u.protocol === 'javascript:') return void (0, eval)(decodeURIComponent(u.href.slice(11))); if (u.href.split('#')[0] === here.href.split('#')[0] && u.hash) return toHash(u, replace); post('navigate', { url: u.href, replace: !!replace }); };
const scrollToHash = () => { const id = decodeURIComponent(here.hash.slice(1)); if (!id) return; (document.getElementById(id) ?? document.getElementsByName(id)[0])?.scrollIntoView(); };
const toHash = (u, replace) => { const old = here.href; if (u.href === old) return scrollToHash(); setHere(u); hist.state = null; post('history', { url: u.href, replace: !!replace, state: null }); scrollToHash(); dispatchEvent(new PopStateEvent('popstate', { state: null })); const e = new HashChangeEvent('hashchange', { oldURL: old, newURL: u.href }); dispatchEvent(e); };
const loc = { assign: (u) => go(u), replace: (u) => go(u, true), reload: () => post('reload', {}), toString: () => here.href, valueOf() { return this; }, ancestorOrigins: { length: 0 } };
for (const key of ['href', 'protocol', 'host', 'hostname', 'port', 'pathname', 'search', 'hash']) Object.defineProperty(loc, key, { enumerable: true, get: () => here[key], set: (v) => { if (key === 'href') return go(v); const u = new URL(here); u[key] = v; go(u.href); } });
Object.defineProperty(loc, 'origin', { enumerable: true, get: () => here.origin });
/* In an onclick attribute names are looked up on the element first, so elements answer for the page as well. */
const ownsPage = (x) => x === window || x === document || x === undefined || (x instanceof Node && !('location' in x));
Object.defineProperty(Object.prototype, '__mwLocation', { configurable: true, enumerable: false, get() { return ownsPage(this) ? loc : this.location; }, set(v) { if (ownsPage(this)) go(v); else this.location = v; } });
define(window, '__mwLocation', { get: () => loc, set: (v) => go(v) });
define(document, 'URL', { get: () => here.href }); define(document, 'documentURI', { get: () => here.href }); define(document, 'domain', { get: () => here.hostname, set() {} }); define(document, 'referrer', { get: () => cfg.referrer }); define(window, 'origin', { get: () => here.origin });
const hist = { state: cfg.state ?? null };
const move = (replace) => (state, _, url) => { const u = url == null ? here : abs(url); if (u.origin !== here.origin) throw new DOMException("Failed to execute '" + (replace ? 'replaceState' : 'pushState') + "' on 'History': A history state object with URL '" + u.href + "' cannot be created in a document with origin '" + here.origin + "'.", 'SecurityError'); setHere(new URL(u)); hist.state = state === undefined ? null : structuredClone(state); post('history', { url: u.href, replace, state: hist.state }); };
history.pushState = move(false); history.replaceState = move(true);
history.back = () => post('go', { delta: -1 }); history.forward = () => post('go', { delta: 1 }); history.go = (n) => (n ? post('go', { delta: n }) : loc.reload());
define(history, 'state', { get: () => hist.state });
if (window.navigation) define(window, 'navigation', { value: undefined });

/* storage */
const makeStorage = (kind, initial) => { const data = new Map(Object.entries(initial)); const save = (key, value) => post('storage', { kind, key, value }); const api = { getItem: (k) => data.get(String(k)) ?? null, setItem: (k, v) => { data.set(String(k), String(v)); save(String(k), String(v)); }, removeItem: (k) => { if (data.delete(String(k))) save(String(k), null); }, clear: () => { data.clear(); save(null, null); }, key: (i) => [...data.keys()][i] ?? null };
  return new Proxy(api, { get: (t, k) => (k === 'length' ? data.size : k in t ? t[k] : typeof k === 'string' ? data.get(k) : undefined), set: (t, k, v) => (api.setItem(k, v), true), deleteProperty: (t, k) => (api.removeItem(k), true), has: (t, k) => k in t || data.has(k), ownKeys: () => [...data.keys()], getOwnPropertyDescriptor: (t, k) => (data.has(k) ? { value: data.get(k), enumerable: true, configurable: true, writable: true } : undefined) }); };
define(window, 'localStorage', { value: makeStorage('local', cfg.storage) }); define(window, 'sessionStorage', { value: makeStorage('session', cfg.session) });
let cookies = new Map(cfg.cookies.split('; ').filter(Boolean).map((p) => { const i = p.indexOf('='); return [p.slice(0, i), p.slice(i + 1)]; }));
define(document, 'cookie', { get: () => [...cookies].map(([k, v]) => k + '=' + v).join('; '), set: (line) => { const [pair, ...attrs] = String(line).split(';'); const i = pair.indexOf('='); const name = pair.slice(0, i).trim(); const age = attrs.map((a) => /^\s*max-age=(-?\d+)/i.exec(a)?.[1]).find(Boolean); const exp = attrs.map((a) => /^\s*expires=(.+)/i.exec(a)?.[1]).find(Boolean); if ((age && +age <= 0) || (exp && Date.parse(exp) < Date.now())) cookies.delete(name); else cookies.set(name, pair.slice(i + 1).trim()); post('cookie', { line: String(line) }); } });

/* requests */
const b64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(s); };
const unb64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
let calls = 0; const pending = new Map();
const nativeFetch = window.fetch.bind(window);
const bridge = (request, signal, handlers) => { const id = ++calls; pending.set(id, handlers); signal?.addEventListener('abort', () => { if (pending.delete(id)) { post('abort', { id }); handlers.fail(signal.reason ?? new DOMException('The user aborted a request.', 'AbortError')); } }); post('fetch', { id, request }); return id; };
const encode = async (request) => { const bytes = new Uint8Array(await request.arrayBuffer()); const type = request.headers.get('content-type') ?? ''; const text = !bytes.length || /text|json|urlencoded|xml|javascript/.test(type) || !type; return { url: request.url, method: request.method, headers: Object.fromEntries(request.headers), body: bytes.length ? (text ? new TextDecoder().decode(bytes) : b64(bytes)) : null, encoding: text ? 'utf8' : 'base64' }; };
window.fetch = async (input, init) => {
  const target = input instanceof Request ? input.url : abs(input).href;
  if (/^(data|blob):/.test(target)) return nativeFetch(input, init);
  const local = asset(target); if (local && (!init?.method || init.method === 'GET')) return nativeFetch(local);
  const request = input instanceof Request ? new Request(input, init) : new Request(target, init);
  if (init?.signal?.aborted) throw init.signal.reason;
  const packed = await encode(request);
  return new Promise((resolve, reject) => {
    let controller;
    bridge(packed, init?.signal ?? request.signal, {
      fail: (error) => { controller ? controller.error(error) : reject(error); },
      head: (r) => { const body = r.streaming ? new ReadableStream({ start: (c) => { controller = c; } }) : r.encoding === 'base64' ? unb64(r.body) : r.body; const response = new Response([204, 205, 304].includes(r.status) ? null : body, { status: r.status, statusText: r.statusText, headers: r.headers }); define(response, 'url', { value: r.url }); define(response, 'redirected', { value: r.url !== packed.url }); resolve(response); },
      chunk: (text) => controller?.enqueue(new TextEncoder().encode(text)), end: () => controller?.close()
    });
  });
};
class XHR extends EventTarget {
  readyState = 0; status = 0; statusText = ''; responseText = ''; response = null; responseType = ''; responseURL = ''; timeout = 0; withCredentials = false; upload = new EventTarget(); #headers = {}; #answer = {}; #abort = new AbortController();
  open(method, url) { this.method = method; this.url = abs(url).href; this.#state(1); }
  setRequestHeader(k, v) { this.#headers[k] = v; }
  overrideMimeType() {}
  getResponseHeader(k) { return this.#answer[k.toLowerCase()] ?? null; }
  getAllResponseHeaders() { return Object.entries(this.#answer).map(([k, v]) => k + ': ' + v).join('\r\n'); }
  abort() { this.#abort.abort(); }
  #state(n) { this.readyState = n; this.#emit('readystatechange'); }
  #emit(name) { const e = new ProgressEvent(name, { loaded: this.responseText.length }); this['on' + name]?.(e); this.dispatchEvent(e); }
  send(body) {
    const timer = this.timeout ? setTimeout(() => { this.#abort.abort(); this.#emit('timeout'); }, this.timeout) : 0;
    fetch(this.url, { method: this.method, headers: this.#headers, body: /GET|HEAD/i.test(this.method) ? undefined : body, signal: this.#abort.signal }).then(async (r) => {
      this.status = r.status; this.statusText = r.statusText; this.responseURL = r.url; r.headers.forEach((v, k) => { this.#answer[k] = v; }); this.#state(2);
      if (this.responseType === 'arraybuffer') this.response = await r.arrayBuffer(); else if (this.responseType === 'blob') this.response = await r.blob(); else { this.responseText = await r.text(); this.response = this.responseType === 'json' ? JSON.parse(this.responseText || 'null') : this.responseText; }
      this.#state(4); this.#emit('load');
    }).catch(() => { this.status = 0; this.#state(4); this.#emit(this.#abort.signal.aborted ? 'abort' : 'error'); }).finally(() => { clearTimeout(timer); this.#emit('loadend'); });
  }
}
for (const [i, n] of ['UNSENT', 'OPENED', 'HEADERS_RECEIVED', 'LOADING', 'DONE'].entries()) { XHR[n] = i; XHR.prototype[n] = i; }
window.XMLHttpRequest = XHR;
window.EventSource = class EventSource extends EventTarget {
  constructor(url) { super(); this.url = abs(url).href; this.readyState = 0; this.stop = new AbortController(); this.run(); }
  fire(name, e) { this['on' + name]?.(e); this.dispatchEvent(e); }
  async run() {
    try {
      const r = await fetch(this.url, { headers: { accept: 'text/event-stream' }, signal: this.stop.signal });
      if (!r.ok || !/event-stream/.test(r.headers.get('content-type') ?? '')) { this.readyState = 2; return this.fire('error', new Event('error')); }
      this.readyState = 1; this.fire('open', new Event('open'));
      const reader = r.body.pipeThrough(new TextDecoderStream()).getReader(); let buffer = '';
      for (;;) { const { done, value } = await reader.read(); if (done) break; buffer += value.replace(/\r/g, ''); let i; while ((i = buffer.indexOf('\n\n')) >= 0) { const block = buffer.slice(0, i); buffer = buffer.slice(i + 2); let name = 'message', id = ''; const data = []; for (const l of block.split('\n')) { const [, k, v] = /^(\w+): ?(.*)$/.exec(l) ?? []; if (k === 'data') data.push(v); if (k === 'event') name = v; if (k === 'id') id = v; } if (data.length) this.fire(name, new MessageEvent(name, { data: data.join('\n'), lastEventId: id, origin: here.origin })); } }
      if (this.readyState !== 2) { this.readyState = 0; this.fire('error', new Event('error')); setTimeout(() => this.readyState !== 2 && this.run(), 3000); }
    } catch { if (this.readyState !== 2) { this.readyState = 2; this.fire('error', new Event('error')); } }
  }
  close() { this.readyState = 2; this.stop.abort(); }
};
Object.assign(window.EventSource, { CONNECTING: 0, OPEN: 1, CLOSED: 2 });
window.WebSocket = class WebSocket extends EventTarget { constructor(url) { super(); this.url = String(url); this.readyState = 0; setTimeout(() => { this.readyState = 3; console.error("WebSocket connection to '" + url + "' failed: "); const e = new Event('error'), c = new CloseEvent('close', { code: 1006 }); this.onerror?.(e); this.dispatchEvent(e); this.onclose?.(c); this.dispatchEvent(c); }, 300); } send() { throw new DOMException('Still in CONNECTING state.', 'InvalidStateError'); } close() { this.readyState = 3; } };
Object.assign(window.WebSocket, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 });
navigator.sendBeacon = (url, data) => { void fetch(url, { method: 'POST', body: data }).catch(() => {}); return true; };
if (!cfg.probe) define(navigator, 'share', { value: undefined });

/* files of the site */
const inWorld = (u) => u.host === here.host || cfg.hosts.includes(u.host);
function asset(value) { try { const u = abs(value); return u.host === here.host ? (cfg.assets[decodeURIComponent(u.pathname)] ?? null) : null; } catch { return null; } }
/* Files that did not travel along are asked for through the world when the placeholder fails to load: the frame itself must never contact a host that only exists here. */
function lookup(value) { if (!value || /^(data|blob|about|#)/.test(value)) return null; const found = asset(value); if (found) return found; try { const u = abs(value); return /^https?:/.test(u.protocol) && inWorld(u) ? 'data:,#' + u.href : null; } catch { return null; } }
const swapSrcset = (v) => String(v).split(',').map((p) => { const [u, d] = p.trim().split(/\s+/); return (lookup(u) ?? u) + (d ? ' ' + d : ''); }).join(', ');
for (const [proto, props] of [[HTMLImageElement, ['src', 'srcset']], [HTMLSourceElement, ['src', 'srcset']], [HTMLMediaElement, ['src']], [HTMLVideoElement, ['poster']]]) for (const prop of props) { const d = Object.getOwnPropertyDescriptor(proto.prototype, prop); if (d?.set) Object.defineProperty(proto.prototype, prop, { ...d, set(v) { d.set.call(this, prop === 'srcset' ? swapSrcset(v) : (lookup(v) ?? v)); } }); }
const setAttribute = Element.prototype.setAttribute;
Element.prototype.setAttribute = function (name, value) { const n = String(name).toLowerCase(); if (/^(IMG|SOURCE|VIDEO|AUDIO|image)$/.test(this.tagName) && /^(src|poster|href|xlink:href)$/.test(n)) value = lookup(value) ?? value; else if (n === 'srcset') value = swapSrcset(value); else if (n === 'src' && this.tagName === 'SCRIPT') { this.src = value; return; } return setAttribute.call(this, name, value); };
for (const prop of ['innerHTML', 'outerHTML']) { const d = Object.getOwnPropertyDescriptor(Element.prototype, prop); Object.defineProperty(Element.prototype, prop, { ...d, set(v) { d.set.call(this, typeof v === 'string' && /\b(src|poster)=/.test(v) ? v.replace(/\b(src|poster)=(["'])([^"']+)\2/g, (m, a, q, u) => { const f = lookup(u); return f ? a + '=' + q + f + q : m; }) : v); } }); }
const bg = CSSStyleDeclaration.prototype.setProperty; const swapUrls = (v) => (typeof v === 'string' && v.includes('url(') ? v.replace(/url\((["']?)([^"')]+)\1\)/g, (m, q, u) => { const f = lookup(u); return f ? 'url("' + f + '")' : m; }) : v);
CSSStyleDeclaration.prototype.setProperty = function (k, v, p) { return bg.call(this, k, swapUrls(v), p); };
for (const k of ['background', 'backgroundImage']) { const css = k === 'background' ? 'background' : 'background-image'; Object.defineProperty(CSSStyleDeclaration.prototype, k, { configurable: true, get() { return this.getPropertyValue(css); }, set(v) { bg.call(this, css, swapUrls(v)); } }); }
/* scripts added while the page runs */
const src = Object.getOwnPropertyDescriptor(HTMLScriptElement.prototype, 'src');
const held = new WeakMap();
Object.defineProperty(HTMLScriptElement.prototype, 'src', { ...src, get() { return held.get(this) ?? src.get.call(this); }, set(v) { const u = abs(v); if (!inWorld(u)) return src.set.call(this, v); held.set(this, u.href); this.dataset.mwSrc = u.href; } });
const runScript = async (el) => { const url = held.get(el); if (!url || el.dataset.mwDone) return; el.dataset.mwDone = '1'; try { const r = await fetch(url, { headers: { 'x-mw-dest': 'script' } }); if (!r.ok) throw new Error(url + ' ' + r.status); const text = await r.text(); const run = document.createElement('script'); run.text = text; if (el.type) run.type = el.type; el.after(run); run.remove(); el.dispatchEvent(new Event('load')); } catch (error) { console.error('GET ' + url + ' net::ERR_ABORTED'); el.dispatchEvent(new Event('error')); } };

/* links, forms, windows */
const stop = Event.prototype.stopPropagation;
Event.prototype.stopPropagation = function () { stop.call(this); if (this.isTrusted && (this.type === 'click' || this.type === 'submit')) queueMicrotask(() => (this.type === 'click' ? onClick : onSubmit)(this)); };
const onClick = (event) => {
  if (event.defaultPrevented || event.button) return;
  const a = event.composedPath().find((n) => n instanceof Element && n.matches?.('a[href], area[href]')); if (!a) return;
  const raw = a.getAttribute('href') ?? a.getAttribute('xlink:href'); event.preventDefault();
  if (/^\s*javascript:/i.test(raw)) return void (0, eval)(decodeURIComponent(raw.trim().slice(11)));
  const url = abs(raw).href;
  if (a.hasAttribute('download')) {
    const name = a.getAttribute('download') || url.split('/').pop();
    if (!url.startsWith('blob:')) return post('download', { url: asset(url) ?? url, name });
    // Only this document can read its blobs, and often revokes them right away.
    return void nativeFetch(url).then((r) => r.blob()).then((blob) => { const reader = new FileReader(); reader.onload = () => post('download', { url: reader.result, name }); reader.readAsDataURL(blob); });
  }
  if ((a.target && a.target !== '_self' && a.target !== '_top' && a.target !== '_parent') || event.ctrlKey || event.metaKey) return post('open', { url });
  go(url);
};
addEventListener('click', onClick);
/* a.click() on a link that was never put on the page: nothing above it hears the event */
const nativeClick = HTMLElement.prototype.click;
HTMLAnchorElement.prototype.click = function () { if (!this.isConnected) this.addEventListener('click', onClick, { once: true }); nativeClick.call(this); };
const submit = (form, submitter) => {
  const attr = (n) => submitter?.getAttribute('form' + n) ?? form.getAttribute(n);
  const method = (attr('method') ?? 'get').toUpperCase(); if (method === 'DIALOG') return form.closest('dialog')?.close();
  const url = abs(attr('action') || here.href); const data = new FormData(form); if (submitter?.name) data.append(submitter.name, submitter.value);
  const pairs = [...data].map(([k, v]) => [k, typeof v === 'string' ? v : v.name]);
  if (url.protocol === 'mailto:') return post('navigate', { url: url.href });
  if (method === 'GET') { url.search = new URLSearchParams(pairs).toString(); return post('navigate', { url: url.href }); }
  if (attr('enctype') === 'multipart/form-data') { void encode(new Request(url, { method: 'POST', body: data })).then((request) => post('submit', { request })); return; }
  post('submit', { request: { url: url.href, method, headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(pairs).toString(), encoding: 'utf8' } });
};
const onSubmit = (event) => { if (event.defaultPrevented) return; event.preventDefault(); submit(event.target, event.submitter); };
addEventListener('submit', onSubmit);
HTMLFormElement.prototype.submit = function () { submit(this); };
window.open = (url, target) => { if (!url) return null; const u = abs(url).href; if (target === '_self' || target === '_top') go(u); else post('open', { url: u }); return null; };
window.print = () => {}; window.close = () => post('go', { delta: -1 });
if (cfg.probe) { window.alert = () => {}; window.confirm = () => !!cfg.shopper; window.prompt = () => null; }

/* answers from outside */
window.addEventListener('message', (event) => {
  if (event.source !== host || !event.data?.mw) return; event.stopImmediatePropagation(); const m = event.data; const call = pending.get(m.id);
  if (m.type === 'head') { call?.head(m.response); if (!m.response.streaming) pending.delete(m.id); }
  else if (m.type === 'chunk') call?.chunk(m.text); else if (m.type === 'end') { call?.end(); pending.delete(m.id); }
  else if (m.type === 'failed') { pending.delete(m.id); if (m.error) console.error(m.error); call?.fail(new TypeError('Failed to fetch')); }
  else if (m.type === 'cookies') cookies = new Map(m.cookies.split('; ').filter(Boolean).map((p) => { const i = p.indexOf('='); return [p.slice(0, i), p.slice(i + 1)]; }));
  else if (m.type === 'popstate') { const old = here; setHere(new URL(m.url)); hist.state = m.state ?? null; dispatchEvent(new PopStateEvent('popstate', { state: hist.state })); if (old.hash !== here.hash) dispatchEvent(new HashChangeEvent('hashchange', { oldURL: old.href, newURL: here.href })); if (here.hash) scrollToHash(); }
}, true);

/* what the browser around it shows */
let title; const tell = () => { if (document.title !== title) post('title', { title: (title = document.title) }); };
new MutationObserver((records) => { for (const r of records) for (const n of r.addedNodes) if (n instanceof HTMLScriptElement && held.has(n)) void runScript(n); else if (n instanceof Element && n.querySelectorAll) for (const s of n.querySelectorAll('script[data-mw-src]')) if (held.has(s)) void runScript(s); tell(); }).observe(document, { childList: true, subtree: true, characterData: true });
document.addEventListener('error', (e) => { const el = e.target; const at = el instanceof HTMLImageElement ? el.getAttribute('src') : ''; if (!at?.startsWith('data:,#')) return; const url = at.slice(7); e.stopImmediatePropagation(); setAttribute.call(el, 'src', 'data:,'); void fetch(url).then(async (r) => { if (!r.ok) throw new Error(r.status); const bytes = await r.blob(); if (el.getAttribute('src') === 'data:,') setAttribute.call(el, 'src', URL.createObjectURL(bytes)); }).catch((error) => { console.error('GET ' + url + ' ' + error.message); el.dispatchEvent(new Event('error')); }); }, true);
addEventListener('DOMContentLoaded', () => { document.getElementById('mw-shim')?.remove(); tell(); });
addEventListener('load', () => { post('loaded', {}); scrollToHash(); if (cfg.refresh) setTimeout(() => go(cfg.refresh.url, true), cfg.refresh.after * 1000); });
if (cfg.shopper) { window.__shopper = cfg.shopper; addEventListener('load', () => setTimeout(() => shop(0), 1200)); }
else if (cfg.trial) addEventListener('load', () => setTimeout(() => tryOut(cfg.trial), 1600));
else if (cfg.probe) addEventListener('load', () => setTimeout(() => { if (!cfg.form) return measure(false); const ok = fillIn(cfg.form); setTimeout(() => measure(ok), ok ? 3500 : 0); }, 1600));
const isMail = (i) => i.type === 'email' || /e-?mail/i.test(i.name + ' ' + i.id + ' ' + (i.placeholder ?? ''));
const put = (el, value) => { Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
function fillIn(person) {
  const field = person.comment ? document.querySelector('textarea') : [...document.querySelectorAll('input')].find(isMail); if (!field) return false;
  const scope = field.form ?? field.parentElement.parentElement ?? document.body;
  complete(scope, person);
  setTimeout(() => { const button = scope.querySelector('button:not([type=button]),input[type=submit]') ?? scope.querySelector('button'); if (button) button.click(); else field.form?.requestSubmit(); }, 150);
  return true;
}
function complete(scope, person) {
  const [first, ...last] = person.name.split(' ');
  for (const el of scope.querySelectorAll('input,textarea,select')) {
    const hint = (el.name + ' ' + el.id + ' ' + (el.placeholder ?? '') + ' ' + (el.labels?.[0]?.innerText ?? '')).toLowerCase();
    if (['hidden', 'submit', 'button', 'file', 'image', 'reset'].includes(el.type)) continue;
    if (el.type === 'checkbox') { if (!el.checked && (el.required || /agree|terms|accept/.test(hint))) el.click(); }
    else if (el.type === 'radio') { if (el.required && !scope.querySelector('input[name="' + el.name + '"]:checked')) el.click(); }
    else if (el.tagName === 'SELECT') { const o = [...el.options].find((x) => x.value && !x.disabled); if (o) put(el, o.value); }
    else if (isMail(el)) put(el, person.email); else if (el.type === 'password') put(el, 'a-visitors-password-1');
    else if (el.tagName === 'TEXTAREA') put(el, person.message); else if (/first/.test(hint)) put(el, first); else if (/last|surname/.test(hint)) put(el, last.join(' ') || first);
    else if (/name/.test(hint)) put(el, person.name); else if (el.type === 'number' || el.type === 'range') { if (!el.value) put(el, el.min || '1'); } else if (el.required && !el.value) put(el, el.type === 'url' ? 'https://example.com' : el.type === 'tel' ? '+1 212 555 0134' : el.type === 'date' ? '2027-01-15' : person.name);
  }
}
const visible = (el) => { const b = el.getBoundingClientRect(); const s = getComputedStyle(el); return b.width > 0 && b.height > 0 && s.visibility !== 'hidden' && +s.opacity > 0.05; };
const caption = (el) => (el.innerText || el.value || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 80);
/* Somebody who has decided to buy looks for the way to pay, one step after the other. */
function shop(round) {
  const controls = () => [...document.querySelectorAll('button,a[href],input[type=submit],[role=button]')].filter((el) => !el.disabled && visible(el));
  const rank = (el) => { const text = caption(el).toLowerCase(); const to = String(el.href ?? '');
    if (/\b(buy|checkout|donate|book)\.stripe\.com/.test(to)) return 4;
    if (/\b(buy|subscribe|check ?out|purchase|upgrade|pay|order|donate)\b/.test(text)) return 3;
    if (/\b(start|try|get|join|choose|select|continue|unlock|go pro|sign up|register|create|trial)\b/.test(text) && !/^(https?:)?\/\/(?!checkout)/.test(el.getAttribute('href') ?? '')) return 2;
    return /pric|plan/.test(text + to.toLowerCase()) ? 1 : 0; };
  const field = document.querySelector('.StripeElement'); const paying = field && (field.closest('form') ?? field.parentElement?.parentElement);
  const list = controls().map((el, i) => ({ el, i, rank: rank(el) })).filter((c) => c.rank).sort((a, b) => b.rank - a.rank || a.i - b.i);
  const offers = list.filter((c) => c.rank > 2);
  post('shopfront', { labels: offers.map((c) => caption(c.el)) });
  const pick = paying ? [...paying.querySelectorAll('button,input[type=submit]')].find((el) => !el.disabled && visible(el)) : round ? (offers[0] ?? list[0])?.el : (offers.length ? offers[cfg.shopper.nth] : cfg.shopper.nth ? undefined : list[0])?.el;
  if (!pick) return post('stuck', { text: '' });
  const form = pick.form ?? pick.closest('form') ?? paying; const loose = !form && [...document.querySelectorAll('input[type=email]')].find((i) => !i.form && visible(i));
  if (form) complete(form, cfg.shopper); else if (loose) complete(loose.parentElement.parentElement ?? document.body, cfg.shopper);
  const before = controls().map(caption).join('|'); const frames = document.querySelectorAll('.StripeElement').length;
  setTimeout(() => { pick.click(); let quiet = 0; let waited = 0;
    const timer = setInterval(() => { waited += 300; quiet = pending.size ? 0 : quiet + 300; if (quiet < 1500 && waited < 20000) return; clearInterval(timer);
      const changed = controls().map(caption).join('|') !== before || document.querySelectorAll('.StripeElement').length !== frames;
      if (changed && round < 4 && !paying) return shop(round + 1);
      const lines = (document.body.innerText || '').split('\n').map((l) => l.trim()); post('stuck', { text: lines.find((l) => l.length < 200 && /error|fail|wrong|invalid|unable|sorry|declined|try again/i.test(l)) ?? '', paid: !!paying }); }, 300);
  }, 200);
}
/* What the page is for, when that is a box to put something in and a button: not the contact form, not a search field. */
function toolHere() {
  for (const el of document.querySelectorAll('textarea,input:not([type]),input[type=text],input[type=url],input[type=number]')) {
    const label = [el.labels?.[0]?.innerText, el.getAttribute('aria-label'), el.placeholder, el.name].filter(Boolean).join(', ').replace(/\s+/g, ' ').slice(0, 160);
    if (!visible(el) || el.disabled || el.readOnly || isMail(el) || /^name\b|\b(your|full|first|last|user)[ _-]?name\b|phone|coupon|password|search/i.test(label)) continue;
    const after = (box) => [...box.querySelectorAll('button,input[type=submit]')].filter((b) => visible(b) && el.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    let box = el.form ?? el.parentElement; while (!el.form && box !== document.body && !after(box).length) box = box.parentElement;
    const button = (el.form && after(box).find((b) => b.type === 'submit')) || after(box)[0];
    if (button && ![...box.querySelectorAll('input')].some(isMail)) return { el, box, button, label };
  }
}
function tryOut(text) {
  const tool = toolHere(); if (!tool) return measure(false);
  const lines = () => (document.body.innerText || '').split('\n').map((l) => l.trim()).filter(Boolean); const before = new Set(lines());
  complete(tool.box, { name: 'Sam Lee', email: '', message: text }); put(tool.el, text);
  setTimeout(() => { tool.button.click(); let quiet = 0; let waited = 0;
    const timer = setInterval(() => { waited += 300; quiet = pending.size ? 0 : quiet + 300; if (quiet < 1500 && waited < 50000) return; clearInterval(timer);
      measure(true, lines().filter((l) => !before.has(l)).join('\n').slice(0, 1500)); }, 300);
  }, 200);
}
function measure(submitted, appeared) {
  const all = (q) => [...document.querySelectorAll(q)].filter(visible); const tool = toolHere();
  const body = getComputedStyle(document.body);
  const fields = (f) => [...f.elements].filter((i) => i.name || i.type !== 'submit').map((i) => ({ name: i.name || i.id, type: i.type, required: !!i.required, options: i.options ? [...i.options].map((o) => o.value).slice(0, 8) : undefined })).filter((i) => i.type !== 'submit' && i.type !== 'button').slice(0, 14);
  post('measured', { page: {
    submitted, appeared, tool: tool && { label: tool.label, button: caption(tool.button) }, title: document.title, text: (document.body.innerText || '').replace(/\n{3,}/g, '\n\n').slice(0, 6000), description: document.querySelector('meta[name=description]')?.content ?? '',
    headings: all('h1,h2,h3').map(caption).slice(0, 14), buttons: all('button,a[role=button],input[type=submit]').map(caption).filter(Boolean).slice(0, 16),
    links: [...new Set([...document.querySelectorAll('a[href]')].map((a) => a.href))].slice(0, 60),
    forms: [...document.forms].map((f) => ({ action: f.getAttribute('action') ? abs(f.getAttribute('action')).href : '', method: (f.getAttribute('method') ?? 'get').toUpperCase(), fields: fields(f) })).concat((() => { const loose = [...document.querySelectorAll('input,textarea,select')].filter((i) => !i.form); return loose.length ? [{ action: '', method: '', fields: fields({ elements: loose }) }] : []; })()).slice(0, 5),
    inputs: all('input:not([type=hidden]),textarea,select').length, images: document.images.length, brokenImages: [...document.images].filter((i) => i.complete && !i.naturalWidth).length,
    fontFamily: body.fontFamily, background: body.backgroundColor, color: body.color, viewport: !!document.querySelector('meta[name=viewport]'), height: document.documentElement.scrollHeight, overflow: document.documentElement.scrollWidth > innerWidth + 4, stylesheets: document.styleSheets.length
  } });
}
})();`;

const safe = (value: unknown): string =>
  JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');

export const shimScript = (config: ShimConfig): string => SHIM.replace('__CONFIG__', () => safe(config));

/** What a hidden run of the page found out. */
export interface PageMeasure {
  submitted: boolean;
  /** Lines that were not there before somebody tried it out. */
  appeared?: string;
  /** The box and the button the page is for, unless it is only there to be read. */
  tool?: { label: string; button: string };
  title: string;
  text: string;
  description: string;
  headings: string[];
  buttons: string[];
  links: string[];
  forms: {
    action: string;
    method: string;
    fields: { name: string; type: string; required: boolean; options?: string[] }[];
  }[];
  inputs: number;
  images: number;
  brokenImages: number;
  fontFamily: string;
  background: string;
  color: string;
  viewport: boolean;
  height: number;
  overflow: boolean;
  stylesheets: number;
}
