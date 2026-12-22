import { useState } from 'react';
import cn from 'clsx';
import { ICON_PATHS } from './brand-icons';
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

const FOUR_COLOUR_G = (
  <>
    <path
      fill='#4285F4'
      d='M23.5 12.27c0-.85-.08-1.67-.22-2.45H12v4.64h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.09 3.57-5.16 3.57-8.81z'
    />
    <path
      fill='#34A853'
      d='M12 24c3.24 0 5.96-1.07 7.94-2.91l-3.87-3a7.2 7.2 0 0 1-10.73-3.78H1.35v3.1A12 12 0 0 0 12 24z'
    />
    <path fill='#FBBC05' d='M5.34 14.31a7.2 7.2 0 0 1 0-4.62v-3.1H1.35a12 12 0 0 0 0 10.82l3.99-3.1z' />
    <path
      fill='#EA4335'
      d='M12 4.76c1.76 0 3.34.61 4.59 1.8l3.43-3.44A11.98 11.98 0 0 0 1.35 6.59l3.99 3.1A7.16 7.16 0 0 1 12 4.76z'
    />
  </>
);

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
  const colour = mono ? 'currentColor' : variant === 'tile' ? (brand?.glyph ?? brand?.color) : brand?.color;

  const mark =
    key === 'google' && !mono ? (
      <svg viewBox='0 0 24 24' width={inner} height={inner} aria-hidden>
        {FOUR_COLOUR_G}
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
