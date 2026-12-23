import { labelOf } from './dom';
import { inkOn } from './pixels';
import { selectorOf, selectorWithin } from './selectors';
import type { PageView } from './dom';
import type { Outline } from './outline';
import type { PageEdit, SiteLook } from '@/contracts/sites';

/** What a web team writes down: elements by their number in the outline. */
export interface Draft {
  edits: {
    /** Number of the element to put there a second time; null to change what is there. */
    copy: number | null;
    side: 'before' | 'after';
    parts: DraftPart[];
  }[];
  bar: { text: string; linkText: string | null; link: string | null } | null;
  partners: { below: number; text: string; images: string[] } | null;
}
export interface DraftPart {
  ref: number;
  text: string | null;
  link: string | null;
  image: string | null;
  remove: boolean;
  /** CSS declarations, only where the brief asks for another look. */
  style?: string | null;
}

/** A picture that still has to be made to fit its place. */
export interface PictureJob {
  /** Id of the supplied picture, or null for new artwork in the style of the one that is there. */
  image: string | null;
  /** Written instead of a supplied logo. */
  words?: string;
  kind: 'logo' | 'icon' | 'cover';
  target: Element;
  neighbours: Element[];
  /** Where it stands looks different from the page as a whole. */
  look?: SiteLook;
  put: (url: string, size: [number, number], alt: string) => void;
}

export interface Plan {
  edits: PageEdit[];
  jobs: PictureJob[];
  problems: string[];
  /** Supplied pictures by their id, with the address that ended up in the page. Filled in when they are made. */
  shown: { image: string; url: string }[];
  /** Copies by their number among the edits, with the element each was made from. */
  copies: { n: number; from: Element }[];
}

export interface PlanContext {
  view: PageView;
  untouched: PageView;
  outline: Outline;
  /** Address of the page. */
  url: string;
  look: SiteLook;
  imageIds: string[];
  /** Addresses worth linking to: the announcement, the partner's website. The first one is the best guess. */
  links: string[];
}

type Inner = Omit<PageEdit, 'inside'>;

const LANDMARK = /^(body|main|header|nav|footer|section|ul|ol|form|table|tbody)$/;
const isPicture = (kind: string): boolean => kind === 'picture' || kind === 'logo';
const quoted = (text: string): string => `"${text.length > 60 ? `${text.slice(0, 57)}...` : text}"`;

/** The element to copy for one of a row: the list item around a link, the cell around a logo. */
export function unitOf(element: Element, outline: Outline): Element {
  const inside = outline.leaves(element).length;
  let unit = element;
  let best = twins(element) ? element : undefined;
  for (let up = element.parentElement; up && !LANDMARK.test(up.localName); up = up.parentElement) {
    if (outline.leaves(up).length !== inside) break;
    unit = up;
    if (twins(up)) best = up;
  }
  if (best) return best;
  return unit === element ? element : unit.parentElement && twins(unit) ? unit : element;
}

const twins = (element: Element): boolean =>
  !!element.parentElement &&
  [...element.parentElement.children].filter(({ localName }) => localName === element.localName).length > 1;

/** Room for the new words: about as many as were there, a little more where there were few. */
export const roomFor = (old: string, kind: string): number =>
  kind === 'text'
    ? Math.max(old.length * 1.5, old.length + 24)
    : kind === 'heading'
      ? Math.max(old.length * 1.4, old.length + 18)
      : Math.max(old.length * 1.5, old.length + 8, 14);

const flat = (text: string): string => text.replace(/\s+/g, ' ').trim();
const bare = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

export function planOf(draft: Draft, context: PlanContext): Plan {
  const { view, untouched, outline, look } = context;
  const plan: Plan = { edits: [], jobs: [], problems: [], shown: [], copies: [] };
  const complain = (text: string): void => void plan.problems.push(text);

  const place = (element: Element): Pick<PageEdit, 'selector' | 'was'> | null => {
    const inserted = element.closest('[data-mw]');
    if (inserted) {
      const own = `[data-mw="${inserted.getAttribute('data-mw')}"]`;
      const way = selectorWithin(element, inserted).replace(/^:scope/, '');
      return { selector: `${own}${way}` };
    }
    const original = view.original(element, untouched);
    if (!original) return null;
    const was = labelOf(original).slice(0, 200);
    return { selector: selectorOf(original, untouched.body), ...(was && { was }) };
  };

  const address = (link: string): string => {
    const [fallback = new URL('/', context.url).href] = context.links;
    if (!link.trim()) return fallback;
    try {
      const url = new URL(link.trim(), context.url);
      if (!/^https?:$/.test(url.protocol)) return fallback;
      const known =
        context.links.some((other) => sameAddress(other, url.href)) ||
        [...view.body.querySelectorAll('a[href]')].some((a) =>
          sameAddress(a.getAttribute('href') ?? '', url.href)
        );
      // An address nobody knows would end in an error page.
      return known ? url.href : fallback;
    } catch {
      return fallback;
    }
  };

  const words = (ref: number, element: Element, text: string): string => {
    const clean = text.replace(/\s+/g, ' ').trim();
    const leaf = outline.leaves(element).find((one) => one.element === element);
    const old = leaf?.text || labelOf(element);
    const most = Math.round(roomFor(old, leaf?.kind ?? 'text'));
    if (old && clean.length > most)
      complain(`The text for ${ref} has ${clean.length} characters, but only about ${most} fit there.`);
    return clean;
  };

  const picture = (
    element: Element,
    image: string | null,
    text: string | null,
    put: (edit: Pick<Inner, 'op' | 'value' | 'alt' | 'size' | 'fit'>) => void,
    /** The card being copied: its siblings show how pictures look there. */
    card?: Element
  ): void => {
    const leaf = outline.leaves(element).find(({ kind }) => isPicture(kind));
    const target = leaf?.element ?? element;
    const unit = card ?? unitOf(target, outline);
    const neighbours = [...(unit.parentElement?.children ?? [])]
      .filter((other) => other !== unit)
      .flatMap((other) =>
        outline
          .leaves(other)
          .filter(({ kind }) => isPicture(kind))
          .slice(0, 1)
      )
      .map((one) => one.element);
    const isArtwork = leaf?.kind === 'picture' && (view.box(target).height > 56 || (!image && !text));
    const kind = isArtwork ? 'cover' : leaf ? 'logo' : 'icon';
    const fit = kind === 'cover' ? 'cover' : 'logo';
    plan.jobs.push({
      image,
      ...(text && { words: text }),
      kind,
      target: kind === 'icon' ? (iconIn(target) ?? target) : target,
      neighbours: [target, ...neighbours],
      put: (value, size, alt) => {
        if (image) plan.shown.push({ image, url: value });
        put({ op: 'image', value, size, alt, fit });
      }
    });
  };

  /** Turns what is said about one element into edits. `where` gives the selector, inside a copy or on the page. */
  const change = (
    part: DraftPart,
    element: Element,
    where: Pick<PageEdit, 'selector' | 'was'>,
    out: Inner[],
    within?: Element
  ): void => {
    if (part.remove) return void out.push({ ...where, op: 'remove', value: '' });
    const own = outline.leaves(element).filter((one) => one.element === element)[0];
    const isImage = own ? isPicture(own.kind) : /^(img|svg|picture)$/.test(element.localName);
    if (part.image !== null && !context.imageIds.includes(part.image)) {
      complain(`There is no picture ${part.image}.`);
      return;
    }
    // First, because a new picture takes the place of the element the link is found from.
    const anchors = anchorsAt(element, within);
    if (part.link?.trim() && anchors.length) out.push({ ...where, op: 'link', value: address(part.link) });
    else if (part.image !== null && !within && anchors.length) {
      if (
        rivals(element, outline) >= 2 &&
        anchors.some((a) => leadsAway(a.getAttribute('href') ?? '', context.url))
      ) {
        complain(
          `${part.ref} is the logo of another organisation, which stays. Copy it to make room for one more in the row, or use partners.`
        );
        return;
      }
      // Whoever was there before must not get the visitors of the new one.
      out.push({ ...where, op: 'link', value: address('') });
    }
    if (part.image !== null || (isImage && part.text?.trim())) {
      const spot: Inner = { ...where, op: 'image', value: '' };
      out.push(spot);
      picture(
        element,
        part.image,
        part.image === null ? part.text!.trim() : null,
        (edit) => Object.assign(spot, edit),
        within
      );
    }
    if (part.style?.trim())
      out.push({ ...where, op: 'style', value: part.style.trim().slice(0, 300), force: true });
    if (part.text?.trim() && !isImage) {
      if (!own && outline.leaves(element).length > 1)
        complain(
          `${part.ref} is a box with several texts. Give each of them its own words by its own number.`
        );
      else {
        const value = words(part.ref, element, part.text);
        // The words that stand there already are no change, and nothing to go online with.
        if (within || value !== flat(own?.text || labelOf(element)))
          out.push({ ...where, op: 'text', value });
      }
    }
  };

  const known = (ref: number): Element | null => {
    const element = outline.refs.get(ref);
    if (!element) complain(`There is no element ${ref}.`);
    return element ?? null;
  };
  const isQuote = (element: Element): boolean =>
    [...outline.quotes].some(
      (quote) => quote === element || quote.contains(element) || element.contains(quote)
    );

  const pageWords = labelOf(view.body).length;
  const important = (element: Element): boolean =>
    LANDMARK.test(element.localName) && element.localName !== 'section'
      ? true
      : !!element.querySelector('h1, nav') ||
        element.localName === 'h1' ||
        labelOf(element).length > pageWords * 0.3;

  for (const { copy, side, parts } of draft.edits.slice(0, 6)) {
    if (copy === null) {
      for (const part of parts) {
        const element = known(part.ref);
        if (!element) continue;
        if (isQuote(element)) {
          complain(`${part.ref} holds the words of a real person. Leave it alone.`);
          continue;
        }
        if (part.remove && important(element)) {
          complain(`${part.ref} is a main part of the page and has to stay.`);
          continue;
        }
        const target = part.remove ? unitOf(element, outline) : element;
        const where = place(target);
        if (where) change(part, target, where, plan.edits as Inner[]);
      }
      continue;
    }

    const pattern = known(copy);
    if (!pattern) continue;
    const unit = unitOf(pattern, outline);
    const leaves = outline.leaves(unit);
    if (isQuote(unit)) {
      complain(`${copy} holds the words of a real person and cannot serve as a pattern.`);
      continue;
    }
    if (/^(body|main|header|nav|footer)$/.test(unit.localName) || leaves.length > 45) {
      complain(`${copy} is too much to put there twice. Copy one item or one smaller section.`);
      continue;
    }
    const where = place(unit);
    if (!where) continue;

    const inside: Inner[] = [];
    const removed = new Set<Element>();
    const covered = new Set<Element>();
    const linked = new Set<Element>();
    for (const part of parts) {
      const element = known(part.ref);
      if (!element) continue;
      if (!unit.contains(element)) {
        complain(`${part.ref} is not inside ${copy}. Changes of the copy can only name what is in it.`);
        continue;
      }
      for (const leaf of outline.leaves(element)) covered.add(leaf.element);
      covered.add(element);
      if (part.remove) {
        if (element === unit) complain(`The copy of ${copy} cannot be removed itself.`);
        else removed.add(element);
        continue;
      }
      if (part.link?.trim()) for (const a of anchorsAt(element, unit)) linked.add(a);
      change(part, element, { selector: selectorWithin(element, unit) }, inside, unit);
      if (part.text === null && part.image === null)
        for (const leaf of outline.leaves(element)) covered.delete(leaf.element);
    }
    const left = leaves.filter(
      ({ element }) => !covered.has(element) && ![...covered].some((c) => isLeafParent(c, element))
    );
    const text = left.filter(({ kind, text: said }) => kind !== 'picture' && (said || kind === 'logo'));
    if (text.length)
      complain(
        `The copy of ${copy} would still show what belongs to the original: ${text
          .slice(0, 8)
          .map((leaf) => `${refOf(outline, leaf.element)} ${quoted(leaf.text || 'the logo')}`)
          .join(', ')}. Give each new words or remove it.`
      );
    // The same photo twice next to each other is what gives a pasted card away.
    for (const leaf of left.filter(({ kind }) => kind === 'picture')) {
      const spot: Inner = { selector: selectorWithin(leaf.element, unit), op: 'image', value: '' };
      inside.push(spot);
      picture(leaf.element, null, null, (edit) => Object.assign(spot, edit), unit);
    }
    // "Visit Acme", written for screen readers only, comes along with a copied logo.
    if (parts.some(({ image }) => image !== null))
      for (const hidden of [...unit.querySelectorAll('span, p, figcaption')])
        if (
          labelOf(hidden) &&
          !hidden.children.length &&
          !outline.leaves(hidden).length &&
          ![...removed].some((gone) => gone.contains(hidden))
        )
          inside.push({ selector: selectorWithin(hidden, unit), op: 'remove', value: '' });
    for (const element of tidy(removed, unit, outline))
      inside.push({ selector: selectorWithin(element, unit), op: 'remove', value: '' });
    // Folded menus come along with a copied entry and would show the original's.
    for (const menu of [...unit.querySelectorAll('*')])
      if (
        !view.visible(menu) &&
        menu.querySelector('a[href]') &&
        !outline.leaves(menu).length &&
        view.visible(menu.parentElement ?? unit)
      )
        inside.push({ selector: selectorWithin(menu, unit), op: 'remove', value: '' });
    const target = parts.find(({ link }) => link?.trim())?.link ?? '';
    for (const anchor of anchorsAt(unit, unit))
      if (!linked.has(anchor) && ![...removed].some((gone) => gone.contains(anchor)))
        inside.push({ selector: selectorWithin(anchor, unit), op: 'link', value: address(target) });

    plan.copies.push({ n: plan.edits.length, from: unit });
    plan.edits.push({ ...where, op: 'copy', value: '', inside, place: side });
  }

  if (draft.partners) {
    const below = known(draft.partners.below);
    const section = below && sectionOf(below, view);
    const foot = section && footerOf(view);
    // Nobody looks for a partner under the small print: what would land there goes right above it.
    const last =
      !!foot &&
      (section === foot ||
        foot.contains(section) ||
        section.contains(foot) ||
        !!(foot.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING));
    const spot = last ? foot : section;
    const where = spot && place(spot);
    const ids = draft.partners.images.filter((id) => context.imageIds.includes(id));
    if (!ids.length) complain('The partner strip needs at least one of the supplied pictures.');
    else if (where) {
      const strip: PageEdit = { ...where, op: last ? 'before' : 'after', value: '' };
      let text = draft.partners.text.trim();
      const pictures = ids.map((): string => '');
      // A page may be black all over and still have black text by default, because every part sets its own.
      const background = view.ground(spot.parentElement);
      const ink = inkOn(background, look.text);
      const there = { ...look, background, text: ink };
      const write = (): void => void (strip.value = partnerStrip(text, pictures, ink));
      ids.forEach((image, i) =>
        plan.jobs.push({
          image,
          kind: 'logo',
          target: spot,
          neighbours: [],
          look: there,
          put: (url, [width, height], alt) => {
            plan.shown.push({ image, url });
            // The logo says the name already; what the line has to say is why it stands there.
            const said = bare(text);
            const name = bare(alt);
            if (name && said.startsWith(name) && said.length - name.length < 5) text = 'Partner';
            const logo = `<img src="${url}" alt="${escapeText(alt)}" width="${width}" height="${height}" style="display:block;width:${width}px;height:${height}px;max-width:70%;object-fit:contain">`;
            // The brief names one address at most, so with several partners it is not known whose it is.
            const home = ids.length === 1 && context.links.at(-1);
            pictures[i] = home ? `<a href="${escapeText(home)}" style="display:contents">${logo}</a>` : logo;
            write();
          }
        })
      );
      write();
      plan.edits.push(strip);
    }
  }

  if (draft.bar?.text.trim()) {
    const { text, linkText, link } = draft.bar;
    if (text.length > 140) complain('The line at the top is too long. Keep it under 110 characters.');
    plan.edits.push({
      selector: 'body',
      op: 'bar',
      value: barHtml(
        look,
        text.trim(),
        linkText?.trim() || null,
        link ? address(link) : (context.links[0] ?? null)
      )
    });
  }
  if (!plan.edits.length && !plan.problems.length)
    complain('Nothing would change on the page. The brief is decided and has to be carried out.');
  return plan;
}

/** The small sign in a button or list entry. */
const iconIn = (element: Element): Element | null => element.querySelector('svg, img');

const isLeafParent = (parent: Element, leaf: Element): boolean =>
  parent !== leaf &&
  parent.contains(leaf) &&
  /^(a|button|h[1-6]|p)$/.test(parent.localName) &&
  !/^(img|svg|picture)$/.test(leaf.localName);

const sameAddress = (a: string, b: string): boolean =>
  a.replace(/[#?].*$|\/+$/g, '') === b.replace(/[#?].*$|\/+$/g, '');

/** The link an element is in, or the links inside it. Not one around `within`: that belongs to more than the copy. */
function anchorsAt(element: Element, within?: Element): Element[] {
  const around = element.closest('a');
  if (around && (!within || within.contains(around))) return [around];
  return [...element.querySelectorAll('a[href]')];
}

const refOf = (outline: Outline, element: Element): string => {
  for (const [ref, one] of outline.refs) if (one === element) return String(ref);
  return '(not listed)';
};

/** Takes out the box around things that are gone, so that no empty frame is left standing. */
function tidy(removed: Set<Element>, unit: Element, outline: Outline): Element[] {
  const gone = (element: Element): boolean => [...removed].some((one) => one.contains(element));
  const result = new Set<Element>();
  for (const element of removed) {
    let top = element;
    for (let up = element.parentElement; up && up !== unit; up = up.parentElement) {
      const leaves = outline.leaves(up);
      if (!leaves.length || !leaves.every((leaf) => gone(leaf.element))) break;
      top = up;
    }
    result.add(top);
  }
  return [...result].filter(
    (element) => ![...result].some((other) => other !== element && other.contains(element))
  );
}

/** The block of the page an element belongs to: what something new can stand below. */
function sectionOf(element: Element, view: PageView): Element {
  let start = element;
  for (let up: Element | null = element; up && !/^(body|main)$/.test(up.localName); up = up.parentElement) {
    const { x, width } = view.box(up);
    // A line of its own is no entry of a list and no button, and next to logos that run through the picture it would
    // run along with them.
    const within = /^(li|a|button)$/.test(up.localName) || x < -8 || width > view.seen.width * 1.1;
    if (within && up.parentElement && !/^(body|main)$/.test(up.parentElement.localName))
      start = up.parentElement;
    else if (/^(ul|ol|nav)$/.test(up.localName)) start = up;
  }
  let at = start;
  while (at.parentElement && !/^(body|main)$/.test(at.parentElement.localName)) {
    const siblings = [...at.parentElement.children].filter(
      ({ localName }) => !/^(script|style)$/.test(localName)
    );
    if (siblings.length > 1 && /^(section|footer|header|article)$/.test(at.localName)) break;
    if (siblings.length > 1 && at === start) break;
    at = at.parentElement;
  }
  return at;
}

const SMALL_PRINT = /©|\(c\) ?\d{4}|copyright|all rights reserved/i;

/** The end of the page: its footer, or the box with the small print where it has none. */
export function footerOf(view: PageView): Element | null {
  const own = [...view.body.querySelectorAll('footer, [role="contentinfo"]')].filter((one) =>
    view.visible(one)
  );
  if (own.length) return own[own.length - 1];
  const half = view.seen.height / 2;
  const print = [...view.body.querySelectorAll('p, div, span, small, li')]
    .filter((one) => !one.children.length && SMALL_PRINT.test(labelOf(one)))
    .filter((one) => view.visible(one) && view.box(one).y > half)
    .at(-1);
  if (!print) return null;
  let box: Element = print;
  // As far up as it is still only the end of the page.
  for (let up = print.parentElement; up && !/^(body|main)$/.test(up.localName); up = up.parentElement) {
    if (view.box(up).y < half || labelOf(up).length > 1500) break;
    box = up;
  }
  return box;
}

/** How many other logos stand in the row of this one. */
function rivals(element: Element, outline: Outline): number {
  const unit = unitOf(element, outline);
  return [...(unit.parentElement?.children ?? [])].filter(
    (other) => other !== unit && outline.leaves(other).some(({ kind }) => isPicture(kind))
  ).length;
}

const leadsAway = (href: string, from: string): boolean => {
  try {
    const bare = (url: string): string => new URL(url, from).hostname.replace(/^www\./, '');
    return bare(href) !== bare(from);
  } catch {
    return false;
  }
};

export const escapeText = (text: string): string =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** A line of text over a row of logos, in the type and colour of whatever surrounds it. */
const partnerStrip = (text: string, pictures: string[], ink: string): string =>
  `<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:14px 28px;width:100%;padding:28px 24px;color:${ink};text-align:center">${
    text ? `<span style="font-size:14px;line-height:1.5;opacity:0.65">${escapeText(text)}</span>` : ''
  }${pictures.join('')}</div>`;

const barHtml = (look: SiteLook, text: string, linkText: string | null, link: string | null): string =>
  `<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:4px 10px;width:100%;padding:10px 16px;background-color:${look.accent};color:${look.accentText};font-family:${escapeText(look.font)};font-size:14px;line-height:1.45;text-align:center">${
    `<span>${escapeText(text)}</span>` +
    (linkText && link
      ? `<a href="${escapeText(link)}" style="color:${look.accentText};text-decoration:underline;font-weight:500">${escapeText(linkText)}</a>`
      : '')
  }</div>`;
