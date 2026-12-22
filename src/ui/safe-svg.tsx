import { useMemo, useState } from 'react';
import cn from 'clsx';
import DOMPurify from 'dompurify';
import type { CSSProperties } from 'react';

const ANIMATION = ['animate', 'animateTransform', 'animateMotion', 'mpath', 'set', 'use'];
const LOCAL = /^(#|data:image\/(png|jpe?g|gif|webp|avif);)/i;

/** Drops `url(…)`, `@import` and `href`s that leave the document. */
const localCss = (css: string): string =>
  css.replace(/@import[^;]*;?/gi, '').replace(/url\(\s*(['"]?)(?!#|data:image\/)[^)]*\)/gi, 'none');

/**
 * Finds the drawing in whatever a model wrote (prose, code fences, a missing xmlns, unclosed tags) and returns clean,
 * self-contained SVG, or null when there is none.
 */
export function cleanSvg(source: string): string | null {
  if (typeof window === 'undefined') return null;
  const start = source.search(/<svg[\s>]/i);
  if (start < 0) return null;
  const end = source.toLowerCase().lastIndexOf('</svg>');
  const raw = end > start ? source.slice(start, end + 6) : `${source.slice(start)}</svg>`;
  const body = DOMPurify.sanitize(raw, {
    USE_PROFILES: { svg: true, svgFilters: true },
    ADD_TAGS: ANIMATION,
    ADD_ATTR: ['href', 'xlink:href', 'dominant-baseline', 'repeatCount', 'attributeName', 'from', 'to', 'by'],
    RETURN_DOM: true
  }) as HTMLElement;
  const svg = body.querySelector('svg');
  if (!svg) return null;

  for (const element of [svg, ...svg.querySelectorAll('*')]) {
    for (const { name, value } of [...element.attributes]) {
      if (/(^|:)href$/i.test(name) && !LOCAL.test(value.trim())) element.removeAttribute(name);
      else if (/url\(/i.test(value)) element.setAttribute(name, localCss(value));
    }
    if (element.localName === 'style') element.textContent = localCss(element.textContent ?? '');
  }
  const width = parseFloat(svg.getAttribute('width') ?? '');
  const height = parseFloat(svg.getAttribute('height') ?? '');
  const box = svg
    .getAttribute('viewBox')
    ?.trim()
    .split(/[\s,]+/)
    .map(Number);
  if (box?.length === 4 && box.every(Number.isFinite)) {
    // Without a size an <img> falls back to 300x150 or stretches; the viewBox is what the artist meant.
    if (!width || svg.getAttribute('width')?.includes('%')) svg.setAttribute('width', String(box[2]));
    if (!height || svg.getAttribute('height')?.includes('%')) svg.setAttribute('height', String(box[3]));
  } else {
    svg.setAttribute('viewBox', `0 0 ${width || 300} ${height || 150}`);
    svg.setAttribute('width', String(width || 300));
    svg.setAttribute('height', String(height || 150));
  }
  return new XMLSerializer().serializeToString(svg);
}

/** A data: URL that can only draw: shown through <img>, an SVG can neither run scripts nor load anything. */
export function svgDataUrl(svg: string): string {
  const clean = cleanSvg(svg);
  return clean ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(clean)}` : '';
}

interface SafeSvgProps {
  svg: string;
  alt: string;
  className?: string;
  style?: CSSProperties;
  onClick?: () => void;
}

/** A drawing written by Claude or taken from the web. */
export function SafeSvg({ svg, alt, className, style, onClick }: SafeSvgProps): React.JSX.Element {
  const url = useMemo(() => svgDataUrl(svg), [svg]);
  const [failed, setFailed] = useState('');
  if (!url || failed === url)
    return (
      <span
        role='img'
        aria-label={alt}
        className={cn('inline-grid min-h-16 min-w-16 place-items-center bg-neutral-500/10 p-3', className)}
        style={style}
      >
        <span className='text-center text-xs opacity-60'>{alt || 'Image'}</span>
      </span>
    );
  return (
    <img
      src={url}
      alt={alt}
      draggable={false}
      className={className}
      style={style}
      onClick={onClick}
      onError={() => setFailed(url)}
    />
  );
}
