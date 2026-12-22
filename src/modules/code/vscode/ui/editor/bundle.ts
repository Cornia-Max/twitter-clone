import { dirname, normalizePath, vfs } from '@/kernel/vfs';
import { mimeOf } from '@/ui/mime';
import { currentText } from '../../engine/docs';
import type { Folder } from '../../engine/types';

/** Path on the volume of a relative address; those that start with a slash begin at the folder. Null outside of it. */
export function resolveIn(folder: Folder, from: string, href: string): string | null {
  const clean = decodeURIComponent(href);
  const parts = `${clean.startsWith('/') ? folder.root : dirname(from)}/${clean}`.split('/');
  const out: string[] = [];
  for (const part of parts)
    if (part === '..') {
      if (!out.length) return null;
      out.pop();
    } else if (part && part !== '.') out.push(part);
  const path = normalizePath(out.join('/'));
  return folder.root === '/' || path === folder.root || path.startsWith(`${folder.root}/`) ? path : null;
}

const isLocal = (href: string): boolean => !!href && !/^([a-z][a-z0-9+.-]*:|\/\/|#)/i.test(href);

async function dataUrl(folder: Folder, path: string): Promise<string | null> {
  const data = await vfs.read(folder.volume, path).catch(() => null);
  if (!data) return null;
  let binary = '';
  for (let i = 0; i < data.length; i += 0x8000)
    binary += String.fromCharCode(...data.subarray(i, i + 0x8000));
  return `data:${mimeOf(path)};base64,${btoa(binary)}`;
}
async function inlineCss(folder: Folder, path: string, css: string, depth = 0): Promise<string> {
  let out = css;
  for (const [whole, , quoted, bare] of css.matchAll(
    /(@import\s+)(?:url\()?["']([^"')]+)["']\)?[^;]*;|url\(\s*["']?([^"')]+)["']?\s*\)/g
  )) {
    const href = quoted ?? bare;
    const target = href && isLocal(href) && resolveIn(folder, path, href.replace(/[?#].*$/, ''));
    if (!target) continue;
    if (quoted) {
      const raw = depth < 4 ? await currentText(folder.volume, target).catch(() => '') : '';
      const nested = await inlineCss(folder, target, raw, depth + 1);
      out = out.replace(whole, () => nested);
    } else {
      const url = await dataUrl(folder, target);
      if (url) out = out.replaceAll(whole, () => `url("${url}")`);
    }
  }
  return out;
}

/** The page as one document: a closed frame cannot load files, so what it needs is put into it. */
export async function bundle(folder: Folder, path: string, html: string): Promise<string> {
  const page = new DOMParser().parseFromString(html, 'text/html');
  const local = (href: string | null): string | null =>
    href && isLocal(href) ? resolveIn(folder, path, href.replace(/[?#].*$/, '')) : null;
  for (const link of page.querySelectorAll('link[rel~=stylesheet][href]')) {
    const target = local(link.getAttribute('href'));
    const css = target && (await currentText(folder.volume, target).catch(() => null));
    if (!target || css === null) continue;
    const style = page.createElement('style');
    style.textContent = await inlineCss(folder, target, css);
    link.replaceWith(style);
  }
  for (const style of page.querySelectorAll('style'))
    style.textContent = await inlineCss(folder, path, style.textContent);
  for (const script of page.querySelectorAll('script[src]')) {
    const target = local(script.getAttribute('src'));
    const source = target && (await currentText(folder.volume, target).catch(() => null));
    if (typeof source !== 'string') continue;
    script.removeAttribute('src');
    // Scripts at the end of the body and deferred ones both expect the page to be there already.
    if (script.hasAttribute('defer') && script.getAttribute('type') !== 'module') page.body.append(script);
    script.textContent = source.replace(/<\/script/gi, '<\\/script');
  }
  for (const element of page.querySelectorAll(
    'img[src], source[src], video[src], audio[src], link[rel~=icon][href]'
  )) {
    const name = element.hasAttribute('src') ? 'src' : 'href';
    const target = local(element.getAttribute(name));
    const url = target && (await dataUrl(folder, target));
    if (url) element.setAttribute(name, url);
  }
  return `<!DOCTYPE html>\n${page.documentElement.outerHTML}`;
}
