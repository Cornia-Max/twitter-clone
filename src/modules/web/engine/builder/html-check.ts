import { normalizePath } from '@/kernel/vfs';
import { position } from '../scan';

/** Light reading of HTML source by pattern: enough to find what a page refers to, with line numbers. */

const local = (ref: string): boolean => !!ref && !/^(?:[a-z][a-z0-9+.-]*:|\/\/|#|%|\{)/i.test(ref);

const attributes = (tag: string): Record<string, string> => {
  const found: Record<string, string> = {};
  for (const [, name, , double, single, bare] of tag.matchAll(
    /([\w:-]+)(\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g
  ))
    found[name.toLowerCase()] = double ?? single ?? bare ?? '';
  return found;
};

function* tags(
  html: string,
  names: string
): Generator<{ name: string; attrs: Record<string, string>; at: number }> {
  const clean = html.replace(/<!--[\s\S]*?-->/g, (comment) => comment.replace(/[^\n]/g, ' '));
  for (const match of clean.matchAll(new RegExp(`<(${names})\\b((?:"[^"]*"|'[^']*'|[^'">])*)>`, 'gi')))
    yield { name: match[1].toLowerCase(), attrs: attributes(match[2]), at: match.index };
}

/** Module scripts and local stylesheets of a page: what Vite uses as entry points. */
export function moduleEntries(html: string, page: string): { scripts: string[]; styles: string[] } {
  const folder = normalizePath(`${page}/..`);
  const scripts: string[] = [];
  const styles: string[] = [];
  for (const { name, attrs } of tags(html, 'script|link')) {
    const ref = attrs.src ?? attrs.href ?? '';
    if (!local(ref)) continue;
    const path = normalizePath(ref.split('?')[0], folder);
    if (name === 'script' && attrs.type === 'module') scripts.push(path);
    if (name === 'link' && attrs.rel === 'stylesheet') styles.push(path);
  }
  return { scripts, styles };
}

/** Problems a visitor would run into: references to files that are not there, unclosed scripts and styles. */
export function checkHtml(page: string, html: string, exists: (path: string) => boolean): string[] {
  const problems: string[] = [];
  const folder = normalizePath(`${page}/..`);
  const missing = new Set<string>();
  for (const { name, attrs, at } of tags(html, 'script|link|img|source|video|audio|iframe|a')) {
    const ref = (name === 'link' || name === 'a' ? attrs.href : attrs.src)?.trim();
    if (!ref || !local(ref) || (name === 'link' && !/stylesheet|icon|manifest|preload/.test(attrs.rel ?? '')))
      continue;
    const path = normalizePath(decodeURI(ref.split(/[?#]/)[0] || page), folder);
    if (path.startsWith('/api/') || path === '/api' || missing.has(path)) continue;
    const found = [path, `${path}.html`, path === '/' ? '/index.html' : `${path}/index.html`].some(exists);
    if (found) continue;
    missing.add(path);
    problems.push(
      `${page.slice(1)}:${position(html, at).line} refers to ${ref}, which is not in this deployment (404)`
    );
  }
  for (const name of ['script', 'style', 'title', 'textarea']) {
    const open = html.match(new RegExp(`<${name}\\b`, 'gi'))?.length ?? 0;
    const close = html.match(new RegExp(`</${name}\\s*>`, 'gi'))?.length ?? 0;
    if (open > close)
      problems.push(`${page.slice(1)}: <${name}> is never closed, the rest of the page will not show`);
  }
  return problems;
}
