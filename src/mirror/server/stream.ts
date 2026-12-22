/**
 * React sends a page in parts: first the whole, with a placeholder for whatever takes longer, then at the end of the same
 * document each late part in a hidden element, followed by a line of script that moves it to its place. Those scripts
 * are dropped here, so this reads what they say and does it.
 */
const MOVES = /\$R([CRS])\("([^"]+)","([^"]+)"(?:,(\[\[.*?\]\]))?\)/g;

const sheetsIn = (list: string): string[] => {
  try {
    return (JSON.parse(list) as string[][]).map(([href]) => href);
  } catch {
    return [];
  }
};

/** Takes away everything from `node` to the comment that closes the part it stands in, and returns that comment. */
function clear(node: ChildNode | null): ChildNode | null {
  for (let depth = 0; node;) {
    const mark = node.nodeType === 8 ? (node as Comment).data : '';
    if (/^\/[$&]$/.test(mark) && !depth--) break;
    if (/^(\$[?!~]?|&)$/.test(mark)) depth++;
    const next: ChildNode | null = node.nextSibling;
    node.remove();
    node = next;
  }
  return node;
}

export function finishStream(document: Document): void {
  if (!document.querySelector('[hidden][id*="S:"]')) return;
  for (const script of document.querySelectorAll('script:not([src])'))
    for (const [, kind, first, second, list] of (script.textContent ?? '').matchAll(MOVES)) {
      const [place, part] = kind === 'S' ? [second, first] : [first, second];
      const late = document.getElementById(part);
      const gap = document.getElementById(place);
      late?.remove();
      if (!late || !gap) continue;
      const parent = gap.parentNode!;
      const end = kind === 'S' ? gap : clear(gap);
      for (const node of [...late.childNodes]) parent.insertBefore(node, end);
      if (kind === 'S') gap.remove();

      // Styles that only this part needs arrive with it.
      for (const href of sheetsIn(list ?? '')) {
        const known = [...document.querySelectorAll('link[rel="stylesheet"]')];
        if (known.some((link) => link.getAttribute('href') === href)) continue;
        const link = document.createElement('link');
        link.setAttribute('rel', 'stylesheet');
        link.setAttribute('href', href);
        document.head.append(link);
      }
    }
  for (const style of document.querySelectorAll('style[data-precedence][media="not all"]'))
    style.removeAttribute('media');
}
