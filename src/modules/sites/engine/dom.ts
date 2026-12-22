import type { PageInspection } from '@/contracts/mirror';

/* What the page script (src/mirror/server/edit-script.ts) does inside the frame, for documents on this side. */

const NOT_TEXT = /^(script|style|noscript|template)$/i;
const flat = (text: string | null | undefined): string => (text ?? '').replace(/\s+/g, ' ').trim();

function texts(root: Element, found: string[] = [], shown?: (element: Element) => boolean): string[] {
  for (const child of root.childNodes)
    if (child.nodeType === 3) {
      if (flat((child as Text).data) && (shown?.(root) ?? true)) found.push((child as Text).data);
    } else if (child.nodeType === 1) {
      const { localName } = child as Element;
      if (!NOT_TEXT.test(localName) && localName !== 'svg') texts(child as Element, found, shown);
    }
  return found;
}

/** The words of an element, or what a picture is described as. Has to agree with `label` in the page script. */
export function labelOf(element: Element): string {
  if (element.localName === 'img') return flat(element.getAttribute('alt'));
  if (element.localName === 'svg') return flat(element.getAttribute('aria-label'));
  if (element.localName === 'picture') {
    const image = element.querySelector('img');
    return image ? labelOf(image) : '';
  }
  return flat(texts(element).join(' '));
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
  visible: boolean;
  fontSize: number;
}

/** A page as it stood in the frame at one moment. */
export class PageView {
  readonly body: HTMLElement;
  private readonly boxes: number[][];
  private fills?: Map<number, string>;

  constructor(readonly seen: PageInspection) {
    this.body = new DOMParser().parseFromString(seen.html, 'text/html').body;
    this.boxes = seen.boxes;
  }

  box(element: Element): Box {
    const [x = 0, y = 0, width = 0, height = 0, visible = 0, fontSize = 0] =
      this.boxes[Number(element.getAttribute('data-mw-i') ?? -1)] ?? [];
    return { x, y, width, height, visible: visible === 1, fontSize };
  }
  visible(element: Element): boolean {
    return this.box(element).visible;
  }
  /** The colour that is seen behind an element: that of the nearest painted one around it, or of the page. */
  ground(element: Element | null): string {
    this.fills ??= new Map(this.seen.fills);
    for (let one = element; one; one = one.parentElement) {
      const color = this.fills.get(Number(one.getAttribute('data-mw-i') ?? -1));
      if (color) return color;
    }
    return this.seen.look.background;
  }
  /** What can be read there, without words for screen readers and the second half of buttons that roll over on hover. */
  words(element: Element): string {
    if (/^(img|svg|picture)$/.test(element.localName)) return labelOf(element);
    const parts = texts(element, [], (one) => this.visible(one)).map(flat);
    if (!parts.length) return labelOf(element);
    return parts.every((part) => part === parts[0]) ? parts[0] : flat(parts.join(' '));
  }
  /** The same element in the page as its server sent it, when it was there already. */
  original(element: Element, untouched: PageView): Element | null {
    const number = element.getAttribute('data-mw-p');
    return number === null ? null : untouched.body.querySelector(`[data-mw-p="${number}"]`);
  }
  marked(group: string, n: number | string): Element | null {
    return this.body.querySelector(`[data-mw="${group}.${n}"]`);
  }
}
