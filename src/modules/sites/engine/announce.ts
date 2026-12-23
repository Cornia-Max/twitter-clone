import { z } from 'zod';
import { brain } from '@/brain';
import { clock } from '@/kernel/clock';
import { getActor } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { recall } from '@/world/journal';
import { mayChange, pageAt, placeOf, publishPage, siteOf } from '@/world/sites';
import { isByline, namesPeople } from './authors';
import { DATE, dissect, leadsElsewhere } from './article';
import { labelOf, PageView } from './dom';
import { outlineOf } from './outline';
import { makePictures } from './pictures';
import { escapeText, planOf, unitOf } from './plan';
import { selectorOf } from './selectors';
import { openStudio } from './studio';
import { folderFor, newsroomOf, preferArticle } from './templates';
import type { ArticleParts } from './article';
import type { Outline } from './outline';
import type { Draft, Plan, PlanContext } from './plan';
import type { Studio } from './studio';
import type { Id, Ms } from '@/contracts/common';
import type { PageEdit, SiteImage, SiteLook, SitePage } from '@/contracts/sites';
import type { Lane } from '@/brain';

export interface PageOrder {
  host: string;
  byId: Id;
  brief: string;
  kind?: SitePage['kind'];
  heroUrl?: string;
  /** Marks of the partners it is about, set above the text. */
  logos?: SiteImage[];
  /** Where it goes, on a site whose articles are other people's: '/partners/'. It is then set plainly. */
  folder?: string;
  /** The same for a page that is no news but looks like their articles. */
  under?: string;
  headlineId?: Id;
  /** A page that stays, like '/integrations', at this address. `now`: what it says already. */
  standing?: { url: string; now?: { title: string; body: string } };
  lane?: Lane;
  /** When it went online, for what happened during an absence. */
  at?: Ms;
}

const SYSTEM = `You are the communications team of an organisation and publish one page on its own website: an announcement, a product page or a notice. It appears in the layout of an article that is already there; your words replace all of its words.
- Write as this organisation writes: the example shows its tone, sentence length and how much it explains. An organisation that posts three dry sentences does not write a hymn now. Bad news is short, precise and says what happens next.
- Only facts from the brief and the supplied facts. No invented numbers, dates, customers, prices or quotes; no words put into anybody's mouth. If little is known, the page is short.
- body is Markdown: paragraphs, ## headings where the length calls for them, lists where the content is a list, links only to addresses you were given. 80 to 350 words. It does not repeat the title and does not start with a greeting.
- title: as long as their titles are, in their capitalisation. slug: 2 to 6 words, lower case, hyphens.
- around lists what stands above, beside and below the text, by number. In changes give every one that speaks about the old article its new words: date (today, written the same way), category, subtitle, reading time, author. There is no personal author: put the organisation's name or remove it. remove what makes no sense for the new page. Leave alone what belongs to the site as a whole.
- teaser: one sentence for the list of news.`;

const STANDING = `This is no news. It is a page of the site that stays, at the address given, and visitors come back to it: a list of integrations or partners, a price list, terms.
- title: the name of the page as it would stand in the menu ("Integrations"), never a sentence. slug is ignored.
- body: one plain sentence that says what the page is, then what it holds. In a list every entry is a ### heading with the name, linked to its address where one is given, and below it one or two sentences about what it does with your product. No date, no thanks, no "we are pleased". Only entries and facts you were given: a list may well have a single entry. There is no lower limit for its length.
- <page_now> is what it says today. Keep all of that word for word, in the same order, and change only what the brief changes.
- Category, date, reading time and author around the text belong to an article: remove them.`;

const Changes = z.array(z.object({ ref: z.number(), text: z.string().nullable(), remove: z.boolean() }));
const Words = z.object({ title: z.string(), slug: z.string(), teaser: z.string(), body: z.string() });
type PageWords = z.infer<typeof Words>;

const slugOf = (text: string): string =>
  text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 70)
    .replace(/-+$/, '');

interface Template {
  studio: Studio;
  view: PageView;
  parts: ArticleParts;
  around: Outline;
}

/** Few enough things around the text to give each of them new words. */
const SIMPLE = 24;

/** One of their articles, open and taken apart; the caller closes the studio. */
async function openTemplate(host: string, articles: string[]): Promise<Template | null> {
  let best: Template | null = null;
  for (const url of articles.slice(0, 4)) {
    const studio = await openStudio(url).catch(() => null);
    if (!studio) continue;
    const view = studio.error ? null : new PageView(await studio.inspect());
    const parts = view && dissect(view);
    const found = view && parts && { studio, view, parts, around: aroundOf(view, parts) };
    if (!found || (best && best.around.refs.size <= found.around.refs.size)) {
      studio.close();
      continue;
    }
    best?.studio.close();
    best = found;
    if (found.around.refs.size <= SIMPLE) break;
  }
  if (best) preferArticle(host, best.studio.url);
  return best;
}

function aroundOf(view: PageView, parts: ArticleParts): Outline {
  const last = view.box(parts.units.at(-1)!);
  const end = last.y + last.height;
  return outlineOf(view, (element) => {
    const { y, height } = view.box(element);
    return (
      parts.units.includes(element) ||
      parts.extra.includes(element) ||
      element === parts.hero ||
      element.matches('nav, footer, form, [role="navigation"], body > header') ||
      // Teasers beside the text; date and author can stand there too.
      (element.localName === 'aside' && labelOf(element).length > 150 && leadsElsewhere(element)) ||
      (height > 0 && y > end + 500) ||
      // The bar at the top of the window.
      (height > 0 && y + height < Math.min(110, view.box(parts.title).y))
    );
  });
}

type Leftover = { ref: number; element: Element; what: 'title' | 'date' | 'author' | 'subtitle' };

/** What still speaks about the old article. `handled` holds what got new words or was taken out. */
function leftovers({ parts, around, view }: Template, handled: Element[], by: string): Leftover[] {
  const old = labelOf(parts.title);
  const found: Leftover[] = [];
  const top = view.box(parts.units[0]).y + 260;
  for (const [ref, element] of around.refs) {
    if (element.contains(parts.title) || parts.title.contains(element)) continue;
    if (parts.units.some((unit) => element.contains(unit))) continue;
    if (handled.some((one) => one.contains(element) || element.contains(one))) continue;
    const words = labelOf(element);
    const box = view.box(element);
    const portrait =
      element.localName === 'img' &&
      Math.abs(box.width - box.height) < 4 &&
      box.width >= 14 &&
      box.width <= 150 &&
      (/avatar|portrait|headshot|photo of/i.test(words) || box.y < top);
    const near = box.y > view.box(parts.title).y - 260 && box.y < top;
    if (portrait || isByline(element) || (near && namesPeople(element, by)))
      found.push({ ref, element, what: 'author' });
    else if (around.leaves(element).length !== 1) continue;
    else if (words.length > 8 && words === old) found.push({ ref, element, what: 'title' });
    else if (words.length < 60 && DATE.test(words) && box.y < top) found.push({ ref, element, what: 'date' });
    else if (words.length > 40 && box.y > view.box(parts.title).y && box.y < top - 260)
      found.push({ ref, element, what: 'subtitle' });
  }
  return found;
}

const READING = /^(\D{0,20})\d{1,3}(\s*-?\s*min(?:ute)?s?\b\.?(?:\s+(?:read|reading time))?)$/i;

/** "8 minute read" counts the words of the old article. */
function readingTimes(
  { view, parts }: Template,
  body: string,
  standing: boolean,
  handled: Element[],
  where: (element: Element) => Pick<PageEdit, 'selector' | 'was'>
): PageEdit[] {
  const minutes = Math.max(1, Math.round(body.split(/\s+/).length / 220));
  return [...view.body.querySelectorAll('span, p, div, time, li, small')].flatMap((element) => {
    const found = !element.children.length && READING.exec(labelOf(element));
    if (!found || Math.abs(view.box(element).y - view.box(parts.title).y) > 700) return [];
    if (handled.some((one) => one.contains(element))) return [];
    handled.push(element);
    return [
      standing
        ? { ...where(element), op: 'remove' as const, value: '' }
        : { ...where(element), op: 'text' as const, value: `${found[1]}${minutes}${found[2]}` }
    ];
  });
}

const COMPLAINT: Record<Leftover['what'], string> = {
  title: 'still carries the old title.',
  subtitle: 'still says what the old article was about. Give it new words or remove it.',
  date: 'still shows the date of the old article.',
  author: 'still shows an author of the old article. Remove the box around the name and portrait.'
};

async function layOut(
  template: Template,
  words: PageWords,
  changes: z.infer<typeof Changes>,
  order: PageOrder
): Promise<{ edits: PageEdit[]; problems: string[]; left: Leftover[] }> {
  const { view, parts, around, studio } = template;
  const where = (element: Element): Pick<PageEdit, 'selector' | 'was'> => {
    const was = labelOf(element).slice(0, 200);
    return { selector: selectorOf(element, view.body), ...(was && { was }) };
  };
  const { look } = view.seen;
  const context: PlanContext = {
    view,
    untouched: view,
    outline: around,
    url: studio.url,
    look,
    imageIds: ['H'],
    links: []
  };
  const own = changes.filter(({ ref }) => {
    const element = around.refs.get(ref);
    return element && !element.contains(parts.title) && !parts.title.contains(element);
  });
  const nothing: Plan = { edits: [], jobs: [], problems: [], shown: [], copies: [] };
  const design: Draft = {
    edits: own.map(({ ref, text, remove }) => ({
      copy: null,
      side: 'after' as const,
      parts: [{ ref, text, remove, link: null, image: null }]
    })),
    bar: null,
    partners: null
  };
  const plan = own.length ? planOf(design, context) : nothing;
  const edits = [...plan.edits];
  const handled = own.flatMap(({ ref, remove, text }) => {
    const element = around.refs.get(ref);
    // Words that still hold the old ones changed nothing.
    return element && (remove || (text && !text.includes(labelOf(element) || text)))
      ? [remove ? unitOf(element, around) : element]
      : [];
  });
  edits.push({ ...where(parts.title), op: 'text', value: words.title });
  edits.push(...readingTimes(template, words.body, !!order.standing, handled, where));
  if (parts.hero && order.heroUrl && view.box(parts.hero).height > 8) {
    const spot: PageEdit = { ...where(parts.hero), op: 'image', value: '' };
    const image = { url: order.heroUrl, alt: words.title };
    const job = { image: 'H', kind: 'cover' as const, target: parts.hero, neighbours: [parts.hero] };
    const put = (value: string, size: [number, number], alt: string): void =>
      void Object.assign(spot, { value, size, alt, fit: 'cover' });
    await makePictures([{ ...job, put }], new Map([['H', image]]), view, look);
    if (spot.value) edits.push(spot);
  }
  // The old picture shows something else.
  if (parts.hero && !edits.some(({ op }) => op === 'image'))
    edits.push({ ...where(parts.hero), op: 'remove', value: '' });
  const html = `${await marksOf(order.logos, view, look, parts.units[0])}${parts.typeset(words.body)}`;
  const [first, ...rest] = parts.units;
  if (parts.whole && first.parentElement && first.parentElement !== view.body)
    edits.push({ selector: selectorOf(first.parentElement, view.body), op: 'html', value: html });
  else {
    edits.push({ selector: selectorOf(first, view.body), op: 'before', value: html });
    for (const unit of [first, ...rest])
      edits.push({ selector: selectorOf(unit, view.body), op: 'remove', value: '' });
  }
  for (const extra of parts.extra) edits.push({ ...where(extra), op: 'remove', value: '' });
  const done = await studio.apply(edits.map((edit) => ({ ...edit, group: 'page' })));
  const after = new PageView(await studio.inspect());
  const left = leftovers(template, handled, getActor(order.byId)?.name ?? order.host);
  const problems = [...plan.problems, ...left.map(({ ref, what }) => `${ref} ${COMPLAINT[what]}`)];
  if (!labelOf(after.body).includes(words.title.replace(/\s+/g, ' ').trim()))
    problems.push('The title does not show.');
  if (after.seen.overflow > view.seen.overflow + 4) problems.push('The page became wider than the window.');
  return { edits: edits.filter((_, i) => done[i]), problems, left };
}

/** The partners' marks in one line above the text, made the way the web team makes them for a row of logos. */
async function marksOf(
  logos: SiteImage[] = [],
  view: PageView,
  look: SiteLook,
  target: Element
): Promise<string> {
  const made: string[] = [];
  for (const image of logos.slice(0, 3)) {
    const put = (url: string, [width, height]: [number, number], alt: string): void =>
      void made.push(
        `<img src="${url}" alt="${escapeText(alt)}" width="${width}" height="${height}" style="display:inline-block;width:${width}px;height:${height}px;max-width:80%;object-fit:contain">`
      );
    const job = { image: 'L', kind: 'logo' as const, target, neighbours: [], put };
    await makePictures([job], new Map([['L', image]]), view, look);
  }
  return made.length
    ? `<div style="display:flex;flex-wrap:wrap;align-items:center;gap:16px 28px;margin:0 0 28px">${made.join('')}</div>`
    : '';
}

function promptFor(order: PageOrder, sample: string, around: string, notes: string[] = []): string {
  const by = getActor(order.byId);
  const company = siteOf(order.byId) ?? order.host;
  return [
    worldBrief({ only: [], news: 0, at: order.at }),
    `<organisation>\n${by?.name ?? order.host}, ${company}${by?.bio ? `. ${by.bio.slice(0, 300)}` : ''}\n</organisation>`,
    `<facts>\n${recall({ actorId: order.byId, about: order.brief, limit: 5 }).join('\n')}\n</facts>`,
    `<brief kind="${order.kind ?? 'announcement'}">\n${order.brief.slice(0, 2400)}\n</brief>`,
    sample && `<example>\n${sample}\n</example>`,
    around && `<around>\n${around}\n</around>`,
    order.standing && `<address>${order.standing.url}</address>\n${STANDING}`,
    order.standing?.now &&
      `<page_now>\n# ${order.standing.now.title}\n${order.standing.now.body}\n</page_now>`,
    ...notes
  ]
    .filter(Boolean)
    .join('\n');
}

/** Writes a page and puts it on their site, set in the type of one of their real articles. */
export async function announcePage(
  order: PageOrder
): Promise<{ page: SitePage; teaser: string } | { error: string }> {
  const { host } = placeOf(order.host);
  const allowed = mayChange(order.byId, host);
  if (allowed !== true) return { error: allowed };
  const room = order.folder ? null : await newsroomOf(host).catch(() => null);
  const template = room ? await openTemplate(host, room.articles) : null;
  try {
    const lane = order.lane ?? 'react';
    let words: PageWords;
    let edits: PageEdit[] | undefined;
    if (template) {
      const ask = (notes?: string[]) =>
        brain.json({
          task: 'sites.page',
          lane,
          system: SYSTEM,
          prompt: promptFor(
            order,
            `${labelOf(template.parts.title)}\n${template.parts.sample}`,
            template.around.text,
            notes
          ),
          schema: Words.extend({ changes: Changes })
        });
      let answer = await ask();
      let result = await layOut(template, answer, answer.changes, order);
      if (result.problems.length) {
        const second = await ask([
          `<first_try>\n${JSON.stringify(answer)}\n</first_try>`,
          `<problems>\n${result.problems.join('\n')}\nAnswer again, complete, with these solved.\n</problems>`
        ]);
        const better = await layOut(template, second, second.changes, order);
        if (better.problems.length <= result.problems.length) [answer, result] = [second, better];
        // Nobody may stand as author of something they never wrote, whatever the answer was.
        result.edits.unshift(...withoutOldAuthors(result.left, template, order.at));
      }
      words = answer;
      edits = result.edits;
    } else {
      const list = await brain.json({
        task: 'sites.page',
        lane,
        system: SYSTEM,
        prompt: promptFor(order, '', '', [
          '<around>\nNothing: the page has only a title and the text.\n</around>'
        ]),
        schema: Words
      });
      words = list;
    }
    const folder =
      template && room && !order.under
        ? folderFor(room, template.studio.url)
        : `https://${host}${order.folder ?? order.under ?? '/news/'}`;
    const slug = slugOf(words.slug) || slugOf(words.title) || 'announcement';
    let url = order.standing?.url ?? new URL(slug, folder).href;
    for (let n = 2; !order.standing && pageAt(url); n++) url = new URL(`${slug}-${n}`, folder).href;
    const page = publishPage({
      url,
      title: words.title.trim(),
      kind: order.kind ?? 'announcement',
      byId: order.byId,
      publishedAt: order.at,
      body: words.body.trim(),
      heroUrl: order.heroUrl,
      ...(order.logos?.length && { logos: order.logos }),
      headlineId: order.headlineId,
      ...(template && { templateUrl: template.studio.url, edits, look: lookOf(template) })
    });
    return { page, teaser: words.teaser };
  } finally {
    template?.studio.close();
  }
}

function withoutOldAuthors(left: Leftover[], template: Template, at = clock.now()): PageEdit[] {
  const { body } = template.view;
  const today = new Date(at).toLocaleDateString('en-US', { dateStyle: 'long' });
  const cards = new Set(
    left
      .filter(({ what }) => what === 'author' || what === 'subtitle')
      .map(({ element, what }) => (what === 'author' ? cardOf(element, template) : element))
  );
  return [
    ...left
      .filter(({ what }) => what === 'date')
      .map(({ element }): PageEdit => ({ selector: selectorOf(element, body), op: 'text', value: today })),
    ...[...cards].map((card): PageEdit => ({ selector: selectorOf(card, body), op: 'remove', value: '' }))
  ];
}

/** Portrait, name and job of an author stand in one box. */
function cardOf(element: Element, { parts, around }: Template): Element {
  let card = element;
  for (let up = element.parentElement; up && !up.contains(parts.title); up = up.parentElement) {
    if (around.leaves(up).length > 4 || parts.units.some((unit) => up.contains(unit) || unit.contains(up)))
      break;
    card = up;
  }
  return card;
}

const lookOf = ({ view }: Template): SiteLook => view.seen.look;
