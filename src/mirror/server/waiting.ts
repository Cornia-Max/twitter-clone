/* A page's own code never runs here, so what waits for it would wait forever. */

/** What a loader says about itself: 'skeleton', 'Spinner_ring__x1', 'loading-banner'. */
const NAME = /(^|[^a-z])(?:skeleton|spinner|shimmer|preloader|loader|loading)(?![a-z])/i;
/** These two only say that something moves, which may as well be an ornament. */
const MOTION = /(^|\s)animate-(pulse|spin)(\s|$)/;
const CONTENT =
  'img, picture, video, audio, canvas, iframe, object, input, select, textarea, button, a[href], [style*="url("], [data-bg]';
const WAITING = /\b(?:loading|please wait)\b[^.…]{0,30}(?:\.{3}|…)?/gi;

/** Grey bars that pulse and rings that turn until something has been fetched. */
function dropLoaders(document: Document): void {
  const known = new Map<Element, boolean>();
  /** Whether there is nothing to read, see or use in it. A table is as empty as its rows, a caption only a caption. */
  const isEmpty = (element: Element): boolean => {
    let result = known.get(element);
    if (result !== undefined) return result;
    const parts = element.localName === 'table' ? [...element.querySelectorAll('tbody')] : [element];
    let text = parts.map((part) => part.textContent ?? '').join('');
    for (const caption of element.querySelectorAll('figcaption, footer'))
      if (!caption.querySelector('a, button')) text = text.replace(caption.textContent ?? '', '');
    text = text.trim();
    result =
      !(text.length < 200 ? text.replace(WAITING, '').trim() : text) && !element.querySelector(CONTENT);
    known.set(element, result);
    return result;
  };

  for (const element of document.querySelectorAll('[class], [data-slot]')) {
    const name = `${element.getAttribute('class') ?? ''} ${element.getAttribute('data-slot') ?? ''}`;
    const isNamed = NAME.test(name);
    if ((!isNamed && !MOTION.test(name)) || !element.isConnected || element.matches(CONTENT)) continue;
    if (!isNamed && !isEmpty(element.parentElement!)) continue;
    // The box goes with it as long as it holds nothing else.
    for (let box = element; !/^(html|body|main)$/.test(box.localName) && isEmpty(box);) {
      const outer = box.parentElement!;
      // A table takes its headings along, so what is around it has to be looked at anew.
      if (box.textContent?.trim()) known.clear();
      box.remove();
      box = outer;
    }
  }
}

/** Digits that roll to their number: all ten stand in the page, and the number itself only for screen readers. */
function stopDigits(document: Document): void {
  for (const reel of document.querySelectorAll('[aria-hidden="true"]')) {
    if (!/0123456789|9876543210/.test((reel.textContent ?? '').replace(/\s/g, ''))) continue;
    const spoken = [reel.previousElementSibling, reel.nextElementSibling].find((element) =>
      /sr-only|visually-?hidden/i.test(element?.getAttribute('class') ?? '')
    );
    if (spoken) reel.textContent = spoken.textContent;
  }
}

/** Ends what would wait forever for the page's own code, which never runs here. */
export function stopWaiting(document: Document): void {
  dropLoaders(document);
  stopDigits(document);
}
