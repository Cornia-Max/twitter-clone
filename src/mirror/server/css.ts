/* Addresses inside a mirrored page. */

export const absolute = (value: string, base: string): string | undefined => {
  const trimmed = value.trim();
  if (/^(data:image\/|#|about:blank)/i.test(trimmed)) return trimmed;
  try {
    const url = new URL(trimmed, base);
    return /^https?:$/.test(url.protocol) ? url.href : undefined;
  } catch {
    return undefined;
  }
};

/** Rewrites url(...) and @import in CSS and drops the two legacy ways of running code from a stylesheet. */
export function absoluteCss(css: string, base: string): string {
  // Behind the last bracket every "url(" would search the whole rest in vain.
  const end = css.lastIndexOf(')') + 1;
  const addresses = css
    .slice(0, end)
    .replace(/url\((?:\s*"([^"]*)"\s*|\s*'([^']*)'\s*|([^)]*))\)/gi, (whole, double, single, bare) => {
      const quote = double !== undefined ? '"' : single !== undefined ? "'" : '';
      const target = String(double ?? single ?? bare);
      return /^\s*(data:|#)/i.test(target) ? whole : `url(${quote}${absolute(target, base) ?? ''}${quote})`;
    });
  return (addresses + css.slice(end))
    .replace(
      /@import\s+(['"])([^'"]+)\1/gi,
      (_, quote: string, target: string) => `@import ${quote}${absolute(target, base) ?? ''}${quote}`
    )
    .replace(/expression\s*\(|-moz-binding\s*:/gi, 'none(');
}

/** Style sheets that a line of script switches on once they have loaded are ordinary ones here. */
export function wakeStyles(document: Document): void {
  for (const link of document.querySelectorAll('link[onload]')) {
    const then = link.getAttribute('onload') ?? '';
    if (/\brel\s*=\s*['"]?stylesheet/i.test(then)) link.setAttribute('rel', 'stylesheet');
    const media = /\bmedia\s*=\s*['"]([^'"]*)/i.exec(then)?.[1];
    if (media !== undefined || (/stylesheet/i.test(then) && link.getAttribute('media') === 'print'))
      link.setAttribute('media', media || 'all');
  }
}
