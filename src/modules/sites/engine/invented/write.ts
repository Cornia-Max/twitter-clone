import { brain, BrainError } from '@/brain';
import { worldBrief } from '@/world/brief';
import { takeApart } from './shell';
import type { Written } from './shell';

const RULES = `The person or company the site belongs to exists only in this world. Everything you are told about them is true; the site never contradicts it.
- Never on the site: real companies, real people or real customers as partners, clients or quotes; awards, certificates or numbers nobody gave you; other people's trademarks; sign-in, passwords, card fields, downloads. Phone numbers are 555-01xx, mail addresses end with the site's own host.
- What such a site ordinarily says you may decide yourself (what exactly they offer, prices, opening hours, how they work, small stories), concrete and in the owner's tone, uneven like real writing. No slogans that would fit any company, no "Welcome to", no lorem ipsum, no "coming soon".
- Links lead only to pages of this site, as addresses from the root ('/pricing', '/notes/first-winter'), to '#id' on the same page, or mailto: at the site's own host. The pages behind them are written when somebody goes there.
- A form, where one belongs: <form> with a <label> and a name for every field, a submit button, and inside the form <p data-sent hidden> with what the site says after sending.
- No scripts, no external files, no <img>. A picture is inline SVG drawn for this site, or CSS, or there is none: a plain page beats a page with stand-ins for photos.`;

const COLOPHON = `Before </body>: <script type="application/json">{"name":"…","about":"one plain sentence","facts":["…"]}</script> with the name of the site's owner as the site writes it and 3 to 10 facts the site now states about them (offers with prices, places, dates, names, promises), so that later pages agree.`;

const HOME = `You design and write the home page of a small part of the web. Answer with one complete HTML document and nothing else.
First decide for yourself who made this site, when, and with how much money and taste: an engineer's bare page from ten years ago, a studio with opinions, a practice whose nephew did it in 2014, a start-up with one good designer, a workshop with its phone number in the largest type. Then build exactly that. Palette, type, density, order of sections and tone follow from it; somebody who sees two of your sites must not guess that they have the same author.
What gives a generated page away, and never appears: a centred hero over a gradient, rows of three cards with icons, counters, testimonials, "Trusted by", emoji, purple, pill badges above headings, everything in rounded boxes with soft shadows, Inter for everything.
${RULES}
How it is built:
- <head>: <title>, <meta name="theme-color">, one <style>. 90 to 170 lines of CSS that later pages can live on: colours as custom properties in :root; h1 to h3, p, a, lists, table, blockquote, code, form, input, textarea, select, button, a text column; few class names with plain meanings; one @media (max-width: 640px) in which nothing is wider than the screen and the navigation still works.
- Type: up to two families from Google Fonts by name with a fitting stack behind them, or system fonts when that suits the owner. No @import.
- <body> holds <header>, <main>, <footer> and nothing beside them. The header has the owner's mark as <svg data-logo viewBox="…">, simple enough for 24 pixels, with its own fill colours, never currentColor, next to the name; and 3 to 6 links. Header and footer stand on every page of the site.
- The page has as much on it as this owner would put there, 150 to 700 words.
${COLOPHON}`;

const PAGE = `You write one more page of a website that already exists, in its design and its voice. Answer with <title>, a <style> only if the page needs a few rules the site does not have yet, <main>…</main> and the closing script, nothing else. No header and no footer: the site adds them.
Use the classes, custom properties and element styles of <css> as <home> uses them. The page belongs to this site at first glance and still has its own order: a price list is a table or a list, a story is text, contact is short.
${RULES}
- It says what the link that led here promises, 80 to 600 words.
- If you are told that nothing on the site links to this address and the site would hardly have such a page, answer with MISSING in the first line and then <title> and <main> of the page this site shows for a wrong address.
${COLOPHON.replace('Before </body>', 'At the end')}`;

const clean = (text: string): string => text.replace(/^```(?:html)?\s*|\s*```\s*$/g, '');

/** Hears of a page while it is being written. */
export type OnDraft = (page: Written) => void;

const DRAFT_EVERY_MS = 600;
/** Behind one of these a page can be cut without leaving something half drawn. */
const CLOSED = /<\/(?:p|h[1-6]|ul|ol|dl|table|figure|blockquote|section|article|form|header|footer|main)>/gi;

/** Shows what is readable of an answer that is still coming in. */
function draftsOf(onDraft: OnDraft): (delta: string) => void {
  let soFar = '';
  let last = 0;
  return (delta) => {
    soFar += delta;
    if (Date.now() - last < DRAFT_EVERY_MS || !/<main\b/i.test(soFar)) return;
    const end = [...soFar.matchAll(CLOSED)].at(-1);
    if (!end) return;
    last = Date.now();
    const page = takeApart(clean(soFar.slice(0, end.index + end[0].length)));
    if (page.main.replace(/<[^>]+>/g, '').trim().length > 60) onDraft(page);
  };
}

/** Writes once, and once more when what came back is not a page. */
async function write(
  task: string,
  system: string,
  prompt: string,
  maxTokens: number,
  good: (page: Written) => boolean,
  onDraft?: OnDraft
): Promise<{ page: Written; missing: boolean }> {
  for (let turn = 0; ; turn++) {
    const onDelta = turn || !onDraft ? undefined : draftsOf(onDraft);
    const answer = clean(await brain.text({ task, lane: 'live', system, prompt, maxTokens, onDelta }));
    const page = takeApart(answer);
    if (good(page)) return { page, missing: /^\s*MISSING\b/.test(answer) };
    if (turn) throw new BrainError('bad_output', 'The site sent an empty page.');
  }
}

/** The first visit to a site: its whole look and its front page. */
export const writeHome = (host: string, facts: string, onDraft?: OnDraft): Promise<Written> =>
  write(
    'sites.home',
    HOME,
    [worldBrief({ only: [], news: 0 }), `<host>${host}</host>`, `<owner>\n${facts}\n</owner>`].join('\n'),
    10_000,
    ({ main, css, header }) => main.length > 200 && css.length > 400 && !!header,
    onDraft
  ).then(({ page }) => page);

export interface PageBrief {
  host: string;
  path: string;
  facts: string;
  /** What the site has said about its owner so far. */
  said: string[];
  css: string;
  header: string;
  home: string;
  /** Words of the links that lead here; empty when the address was typed. */
  links: string[];
  /** Finished words of an announcement that only have to be set. */
  text?: { title: string; body: string; at: string };
}

export function writePage(brief: PageBrief, onDraft?: OnDraft): Promise<{ page: Written; missing: boolean }> {
  const { host, path, facts, said, css, header, home, links, text } = brief;
  return write(
    'sites.subpage',
    PAGE,
    [
      worldBrief({ only: [], news: 0 }),
      `<owner>\n${facts}\n</owner>`,
      said.length && `<site_says>\n${said.map((line) => `- ${line}`).join('\n')}\n</site_says>`,
      `<css>\n${css.slice(0, 9000)}\n</css>`,
      `<header_of_site>\n${header.replace(/<svg[\s\S]*?<\/svg>/g, '').slice(0, 1200)}\n</header_of_site>`,
      `<home>\n${home.replace(/<svg[\s\S]*?<\/svg>/g, '<svg/>').slice(0, 5000)}\n</home>`,
      text &&
        `<text title="${text.title}" date="${text.at}">\n${text.body}\n</text>\nSet this text word for word; it is an announcement of the owner.`,
      `Address: https://${host}${path}`,
      !text &&
        (links.length
          ? `Links that lead here: ${links.map((words) => `"${words}"`).join(', ')}`
          : 'Nothing on the site links to this address; the visitor typed it.')
    ]
      .filter(Boolean)
      .join('\n'),
    6000,
    ({ main }) => main.replace(/<[^>]+>/g, '').trim().length > 20,
    onDraft
  );
}
