import { useState } from 'react';
import cn from 'clsx';
import { mirror } from '@/mirror';
import { BrandLogo } from '@/ui/brand-logo';
import { BRANDS } from '@/ui/brands';

const keyFor = (domain: string): string | undefined =>
  Object.entries(BRANDS).find(([, brand]) => brand.domain === domain)?.[0];

/** The mark of any organisation: the one drawn for this phone, or the one its website shows. */
export function CompanyLogo({
  name,
  domain,
  src,
  size,
  className
}: {
  name: string;
  domain?: string;
  src?: string;
  size: number;
  className?: string;
}): React.JSX.Element {
  const [failed, setFailed] = useState<string[]>([]);
  const key = domain && keyFor(domain);
  const frame = cn('shrink-0 ring-1 ring-black/8 dark:ring-white/12', className);
  if (key)
    return (
      <span className={frame} style={{ borderRadius: size * 0.27, width: size, height: size }} aria-hidden>
        <BrandLogo brand={key} variant='tile' size={size} title={name} />
      </span>
    );
  const picture = [src, domain && mirror.faviconUrl(domain, 128)].find((url) => url && !failed.includes(url));
  return (
    <span
      aria-hidden
      className={cn('grid place-items-center overflow-hidden bg-white text-[#15181d]', frame)}
      style={{ width: size, height: size, borderRadius: size * 0.27 }}
    >
      {picture ? (
        <img
          src={picture}
          alt=''
          draggable={false}
          loading='lazy'
          className='object-contain'
          style={
            picture === src
              ? { width: size, height: size, objectFit: 'cover' }
              : { width: size * 0.62, height: size * 0.62 }
          }
          onError={() => setFailed((all) => [...all, picture])}
        />
      ) : (
        <span className='font-semibold' style={{ fontSize: size * 0.42 }}>
          {name[0]?.toUpperCase()}
        </span>
      )}
    </span>
  );
}
