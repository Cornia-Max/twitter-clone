import { useState } from 'react';
import cn from 'clsx';
import { ICON_PATHS } from './brand-icons';
import { MARKS } from './brand-marks';
import { getBrand } from './brands';

interface BrandLogoProps {
  brand: string;
  size?: number;
  /** `glyph` just the mark in its colour (or currentColor with `mono`); `tile` a rounded launcher-style tile. */
  variant?: 'glyph' | 'tile';
  mono?: boolean;
  className?: string;
  title?: string;
}

/** A brand's mark. Falls back to its live favicon, then to its initial. */
export function BrandLogo({
  brand: key,
  size = 24,
  variant = 'glyph',
  mono,
  className,
  title
}: BrandLogoProps): React.JSX.Element {
  const brand = getBrand(key);
  const [broken, setBroken] = useState(false);
  const name = brand?.name ?? key;
  const inner = variant === 'tile' ? Math.round(size * 0.58) : size;
  const colour = mono
    ? 'currentColor'
    : variant === 'tile'
      ? (brand?.glyph ?? brand?.color ?? '#17171a')
      : brand?.color;

  const mark =
    MARKS[key] && !mono ? (
      <svg viewBox={MARKS[key].viewBox} width={inner} height={inner} fill='none' aria-hidden>
        {MARKS[key].art}
      </svg>
    ) : brand?.icon ? (
      <svg viewBox='0 0 24 24' width={inner} height={inner} fill={colour} aria-hidden>
        <path d={ICON_PATHS[brand.icon]} />
      </svg>
    ) : brand && !broken && brand.domain.includes('.') ? (
      <img
        src={`/api/mirror/favicon?domain=${encodeURIComponent(brand.domain)}&size=128`}
        width={inner}
        height={inner}
        alt=''
        draggable={false}
        className='rounded-[22%] object-contain'
        onError={() => setBroken(true)}
      />
    ) : (
      <span className='font-bold' style={{ fontSize: inner * 0.8, lineHeight: 1, color: colour }}>
        {name[0]?.toUpperCase()}
      </span>
    );

  return (
    <span
      role='img'
      aria-label={title ?? name}
      className={cn('inline-grid shrink-0 place-items-center overflow-hidden', className)}
      style={{
        width: size,
        height: size,
        ...(variant === 'tile' && { background: brand?.tile ?? '#ffffff', borderRadius: size * 0.27 })
      }}
    >
      {mark}
    </span>
  );
}
