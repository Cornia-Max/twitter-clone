import { useId, useState } from 'react';
import cn from 'clsx';
import { ICON_PATHS } from './brand-icons';
import { MARKS } from './brand-marks';
import { getBrand } from './brands';
import { shapeOf, type IconShape } from './icon-shape';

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
  const id = useId();
  const [icon, setIcon] = useState<'loaded' | 'broken'>();
  const [shape, setShape] = useState<IconShape | null>(null);
  const name = brand?.name ?? key;
  const inner = variant === 'tile' ? Math.round(size * 0.58) : size;
  const colour = mono
    ? 'currentColor'
    : variant === 'tile'
      ? (brand?.glyph ?? brand?.color ?? '#17171a')
      : brand?.color;

  const initial = (
    <span className='font-bold' style={{ fontSize: inner * 0.8, lineHeight: 1, color: colour }}>
      {name[0]?.toUpperCase()}
    </span>
  );
  const own = MARKS[key];
  const alone = mono ? shape?.mark : undefined;
  const mark =
    own && (own.mono || !mono || !brand?.icon) ? (
      <svg viewBox={own.viewBox} width={inner} height={inner} fill='none' aria-hidden>
        {!mono ? (
          (variant === 'tile' && own.tile) || own.art
        ) : own.mono ? (
          own.mono
        ) : (
          <>
            <mask id={id} style={{ maskType: 'alpha' }}>
              {own.art}
            </mask>
            <rect x='-50%' y='-50%' width='200%' height='200%' fill='currentColor' mask={`url(#${id})`} />
          </>
        )}
      </svg>
    ) : brand?.icon ? (
      <svg viewBox='0 0 24 24' width={inner} height={inner} fill={colour} aria-hidden>
        <path d={ICON_PATHS[brand.icon]} />
      </svg>
    ) : brand && icon !== 'broken' && brand.domain.includes('.') ? (
      <span className='grid place-items-center *:col-start-1 *:row-start-1'>
        {/* On a slow line the initial stands there until the icon has come, instead of an empty disc. */}
        {!icon && (
          <span className='transition-opacity delay-300 duration-150 starting:opacity-0'>{initial}</span>
        )}
        <img
          src={`/api/mirror/favicon?domain=${encodeURIComponent(brand.domain)}&size=128`}
          width={inner}
          height={inner}
          alt=''
          draggable={false}
          className='rounded-[22%] object-contain'
          style={alone ? { opacity: 0 } : undefined}
          onLoad={(event) => {
            if (mono || variant === 'tile') setShape(shapeOf(event.currentTarget));
            setIcon('loaded');
          }}
          onError={() => setIcon('broken')}
        />
        {alone && (
          <span
            style={{
              width: inner,
              height: inner,
              background: 'currentColor',
              mask: `url("${alone}") center / contain no-repeat`
            }}
          />
        )}
      </span>
    ) : (
      initial
    );

  return (
    <span
      role='img'
      aria-label={title ?? name}
      className={cn('inline-grid shrink-0 place-items-center overflow-hidden', className)}
      style={{
        width: size,
        height: size,
        ...(variant === 'tile' && {
          background: (!own && shape?.ground) || (brand?.tile ?? '#ffffff'),
          borderRadius: size * 0.27
        })
      }}
    >
      {mark}
    </span>
  );
}
