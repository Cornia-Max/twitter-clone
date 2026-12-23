import { useState } from 'react';
import cn from 'clsx';
import { mirror } from '@/mirror';
import { findSite } from '@/os/api';
import { getBrand, isInk } from '@/ui/brands';
import { getActor } from '@/world/actors';
import { inventedSite } from '@/world/sites';
import { BrandLogo } from '@/ui/brand-logo';
import { hostOf, internalPage } from '../../engine/address';
import { badge, outletOnHost } from '../../press/outlets';
import { Icon } from '../icon';

/** The little picture of a site: the brand we know, the outlet's own mark, or the real icon. */
export function Favicon({
  url,
  icon,
  size = 16,
  className
}: {
  url: string;
  icon?: string;
  size?: number;
  className?: string;
}): React.JSX.Element {
  const [broken, setBroken] = useState<string[]>([]);
  const host = hostOf(url);
  const box = cn('shrink-0 overflow-hidden', className);
  if (internalPage(url) || !host)
    return (
      <span className={box} style={{ width: size, height: size }}>
        <BrandLogo brand='chrome' size={size} />
      </span>
    );
  const outlet = outletOnHost(host);
  if (outlet)
    return <img src={badge(outlet)} alt='' width={size} height={size} className={cn(box, 'rounded-[20%]')} />;
  const brand = findSite(host)?.site.brand;
  // A black mark (X, GitHub, Vercel) is white on a dark page.
  const ink = isInk(brand);
  if (brand && getBrand(brand))
    return (
      <span
        className={cn(box, 'grid place-items-center', ink && 'text-black dark:text-white')}
        style={{ width: size, height: size }}
      >
        <BrandLogo brand={brand} size={size} mono={ink} />
      </span>
    );
  const invented = inventedSite(host);
  const own = invented && getActor(invented.ownerId)?.avatarUrl;
  // The icon a page names is not always there; then the one the site is known by.
  const src = [icon, own, mirror.faviconUrl(host, size > 24 ? 64 : 32)].find(
    (one) => one && !broken.includes(one)
  );
  if (!src)
    return <Icon name='public' size={size} className={cn(box, 'text-[#5f6368] dark:text-[#9aa0a6]')} />;
  return (
    <img
      src={src}
      alt=''
      width={size}
      height={size}
      loading='lazy'
      className={cn(box, 'object-contain')}
      onError={() => setBroken((list) => [...list, src])}
    />
  );
}
