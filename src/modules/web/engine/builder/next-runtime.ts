/**
 * Stand-ins for the `next/*` modules, compiled into the player's bundle. Pages run in the browser only: there is no
 * server rendering, so async server components load like client data.
 */

const JSX_RUNTIME = `
import * as React from 'react';
import { jsx as jsx0, jsxs as jsxs0, Fragment } from 'react/jsx-runtime';
export { Fragment };
const AsyncFunction = (async () => {}).constructor;
const attributes = (element, props) => {
  const { children, className, style, suppressHydrationWarning, ...rest } = props;
  if (className) element.className = className;
  if (style) Object.assign(element.style, style);
  for (const [k, v] of Object.entries(rest)) if (typeof v === 'string') element.setAttribute(k, v);
};
const Html = (props) => { React.useLayoutEffect(() => attributes(document.documentElement, props)); return props.children; };
const Body = (props) => { React.useLayoutEffect(() => attributes(document.body, props)); return props.children; };
const Head = (props) => props.children ?? null;
function Later({ type, props }) {
  const [state, set] = React.useState(null);
  const key = JSON.stringify(props, (k, v) => (k === 'children' ? undefined : v));
  React.useEffect(() => { let on = true; Promise.resolve(type(props)).then((tree) => on && set({ tree }), (error) => on && set({ error })); return () => { on = false; }; }, [key]);
  if (state?.error) throw state.error;
  return state ? state.tree : null;
}
const swap = (type, props) => type === 'html' ? [Html, props] : type === 'body' ? [Body, props] : type === 'head' ? [Head, props]
  : type instanceof AsyncFunction ? [Later, { type, props }] : [type, props];
export const jsx = (type, props, key) => { const [t, p] = swap(type, props); return jsx0(t, p, key); };
export const jsxs = (type, props, key) => { const [t, p] = swap(type, props); return t === Later ? jsx0(t, p, key) : jsxs0(t, p, key); };
export const createElement = (type, props, ...children) => { const [t, p] = swap(type, { ...props, ...(children.length && { children: children.length === 1 ? children[0] : children }) }); return React.createElement(t, p); };
`;

const ROUTER = `
import * as React from 'react';
const listeners = new Set();
const emit = () => listeners.forEach((l) => l());
window.addEventListener('popstate', emit);
const go = (method) => (href) => {
  const url = new URL(typeof href === 'object' ? href.pathname + (href.query ? '?' + new URLSearchParams(href.query) : '') : href, window.location.href);
  if (url.origin !== window.location.origin) { window.location.href = url.href; return; }
  history[method](null, '', url.pathname + url.search + url.hash);
  emit();
  if (method === 'pushState') window.scrollTo(0, 0);
};
export const router = { push: go('pushState'), replace: go('replaceState'), back: () => history.back(), forward: () => history.forward(), refresh: emit, prefetch: () => Promise.resolve(), reload: () => window.location.reload(), events: { on() {}, off() {}, emit() {} } };
export const useHref = () => React.useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => window.location.pathname + window.location.search);
export const Params = React.createContext({});
export const digest = (value) => Object.assign(new Error(value), { digest: value });
`;

const ENTRY = `
import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { jsx } from 'mw-next/jsx-runtime';
import { Params, router, useHref } from 'mw-next/router';

function match(route, path) {
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  const want = route.split('/').filter(Boolean);
  const params = {};
  for (let i = 0; i < want.length; i++) {
    const all = /^\\[{1,2}\\.\\.\\.(\\w+)\\]{1,2}$/.exec(want[i]);
    if (all) { const rest = parts.slice(i); if (!rest.length && !want[i].startsWith('[[')) return null; params[all[1]] = rest; return params; }
    if (i >= parts.length) return null;
    const one = /^\\[(\\w+)\\]$/.exec(want[i]);
    if (one) params[one[1]] = parts[i]; else if (want[i] !== parts[i]) return null;
  }
  return parts.length === want.length ? params : null;
}
class Boundary extends React.Component {
  state = {};
  static getDerivedStateFromError(error) { return { error }; }
  componentDidUpdate(previous) { if (previous.at !== this.props.at && this.state.error) this.setState({ error: undefined }); }
  componentDidCatch(error) { const target = /^NEXT_REDIRECT;(.*)$/.exec(error?.digest ?? ''); if (target) router.replace(target[1]); }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    if (error.digest === 'NEXT_NOT_FOUND') return this.props.missing;
    if (error.digest) return null;
    return this.props.failed ? React.createElement(this.props.failed, { error, reset: () => this.setState({ error: undefined }) })
      : React.createElement('div', { style: { fontFamily: 'system-ui', textAlign: 'center', padding: '40vh 16px 0', fontSize: 14 } }, 'Application error: a client-side exception has occurred (see the browser console for more information).');
  }
}
const Missing = () => React.createElement('div', { style: { fontFamily: 'system-ui', height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14 } }, React.createElement('b', { style: { fontSize: 24, paddingRight: 23, marginRight: 20, borderRight: '1px solid rgba(128,128,128,.4)' } }, '404'), 'This page could not be found.');

async function applyMetadata(modules, props) {
  let title, template;
  for (const m of modules) {
    const meta = m.generateMetadata ? await m.generateMetadata(props) : m.metadata;
    if (!meta) continue;
    const t = meta.title;
    if (typeof t === 'string') title = template ? template.replace('%s', t) : t;
    else if (t) { title = t.absolute ?? (t.default ?? title); template = t.template ?? template; }
    if (meta.description) { const el = document.querySelector('meta[name=description]') ?? document.head.appendChild(Object.assign(document.createElement('meta'), { name: 'description' })); el.content = meta.description; }
  }
  if (title) document.title = title;
}

export function start(routes, extras) {
  function App() {
    const href = useHref();
    const [path, search] = href.split('?');
    let found, params;
    for (const route of routes) { params = match(route.route, path); if (params) { found = route; break; } }
    const query = Object.fromEntries(new URLSearchParams(search));
    const props = { params: thenable(params ?? {}), searchParams: thenable(query) };
    React.useEffect(() => { void applyMetadata([...(found?.layouts ?? extras.layouts), ...(found ? [found.page] : [])], props).catch(() => {}); }, [href]);
    const missing = jsx(extras.missing?.default ?? Missing, {});
    let tree = found ? (extras.app ? jsx(extras.app.default, { Component: found.page.default, pageProps: {}, router: { ...router, pathname: found.route, query: { ...query, ...params }, asPath: href } }) : jsx(found.page.default, props)) : missing;
    tree = jsx(Boundary, { at: href, missing, failed: found?.error?.default, children: tree });
    for (const layout of [...(found?.layouts ?? extras.layouts)].reverse()) tree = jsx(layout.default, { children: tree, params: thenable(params ?? {}) });
    return jsx(Boundary, { at: href, missing, children: jsx(Params.Provider, { value: params ?? {}, children: tree }) });
  }
  // Next 15 passes promises, older code reads the fields directly: support both.
  const thenable = (value) => Object.defineProperties(Promise.resolve(value), Object.getOwnPropertyDescriptors(value));
  createRoot(document.getElementById('__next'), { onCaughtError: (error) => { if (!error?.digest) console.error(error); } }).render(React.createElement(App));
}
`;

const MODULES: Record<string, string> = {
  'mw-next/jsx-runtime': JSX_RUNTIME,
  'mw-next/router': ROUTER,
  'mw-next/entry': ENTRY,
  'next/link': `
import * as React from 'react';
import { router } from 'mw-next/router';
export default React.forwardRef(function Link({ href, replace, scroll, prefetch, shallow, passHref, legacyBehavior, locale, onClick, children, ...rest }, ref) {
  const to = typeof href === 'object' ? (href.pathname ?? '') + (href.query ? '?' + new URLSearchParams(href.query) : '') : href;
  return React.createElement('a', { ...rest, ref, href: to, onClick: (event) => {
    onClick?.(event);
    if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || rest.target === '_blank' || /^(#|[a-z]+:)/i.test(to)) return;
    event.preventDefault();
    router[replace ? 'replace' : 'push'](to);
  } }, children);
});`,
  'next/image': `
import * as React from 'react';
export default React.forwardRef(function Image({ src, fill, priority, quality, placeholder, blurDataURL, loader, unoptimized, style, alt = '', ...rest }, ref) {
  const url = typeof src === 'object' ? (src.default?.src ?? src.src) : src;
  return React.createElement('img', { loading: priority ? 'eager' : 'lazy', decoding: 'async', ...rest, alt, ref, src: url, style: fill ? { position: 'absolute', inset: 0, width: '100%', height: '100%', ...style } : style });
});`,
  'next/navigation': `
import * as React from 'react';
import { Params, router, useHref, digest } from 'mw-next/router';
export const useRouter = () => router;
export const usePathname = () => useHref().split('?')[0];
export const useSearchParams = () => new URLSearchParams(useHref().split('?')[1] ?? '');
export const useParams = () => React.useContext(Params);
export const useSelectedLayoutSegment = () => usePathname().split('/').filter(Boolean)[0] ?? null;
export const useSelectedLayoutSegments = () => usePathname().split('/').filter(Boolean);
export const notFound = () => { throw digest('NEXT_NOT_FOUND'); };
export const redirect = (url) => { throw digest('NEXT_REDIRECT;' + url); };
export const permanentRedirect = redirect;`,
  'next/router': `
import * as React from 'react';
import { Params, router, useHref } from 'mw-next/router';
export function useRouter() {
  const href = useHref();
  const params = React.useContext(Params);
  return { ...router, asPath: href, pathname: href.split('?')[0], isReady: true, query: { ...Object.fromEntries(new URLSearchParams(href.split('?')[1] ?? '')), ...params } };
}
export default router;`,
  'next/head': `export default function Head({ children }) { return children ?? null; }`,
  'next/script': `
import * as React from 'react';
export default function Script({ src, strategy, onLoad, onReady, children, dangerouslySetInnerHTML, ...rest }) {
  React.useEffect(() => {
    const el = document.createElement('script');
    for (const [k, v] of Object.entries(rest)) if (typeof v === 'string') el.setAttribute(k, v);
    if (src) { el.src = src; el.onload = () => { onLoad?.(); onReady?.(); }; } else el.text = dangerouslySetInnerHTML?.__html ?? String(children ?? '');
    document.body.appendChild(el);
  }, []);
  return null;
}`,
  'next/dynamic': `
import * as React from 'react';
export default function dynamic(load, options = {}) {
  const Lazy = React.lazy(() => Promise.resolve((typeof load === 'function' ? load : load.loader)()).then((m) => (m.default ? m : { default: m })));
  const Loading = options.loading;
  return (props) => React.createElement(React.Suspense, { fallback: Loading ? React.createElement(Loading, { isLoading: true }) : null }, React.createElement(Lazy, props));
}`,
  'next/font/local': `export default (options = {}) => ({ className: '', variable: '', style: { fontFamily: 'system-ui' } });`,
  'next/server': `
export class NextRequest extends Request {
  get nextUrl() { return new URL(this.url); }
  get cookies() { return jar(this.headers.get('cookie')); }
}
const jar = (header) => { const all = Object.fromEntries((header ?? '').split(/;\\s*/).filter(Boolean).map((p) => { const i = p.indexOf('='); return [p.slice(0, i), decodeURIComponent(p.slice(i + 1))]; })); return { get: (n) => (n in all ? { name: n, value: all[n] } : undefined), getAll: () => Object.entries(all).map(([name, value]) => ({ name, value })), has: (n) => n in all }; };
export const line = (name, value, o = {}) => name + '=' + encodeURIComponent(value) + '; Path=' + (o.path ?? '/') + (o.maxAge !== undefined ? '; Max-Age=' + o.maxAge : '') + (o.expires ? '; Expires=' + new Date(o.expires).toUTCString() : '') + (o.httpOnly ? '; HttpOnly' : '') + (o.secure ? '; Secure' : '') + (o.sameSite ? '; SameSite=' + o.sameSite : '');
export class NextResponse extends Response {
  get cookies() { return { set: (n, v, o) => this.headers.append('set-cookie', typeof n === 'object' ? line(n.name, n.value, n) : line(n, v, o)), delete: (n) => this.headers.append('set-cookie', line(n, '', { maxAge: 0 })) }; }
  static json(data, init = {}) { const headers = new Headers(init.headers); if (!headers.has('content-type')) headers.set('content-type', 'application/json'); return new NextResponse(JSON.stringify(data), { ...init, headers }); }
  static redirect(url, status = 307) { return new NextResponse(null, { status: typeof status === 'object' ? (status.status ?? 307) : status, headers: { location: String(url) } }); }
  static next() { return new NextResponse(null, { status: 200 }); }
}
export const after = (task) => { void Promise.resolve(typeof task === 'function' ? task() : task).catch(console.error); };`,
  'next/headers': `
import { line, NextRequest } from 'next/server';
// Without the body: a route that has read it already could not be copied any more.
const request = (from = globalThis.__mwRequest) => new NextRequest(from.url, { headers: from.headers });
export const headers = async () => request().headers;
// Read while the request runs. What is set here is sent along with the answer.
export const cookies = async () => {
  const from = globalThis.__mwRequest;
  const read = request(from).cookies;
  const now = new Map(read.getAll().map((one) => [one.name, one]));
  const put = (name, value, options) => { now.set(name, { name, value: String(value) }); from.__mwSet?.push(line(name, value, options)); };
  return {
    get: (name) => now.get(name),
    getAll: (name) => [...now.values()].filter((one) => !name || one.name === name),
    has: (name) => now.has(name),
    get size() { return now.size; },
    set(name, value, options) { typeof name === 'object' ? put(name.name, name.value, name) : put(name, value, options); return this; },
    delete(name) { const key = typeof name === 'object' ? name.name : name; put(key, '', { maxAge: 0 }); now.delete(key); return this; },
    toString: () => [...now.values()].map((one) => one.name + '=' + encodeURIComponent(one.value)).join('; ')
  };
};`,
  'server-only': 'export {};',
  'client-only': 'export {};'
};

/** `import { Inter } from 'next/font/google'`: one export per font the project uses, loaded from Google Fonts. */
export function nextModules(fonts: string[]): Record<string, string> {
  const family = (name: string): string => name.replace(/_/g, ' ');
  return {
    ...MODULES,
    'mw-next/jsx-dev-runtime': MODULES['mw-next/jsx-runtime'],
    'next/font/google': `
const font = (family) => (options = {}) => {
  const id = 'font-' + family.toLowerCase().replace(/ /g, '-');
  const weights = [options.weight ?? 'variable'].flat();
  // Google rejects an axis a family does not have, so ask for less and less.
  const tries = [weights.includes('variable') ? ':wght@100..900' : ':wght@' + [...weights].sort().join(';'), ':wght@200..800', ':wght@300..800', ':wght@400..700', ':wght@400;700', ''];
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  const load = () => { if (tries.length) link.href = 'https://fonts.googleapis.com/css2?family=' + family.replace(/ /g, '+') + tries.shift() + '&display=swap'; };
  link.onerror = load;
  load();
  const style = document.createElement('style');
  const stack = "'" + family + "', " + (options.fallback ?? ['system-ui', 'sans-serif']).join(', ');
  style.textContent = '.' + id + '{font-family:' + stack + '}' + (options.variable ? '.' + id + '-var{' + options.variable + ':' + stack + '}' : '');
  document.head.append(link, style);
  return { className: id, variable: options.variable ? id + '-var' : '', style: { fontFamily: stack } };
};
${fonts.map((name) => `export const ${name} = font(${JSON.stringify(family(name))});`).join('\n')}
export default {};`
  };
}
