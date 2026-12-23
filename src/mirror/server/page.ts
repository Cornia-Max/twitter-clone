import { randomBytes } from 'node:crypto';
import { adapt, fill } from './adapters';
import { absolute, absoluteCss, wakeStyles } from './css';
import { hasDoctype, lowerCaseAttributes, openDocument, tagsIn } from './dom';
import { dressed } from './fonts';
import { MirrorError } from './guard';
import { requestPage } from './http';
import { resolveNewsLink } from './news';
import { PAGE_SCRIPT } from './page-script';
import { finishStream } from './stream';
import { decodeEntities, hostOf, httpsUrl } from './text';
import { writtenOut } from './written';

/* A real page as a read-only picture of itself: its markup and styles, none of its code. */

const MAX_HTML = 6_000_000;

export interface PageInfo {
  url: string;
  title: string;
  icon?: string;
  themeColor?: string;
  hash?: string;
  error?: string;
  /** The site says itself that it has no such page. */
  missing?: boolean;
  /** An invented site: what is filled into its forms is handed to the embedder instead of being refused. */
  forms?: boolean;
}
export interface PageSnapshot {
  html: string;
  nonce: string;
}

const YOUTUBE = /^https?:\/\/(?:www\.)?youtube(?:-nocookie)?\.com\/embed\/([\w-]{11})/i;
const VIMEO = /^https?:\/\/player\.vimeo\.com\/video\/(\d+)/i;
const REMOVED =
  'script, frame, frameset, object, embed, applet, portal, fencedframe, base, meta[http-equiv], link[rel~="preload"], link[rel~="modulepreload"], link[rel~="prefetch"], link[rel~="preconnect"], link[rel~="dns-prefetch"], link[rel~="manifest"], link[rel~="import"], link[as="script"], #onetrust-consent-sdk, #CybotCookiebotDialog, .fc-consent-root, #usercentrics-root, #sp_message_container, .qc-cmp2-container';
const URL_ATTRIBUTES = ['href', 'src', 'poster', 'action', 'formaction', 'background', 'cite', 'xlink:href'];

export const securityPolicy = (nonce: string): string =>
  [
    "default-src 'none'",
    `script-src 'nonce-${nonce}'`,
    "style-src https: 'unsafe-inline'",
    'img-src https: data:',
    'font-src https: data:',
    'media-src https: data:',
    "form-action 'none'",
    "base-uri 'none'",
    "frame-ancestors 'self'",
    'upgrade-insecure-requests',
    'sandbox allow-scripts'
  ].join('; ');

export { absoluteCss };

export const absoluteSrcset = (value: string, base: string): string =>
  value
    .split(/,(?=\s|https?:|\/)/)
    .flatMap((candidate) => {
      const [target, ...descriptor] = candidate.trim().split(/\s+/);
      const url = target && absolute(target, base);
      return url ? [url, ...descriptor].join(' ') : [];
    })
    .join(', ');

const escapeHtml = (text: string): string =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

const NOTE_STYLE =
  'display:block;box-sizing:border-box;width:100%;padding:12px 14px;border:1px solid #dadce0;border-radius:8px;background:#f8f9fa;color:#3c4043;font:13px/1.45 Roboto,Arial,sans-serif;text-align:left';

function videoStill(document: Document, frame: Element, youtube?: string, vimeo?: string): Element {
  const link = document.createElement('a');
  link.setAttribute(
    'href',
    youtube ? `https://www.youtube.com/watch?v=${youtube}` : `https://vimeo.com/${vimeo}`
  );
  const label = frame.getAttribute('title')?.trim() || `Watch on ${youtube ? 'YouTube' : 'Vimeo'}`;
  link.setAttribute('aria-label', label);
  const picture = youtube ? `url(https://i.ytimg.com/vi/${youtube}/hqdefault.jpg) center/cover ` : '';
  link.setAttribute(
    'style',
    `display:flex;align-items:center;justify-content:center;width:100%;max-width:${Number(frame.getAttribute('width')) || 800}px;aspect-ratio:16/9;background:${picture}#111;text-decoration:none`
  );
  link.innerHTML =
    '<svg viewBox="0 0 68 48" width="68" height="48" aria-hidden="true"><rect width="68" height="48" rx="12" fill="#000" fill-opacity=".72"/><path d="M27 14v20l18-10z" fill="#fff"/></svg>';
  return link;
}

function injected(info: PageInfo, nonce: string): string {
  return `<script nonce="${nonce}" data-info="${escapeHtml(JSON.stringify(info))}">${PAGE_SCRIPT}</script>`;
}

/** Address a page forwards to with <meta http-equiv="refresh"> within a few seconds. */
export function metaRefresh(html: string, base: string): string | undefined {
  const { tag } =
    tagsIn(html.slice(0, 20_000), /<meta\b/).find((meta) => /\bhttp-equiv=["']?refresh\b/i.test(meta.tag)) ??
    {};
  const [, delay, target] =
    /content=["']?\s*(\d+)[^;,]*[;,]\s*(?:url\s*=\s*)?['"]?([^'">]+)/i.exec(decodeEntities(tag ?? '')) ?? [];
  const url = target && Number(delay) <= 5 ? absolute(target, base) : undefined;
  return url && url.split('#')[0] !== base.split('#')[0] ? url : undefined;
}

/**
 * The English edition of a home page that came in another language. Sites that choose the language with a script offer it
 * this way to everybody else.
 */
export function englishEdition(html: string, base: string): string | undefined {
  const head = html.slice(0, 200_000);
  const language = /\blang=["']?([\w-]+)/i.exec(tagsIn(head, /<html\b/)[0]?.tag ?? '')?.[1] ?? 'en';
  if (/^en/i.test(language) || new URL(base).pathname.length > 1) return undefined;
  for (const { tag } of tagsIn(head, /<link\b/)) {
    const code = /\bhreflang=["']?([\w-]+)/i.exec(tag)?.[1] ?? '';
    const target = /\bhref=["']?([^"'\s>]+)/i.exec(tag)?.[1];
    const url = /^en/i.test(code) && target ? absolute(decodeEntities(target), base) : undefined;
    if (url && url !== base && hostOf(url).endsWith(hostOf(base).replace(/^www\./, ''))) return url;
  }
  return undefined;
}

const SHADOW = 'mirror-shadow-root';
/**
 * No query finds what is inside a <template>. Most are inert and go; a declarative shadow root is as visible as the rest
 * of the page, so its content waits in an ordinary element while the page is cleaned.
 */
function openTemplates(document: Document): void {
  for (;;) {
    const template = document.querySelector('template');
    if (!template) return;
    if (template.hasAttribute('shadowrootmode')) {
      const holder = document.createElement(SHADOW);
      for (const { name, value } of [...template.attributes]) holder.setAttribute(name, value);
      holder.innerHTML = template.innerHTML;
      lowerCaseAttributes(holder);
      template.replaceWith(holder);
    } else template.remove();
  }
}

export function mirrorHtml(html: string, url: string, nonce: string, missing = false): string {
  const document = openDocument(html);
  finishStream(document);
  openTemplates(document);
  wakeStyles(document);
  const base = httpsUrl(document.querySelector('base[href]')?.getAttribute('href'), url) ?? url;
  const added = adapt(document, url);
  const content = (selector: string): string | undefined =>
    document.querySelector(selector)?.getAttribute('content')?.trim() || undefined;

  const icon = document
    .querySelector('link[rel~="icon" i], link[rel="apple-touch-icon" i]')
    ?.getAttribute('href');
  const info: PageInfo = {
    url,
    title:
      document.querySelector('head title')?.textContent?.trim() || content('meta[property="og:title"]') || '',
    icon: httpsUrl(icon, base),
    themeColor: content('meta[name="theme-color"]'),
    hash: new URL(url).hash || undefined,
    ...(missing && { missing })
  };

  // Scripts are gone, so what the page has for browsers without them is what should show.
  for (const noscript of [...document.querySelectorAll('noscript')]) {
    if (noscript.closest('head')) {
      noscript.remove();
      continue;
    }
    const inner = noscript.children.length ? noscript.innerHTML : (noscript.textContent ?? '');
    const holder = document.createElement('div');
    if (
      /<img|<picture|<p|<a |<div|<video/i.test(inner) &&
      !/enable javascript|google-?tag|facebook\.com\/tr/i.test(inner)
    )
      holder.innerHTML = inner;
    lowerCaseAttributes(holder);
    noscript.replaceWith(...holder.childNodes);
  }
  for (const element of [...document.querySelectorAll(REMOVED)]) element.remove();

  // Players refuse to run inside a sandbox, so an embedded video becomes a still that leads to it.
  for (const frame of [...document.querySelectorAll('iframe')]) {
    const src = ['src', 'data-src', 'data-lazy-src'].map((a) => frame.getAttribute(a)).find(Boolean);
    const target = (src && absolute(src, base)) || '';
    const youtube = YOUTUBE.exec(target)?.[1];
    const vimeo = VIMEO.exec(target)?.[1];
    if (youtube || vimeo) frame.replaceWith(videoStill(document, frame, youtube, vimeo));
    else frame.remove();
  }

  for (const element of document.querySelectorAll('*')) {
    for (const { name, value } of [...element.attributes]) {
      const attribute = name.toLowerCase();
      if (
        attribute.startsWith('on') ||
        ['srcdoc', 'ping', 'integrity', 'nonce', 'autofocus'].includes(attribute) ||
        // The frame has an opaque origin, so asking for a style sheet or picture this way always fails.
        (attribute === 'crossorigin' && element.localName !== 'a')
      )
        element.removeAttribute(name);
      else if (URL_ATTRIBUTES.includes(attribute)) {
        const resolved = absolute(value, base);
        const isLink = attribute === 'href' && /^(a|area)$/.test(element.localName);
        if (!resolved) element.removeAttribute(name);
        else element.setAttribute(name, isLink ? resolved : resolved.replace(/^http:/, 'https:'));
      } else if (attribute === 'srcset' || attribute === 'imagesrcset')
        element.setAttribute(name, absoluteSrcset(value, base));
      else if (attribute === 'style' && /url\(|expression|binding/i.test(value))
        element.setAttribute(name, absoluteCss(value, base));
    }
  }

  // Lazy images keep their real address elsewhere until a script swaps it in.
  for (const image of document.querySelectorAll('img, source')) {
    const pick = (names: string[]): string | undefined =>
      names.map((name) => image.getAttribute(name)).find((value) => value && !value.startsWith('data:')) ??
      undefined;
    const src = pick(['data-src', 'data-original', 'data-lazy-src', 'data-lazy', 'data-img-src']);
    const srcset = pick(['data-srcset', 'data-lazy-srcset']);
    const current = image.getAttribute('src');
    if (
      src &&
      image.localName === 'img' &&
      (!current || current.startsWith('data:') || /^#|blank|placeholder|spacer/i.test(current))
    )
      image.setAttribute('src', absolute(src, base)?.replace(/^http:/, 'https:') ?? '');
    if (srcset && !image.getAttribute('srcset')) image.setAttribute('srcset', absoluteSrcset(srcset, base));
  }

  // linkedom writes these two without escaping, which would let their text end the element early.
  for (const element of document.querySelectorAll('title, textarea'))
    if (element.namespaceURI !== 'http://www.w3.org/2000/svg')
      element.textContent = escapeHtml(element.textContent ?? '');
  for (const style of document.querySelectorAll('style'))
    style.textContent = absoluteCss(style.textContent ?? '', base).replace(/<\/(?=style)/gi, '<\\/');

  for (const field of [...document.querySelectorAll('input[type="password" i]')]) {
    const note = document.createElement('span');
    note.setAttribute('style', NOTE_STYLE);
    note.setAttribute('role', 'note');
    note.setAttribute('data-mirror-password', '');
    note.textContent = 'Sign-in is not available on mirrored pages.';
    field.replaceWith(note);
  }

  const head =
    document.head ?? document.documentElement.insertBefore(document.createElement('head'), document.body);
  const markup = document.toString().replace(/^\s*<!doctype[^>]*>/i, '');
  const extra = `<meta charset="utf-8"><meta name="referrer" content="no-referrer">${
    head.querySelector('meta[name="viewport"]') ? '' : '<meta name="viewport" content="width=device-width">'
  }${added && `<script nonce="${nonce}">${added}</script>`}${injected(info, nonce)}`;
  return (
    (hasDoctype(html) ? '<!DOCTYPE html>' : '') +
    markup.replaceAll(SHADOW, 'template').replace(/<head([^>]*)>/i, (tag) => tag + extra)
  );
}

/** Pages that are an empty shell until their code runs have nothing to show here. */
export function isShell(html: string): boolean {
  const document = openDocument(html);
  if (!document.querySelector('script')) return false;
  if (document.querySelectorAll('input:not([type="hidden"]), textarea').length) return false;
  for (const element of [...document.querySelectorAll('script, style, noscript, template, svg')])
    element.remove();
  const text = (document.body?.textContent ?? '').replace(/\s+/g, ' ').trim();
  return text.length < 140 && document.querySelectorAll('img, picture, video').length < 2;
}

/* ----------------------------------------------------- our own pages --------------------------------------------- */

const SHELL_STYLE = `:root{color-scheme:light dark}*{box-sizing:border-box}body{margin:0;font:15px/1.6 Roboto,"Segoe UI",Arial,sans-serif;background:#fff;color:#5f6368}
main{max-width:600px;margin:0 auto;padding:14vh 24px 48px}h1{font-size:24px;line-height:1.3;font-weight:500;color:#202124;margin:28px 0 12px}
p{margin:0 0 12px}strong{color:#202124;font-weight:500;word-break:break-word}code{display:block;margin:20px 0 28px;font:12px Roboto,Arial,sans-serif;letter-spacing:.02em}
button{border:0;border-radius:18px;padding:9px 20px;background:#0b57d0;color:#fff;font:500 14px Roboto,Arial,sans-serif;cursor:pointer}button:hover{background:#0b50c0}
svg{width:56px;height:56px;fill:#5f6368}pre{margin:0;padding:12px;color:#202124;font:13px/1.5 "Roboto Mono",ui-monospace,monospace;white-space:pre-wrap;word-break:break-word}
.view{display:grid;place-items:center;min-height:100vh;background:#0e0e0e}.view img{max-width:100%;max-height:100vh}
figure{margin:0 0 24px}figure img{max-width:100%;border-radius:12px}`;
const DARK = `body{background:#202124;color:#9aa0a6}h1,strong,pre{color:#e8eaed}svg{fill:#9aa0a6}button{background:#a8c7fa;color:#062e6f}button:hover{background:#b9d2fb}`;

const shell = (body: string, info: PageInfo, nonce: string, theme?: string): string =>
  `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(info.title)}</title><style>${SHELL_STYLE}${
    theme === 'dark' ? DARK : theme === 'light' ? '' : `@media (prefers-color-scheme:dark){${DARK}}`
  }</style>${injected(info, nonce)}</head><body>${body}</body></html>`;

const SAD =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6Zm4 18H6V4h7v5h5v11ZM8 12h2v2H8v-2Zm6 0h2v2h-2v-2Zm-6 6c.6-1.5 2.1-2.5 4-2.5s3.4 1 4 2.5h-1.7c-.5-.6-1.3-1-2.3-1s-1.8.4-2.3 1H8Z"/></svg>';

const ERRORS: Record<string, (host: string) => [title: string, text: string, code: string]> = {
  dns: (h) => [
    'This site can’t be reached',
    `Check if there is a typo in ${h}.`,
    'DNS_PROBE_FINISHED_NXDOMAIN'
  ],
  timeout: (h) => [
    'This site can’t be reached',
    `${h} took too long to respond.`,
    'ERR_CONNECTION_TIMED_OUT'
  ],
  refused: (h) => ['This site can’t be reached', `${h} refused to connect.`, 'ERR_CONNECTION_REFUSED'],
  unreachable: (h) => [
    'This site can’t be reached',
    `${h} is currently unreachable.`,
    'ERR_ADDRESS_UNREACHABLE'
  ],
  tls: (h) => [
    'This site can’t provide a secure connection',
    `${h} sent an invalid response.`,
    'ERR_SSL_PROTOCOL_ERROR'
  ],
  redirects: (h) => [
    'This page isn’t working',
    `${h} redirected you too many times.`,
    'ERR_TOO_MANY_REDIRECTS'
  ],
  'private-address': (h) => [
    'This site can’t be reached',
    `${h} is on a private network.`,
    'ERR_ADDRESS_UNREACHABLE'
  ],
  'invalid-url': () => [
    'This site can’t be reached',
    'The web page might be temporarily down or it may have moved.',
    'ERR_INVALID_URL'
  ],
  busy: (h) => [
    'This page isn’t working',
    `${h} is receiving too many requests right now. Wait a moment.`,
    'HTTP ERROR 429'
  ],
  forbidden: (h) => [
    'This page can’t be mirrored',
    `${h} does not let read-only mirrors see this page.`,
    'HTTP ERROR 403'
  ],
  'needs-js': (h) => [
    'This page can’t be mirrored',
    `${h} is an app that only exists while its own code runs, and mirrored pages run none.`,
    'NO STATIC CONTENT'
  ],
  download: (h) => [
    'This file can’t be previewed',
    `${h} sent a file instead of a page.`,
    'UNSUPPORTED CONTENT TYPE'
  ]
};

export function errorPage(url: string, reason: string, theme?: string, preview = ''): PageSnapshot {
  const nonce = randomBytes(16).toString('base64');
  const host = hostOf(url) || url.slice(0, 100);
  const [title, text, code] = (ERRORS[reason] ?? ERRORS.unreachable)(`<strong>${escapeHtml(host)}</strong>`);
  const body = `<main>${preview || SAD}<h1>${title}</h1><p>${text}</p><code>${code}</code><button type="button" data-mirror-reload>Reload</button></main>`;
  return { nonce, html: shell(body, { url, title: host, error: reason }, nonce, theme) };
}

/** Files the page asks the browser to load early: the typefaces of what is visible first. */
const fontsAnnounced = (html: string, base: string): string[] =>
  tagsIn(html, /<link\b/).flatMap(({ tag }) => {
    const target = /\bas=["']?font\b/i.test(tag) && /\bhref=["']?([^"'\s>]+)/i.exec(tag)?.[1];
    return (target && absolute(decodeEntities(target), base)) || [];
  });

/** What the page says about itself in its head, when there is nothing else. */
function shellPreview(html: string, url: string): string {
  const document = openDocument(html);
  const read = (name: string): string =>
    document
      .querySelector(`meta[property="${name}"], meta[name="${name}"]`)
      ?.getAttribute('content')
      ?.trim() ?? '';
  const image = httpsUrl(read('og:image'), url);
  const title = read('og:title') || document.querySelector('title')?.textContent?.trim() || '';
  const description = read('og:description') || read('description');
  if (!title && !description) return '';
  return `${image ? `<figure><img src="${escapeHtml(image)}" alt=""></figure>` : ''}<p><strong>${escapeHtml(title)}</strong></p><p>${escapeHtml(description)}</p>`;
}

const FORBIDDEN = new Set([401, 403, 407, 451, 503]);
const CHALLENGE =
  /cf-chl-|challenge-platform|captcha-delivery|px-captcha|Just a moment\.\.\.|Access Denied<\/title>/i;

export async function page(input: string, theme?: string): Promise<PageSnapshot & { error?: string }> {
  const fail = (url: string, reason: string, preview?: string): PageSnapshot & { error: string } => ({
    ...errorPage(url, reason, theme, preview),
    error: reason
  });
  try {
    const { hash } = new URL(input);
    let url = await resolveNewsLink(input);
    let response = await requestPage(url, {
      accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/*;q=0.8,*/*;q=0.7',
      maxBytes: MAX_HTML,
      timeoutMs: 12_000
    });
    for (let hops = 0; hops < 2 && /html/.test(response.contentType); hops++) {
      const next =
        metaRefresh(response.text(), response.url) ?? englishEdition(response.text(), response.url);
      if (!next) break;
      response = await requestPage(next, { maxBytes: MAX_HTML, timeoutMs: 8000 });
    }
    url = response.url.includes('#') ? response.url : response.url + hash;
    const type = response.contentType.toLowerCase();
    const nonce = randomBytes(16).toString('base64');
    if (response.status === 429) return fail(url, 'busy');

    if (/^image\//.test(type)) {
      const name = decodeURIComponent(new URL(url).pathname.split('/').at(-1) ?? '');
      const body = `<div class="view"><img src="${escapeHtml(url)}" alt="${escapeHtml(name)}"></div>`;
      return { nonce, html: shell(body, { url, title: name }, nonce, 'dark') };
    }
    const looksHtml = /html/.test(type) || (!type && /^\s*<(!doctype|html)/i.test(response.text()));
    if (!looksHtml) {
      if (
        response.body.subarray(0, 2048).includes(0) ||
        !/^(text\/|application\/(json|.*\+json|xml|.*\+xml|javascript|yaml))/.test(type)
      )
        return fail(url, 'download');
      const name = new URL(url).pathname.split('/').at(-1) || hostOf(url);
      return {
        nonce,
        html: shell(
          `<pre>${escapeHtml(response.text().slice(0, 1_000_000))}</pre>`,
          { url, title: name },
          nonce,
          theme
        )
      };
    }

    let html = response.text();
    if (FORBIDDEN.has(response.status) || (CHALLENGE.test(html.slice(0, 60_000)) && html.length < 60_000))
      return fail(url, 'forbidden');
    html = await fill(html, url);
    if (isShell(html)) {
      const written = writtenOut(html, url);
      if (!written) return fail(url, 'needs-js', shellPreview(html, url));
      html = written;
    }
    const shown = mirrorHtml(html, url, nonce, response.status === 404 || response.status === 410);
    return { nonce, html: await dressed(shown, openDocument(shown), fontsAnnounced(html, url)) };
  } catch (error) {
    return fail(input, error instanceof MirrorError ? error.reason : 'unreachable');
  }
}
