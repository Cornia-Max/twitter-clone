/* What reads and copies a page from within. The same function runs in the hidden window and, handed over as text, in
   every sandboxed frame of it (the player's website, a mirrored page), because nobody can look into those from outside.
   So it must not use anything that is not in it. */

/** A page as it looks right now, ready to be painted: one tree, the rules that apply, and what is still to be fetched. */
export interface Copy {
  /** XHTML of <html>. Pictures that have to be put in are `eyes:<n>`, frames are `<img data-eyes-frame="n">`. */
  html: string;
  css: string;
  width: number;
  height: number;
  background: string;
  /** Addresses behind `eyes:<n>`, with how large they are shown at most. */
  files: { url: string; width: number; font?: boolean }[];
  /** Style sheets of others, which a page may use but not read. They go where the css says `eyes-sheet:<n>`. */
  sheets: string[];
  /** For the typefaces in those: what is used, in lower case, and every letter that is written. */
  families: string[];
  letters: string;
}

/** What stands on a page, top to bottom, the way somebody reads it. */
export interface Reading {
  title: string;
  text: string;
  links: { text: string; url: string }[];
  pictures: { url: string; alt: string; width: number; height: number }[];
  height: number;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Agent {
  /** Pictures in view are there, typefaces too, and nothing says that it is loading. */
  ready(): boolean;
  /** Brings the words into view. Null when they are nowhere, otherwise where the part around them is. */
  find(words: string): Box | null;
  copy(): Copy;
  /** `within`: only this part of the page. */
  read(within?: Element): Reading;
}

export function agentOf(win: Window & typeof globalThis): Agent {
  const doc = win.document;
  const squash = (text: string): string => text.replace(/\s+/g, ' ').trim();
  const seen = (element: Element): boolean => {
    const style = win.getComputedStyle(element);
    return style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) > 0.02;
  };
  const inView = ({ left, top, right, bottom }: DOMRect): boolean =>
    right > 0 && bottom > 0 && left < win.innerWidth && top < win.innerHeight;
  const scrolls = (element: Element): boolean =>
    /auto|scroll|overlay/.test(win.getComputedStyle(element).overflowY) &&
    element.scrollHeight > element.clientHeight + 1;
  const root = (): Element => doc.scrollingElement ?? doc.documentElement;
  const scrollerOf = (element: Element): Element => {
    for (let around = element.parentElement; around && around !== doc.body; around = around.parentElement)
      if (scrolls(around)) return around;
    return root();
  };

  const ready = (): boolean => {
    if (doc.readyState !== 'complete' || doc.fonts.status !== 'loaded') return false;
    for (const image of doc.images) {
      if (image.complete || !image.currentSrc) continue;
      if (inView(image.getBoundingClientRect())) return false;
    }
    for (const waiting of doc.querySelectorAll(
      '[aria-busy="true"],[role="progressbar"]:not([aria-valuenow]),.animate-pulse,.animate-spin,[data-skeleton]'
    ))
      if (seen(waiting) && inView(waiting.getBoundingClientRect())) return false;
    return true;
  };

  const find = (words: string): Box | null => {
    const plain = (text: string): string =>
      squash(text)
        .toLowerCase()
        .replace(/[“”"'’`#*]/g, '');
    const wanted = plain(words);
    if (!wanted) return null;
    let best: Element | undefined;
    let score = 0;
    const walker = doc.createTreeWalker(doc.body, win.NodeFilter.SHOW_ELEMENT);
    for (let node = walker.nextNode() as Element | null; node; node = walker.nextNode() as Element | null) {
      if (/^(script|style|noscript|svg)$/i.test(node.tagName)) continue;
      const text = node.textContent ?? '';
      if (text.length > 20_000 || !plain(text).includes(wanted)) continue;
      const box = node.getBoundingClientRect();
      if (box.width < 1 || box.height < 1 || !seen(node)) continue;
      // The heading that says exactly this, then the smallest thing that says it.
      const value =
        (/^h[1-6]$/i.test(node.tagName) ? 3 : 1) +
        wanted.length / Math.max(wanted.length, plain(text).length);
      if (value >= score) [best, score] = [node, value];
    }
    if (!best) return null;
    const scroller = scrollerOf(best);
    const top = scroller === root() ? 0 : scroller.getBoundingClientRect().top;
    // What sticks to the top of the page stays above it.
    let cover = 0;
    for (const element of doc.elementsFromPoint(win.innerWidth / 2, top + 4))
      for (let around: Element | null = element; around; around = around.parentElement)
        if (/sticky|fixed/.test(win.getComputedStyle(around).position)) {
          const { height, bottom } = around.getBoundingClientRect();
          if (height < win.innerHeight / 3) cover = Math.max(cover, bottom - top);
        }
    scroller.scrollTop += best.getBoundingClientRect().top - top - cover - 24;
    // The part they mean is the block these words belong to.
    let part = best;
    if (/^h[1-6]$/i.test(best.tagName)) {
      const next = best.parentElement;
      if (next && next.getBoundingClientRect().height < win.innerHeight * 0.8) part = next;
    } else while (part.parentElement && part.getBoundingClientRect().height < 44) part = part.parentElement;
    const { left, top: y, width, height } = part.getBoundingClientRect();
    return { x: left, y, width, height };
  };

  const copy = (): Copy => {
    const files: Copy['files'] = [];
    const known = new Map<string, number>();
    const put = (url: string, width: number, font?: boolean): string => {
      if (/^data:/.test(url) && url.length < 200_000 && font === undefined) return url;
      let n = known.get(url);
      if (n === undefined) {
        n = files.length;
        known.set(url, n);
        files.push({ url, width, ...(font && { font }) });
      }
      files[n].width = Math.max(files[n].width, width);
      return `eyes:${n}`;
    };
    const absolute = (url: string, base: string): string => {
      try {
        return new win.URL(url, base).href;
      } catch {
        return url;
      }
    };
    const withFiles = (css: string, base: string, width: number, font?: boolean): string =>
      css.replace(
        /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"']*))\s*\)/g,
        (whole, a?: string, b?: string, c?: string) => {
          const url = (a ?? b ?? c ?? '').trim();
          return !url || url.startsWith('#') ? whole : `url("${put(absolute(url, base), width, font)}")`;
        }
      );

    // Movements end where they lead; endless ones stand still.
    for (const animation of doc.getAnimations?.() ?? [])
      try {
        animation.finish();
      } catch {
        animation.cancel();
      }

    /* A picture cannot be scrolled: what was scrolled away is moved away instead, and what stuck keeps its place. All of
       it is put back at once, before anybody could see it. */
    const undo: (() => void)[] = [];
    const change = (element: HTMLElement, name: string, value: string): void => {
      const [before, priority] = [
        element.style.getPropertyValue(name),
        element.style.getPropertyPriority(name)
      ];
      const had = element.hasAttribute('style');
      element.style.setProperty(name, value, 'important');
      undo.push(() => {
        if (before) element.style.setProperty(name, before, priority);
        else element.style.removeProperty(name);
        if (!had) element.removeAttribute('style');
      });
    };
    const everything = [...doc.querySelectorAll<HTMLElement>('html,body,body *')];
    const pinned = everything.filter((element) => win.getComputedStyle(element).position === 'sticky');
    const places = pinned.map((element) => element.getBoundingClientRect());
    const scrolled = everything.filter(
      (element) => (element.scrollTop || element.scrollLeft) && element !== doc.body
    );
    for (const element of scrolled) {
      const { scrollTop: y, scrollLeft: x } = element;
      undo.push(() => {
        element.scrollTop = y;
        element.scrollLeft = x;
      });
      element.scrollTop = element.scrollLeft = 0;
      if (element === root()) {
        // Not by `translate`: what is fixed to the window would then hang on the page.
        const { marginTop, marginLeft } = win.getComputedStyle(doc.body);
        change(doc.body, 'margin-top', `${parseFloat(marginTop) - y}px`);
        if (x) change(doc.body, 'margin-left', `${parseFloat(marginLeft) - x}px`);
        continue;
      }
      for (const part of [...element.children] as HTMLElement[]) change(part, 'translate', `${-x}px ${-y}px`);
      change(element, 'overflow', 'hidden');
    }
    for (const [i, element] of pinned.entries()) {
      change(element, 'position', 'relative');
      for (const side of ['top', 'left', 'right', 'bottom']) change(element, side, 'auto');
      const now = element.getBoundingClientRect();
      change(element, 'top', `${places[i].top - now.top}px`);
      change(element, 'left', `${places[i].left - now.left}px`);
    }

    const NOTHING = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
    const DROP = /^(script|noscript|link|template|meta|title|base|style|source|track|audio)$/i;
    let frames = 0;
    let letters = '';
    const families = new Set<string>();
    const copyOf = (node: Node): Node | null => {
      if (node.nodeType === 3) {
        letters += node.nodeValue ?? '';
        return node.cloneNode();
      }
      if (node.nodeType !== 1) return null;
      const element = node as HTMLElement;
      if (DROP.test(element.localName) && !element.closest('svg')) return null;
      const style = win.getComputedStyle(element);
      if (style.display === 'none' && element.localName !== 'option') return null;
      const box = element.getBoundingClientRect();
      const twin = (inside: string): HTMLImageElement => {
        const image = doc.createElement('img');
        for (const { name, value } of element.attributes)
          if (/^(class|style|id|data-[\w-]+)$/.test(name)) image.setAttribute(name, value);
        image.src = inside;
        // The box it had: the rules of a frame or a canvas do not hold for a picture.
        image.style.setProperty('width', `${element.offsetWidth || box.width}px`, 'important');
        image.style.setProperty('height', `${element.offsetHeight || box.height}px`, 'important');
        image.style.setProperty('display', style.display === 'inline' ? 'inline-block' : style.display);
        image.style.setProperty('object-fit', 'fill');
        return image;
      };
      if (element.localName === 'iframe') {
        const image = twin(NOTHING);
        image.dataset.eyesFrame = String(frames++);
        return image;
      }
      if (element.localName === 'canvas')
        try {
          return twin((element as HTMLCanvasElement).toDataURL());
        } catch {
          return twin(NOTHING);
        }
      if (element.localName === 'video') {
        const { poster } = element as HTMLVideoElement;
        const image = twin(poster && inView(box) ? put(poster, box.width) : NOTHING);
        image.style.setProperty('object-fit', style.objectFit);
        return image;
      }
      const made = element.cloneNode(false) as HTMLElement;
      for (const { name, value } of [...made.attributes])
        if (/^on/i.test(name) || /^(srcset|sizes|loading|nonce|autofocus)$/i.test(name))
          made.removeAttribute(name);
        else if (/[:@]/.test(name) && !/^(xlink|xml|xmlns)(:|$)/.test(name)) made.removeAttribute(name);
        else if (name === 'style' && value.includes('url('))
          made.setAttribute(name, withFiles(value, doc.baseURI, box.width));
      if (element.localName === 'img') {
        const image = element as HTMLImageElement;
        const near = inView(box) && image.naturalWidth > 0;
        (made as HTMLImageElement).src = near ? put(image.currentSrc || image.src, box.width) : NOTHING;
        // Those out of view are not fetched, but they still take up their room.
        if (!near && box.width) {
          made.style.setProperty('width', `${image.offsetWidth}px`, 'important');
          made.style.setProperty('height', `${image.offsetHeight}px`, 'important');
        }
      } else if (element.localName === 'image') {
        const href = element.getAttribute('href') ?? element.getAttribute('xlink:href');
        if (href) made.setAttribute('href', put(absolute(href, doc.baseURI), box.width));
      } else if (element.localName === 'input') {
        const { type, value, checked } = element as HTMLInputElement;
        if (type !== 'password') made.setAttribute('value', value);
        letters += value + (element as HTMLInputElement).placeholder;
        if (checked) made.setAttribute('checked', '');
        else made.removeAttribute('checked');
      } else if (element.localName === 'textarea') {
        made.textContent = (element as HTMLTextAreaElement).value;
        letters += made.textContent + (element as HTMLTextAreaElement).placeholder;
        return made;
      } else if (element.localName === 'option') {
        if ((element as HTMLOptionElement).selected) made.setAttribute('selected', '');
        else made.removeAttribute('selected');
      } else if (element.localName === 'details' && !(element as HTMLDetailsElement).open)
        made.removeAttribute('open');
      if (inView(box)) for (const name of style.fontFamily.split(',')) families.add(bare(name));
      const children = element.shadowRoot ? element.shadowRoot.childNodes : element.childNodes;
      for (const child of children) {
        const one = copyOf(child);
        if (one) made.append(one);
      }
      return made;
    };
    const bare = (name: string): string =>
      name
        .trim()
        .replace(/^['"]|['"]$/g, '')
        .toLowerCase();

    let tree: HTMLElement;
    try {
      tree = copyOf(doc.documentElement) as HTMLElement;
    } finally {
      for (const put of undo.reverse()) put();
    }

    /* Rules that match nothing here would only make the picture heavy; conditions are decided now, because inside a
       picture the answers would be others. */
    const classes = new Set(
      [...doc.querySelectorAll('[class]')].flatMap((element) => [...element.classList])
    );
    const matches = (selector: string): boolean => {
      // Most rules can be told by a class nobody has, which is much quicker than asking the page.
      if (!/:(?:not|is|where|has)\(|,|\\[0-9a-f]/i.test(selector))
        for (const [, name] of selector.matchAll(/\.((?:\\.|[\w-]|[^\x00-\x7f])+)/g))
          if (!classes.has(name.replace(/\\(.)/g, '$1'))) return false;
      const plain = selector
        .replace(
          /::?(?:before|after|first-line|first-letter|marker|placeholder|selection|backdrop|-webkit-[\w-]+|-moz-[\w-]+|file-selector-button)(?:\([^)]*\))?/g,
          ''
        )
        .replace(/:(?:hover|focus-visible|focus-within|focus|active)\b/g, ':not(*)');
      try {
        return !!doc.querySelector(plain.replace(/(^|[\s,>+~])(?=$|[,>+~])/g, '$1*') || '*');
      } catch {
        return !/:(hover|focus|active)/.test(selector);
      }
    };
    const loaded = new Set<string>();
    doc.fonts.forEach((face) => {
      if (face.status === 'loaded') loaded.add(`${bare(face.family)}|${face.unicodeRange}`);
    });
    const covers = (range: string): boolean => {
      if (!range) return true;
      const spans = range.split(',').map((part) => {
        const [, from, to] = /U\+([0-9a-f?]+)(?:-([0-9a-f]+))?/i.exec(part) ?? [];
        return from
          ? [parseInt(from.replace(/\?/g, '0'), 16), parseInt(to ?? from.replace(/\?/g, 'f'), 16)]
          : [0, 0x10ffff];
      });
      return [...new Set(letters)].some((letter) => {
        const code = letter.codePointAt(0)!;
        return code > 32 && spans.some(([from, to]) => code >= from && code <= to);
      });
    };
    let css = '';
    const sheets: string[] = [];
    const take = (rules: CSSRuleList, base: string): string => {
      let out = '';
      for (const rule of rules) {
        const inner = (rule as CSSGroupingRule).cssRules as CSSRuleList | undefined;
        const kind = rule.constructor.name;
        if ('selectorText' in rule) {
          const text = rule.cssText;
          if (matches(String(rule.selectorText)) || inner?.length)
            out += text.includes('url(') ? withFiles(text, base, win.innerWidth) : text;
        } else if ('media' in rule && 'styleSheet' in rule) {
          const { styleSheet, media } = rule as CSSImportRule;
          if (styleSheet && (!media.mediaText || win.matchMedia(media.mediaText).matches))
            out += from(styleSheet);
        } else if ('media' in rule) {
          if (win.matchMedia((rule as CSSMediaRule).media.mediaText).matches && inner)
            out += take(inner, base);
        } else if (/^\s*@font-face/i.test(rule.cssText)) {
          const { style } = rule as CSSFontFaceRule;
          const family = bare(style.getPropertyValue('font-family'));
          const range = style.getPropertyValue('unicode-range');
          if (!families.has(family) || !covers(range)) continue;
          // One format is enough, the best one.
          const src = style.getPropertyValue('src');
          const urls = src.match(/url\([^)]*\)(?:\s*format\([^)]*\))?/g) ?? [];
          const url = urls.find((one) => /woff2/.test(one)) ?? urls[0];
          const kept = rule.cssText.replace(/src:[^;]*;/, url ? `src: ${url};` : 'src: ;');
          out += url ? withFiles(kept, base, 0, true) : rule.cssText;
        } else if (/^\s*@(keyframes|-webkit-keyframes|page|namespace|charset)/i.test(rule.cssText)) continue;
        else if (inner && inner.length) {
          const head = rule.cssText.slice(0, rule.cssText.indexOf('{'));
          const body = take(inner, base);
          if (body) out += `${head}{${body}}\n`;
        } else if (!inner || kind === 'CSSLayerStatementRule') out += rule.cssText;
        out += '\n';
      }
      return out;
    };
    const from = (sheet: CSSStyleSheet): string => {
      try {
        return take(sheet.cssRules, sheet.href ?? doc.baseURI);
      } catch {
        if (!sheet.href) return '';
        sheets.push(sheet.href);
        return `/*eyes-sheet:${sheets.length - 1}*/`;
      }
    };
    for (const sheet of [...doc.styleSheets, ...(doc.adoptedStyleSheets ?? [])])
      if (!sheet.disabled && (!sheet.media.mediaText || win.matchMedia(sheet.media.mediaText).matches))
        css += from(sheet);

    const solid = (element: Element): string => {
      const { backgroundColor } = win.getComputedStyle(element);
      return /^(transparent|rgba\(.*,\s*0\))$/.test(backgroundColor) ? '' : backgroundColor;
    };
    const [htmlStyle, bodyStyle] = [
      win.getComputedStyle(doc.documentElement),
      win.getComputedStyle(doc.body)
    ];
    // The root of a picture is another one: lengths in rem and what the root hands down go by it.
    css += `\nsvg#eyes{font-size:${htmlStyle.fontSize}}html{display:block;height:${win.innerHeight}px;overflow:hidden}body{min-height:0}*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}`;
    // A pattern on the body covers the whole window when the root has none, however short the page is.
    if (
      !solid(doc.documentElement) &&
      htmlStyle.backgroundImage === 'none' &&
      bodyStyle.backgroundImage !== 'none'
    ) {
      const fixed = bodyStyle.backgroundAttachment === 'fixed';
      const root = doc.documentElement.getBoundingClientRect();
      const size =
        bodyStyle.backgroundSize === 'auto' && /gradient\(/.test(bodyStyle.backgroundImage)
          ? `100% ${fixed ? win.innerHeight : root.height}px`
          : bodyStyle.backgroundSize;
      const image = withFiles(`background-image:${bodyStyle.backgroundImage}`, doc.baseURI, win.innerWidth);
      const at =
        !fixed && root.top < 0 && bodyStyle.backgroundPosition === '0% 0%'
          ? `0 ${root.top}px`
          : bodyStyle.backgroundPosition;
      css += `html{${image};background-size:${size};background-position:${at};background-repeat:${bodyStyle.backgroundRepeat}}html>body{background:none!important}`;
    }
    return {
      html: new win.XMLSerializer().serializeToString(tree),
      css,
      width: win.innerWidth,
      height: win.innerHeight,
      background:
        solid(doc.documentElement) ||
        solid(doc.body) ||
        (/dark/.test(bodyStyle.colorScheme) ? '#121212' : '#ffffff'),
      files,
      sheets,
      families: [...families],
      letters: [...new Set(letters)].join('')
    };
  };

  const read = (within: Element = doc.body): Reading => {
    const links: Reading['links'] = [];
    const pictures: Reading['pictures'] = [];
    const lines: string[] = [];
    let line = '';
    const end = (): void => {
      const text = line
        .replace(/[ \t]+/g, ' ')
        .trim()
        .replace(/^(?:- )+/, '- ');
      // The mark of a list or a heading waits for its words, which are often one box further in.
      if (/^(?:-|#+)$/.test(text)) return void (line = `${text} `);
      if (text && text !== lines[lines.length - 1]) lines.push(text);
      line = '';
    };
    const walk = (node: Node, pre: boolean): void => {
      if (node.nodeType === 3) {
        const text = node.nodeValue ?? '';
        if (!pre) return void (line += text.replace(/\s+/g, ' '));
        const parts = text.split('\n');
        parts.forEach((part, i) => {
          line += part;
          if (i < parts.length - 1) {
            lines.push(line);
            line = '';
          }
        });
        return;
      }
      if (node.nodeType !== 1) return;
      const element = node as HTMLElement;
      const tag = element.localName;
      if (/^(script|style|noscript|template|head)$/.test(tag)) return;
      const style = win.getComputedStyle(element);
      if (style.display === 'none' || style.visibility === 'hidden') return;
      if (tag === 'svg' || element.getAttribute('role') === 'img') {
        const name = element.getAttribute('aria-label');
        if (name) line += ` ${name} `;
        return;
      }
      if (tag === 'img') {
        const { currentSrc, src, alt } = element as HTMLImageElement;
        const { width, height } = element.getBoundingClientRect();
        const url = currentSrc || src;
        if (width >= 64 && height >= 48 && url) {
          pictures.push({ url, alt: squash(alt), width: Math.round(width), height: Math.round(height) });
          line += ` [picture ${pictures.length}${alt ? `: ${squash(alt).slice(0, 140)}` : ''}] `;
        }
        return;
      }
      if (tag === 'iframe') return void (line += ' [eyes-frame] ');
      if (tag === 'br') return end();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') {
        const { value, placeholder, type } = element as HTMLInputElement;
        if (type !== 'hidden' && type !== 'password' && (value || placeholder))
          line += ` [${squash(value || placeholder)}] `;
        return;
      }
      const block = !/^(inline|contents)/.test(style.display);
      const cell = tag === 'td' || tag === 'th';
      if (
        block &&
        !cell &&
        !/flex|grid/.test(style.display === 'block' ? '' : (parentDisplay(element) ?? ''))
      )
        end();
      if (/^h[1-6]$/.test(tag)) line += `${'#'.repeat(Number(tag[1]))} `;
      if (tag === 'li') line += '- ';
      const label = !element.textContent?.trim() && element.getAttribute('aria-label');
      if (label) line += ` [${squash(label)}] `;
      if (tag === 'a' && (element as HTMLAnchorElement).href) {
        const { href } = element as HTMLAnchorElement;
        const text = squash(element.textContent ?? '') || element.getAttribute('aria-label') || '';
        if (text && /^https?:|^\//.test(href) && links.length < 400)
          links.push({ text: text.slice(0, 120), url: href });
      }
      for (const child of element.shadowRoot?.childNodes ?? element.childNodes)
        walk(child, pre || /^pre/.test(style.whiteSpace));
      if (cell) line += ' | ';
      else if (tag === 'tr' || (block && !/flex|grid/.test(parentDisplay(element) ?? ''))) end();
      else if (block) line += '  ';
    };
    const parentDisplay = (element: Element): string | undefined => {
      const around = element.parentElement;
      if (!around) return undefined;
      const { display, flexDirection } = win.getComputedStyle(around);
      return /flex/.test(display) && !/column/.test(flexDirection) ? display : undefined;
    };
    walk(within, false);
    end();
    return {
      title: doc.title,
      text: lines.join('\n').replace(/\n{3,}/g, '\n\n'),
      links,
      pictures,
      height: Math.max(root().scrollHeight, ...everyScroller(within))
    };
  };
  const everyScroller = (within: Element): number[] =>
    [...within.querySelectorAll('*')].filter(scrolls).map(({ scrollHeight }) => scrollHeight);

  return { ready, find, copy, read };
}

export type Order = 'ready' | 'find' | 'copy' | 'read';

/** Answers the window around it. Goes into sandboxed pages as text: see `frameAgent`. */
function answerParent(make: typeof agentOf): void {
  const agent = make(window);
  // Kept from the start: pages of this world are told later that nothing is around them.
  const host = parent;
  addEventListener('message', (event: MessageEvent) => {
    const order = event.data as { eyes?: number; order?: Order; words?: string } | null;
    if (event.source !== host || typeof order?.eyes !== 'number' || !order.order) return;
    let answer: unknown;
    try {
      answer = order.order === 'find' ? agent.find(String(order.words ?? '')) : agent[order.order]();
    } catch (error) {
      host.postMessage({ eyes: order.eyes, problem: String(error) }, '*');
      return;
    }
    host.postMessage({ eyes: order.eyes, answer }, '*');
  });
}

/** The same as a script for a page in a sandbox. */
export const frameAgent = (): string => `(${String(answerParent)})(${String(agentOf)});`;
