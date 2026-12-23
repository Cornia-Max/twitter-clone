import { mirror } from '@/mirror';

interface Seen {
  title: string;
  lines: string[];
  error?: string;
  missing?: boolean;
}

/** What a page says, line by line, without its programs. */
export function readPage(html: string): Seen {
  const page = new DOMParser().parseFromString(html, 'text/html');
  const info = JSON.parse(page.querySelector('script[data-info]')?.getAttribute('data-info') ?? '{}') as {
    title?: string;
    error?: string;
    missing?: boolean;
  };
  for (const extra of page.querySelectorAll('script, style, noscript, template')) extra.remove();
  const lines: string[] = [];
  const walk = page.createTreeWalker(page.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const text = walk.currentNode.textContent?.replace(/\s+/g, ' ').trim();
    if (text && text.length > 1) lines.push(text);
  }
  return {
    title: info.title ?? page.title,
    lines,
    ...(info.error && { error: info.error }),
    ...(info.missing && { missing: true })
  };
}

/** Many sites answer an address they do not have with their front page, or with a page that says so. */
export function isMissing(there: Seen, front: Seen): boolean {
  if (there.missing) return true;
  if (there.error) return false;
  if (/\b(404|page not found|not found)\b/i.test(there.title)) return true;
  if (
    there.lines.length < 60 &&
    there.lines.some((line) => /^(404|page not found|this page (could not|can.t) be found)\b/i.test(line))
  )
    return true;
  // An empty page is one that its programs fill: nothing can be said about it from here.
  if (front.error || there.lines.length < 5 || there.title !== front.title) return false;
  const known = new Set(front.lines);
  return there.lines.filter((line) => known.has(line)).length > there.lines.length * 0.85;
}

const open = async (url: string): Promise<Seen> => readPage(await (await fetch(mirror.pageUrl(url))).text());

/** Whether the real site has no page at this address. In doubt it has one. */
export async function missingAt(host: string, path: string): Promise<boolean> {
  try {
    const [there, front] = await Promise.all([open(`https://${host}${path}`), open(`https://${host}/`)]);
    return isMissing(there, front);
  } catch {
    return false;
  }
}
