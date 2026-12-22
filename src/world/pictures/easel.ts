import DOMPurify from 'dompurify';
import { contrast, hex, parseColour } from './colour';
import { canvasOf, imageOf } from './files';
import { logoSvg } from './marks';
import { coverage, cutOut, cutSides, isPrint, print, snap, softness, surface, SURFACES } from './prints';
import type { Box } from './prints';
import { dress } from './typefaces';
import type { Rgb } from './colour';
import type { Loaded } from './files';
import type { Surface } from './prints';

/* Where a picture is made: a page of exactly its size, in a frame that runs no scripts and reaches nothing outside. It
   is measured there like by a layouter with a ruler, and then turned into pixels. */

export interface Material {
  picture: Loaded;
  /** The large version as a data: address, fetched when the picture is really used. */
  full?: () => Promise<string | null>;
}
interface Size {
  width: number;
  height: number;
}

export interface Easel {
  /** What the picture shows, in the artist's words. */
  title: string;
  /** What is wrong with it, as far as that can be measured. */
  flaws(): Promise<string[]>;
  /** When a picture ends in the middle of nowhere: the same page with it whole, at the rim, or filling its panel. */
  mended(): string[];
  /** The picture with its longer side in pixels. */
  paint(side: number): Promise<HTMLCanvasElement>;
  close(): void;
}

/* ---------------------------------------------------- reading ---------------------------------------------------- */

const OURS = /^(?:ref:\d+$|logo:[\w .&-]+$|#[\w-]+$|data:image\/(?:png|jpe?g|webp|gif);)/i;
/** DOMPurify asks this about every attribute, also about "0 0 400 300" and "none". */
const OURS_OR_NO_ADDRESS = new RegExp(`${OURS.source}|^(?!\\s*[a-z][a-z\\d+.-]*:)`, 'i');

/** Leaves only what the picture brings itself: no imports, no files from elsewhere. */
export const cleanCss = (css: string): string =>
  css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/@import[^;]*;?/gi, '')
    .replace(/@font-face\s*\{[^}]*\}/gi, '')
    .replace(/url\(\s*(['"]?)([^)'"]*)\1\s*\)/gi, (all, _, address: string) =>
      OURS.test(address.trim()) ? all : 'none'
    );

export interface Draft {
  title: string;
  css: string;
  /** The body: its attributes and what is in it. */
  body: HTMLElement;
}

/** Finds the page in an answer. Null when there is none. */
export function readDraft(answer: string): Draft | null {
  const start = answer.search(
    /<(?:!doctype|html|head|title|style|body|main|section|div|figure|svg|table|h1|img)\b/i
  );
  if (start < 0) return null;
  const end = answer.lastIndexOf('>');
  const page = new DOMParser().parseFromString(answer.slice(start, end + 1), 'text/html');
  const css = [...page.querySelectorAll('style')].map((style) => style.textContent ?? '').join('\n');
  const title = page.querySelector('title')?.textContent?.replace(/\s+/g, ' ').trim().slice(0, 400) ?? '';
  for (const element of page.querySelectorAll('style,title,head > *')) element.remove();
  const body = DOMPurify.sanitize(page.body, {
    USE_PROFILES: { html: true, svg: true, svgFilters: true },
    FORBID_TAGS: ['form', 'input', 'button', 'textarea', 'select', 'video', 'audio', 'dialog', 'style'],
    FORBID_ATTR: ['srcset', 'ping', 'background'],
    ADD_TAGS: ['use'],
    ADD_ATTR: ['dominant-baseline', 'vector-effect', 'href', 'xlink:href'],
    ALLOWED_URI_REGEXP: OURS_OR_NO_ADDRESS,
    RETURN_DOM: true
  }) as HTMLElement;
  for (const element of [body, ...body.querySelectorAll('*')]) {
    for (const { name, value } of [...element.attributes])
      if (/url\(/i.test(value)) element.setAttribute(name, cleanCss(value));
      else if (/(^|:)href$|^src$/i.test(name) && !OURS.test(value.trim())) element.removeAttribute(name);
  }
  if (!body.children.length && !body.textContent?.trim()) return null;
  return { title, css: cleanCss(css), body };
}

/* ---------------------------------------------------- setting up ------------------------------------------------- */

const POLICY = "default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:";
const NOTHING = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const HAND = `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute"><defs><filter id="mw-hand" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="0.011" numOctaves="2" seed="7" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="11" xChannelSelector="R" yChannelSelector="G"/></filter></defs></svg>`;

/** Weak on purpose (`:where`): whatever the artist writes wins. */
const DEFAULTS = `
:where(*,*::before,*::after){box-sizing:border-box}
:where(body){background:#fff;color:#111;font-family:sans-serif;font-size:24px;line-height:1.35;text-rendering:geometricPrecision}
:where(h1,h2,h3,h4,p,figure,ul,ol,dl,dd,blockquote,pre){margin:0;padding:0}
:where(ul,ol){list-style:none}
:where(h1,h2,h3){text-wrap:balance;font-size:inherit;font-weight:inherit}
:where(p){text-wrap:pretty}
:where(table){border-collapse:collapse;font-variant-numeric:tabular-nums}
:where(img){display:block;object-fit:cover}
:where(img[data-logo],img[data-cut],img[data-alone]){object-fit:contain}
:where(svg){display:block;overflow:visible}
:where(.grain,.paper,.crumpled){position:relative}
.hand{filter:url(#mw-hand)}`;

const layer = (kind: Surface, strength = ''): string =>
  `content:"";position:absolute;inset:0;z-index:9;pointer-events:none;mix-blend-mode:${kind === 'grain' ? 'overlay' : 'multiply'};background:url(${surface(kind)}) 0 0/${{ grain: 180, paper: 320, crumpled: 720 }[kind]}px;${strength}`;

/** Paper and grain lie over everything in the element they were asked for. */
const surfacesOf = (html: string, css: string): string => {
  const wanted = SURFACES.filter((kind) => new RegExp(`\\b${kind}\\b`).test(html));
  return [
    ...wanted.map((kind) => `.${kind}::after{${layer(kind, kind === 'grain' ? 'opacity:.38' : '')}}`),
    // Large soft gradients show steps on screens. A trace of grain hides them.
    ...(!wanted.length && /blur\(\s*(?:[3-9]\d|\d{3,})(?:\.\d+)?px/.test(css + html)
      ? [`body::after{${layer('grain', 'opacity:.16')}}`]
      : [])
  ].join('\n');
};

const frameOf = ({ width, height }: Size): string =>
  `body{margin:0!important;position:relative!important;width:${width}px!important;height:${height}px!important;min-height:0!important;max-width:none!important;overflow:hidden!important;transform:none!important;zoom:1!important}`;

async function openRoom({ width, height }: Size): Promise<{ frame: HTMLIFrameElement; page: Document }> {
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-same-origin');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText = `position:fixed;left:${-width - 200}px;top:0;width:${width}px;height:${height}px;border:0;pointer-events:none`;
  frame.srcdoc = `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${POLICY}"></head><body></body></html>`;
  const loaded = new Promise((done) => frame.addEventListener('load', done, { once: true }));
  document.body.append(frame);
  await loaded;
  const page = frame.contentDocument;
  if (!page?.body) {
    frame.remove();
    throw new Error('The drawing frame did not open.');
  }
  return { frame, page };
}

/** Replaces ref:n and logo:x by the pictures themselves. */
async function placeMaterial(draft: Draft, material: Material[], flaws: Set<string>): Promise<void> {
  const files = new Map<string, string>();
  const fileOf = async (address: string, colour?: string): Promise<string> => {
    const key = `${address}|${colour ?? ''}`;
    const known = files.get(key);
    if (known) return known;
    let file = NOTHING;
    const [, n] = /^ref:(\d+)$/i.exec(address) ?? [];
    if (n) {
      const item = material[Number(n) - 1];
      if (item) file = (await item.full?.()) ?? item.picture.dataUrl;
      else flaws.add(`There is no ${address}.`);
    } else if (/^logo:/i.test(address)) {
      const svg = logoSvg(address.slice(5), colour);
      if (svg) file = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
      else flaws.add(`There is no ${address}.`);
    } else return address;
    files.set(key, file);
    return file;
  };
  for (const element of [draft.body, ...draft.body.querySelectorAll('*')]) {
    const colour = element.getAttribute('data-colour') ?? element.getAttribute('data-color') ?? undefined;
    for (const { name, value } of [...element.attributes]) {
      const address = value.trim();
      if (/(^|:)href$|^src$/i.test(name) && /^(ref|logo):/i.test(address)) {
        if (/^logo:/i.test(address)) element.setAttribute('data-logo', address.slice(5));
        else {
          const seen = material[Number(address.slice(4)) - 1]?.picture;
          element.setAttribute('data-ref', address);
          if (seen) element.setAttribute('data-seen', `${seen.width} ${seen.height}`);
        }
        element.setAttribute(name, await fileOf(address, colour));
      } else if (/url\(/i.test(value)) element.setAttribute(name, await fill(value, fileOf));
    }
  }
  draft.css = await fill(draft.css, fileOf);
}

async function fill(css: string, fileOf: (address: string) => Promise<string>): Promise<string> {
  let result = css;
  for (const [all, , address] of css.matchAll(/url\(\s*(['"]?)((?:ref|logo):[^)'"]*)\1\s*\)/gi))
    result = result.replace(all, `url("${await fileOf(address.trim())}")`);
  return result;
}

const numbers = (text: string | null): number[] => (text?.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);

/** Remembers where a thing is cut off. That side stands at the edge of its box, not somewhere inside it. */
function endsOf(image: HTMLImageElement, picture: HTMLCanvasElement): void {
  const ends = picture.dataset.ends?.split(' ').filter(Boolean) ?? cutSides(picture);
  image.dataset.ends = ends.join(' ');
  if (image.ownerDocument.defaultView?.getComputedStyle(image).objectPosition !== '50% 50%') return;
  const lean = (low: string, high: string): string =>
    ends.includes(low) === ends.includes(high) ? '50%' : ends.includes(low) ? '0%' : '100%';
  image.style.objectPosition = `${lean('left', 'right')} ${lean('top', 'bottom')}`;
}

/** A part of a picture, and with `data-cut` the object in it without its ground. */
function takeOut(
  image: HTMLImageElement,
  part: Box
): { canvas: HTMLCanvasElement; cut: HTMLCanvasElement | null } {
  const fine = Math.min(1, 1600 / Math.max(part.width, part.height));
  const { canvas, context } = canvasOf(part.width * fine, part.height * fine);
  context.drawImage(image, part.x, part.y, part.width, part.height, 0, 0, canvas.width, canvas.height);
  return { canvas, cut: 'cut' in image.dataset ? cutOut(canvas) : canvas };
}

/** The part with some more room at the sides where a thing was cut off, or null when the sheet ends there. */
function widen(
  { x, y, width, height }: Box,
  ends: string,
  sheet: { left: number; top: number; right: number; bottom: number }
): Box | null {
  const [across, down] = [width * 0.05, height * 0.05];
  const left = ends.includes('left') ? Math.max(sheet.left, x - across) : x;
  const top = ends.includes('top') ? Math.max(sheet.top, y - down) : y;
  const right = ends.includes('right') ? Math.min(sheet.right, x + width + across) : x + width;
  const bottom = ends.includes('bottom') ? Math.min(sheet.bottom, y + height + down) : y + height;
  const more = right - left - width + (bottom - top - height);
  return more > 1 ? { x: left, y: top, width: right - left, height: bottom - top } : null;
}

/** The scissors: `data-crop` takes a part of a picture, `data-cut` an object out of its plain ground. */
async function cutPictures(page: Document, flaws: Set<string>): Promise<void> {
  for (const image of page.querySelectorAll<HTMLImageElement>('img[data-ref]')) {
    const [w, h] = [image.naturalWidth, image.naturalHeight];
    if (!w || !h || !(image.dataset.crop || 'cut' in image.dataset)) continue;
    const [seen = w] = numbers(image.getAttribute('data-seen'));
    const zoom = w / seen;
    const [x = 0, y = 0, wide = w, high = h] = numbers(image.dataset.crop ?? '').map((n) => n * zoom);
    // One thing is meant when it is cut out or printed in ink. The edges of old sheets are dirty.
    const alone = !('whole' in image.dataset) && ('cut' in image.dataset || image.dataset.print === 'ink');
    const rim = alone ? Math.min(w, h) * 0.012 : 0;
    const left = Math.min(Math.max(rim, x), w - rim - 8);
    const top = Math.min(Math.max(rim, y), h - rim - 8);
    const mark = {
      x: left,
      y: top,
      width: Math.min(Math.max(8, x + wide - left), w - rim - left),
      height: Math.min(Math.max(8, y + high - top), h - rim - top)
    };
    const exact = alone ? snap(image, { width: w, height: h }, mark) : null;
    if (exact) image.dataset.alone = '';
    let part = exact ?? mark;
    let { canvas, cut } = takeOut(image, part);
    // The outline was found on a small copy. Whoever wants the whole thing gets the tips of its wings as well.
    for (let tries = 0; exact && cut?.dataset.ends && tries < 3; tries++) {
      const wider = widen(part, cut.dataset.ends, { left: rim, top: rim, right: w - rim, bottom: h - rim });
      if (!wider) break;
      part = wider;
      ({ canvas, cut } = takeOut(image, part));
    }
    if (!cut) {
      flaws.add(
        `${image.dataset.ref} has no plain ground around one object, so data-cut does nothing. Use it as a rectangle, or another picture.`
      );
      delete image.dataset.cut;
    }
    if (cut) endsOf(image, cut);
    image.src = (cut ?? canvas).toDataURL('image/webp', 0.93);
    await image.decode().catch(() => undefined);
    const large = Math.max(image.clientWidth, image.clientHeight);
    const there = Math.max(image.naturalWidth, image.naturalHeight);
    if (there < large * 0.45)
      flaws.add(
        `The part taken from ${image.dataset.ref} is stretched to ${Math.round(large / there)} times its size and looks blurred. Take a larger part of it, or show it smaller.`
      );
  }
}

/** Things photographed in a studio have 0.57 and more of this, engravings 0.35 and less, lithographs lie between. */
const SOFT = 0.55;

/** "30%" of the room that is left over, or "12px", as CSS means it. */
const shift = (value = '50%', room: number, fine: number): number =>
  value.endsWith('%') ? (parseFloat(value) / 100) * room : (parseFloat(value) || 0) * fine;

/** The picture as it stands in its box: its size, its crop, its place. `fine` pixels for one of the layout. */
function inItsBox(
  image: HTMLImageElement,
  fine: number
): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } {
  const { canvas, context } = canvasOf(image.clientWidth * fine, image.clientHeight * fine);
  const style = image.ownerDocument.defaultView?.getComputedStyle(image);
  const [across, down] = [canvas.width / image.naturalWidth, canvas.height / image.naturalHeight];
  const scale = style?.objectFit === 'contain' ? Math.min(across, down) : Math.max(across, down);
  const [w, h] = [image.naturalWidth * scale, image.naturalHeight * scale];
  const [atX, atY] = style?.objectPosition.split(' ') ?? [];
  context.drawImage(image, shift(atX, canvas.width - w, fine), shift(atY, canvas.height - h, fine), w, h);
  return { canvas, context };
}

/** Prints pictures the way `data-print` asks for, at the size and crop they have in the layout. */
async function printPictures(page: Document, flaws: Set<string>): Promise<void> {
  for (const image of page.querySelectorAll<HTMLImageElement>('img[data-print]')) {
    const how = image.getAttribute('data-print');
    const [w, h] = [image.clientWidth, image.clientHeight];
    if (!isPrint(how) || !w || !h || !image.naturalWidth) continue;
    const fine = Math.min(2, 1800 / Math.max(w, h));
    const { canvas, context } = inItsBox(image, fine);
    if (!('cut' in image.dataset)) {
      context.globalCompositeOperation = 'destination-over';
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.globalCompositeOperation = 'source-over';
    }
    if (how === 'ink' && softness(canvas) > SOFT)
      flaws.add(
        `${image.dataset.ref} is a photograph, and in data-print="ink" it breaks up into blots. Ink is for engravings and drawings. Lay the thing itself on the ground with data-cut, print it in halftone or duotone, or take a find that is made of lines.`
      );
    const printed = print(canvas, how, {
      ink: image.getAttribute('data-ink') ?? undefined,
      paper: image.getAttribute('data-paper') ?? undefined,
      dot: (Number(image.getAttribute('data-dot')) || 7) * fine,
      whole: 'whole' in image.dataset
    });
    if ((how === 'ink' || how === 'photocopy') && !('cut' in image.dataset)) endsOf(image, printed);
    if (how === 'ink') image.dataset.solid = String(coverage(printed));
    image.src = printed.toDataURL('image/webp', 0.9);
    await image.decode().catch(() => undefined);
  }
}

/* ---------------------------------------------------- measuring -------------------------------------------------- */

interface Line {
  text: string;
  element: Element;
  box: DOMRect;
  /** Of the letters, as they appear in the picture. */
  size: number;
}

function linesOf(page: Document): Line[] {
  const view = page.defaultView!;
  const walker = page.createTreeWalker(page.body, NodeFilter.SHOW_TEXT);
  const lines: Line[] = [];
  for (let node = walker.nextNode(); node && lines.length < 400; node = walker.nextNode()) {
    const element = node.parentElement;
    const text = node.textContent?.replace(/\s+/g, ' ').trim();
    if (!text || !element || element.closest('style,title,defs')) continue;
    const style = view.getComputedStyle(element);
    if (style.visibility !== 'visible' || Number(style.opacity) < 0.05) continue;
    const range = page.createRange();
    range.selectNodeContents(node);
    for (const box of range.getClientRects())
      if (box.width > 1 && box.height > 1)
        lines.push({
          text: text.length > 44 ? `${text.slice(0, 42)}…` : text,
          element,
          box,
          size: element instanceof view.SVGElement ? box.height / 1.2 : parseFloat(style.fontSize)
        });
  }
  return lines;
}

const share = (part: { width: number; height: number } | null, whole: DOMRect): number =>
  part ? (part.width * part.height) / (whole.width * whole.height) : 0;

function overlap(a: DOMRect, b: DOMRect): { width: number; height: number } | null {
  const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return width > 0 && height > 0 ? { width, height } : null;
}

const place = ({ left, right, top, bottom }: DOMRect): string =>
  `x ${Math.round(left)} to ${Math.round(right)}, y ${Math.round(top)} to ${Math.round(bottom)}`;

/** Does this element hide what lies under it? */
function hides(element: Element, view: Window & typeof globalThis): boolean {
  const style = view.getComputedStyle(element);
  if (Number(style.opacity) < 0.5 || style.mixBlendMode !== 'normal') return false;
  if (element instanceof view.HTMLImageElement) return !element.dataset.print && !element.dataset.logo;
  if (element instanceof view.SVGGeometryElement)
    return style.fill !== 'none' && Number(style.fillOpacity) > 0.5;
  return (parseColour(style.backgroundColor)?.alpha ?? 0) > 0.5 || /url\(/.test(style.backgroundImage);
}

const brightness = ([r, g, b]: Rgb): number => 0.299 * r + 0.587 * g + 0.114 * b;

/** A picture that ends in a straight line in the middle of `ground`. */
interface Strip {
  image: HTMLImageElement;
  ground: Element;
}

/**
 * Pictures that stop in the middle of nowhere: a printed or cut-out thing that ends in a straight line although the
 * same ground goes on, and a photograph whose paper nearly has the colour of the ground around it.
 */
function brokenOff(page: Document, { width, height }: Size, strips: Strip[] = []): string[] {
  const view = page.defaultView as Window & typeof globalThis;
  const groundAt = (x: number, y: number, self: Element): { ground: Element; hidden: boolean } => {
    const stack = page.elementsFromPoint(x, y);
    const own = stack.indexOf(self);
    return {
      hidden: stack.slice(0, Math.max(own, 0)).some((e) => hides(e, view)),
      ground: stack.slice(own + 1).find((e) => e !== self && hides(e, view)) ?? page.body
    };
  };
  return [...page.querySelectorAll<HTMLImageElement>('img[data-ref]')].flatMap((image) => {
    const box = image.getBoundingClientRect();
    if (box.width < 40 || box.height < 40) return [];
    const [cx, cy] = [(box.left + box.right) / 2, (box.top + box.bottom) / 2];
    // Just inside and just outside of each side.
    const sides = {
      left: [box.left + 3, cy, box.left - 4, cy],
      right: [box.right - 3, cy, box.right + 4, cy],
      top: [cx, box.top + 3, cx, box.top - 4],
      bottom: [cx, box.bottom - 3, cx, box.bottom + 4]
    };
    const open = (Object.keys(sides) as (keyof typeof sides)[]).filter((side) => {
      const [x, y, outX, outY] = sides[side];
      if (
        [x, outX].some((at) => at < 1 || at > width - 1) ||
        [y, outY].some((at) => at < 1 || at > height - 1)
      )
        return false;
      const inner = groundAt(x, y, image);
      return !inner.hidden && inner.ground === groundAt(outX, outY, image).ground;
    });
    const name = `${image.dataset.ref} (${place(box)})`;
    const ink = parseColour(image.dataset.ink ?? '');
    const under = parseColour(view.getComputedStyle(groundAt(cx, cy, image).ground).backgroundColor);
    if (ink && under && Number(image.dataset.solid) > 0.3 && brightness(ink.rgb) > brightness(under.rgb) + 40)
      return [
        `${name} is a shaded picture printed in light ink on a dark ground, so light and dark are exchanged like in a negative. Print it with data-print="duotone", the dark colour as data-ink and the light one as data-paper, filling its panel; or in dark ink on a light ground.`
      ];
    if (image.dataset.ends !== undefined) {
      const ends = open.filter((side) => image.dataset.ends!.split(' ').includes(side));
      if (ends.length) strips.push({ image, ground: groundAt(cx, cy, image).ground });
      return ends.length
        ? [
            `${name} is cut off in a straight line at the ${ends.join(' and ')}, in the middle of its ground. Take a larger part of it so that the whole thing shows, or let that side run off the edge of the panel.`
          ]
        : [];
    }
    const paper = parseColour(image.dataset.paper ?? '');
    const behind = open.length
      ? parseColour(
          view.getComputedStyle(groundAt(...(sides[open[0]].slice(0, 2) as [number, number]), image).ground)
            .backgroundColor
        )
      : null;
    return image.dataset.print === 'duotone' &&
      paper &&
      behind &&
      Math.max(...paper.rgb.map((c, i) => Math.abs(c - behind.rgb[i]))) < 34
      ? [
          `${name} ends at the ${open.join(' and ')} in a seam: its paper nearly has the colour of the ground. Let it fill its panel to all four edges, or print it in ink so that only the drawing remains.`
        ]
      : [];
  });
}

/** The same page once more, to be changed. Its elements stand in the same order as those of the page on the easel. */
function again(
  answer: string,
  page: Document
): { twin: (element: Element) => HTMLElement | undefined; written: () => string } | null {
  const draft = readDraft(answer);
  if (!draft) return null;
  const here = [...page.body.querySelectorAll('*')];
  const there = [...draft.body.querySelectorAll<HTMLElement>('*')];
  return {
    twin: (element) => there[here.indexOf(element)],
    written: () => `<title>${xml(draft.title)}</title><style>${draft.css}</style>${draft.body.outerHTML}`
  };
}

const pin = (picture: HTMLElement, style: string): void =>
  picture.setAttribute(
    'style',
    `${picture.getAttribute('style') ?? ''};position:absolute!important;max-width:none!important;max-height:none!important;margin:0!important;transform:none!important;${style}`
  );

/** The part of a thing that was taken shows a straight cut: take the whole thing instead. */
function takeWhole(answer: string, page: Document, strips: Strip[]): string | null {
  const copy = again(answer, page);
  const parts = strips.filter(({ image }) => 'cut' in image.dataset && image.dataset.crop);
  if (!copy || !parts.length) return null;
  for (const { image } of parts) {
    const picture = copy.twin(image);
    picture?.removeAttribute('data-crop');
    // Its box was made for the part. The thing keeps its own shape in it.
    picture?.setAttribute('style', `${picture.getAttribute('style') ?? ''};object-fit:contain!important`);
  }
  return copy.written();
}

/** Things that are cut off belong to the edge: the picture moves until the cut lies on the rim of its panel. */
function moveToRim(answer: string, page: Document, strips: Strip[]): string | null {
  const copy = again(answer, page);
  if (!copy) return null;
  const view = page.defaultView as Window & typeof globalThis;
  let moved = false;
  for (const { image, ground } of strips) {
    const [picture, panel] = [copy.twin(image), ground === page.body ? null : copy.twin(ground)];
    const ends = image.dataset.ends?.split(' ').filter(Boolean) ?? [];
    if (!picture || (ground !== page.body && !panel) || !(ground instanceof view.HTMLElement)) continue;
    // Cut on opposite sides there is no rim for both.
    if (ends.length > 2 || (ends.includes('left') && ends.includes('right'))) continue;
    if (ends.includes('top') && ends.includes('bottom')) continue;
    const [box, frame] = [image.getBoundingClientRect(), ground.getBoundingClientRect()];
    const at = (low: string, high: string, now: number): string =>
      ends.includes(high)
        ? `${low}:auto!important;${high}:0!important`
        : `${low}:${ends.includes(low) ? 0 : Math.round(now)}px!important;${high}:auto!important`;
    pin(
      picture,
      `width:${Math.round(box.width)}px!important;height:${Math.round(box.height)}px!important;${at('left', 'right', box.left - frame.left)};${at('top', 'bottom', box.top - frame.top)}`
    );
    if (panel) {
      panel.style.overflow = 'hidden';
      if (view.getComputedStyle(ground).position === 'static') panel.style.position = 'relative';
      if (picture.parentElement !== panel) panel.append(picture);
    }
    moved = true;
  }
  return moved ? copy.written() : null;
}

interface Room {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The largest empty place around a point, between everything that is `taken`. */
export function roomAround(
  { x, y }: { x: number; y: number },
  taken: { left: number; right: number; top: number; bottom: number }[],
  { width, height }: Size
): Room | null {
  // What lies over or under the point itself is not in its way.
  const others = taken.filter((r) => r.left > x || r.right < x || r.top > y || r.bottom < y);
  const lefts = [0, ...others.map((r) => r.right).filter((at) => at > 0 && at <= x)];
  const rights = [width, ...others.map((r) => r.left).filter((at) => at < width && at >= x)];
  let best: Room | null = null;
  for (const left of new Set(lefts))
    for (const right of new Set(rights)) {
      const column = others.filter((r) => r.right > left + 1 && r.left < right - 1);
      if (column.some((r) => r.top < y && r.bottom > y)) continue;
      const top = Math.max(0, ...column.filter((r) => r.bottom <= y).map((r) => r.bottom));
      const bottom = Math.min(height, ...column.filter((r) => r.top >= y).map((r) => r.top));
      const room = { left, top, width: right - left, height: bottom - top };
      if (!best || room.width * room.height > best.width * best.height) best = room;
    }
  return best;
}

/**
 * The picture fills the panel it lies in, or the free place between the other parts of the page when it already takes up
 * most of its height or width. Not possible when something else lies there too.
 */
function fillPanel(answer: string, page: Document, strips: Strip[], size: Size): string | null {
  const copy = again(answer, page);
  if (!copy) return null;
  const view = page.defaultView as Window & typeof globalThis;
  const others = [
    ...linesOf(page).map(({ box }) => box),
    ...[...page.images]
      .filter((image) => !strips.some((strip) => strip.image === image))
      .map((image) => image.getBoundingClientRect())
  ];
  const done = new Set<Element>();
  for (const { image, ground } of strips) {
    const picture = copy.twin(image);
    let panel = ground === page.body ? undefined : copy.twin(ground);
    let box: Room = ground.getBoundingClientRect();
    if (!picture || !(ground instanceof view.HTMLElement) || /^(?:IMG|TABLE)$/.test(ground.tagName)) continue;
    if (done.has(ground)) continue;
    if (!panel || box.width * box.height > size.width * size.height * 0.8) {
      const now = image.getBoundingClientRect();
      const parts = [...page.body.querySelectorAll('*')].filter(
        (part) => !(part instanceof view.HTMLImageElement) && !part.contains(image) && hides(part, view)
      );
      const room = roomAround(
        { x: now.left + now.width / 2, y: now.top + now.height / 2 },
        [...others, ...parts.map((part) => part.getBoundingClientRect())],
        size
      );
      if (!room || (now.width < room.width * 0.6 && now.height < room.height * 0.6)) continue;
      box = room;
      const from = image.offsetParent?.getBoundingClientRect() ?? { left: 0, top: 0 };
      panel = picture.ownerDocument.createElement('div');
      panel.setAttribute(
        'style',
        `position:absolute;left:${room.left - from.left}px;top:${room.top - from.top}px;width:${room.width}px;height:${room.height}px;overflow:hidden`
      );
      picture.replaceWith(panel);
    } else {
      const whole = ground.getBoundingClientRect();
      if (others.some((other) => share(overlap(other, whole), whole) > 0.004)) continue;
    }
    if (box.width < 60 || box.height < 60) continue;
    const [w, h] = numbers(image.getAttribute('data-seen'));
    if (!w || !h) continue;
    done.add(ground);
    const [x = 0, y = 0, wide = w, high = h] = numbers(image.dataset.crop ?? '');
    // The largest part of the sheet that has the shape of the panel, around what was meant.
    const rim = Math.min(w, h) * 0.015;
    const scale = Math.min((w - 2 * rim) / box.width, (h - 2 * rim) / box.height);
    const [partW, partH] = [box.width * scale, box.height * scale];
    const within = (middle: number, part: number, whole: number): number =>
      Math.min(Math.max(rim, middle - part / 2), whole - rim - part);
    picture.setAttribute(
      'data-crop',
      [within(x + wide / 2, partW, w), within(y + high / 2, partH, h), partW, partH].map(Math.round).join(' ')
    );
    for (const name of ['data-cut', 'width', 'height']) picture.removeAttribute(name);
    picture.setAttribute('data-whole', '');
    pin(
      picture,
      'left:0!important;top:0!important;right:auto!important;bottom:auto!important;width:100%!important;height:100%!important;object-fit:cover!important'
    );
    panel.style.overflow = 'hidden';
    if (!panel.style.position && view.getComputedStyle(ground).position === 'static')
      panel.style.position = 'relative';
    panel.prepend(picture);
  }
  return done.size ? copy.written() : null;
}

/** What a layouter does, one after the other, with pictures that end in the middle of nowhere. */
function mend(answer: string, page: Document, size: Size): string[] {
  const strips: Strip[] = [];
  brokenOff(page, size, strips);
  if (!strips.length) return [];
  return [
    takeWhole(answer, page, strips),
    moveToRim(answer, page, strips),
    fillPanel(answer, page, strips, size)
  ].filter((page) => page !== null);
}

/** Cut-out and printed things have holes, so it takes their pixels to see whether they touch the letters. */
function collisions(page: Document, lines: Line[]): string[] {
  const images = [...page.querySelectorAll<HTMLImageElement>('img[data-ref]')].filter(
    ({ dataset, naturalWidth }) =>
      naturalWidth && ('cut' in dataset || /^(ink|photocopy|halftone)$/.test(dataset.print ?? ''))
  );
  return images.flatMap((image) => {
    const box = image.getBoundingClientRect();
    // Turned ones are left to the eye.
    if (Math.abs(box.width - image.clientWidth) > 3 || Math.abs(box.height - image.clientHeight) > 3)
      return [];
    const near = lines.filter((line) => overlap(line.box, box) && !line.element.closest('[data-bleed]'));
    if (!near.length) return [];
    const { canvas, context } = inItsBox(image, 0.5);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    const touched = near.find(({ box: line, size }) => {
      // The letters themselves, without the air above and below them.
      const middle = (line.top + line.bottom) / 2;
      const [top, bottom] = [middle - size * 0.36, middle + size * 0.36];
      let [covered, all] = [0, 0];
      for (let y = top; y < bottom; y += 2)
        for (let x = line.left; x < line.right; x += 2) {
          all++;
          const [px, py] = [Math.floor((x - box.left) / 2), Math.floor((y - box.top) / 2)];
          if (px < 0 || py < 0 || px >= canvas.width || py >= canvas.height) continue;
          if (data[(py * canvas.width + px) * 4 + 3] > 110) covered++;
        }
      return covered > all * 0.004;
    });
    return touched
      ? [
          `${image.dataset.ref} (${place(box)}) runs into the letters of "${touched.text}" (${place(touched.box)}). Leave air between them: move one of them or show the picture smaller.`
        ]
      : [];
  });
}

function measure(page: Document, { width, height }: Size): { flaws: string[]; lines: Line[] } {
  const view = page.defaultView as Window & typeof globalThis;
  const lines = linesOf(page);
  const flaws: string[] = [];
  const told = new Set<Element>();
  const tell = (line: Line, what: string): void => {
    if (told.has(line.element)) return;
    told.add(line.element);
    flaws.push(`"${line.text}" (${place(line.box)}) ${what}`);
  };

  for (const line of lines) {
    const { box, element } = line;
    if (element.closest('[data-bleed]')) continue;
    // Out of the picture, or cut off by a box that is too small for it.
    let [left, top, right, bottom] = [0, 0, width, height];
    for (
      let around: Element | null = element;
      around && around !== page.body;
      around = around.parentElement
    ) {
      const style = view.getComputedStyle(around);
      if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
      const edge = around.getBoundingClientRect();
      if (style.overflowX !== 'visible')
        [left, right] = [Math.max(left, edge.left), Math.min(right, edge.right)];
      if (style.overflowY !== 'visible')
        [top, bottom] = [Math.max(top, edge.top), Math.min(bottom, edge.bottom)];
    }
    const loss = box.height * 0.2;
    const sides = [
      box.left < left - 2 && 'left',
      box.right > right + 2 && 'right',
      box.top < top - loss && 'top',
      box.bottom > bottom + loss && 'bottom'
    ].filter(Boolean);
    if (sides.length) tell(line, `is cut off at the ${sides.join(' and ')}.`);
    else if (line.size < width * 0.0098)
      tell(line, `is only ${Math.round(line.size)} px high: nobody can read it.`);
    else {
      const covered = [0.15, 0.5, 0.85].filter((at) => {
        const stack = page.elementsFromPoint(box.left + box.width * at, box.top + box.height / 2);
        const own = stack.findIndex((e) => e === element || element.contains(e) || e.contains(element));
        return stack.slice(0, Math.max(own, 0)).some((e) => hides(e, view));
      });
      if (covered.length > 1) tell(line, 'is covered by something that lies on top of it.');
    }
  }

  for (let i = 0; i < lines.length; i++)
    for (let j = i + 1; j < lines.length; j++) {
      const [a, b] = [lines[i], lines[j]];
      if (a.element === b.element || a.element.contains(b.element) || b.element.contains(a.element)) continue;
      const both = overlap(a.box, b.box);
      if (!both || both.height < Math.min(a.size, b.size) * 0.45) continue;
      if (Math.max(share(both, a.box), share(both, b.box)) > 0.12) tell(a, `runs into "${b.text}".`);
    }

  // Edges that were meant to line up and do not.
  const edges = [...new Map(lines.map((line) => [line.element, line])).values()].filter(
    ({ box }) => box.left > 0 && box.left < width * 0.5
  );
  for (const a of edges) {
    const near = edges.find(
      (b) => b !== a && b.box.left - a.box.left > 1.5 && b.box.left - a.box.left < 7 && b.size >= a.size * 0.5
    );
    const shared = edges.filter((b) => Math.abs(b.box.left - a.box.left) <= 1.5).length;
    if (near && shared > 1 && !near.element.closest('svg')) {
      flaws.push(
        `"${near.text}" starts at x ${Math.round(near.box.left)}, just beside the edge at x ${Math.round(a.box.left)} that other lines share.`
      );
      break;
    }
  }
  return { flaws: [...brokenOff(page, { width, height }), ...collisions(page, lines), ...flaws], lines };
}

/** Lines that hardly differ from the ground behind them, read from the picture itself. */
function faint(lines: Line[], ground: HTMLCanvasElement, page: Document, scale: number): string[] {
  const context = ground.getContext('2d', { willReadFrequently: true })!;
  const view = page.defaultView!;
  const told = new Set<Element>();
  return lines.flatMap(({ text, element, box, size }) => {
    if (told.has(element) || element.closest('[data-bleed]')) return [];
    const style = view.getComputedStyle(element);
    const ink = parseColour(element instanceof view.SVGElement ? style.fill : style.color);
    if (!ink || ink.alpha < 0.05) return [];
    const x = Math.max(0, Math.round(box.left * scale));
    const y = Math.max(0, Math.round(box.top * scale));
    const w = Math.min(ground.width - x, Math.round(box.width * scale));
    const h = Math.min(ground.height - y, Math.round(box.height * scale));
    if (w < 2 || h < 2) return [];
    const { data } = context.getImageData(x, y, w, h);
    // Eight cells along the line: one bad half is as bad as a bad whole.
    const cells = Array.from({ length: 8 }, () => ({ sum: [0, 0, 0] as Rgb, n: 0 }));
    const step = Math.max(1, Math.floor((w * h) / 1600));
    for (let i = 0; i < w * h; i += step) {
      const cell = cells[Math.min(7, Math.floor(((i % w) / w) * 8))];
      for (let c = 0; c < 3; c++) cell.sum[c] += data[i * 4 + c];
      cell.n++;
    }
    const wanted = size > 40 ? 2 : 2.7;
    const grounds = cells.filter(({ n }) => n).map(({ sum, n }) => sum.map((c) => c / n) as Rgb);
    const seen = grounds.map((g) => {
      const mixed = ink.rgb.map((c, i) => c * ink.alpha + g[i] * (1 - ink.alpha)) as Rgb;
      return { g, ratio: contrast(mixed, g) };
    });
    const bad = seen.filter(({ ratio }) => ratio < wanted);
    if (bad.length < 3) return [];
    told.add(element);
    return [`"${text}" (${place(box)}) can hardly be read: ${hex(ink.rgb)} on about ${hex(bad[0].g)}.`];
  });
}

/* ---------------------------------------------------- painting --------------------------------------------------- */

const NO_TEXT =
  '*,*::before,*::after{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important}text,tspan{fill:transparent!important;stroke:none!important}';
const xml = (text: string): string =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');

/** A few sample points: enough to notice that something is still missing. */
const signature = (canvas: HTMLCanvasElement): string => {
  const { context } = canvasOf(48, 48);
  context.drawImage(canvas, 0, 0, 48, 48);
  return context.getImageData(0, 0, 48, 48).data.join();
};

async function paintPage(page: Document, size: Size, side: number, extra = ''): Promise<HTMLCanvasElement> {
  const css = [...page.querySelectorAll('style')].map((style) => style.textContent ?? '').join('\n');
  const body = new XMLSerializer().serializeToString(page.body).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size.width}" height="${size.height}"><style>${xml(css + extra)}</style><foreignObject x="0" y="0" width="${size.width}" height="${size.height}">${body}</foreignObject></svg>`;
  // As a blob: address the canvas could not be read afterwards.
  const image = await imageOf(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
  const scale = side / Math.max(size.width, size.height);
  const { canvas, context } = canvasOf(size.width * scale, size.height * scale);
  let before = '';
  // Safari shows the picture before the typefaces and photographs in it are ready.
  for (let i = 0; i < 4; i++) {
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const now = signature(canvas);
    if (now === before) break;
    before = now;
    await new Promise((done) => setTimeout(done, 40));
  }
  return canvas;
}

/** Null when the answer contains no page. */
export async function setUp(answer: string, material: Material[], size: Size): Promise<Easel | null> {
  const draft = readDraft(answer);
  if (!draft) return null;
  const wrong = new Set<string>();
  const surfaces = surfacesOf(draft.body.outerHTML, draft.css);
  const wantsHand = /\bhand\b/.test(draft.body.outerHTML);
  await placeMaterial(draft, material, wrong);
  const { frame, page } = await openRoom(size);
  try {
    const style = page.createElement('style');
    style.textContent = [DEFAULTS, draft.css, surfaces, frameOf(size)].join('\n');
    page.head.append(style);
    for (const { name, value } of draft.body.attributes) page.body.setAttribute(name, value);
    page.body.append(...[...draft.body.childNodes].map((node) => page.importNode(node, true)));
    if (wantsHand) page.body.insertAdjacentHTML('beforeend', HAND);
    const unknown = await dress(page);
    for (const family of unknown) wrong.add(`Nobody has the typeface "${family}". Inter stood in for it.`);
    await Promise.all([...page.images].map((image) => image.decode().catch(() => undefined)));
    await cutPictures(page, wrong);
    await printPictures(page, wrong);
  } catch (error) {
    frame.remove();
    throw error;
  }
  return {
    title: draft.title,
    async flaws() {
      const { flaws, lines } = measure(page, size);
      const ground = await paintPage(page, size, 800, NO_TEXT);
      const dull = faint(lines, ground, page, ground.width / size.width);
      const flat = !lines.length && new Set(signature(ground).match(/\d+,\d+,\d+,\d+/g)).size < 3;
      return [...(flat ? ['The picture is empty.'] : []), ...wrong, ...flaws, ...dull].slice(0, 9);
    },
    mended: () => mend(answer, page, size),
    paint: (side) => paintPage(page, size, side),
    close: () => frame.remove()
  };
}
