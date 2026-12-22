import DOMPurify from 'dompurify';
import { newToken } from '@/kernel/ids';
import { PAGE_SCRIPT } from '@/mirror/server/page-script';
import { svgDataUrl } from '@/ui/safe-svg';

/** What all pages of an invented site share. */
export interface Shell {
  css: string;
  /** @font-face rules with the files inside. */
  fonts: string;
  header: string;
  footer: string;
  bodyClass: string;
  icon?: string;
  themeColor?: string;
}

/** What the author says about their own work, at the end of the document. */
export interface Colophon {
  name: string;
  about: string;
  facts: string[];
}

export interface Written {
  title: string;
  css: string;
  header: string;
  main: string;
  footer: string;
  bodyClass: string;
  icon?: string;
  themeColor?: string;
  colophon: Colophon;
}

const FORBIDDEN = [
  'script',
  'iframe',
  'object',
  'embed',
  'base',
  'link',
  'meta',
  'video',
  'audio',
  'source',
  'dialog'
];

/** Nothing in a style sheet may point outside the document. */
export const localCss = (css: string): string =>
  css
    .replace(/@import[^;]*;?/gi, '')
    .replace(/url\(\s*(['"]?)(?!\s*['"]?(?:#|data:image\/))[^)]*\)/gi, 'none')
    .replace(/<\/?style[^>]*>/gi, '');

function readColophon(html: string): Colophon {
  const [, json] = /<script[^>]*application\/json[^>]*>([\s\S]*?)<\/script/i.exec(html) ?? [];
  try {
    const { name, about, facts } = JSON.parse(json ?? '{}') as Partial<Record<keyof Colophon, unknown>>;
    return {
      name: typeof name === 'string' ? name.trim().slice(0, 80) : '',
      about: typeof about === 'string' ? about.trim().slice(0, 300) : '',
      facts: Array.isArray(facts)
        ? facts
            .filter((fact): fact is string => typeof fact === 'string')
            .map((fact) => fact.slice(0, 240))
            .slice(0, 12)
        : []
    };
  } catch {
    return { name: '', about: '', facts: [] };
  }
}

/** Takes a document written by Claude apart and leaves behind everything that could run, load or ask for secrets. */
export function takeApart(answer: string): Written {
  const start = answer.search(/<!doctype|<html|<head|<title|<style|<main|<header/i);
  const html = start > 0 ? answer.slice(start) : answer;
  const [, themeColor] =
    /<meta[^>]*name=["']?theme-color["']?[^>]*content=["']([^"']{3,30})["']/i.exec(html) ?? [];
  const [, title = ''] = /<title[^>]*>([\s\S]*?)<\/title/i.exec(html) ?? [];
  const page = DOMPurify.sanitize(html, {
    WHOLE_DOCUMENT: true,
    RETURN_DOM: true,
    FORBID_TAGS: FORBIDDEN,
    FORBID_ATTR: ['srcset', 'ping', 'formaction', 'action', 'method', 'target', 'autofocus'],
    ADD_ATTR: ['data-logo', 'data-sent', 'dominant-baseline']
  }) as HTMLElement;
  const css = [...page.querySelectorAll('style')].map((style) => {
    style.remove();
    return localCss(style.textContent ?? '');
  });
  for (const field of page.querySelectorAll(
    'input[type="password" i], input[type="file" i], input[type="hidden" i]'
  ))
    field.remove();
  for (const picture of page.querySelectorAll('img'))
    if (!/^data:image\//i.test(picture.getAttribute('src') ?? '')) picture.remove();
  const logo = page.querySelector('svg[data-logo]');
  const body = page.querySelector('body') ?? page;
  const header = body.querySelector(':scope > header, header');
  const footer = [...body.querySelectorAll('footer')].at(-1);
  const main = body.querySelector('main');
  const parsed = new DOMParser().parseFromString(title, 'text/html');
  return {
    title: parsed.body.textContent?.trim().slice(0, 160) ?? '',
    css: css.join('\n').trim(),
    header: header && !main?.contains(header) ? header.outerHTML : '',
    main: main?.outerHTML ?? '',
    footer: footer && !main?.contains(footer) ? footer.outerHTML : '',
    bodyClass: body.getAttribute('class') ?? '',
    icon: (logo && svgDataUrl(logo.outerHTML)) || undefined,
    themeColor: themeColor?.trim(),
    colophon: readColophon(html)
  };
}

export const escapeHtml = (text: string): string =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Header and footer were written for the front page: elsewhere '#visit' means that section there. */
export const elsewhere = (html: string, main: string): string =>
  html.replace(/href="#([^"]+)"/g, (link: string, id: string) =>
    main.includes(`id="${id}"`) ? link : `href="/#${id}"`
  );

/** One page as a document for the sandbox: no network, no scripts but the one that hands clicks to the browser. */
export function documentOf(
  shell: Shell,
  page: { url: string; title: string; css: string; main: string; hash?: string }
): string {
  const nonce = newToken('n', 20);
  const policy = `default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; script-src 'nonce-${nonce}'; form-action 'none'; base-uri 'none'`;
  const info = {
    url: page.url,
    hash: page.hash,
    title: page.title,
    icon: shell.icon,
    themeColor: shell.themeColor,
    forms: true
  };
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${escapeHtml(policy)}"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><title>${escapeHtml(page.title)}</title><script nonce="${nonce}" data-info="${escapeHtml(JSON.stringify(info))}">${PAGE_SCRIPT}</script><style>${shell.fonts}</style><style>${shell.css}</style>${page.css ? `<style>${page.css}</style>` : ''}</head><body class="${escapeHtml(shell.bodyClass)}">${elsewhere(shell.header, page.main)}${page.main}${elsewhere(shell.footer, page.main)}</body></html>`;
}
