import { toBase64 } from './files';
import { findImports, rewriteImports, rewriteLocation } from './scan';
import { shimScript } from './shim';
import type { ShimConfig } from './shim';
import type { SimResponse } from '@/contracts/web';

/**
 * Turns a page of the player's site into one self-contained document for a sandboxed frame. The frame has no origin of
 * its own, so files of the site are inlined: styles as <style>, scripts as inline scripts, modules through an import
 * map, images and fonts as data URLs.
 */

export interface PageLoader {
  /** Fetches something from inside the world, or null when it does not exist. */
  load(url: string): Promise<SimResponse | null>;
  /** Hosts answered inside the world, besides the page's own. */
  hosts: string[];
  /** Paths of images, fonts and media of this deployment. */
  assets: string[];
  onProblem(message: string): void;
}

const CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline' 'unsafe-eval' https: data: blob:",
  "style-src 'unsafe-inline' https: data: blob:",
  'img-src https: http: data: blob:',
  'font-src https: data:',
  'media-src https: data: blob:',
  'connect-src data: blob:',
  'worker-src blob: data:',
  'frame-src https: data: blob:',
  "form-action 'none'"
].join('; ');

const MAX_ASSET = 12_000_000;
/** Stands in for a missing file, so that the frame does not ask the real internet for it. */
const NOTHING = 'data:,';

const dataUrl = (response: SimResponse): string => {
  const type = (response.headers['content-type'] ?? 'application/octet-stream').replace(/\s/g, '');
  const body =
    response.encoding === 'base64' ? response.body : toBase64(new TextEncoder().encode(response.body));
  return `data:${type};base64,${body}`;
};
const scriptUrl = (code: string): string =>
  `data:text/javascript;charset=utf-8;base64,${toBase64(new TextEncoder().encode(code))}`;
const inlineSafe = (code: string): string =>
  code.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');

const rewritten = new Map<string, string>();
/** Parsing a large bundle takes a moment, and the same bundle is shown on every page of a site. */
export function pageScript(code: string): string {
  const known = rewritten.get(code);
  if (known !== undefined) return known;
  const out = rewriteLocation(code);
  if (rewritten.size > 40) rewritten.delete(rewritten.keys().next().value!);
  rewritten.set(code, out);
  return out;
}

export interface AssembledPage {
  srcdoc: string;
  title: string;
}

export async function assemblePage(
  html: string,
  config: Omit<ShimConfig, 'assets' | 'hosts'>,
  loader: PageLoader
): Promise<AssembledPage> {
  const page = new URL(config.url);
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const { head } = doc;
  const siteBase = doc.querySelector('base[href]');
  const base = new URL(siteBase?.getAttribute('href') ?? page.href, page);
  siteBase?.remove();
  const inWorld = (url: URL): boolean =>
    url.host === page.host ||
    loader.hosts.some((h) => h === url.host || (h.startsWith('*.') && url.host.endsWith(h.slice(1))));
  const toUrl = (ref: string, from: URL = base): URL | null => {
    try {
      return new URL(ref, from);
    } catch {
      return null;
    }
  };
  const cache = new Map<string, Promise<SimResponse | null>>();
  const load = (url: URL): Promise<SimResponse | null> => {
    const key = url.href.split('#')[0];
    let found = cache.get(key);
    if (!found) {
      found = loader.load(key).then((response) => {
        if (response && response.status < 400) return response;
        loader.onProblem(
          `GET ${key} ${response ? `${response.status} (${response.status === 404 ? 'Not Found' : 'Error'})` : 'net::ERR_FAILED'}`
        );
        return null;
      });
      cache.set(key, found);
    }
    return found;
  };
  /** Everything the site's code mentions: decides which images travel along. */
  let mentions = html;

  async function style(css: string, from: URL, depth = 0): Promise<string> {
    const refs = new Set<string>();
    for (const [, , ref] of css.matchAll(/url\(\s*(["']?)([^"')]+)\1\s*\)/g)) refs.add(ref);
    const swaps = new Map<string, string>();
    await Promise.all(
      [...refs].map(async (ref) => {
        const url = toUrl(ref, from);
        if (!url || /^(data|blob):/.test(ref) || ref.startsWith('#')) return;
        if (!inWorld(url)) return void swaps.set(ref, url.href);
        const file = await load(url);
        swaps.set(ref, file && file.body.length < MAX_ASSET ? dataUrl(file) : NOTHING);
      })
    );
    let out = '';
    let last = 0;
    if (depth < 6)
      for (const match of css.matchAll(/@import\s+(?:url\(\s*)?["']?([^"')\s;]+)["']?\s*\)?([^;]*);/g)) {
        const url = toUrl(match[1], from);
        if (!url || !inWorld(url)) continue;
        const file = await load(url);
        const nested = file ? await style(file.body, url, depth + 1) : '';
        out +=
          css.slice(last, match.index) + (match[2].trim() ? `@media ${match[2].trim()} {${nested}}` : nested);
        last = match.index + match[0].length;
      }
    out += css.slice(last);
    return out.replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/g, (whole, _q, ref: string) =>
      swaps.has(ref) ? `url("${swaps.get(ref)}")` : whole
    );
  }

  /* modules */
  const imports: Record<string, string> = {};
  const seen = new Set<string>();
  const ownMap = doc.querySelector('script[type=importmap]');
  if (ownMap)
    try {
      const own = JSON.parse(ownMap.textContent ?? '{}') as { imports?: Record<string, string> };
      for (const [name, target] of Object.entries(own.imports ?? {}))
        imports[name] = toUrl(target)?.href ?? target;
    } catch (error) {
      loader.onProblem(`Failed to parse import map: ${error instanceof Error ? error.message : ''}`);
    }
  ownMap?.remove();
  const fromMap = (specifier: string): string => {
    const exact = imports[specifier];
    if (exact) return exact;
    const prefix = Object.keys(imports)
      .filter((key) => key.endsWith('/') && specifier.startsWith(key))
      .sort((a, b) => b.length - a.length)[0];
    return prefix ? imports[prefix] + specifier.slice(prefix.length) : specifier;
  };
  async function moduleCode(code: string, url: URL): Promise<string> {
    const targets: URL[] = [];
    const out = rewriteImports(code, (specifier) => {
      const mapped = fromMap(specifier);
      if (!/^([./]|https?:)/.test(mapped)) return null;
      const target = toUrl(mapped, url);
      if (!target || !inWorld(target)) return target?.href ?? null;
      targets.push(target);
      return target.href;
    });
    await Promise.all(targets.map(addModule));
    return pageScript(out.replace(/\bimport\.meta\.url\b/g, JSON.stringify(url.href)));
  }
  async function addModule(url: URL): Promise<void> {
    if (seen.has(url.href)) return;
    seen.add(url.href);
    const file = await load(url);
    if (!file) return;
    mentions += file.body;
    if (/json/.test(file.headers['content-type'] ?? '')) imports[url.href] = dataUrl(file);
    else imports[url.href] = scriptUrl(await moduleCode(file.body, url));
  }

  /* elements */
  const jobs: Promise<unknown>[] = [];
  for (const link of doc.querySelectorAll<HTMLLinkElement>('link[href]')) {
    const url = toUrl(link.getAttribute('href')!);
    const rel = (link.getAttribute('rel') ?? '').toLowerCase();
    if (!url || !inWorld(url)) continue;
    if (!rel.includes('stylesheet') || link.hasAttribute('disabled')) {
      link.remove();
      continue;
    }
    jobs.push(
      load(url).then(async (file) => {
        if (!file) return link.remove();
        const element = doc.createElement('style');
        const media = link.getAttribute('media');
        if (media) element.setAttribute('media', media);
        mentions += file.body;
        element.textContent = (await style(file.body, url)).replace(/<\/style/gi, '<\\/style');
        link.replaceWith(element);
      })
    );
  }
  for (const element of doc.querySelectorAll('style'))
    if (/url\(|@import/.test(element.textContent ?? ''))
      jobs.push(style(element.textContent ?? '', base).then((css) => void (element.textContent = css)));
  for (const element of doc.querySelectorAll('[style*="url("]'))
    jobs.push(style(element.getAttribute('style')!, base).then((css) => element.setAttribute('style', css)));

  for (const script of doc.querySelectorAll('script')) {
    const type = script.getAttribute('type') ?? '';
    const module = type === 'module';
    if (type && !module && !/^(text|application)\/(java|ecma)script$/i.test(type)) continue;
    const ref = script.getAttribute('src');
    const url = ref ? toUrl(ref) : base;
    if (!url) continue;
    if (ref && !inWorld(url)) {
      script.removeAttribute('integrity');
      continue;
    }
    jobs.push(
      (async () => {
        let code = script.textContent ?? '';
        if (ref) {
          const file = await load(url);
          script.removeAttribute('src');
          script.removeAttribute('integrity');
          script.removeAttribute('crossorigin');
          if (!file) return script.remove();
          code = file.body;
          mentions += code;
          // Inline scripts ignore `defer`: run them where a deferred script would run.
          if (script.hasAttribute('defer') && !module) doc.body.append(script);
          script.removeAttribute('defer');
          script.removeAttribute('async');
        }
        script.textContent = inlineSafe(module ? await moduleCode(code, url) : pageScript(code));
        // Lazy chunks of a classic script.
        if (!module && /\bimport\(/.test(code))
          for (const { specifier, kind } of findImports(code))
            if (kind === 'dynamic' && /^[./]/.test(specifier)) await addModule(new URL(specifier, url));
      })()
    );
  }

  const inline = async (element: Element, attribute: string): Promise<void> => {
    const url = toUrl(element.getAttribute(attribute) ?? '');
    if (!url || !/^https?:$/.test(url.protocol) || !inWorld(url)) return;
    const file = await load(url);
    element.setAttribute(attribute, file && file.body.length < MAX_ASSET ? dataUrl(file) : NOTHING);
  };
  for (const element of doc.querySelectorAll(
    'img[src],source[src],video[src],audio[src],input[type=image][src],embed[src]'
  ))
    jobs.push(inline(element, 'src'));
  for (const element of doc.querySelectorAll('video[poster]')) jobs.push(inline(element, 'poster'));
  for (const element of doc.querySelectorAll('image[href],use[href]'))
    if (!element.getAttribute('href')!.startsWith('#')) jobs.push(inline(element, 'href'));
  for (const element of doc.querySelectorAll('[srcset]'))
    jobs.push(
      Promise.all(
        element
          .getAttribute('srcset')!
          .split(',')
          .map(async (part) => {
            const [ref, size] = part.trim().split(/\s+/);
            const url = toUrl(ref);
            if (!url || !inWorld(url)) return part;
            const file = await load(url);
            return `${file ? dataUrl(file) : NOTHING}${size ? ` ${size}` : ''}`;
          })
      ).then((parts) => element.setAttribute('srcset', parts.join(', ')))
    );
  for (const frame of doc.querySelectorAll('iframe[src]')) {
    const url = toUrl(frame.getAttribute('src')!);
    if (!url || !inWorld(url)) continue;
    jobs.push(
      load(url).then((file) => {
        frame.removeAttribute('src');
        frame.setAttribute('srcdoc', file?.body ?? '');
      })
    );
  }
  for (const element of doc.querySelectorAll('*'))
    for (const { name, value } of [...element.attributes])
      if (name.startsWith('on') && /\blocation\b/.test(value))
        element.setAttribute(name, rewriteLocation(value));
  await Promise.all(jobs);

  let refresh = config.refresh;
  for (const meta of doc.querySelectorAll('meta[http-equiv]')) {
    const kind = meta.getAttribute('http-equiv')!.toLowerCase();
    if (kind === 'refresh') {
      const [, after, to] =
        /^\s*(\d+)\s*(?:[;,]\s*(?:url=)?["']?([^"']*))?/i.exec(meta.getAttribute('content') ?? '') ?? [];
      if (after) refresh = { after: Number(after), url: toUrl(to || page.href)?.href ?? page.href };
    }
    if (kind === 'refresh' || kind === 'content-security-policy') meta.remove();
  }

  const assets: Record<string, string> = {};
  let weight = 0;
  await Promise.all(
    loader.assets
      .filter((path) => mentions.includes(path.slice(path.lastIndexOf('/') + 1)))
      .map(async (path) => {
        const file = await loader.load(new URL(encodeURI(path), page).href);
        if (!file || file.status >= 400 || weight + file.body.length > 2 * MAX_ASSET) return;
        weight += file.body.length;
        assets[path] = dataUrl(file);
      })
  );

  const first: Element[] = [];
  const add = (tag: string, attributes: Record<string, string>, text = ''): void => {
    const element = doc.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
    element.textContent = text;
    first.push(element);
  };
  add('meta', { charset: 'utf-8' });
  add('meta', { 'http-equiv': 'Content-Security-Policy', content: CSP });
  add('base', { href: base.href, ...(siteBase ? {} : { 'data-mw': '' }) });
  add(
    'script',
    { id: 'mw-shim' },
    shimScript({ ...config, ...(refresh && { refresh }), assets, hosts: loader.hosts })
  );
  if (Object.keys(imports).length)
    add('script', { type: 'importmap' }, JSON.stringify({ imports }).replace(/</g, '\\u003c'));
  head.prepend(...first);

  const doctype = doc.doctype ? '<!DOCTYPE html>\n' : '';
  return { srcdoc: doctype + doc.documentElement.outerHTML, title: doc.title };
}
