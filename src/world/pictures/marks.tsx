import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { ICON_PATHS } from '@/ui/brand-icons';
import { MARKS } from '@/ui/brand-marks';
import { BRANDS, getBrand } from '@/ui/brands';
import type { BrandKey } from '@/ui/brands';

/** Brands whose exact mark can be put into a picture as `logo:<key>`. */
export const LOGOS = (Object.keys(BRANDS) as BrandKey[]).filter(
  (key) => MARKS[key] || ICON_PATHS[getBrand(key)?.icon ?? '']
);

const plain = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]/g, '');

/** The brands a text speaks of. */
export function logosIn(text: string): { key: BrandKey; name: string }[] {
  return LOGOS.flatMap((key) => {
    const { name } = BRANDS[key];
    const found =
      name.length > 1 &&
      new RegExp(
        `(^|[^\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`,
        'u'
      ).test(text);
    return found ? [{ key, name }] : [];
  });
}

/** The mark as an SVG document: in its own colours, or in one colour. */
export function logoSvg(key: string, colour?: string): string | null {
  const wanted = LOGOS.find(
    (known) => known === key || plain(known) === plain(key) || plain(BRANDS[known].name) === plain(key)
  );
  const brand = getBrand(wanted);
  if (!wanted || !brand) return null;
  const path = ICON_PATHS[brand.icon ?? ''];
  const mark = MARKS[wanted];
  if (path && (colour || !mark))
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="${colour ?? brand.color}" d="${path}"/></svg>`;
  if (!mark) return null;
  const host = document.createElement('div');
  const root = createRoot(host);
  flushSync(() =>
    root.render(
      <svg xmlns='http://www.w3.org/2000/svg' viewBox={mark.viewBox}>
        {mark.art}
      </svg>
    )
  );
  const svg = host.querySelector('svg');
  const text = svg && new XMLSerializer().serializeToString(svg);
  // Unmounting while React may still be rendering the screen would warn.
  setTimeout(() => root.unmount());
  return text;
}
