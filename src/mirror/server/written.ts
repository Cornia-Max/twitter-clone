import { marked } from 'marked';
import { openDocument } from './dom';

/*
 * Some documentation (Google's Gemini API since late 2026) arrives as an empty page for its programs and carries the
 * whole text once more, in Markdown, for browsers without scripts. That text is what we can show.
 */

const STYLE = `:root{color-scheme:light dark;--ink:#1f1f1f;--soft:#5f6368;--line:#dadce0;--sheet:#fff;--tint:#f1f3f4;--link:#0b57d0}
@media (prefers-color-scheme:dark){:root{--ink:#e3e3e3;--soft:#a8abae;--line:#3c4043;--sheet:#131314;--tint:#1e1f20;--link:#a8c7fa}}
*{box-sizing:border-box}body{margin:0;background:var(--sheet);color:var(--ink);font:16px/1.65 "Google Sans Text","Google Sans",Roboto,"Segoe UI",Arial,sans-serif;overflow-wrap:break-word}
.top{display:flex;align-items:center;gap:10px;padding:14px 20px;border-bottom:1px solid var(--line);font-weight:500}.top img{width:24px;height:24px}.top a{color:inherit;text-decoration:none}
main{max-width:860px;margin:0 auto;padding:24px 20px 64px}h1{font-size:32px;line-height:1.25;font-weight:500;margin:8px 0 20px}h2{font-size:24px;line-height:1.3;font-weight:500;margin:40px 0 12px;padding-top:8px}h3{font-size:19px;font-weight:500;margin:28px 0 8px}
p,ul,ol{margin:0 0 14px}a{color:var(--link)}code{background:var(--tint);border-radius:4px;padding:1px 5px;font:.88em "Roboto Mono",ui-monospace,monospace}pre{background:var(--tint);border-radius:8px;padding:14px;overflow:auto}pre code{padding:0;background:none}
blockquote{margin:0 0 16px;padding:12px 16px;border-radius:8px;background:var(--tint)}blockquote>:last-child{margin:0}
.wide{overflow-x:auto;margin:0 0 20px}table{border-collapse:collapse;width:100%;font-size:14px}th,td{border-bottom:1px solid var(--line);padding:9px 12px;text-align:left;vertical-align:top}th p,td p{margin:0}thead th{background:var(--tint);font-weight:500}img{max-width:100%;height:auto}`;

const escape = (text: string): string =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** The page as it was written for readers without scripts, or nothing when it has no such text. */
export function writtenOut(html: string, url: string): string | undefined {
  if (!/<noscript[^>]*>\s*<pre/i.test(html)) return undefined;
  const document = openDocument(html);
  const texts = [...document.querySelectorAll('noscript')].map((noscript) => {
    const pre = noscript.querySelector('pre');
    if (pre) return pre.textContent ?? '';
    return openDocument(`<body>${noscript.textContent ?? ''}</body>`).querySelector('pre')?.textContent ?? '';
  });
  const text = texts.reduce((a, b) => (b.length > a.length ? b : a), '').trim();
  if (text.length < 300 || !/^#{1,3} \S/m.test(text)) return undefined;

  const words = text
    // A note for programs that read documentation, not for people.
    .replace(/^> ## AI Agent Context\n(?:>.*\n)*/, '')
    .replace(/^(#{1,6}) (.*?)\s*\{#([\w.-]+)\}\s*$/gm, '<a id="$3"></a>\n\n$1 $2');
  const title = document.querySelector('title')?.textContent?.trim() ?? '';
  const { origin, hostname } = new URL(url);
  const icon = document.querySelector('link[rel~="icon" i]')?.getAttribute('href');
  const name = /[|\u2013\u2014-]\s*([^|\u2013\u2014-]+)$/.exec(title)?.[1]?.trim() || hostname;
  const page = openDocument(
    `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)}</title>${icon ? `<link rel="icon" href="${escape(icon)}">` : ''}<style>${STYLE}</style></head><body><header class="top"><a href="${escape(origin)}/">${escape(name)}</a></header><main>${marked.parse(words, { async: false, gfm: true })}</main></body></html>`
  );
  for (const table of [...page.querySelectorAll('main table')]) {
    const wide = page.createElement('div');
    wide.className = 'wide';
    table.replaceWith(wide);
    wide.append(table);
  }
  return `<!DOCTYPE html>${page.documentElement.outerHTML}`;
}
