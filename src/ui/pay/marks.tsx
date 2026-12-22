import cn from 'clsx';
import { Landmark } from 'lucide-react';
import { BrandLogo } from '../brand-logo';
import type { PayWay } from '@/contracts/pay';

/** The mark of whoever moves the money. */
export function WayMark({
  way,
  size = 40,
  className
}: {
  way: PayWay | 'wallet';
  size?: number;
  className?: string;
}): React.JSX.Element {
  if (way === 'zelle')
    return (
      <span
        aria-hidden
        className={cn('grid shrink-0 place-items-center font-extrabold text-white italic', className)}
        style={{
          width: size,
          height: size,
          fontSize: size * 0.6,
          background: '#6d1ed4',
          borderRadius: size * 0.24
        }}
      >
        Z
      </span>
    );
  if (way === 'bank')
    return (
      <span
        aria-hidden
        className={cn('grid shrink-0 place-items-center bg-[#0b3a6f] text-white', className)}
        style={{ width: size, height: size, borderRadius: size * 0.24 }}
      >
        <Landmark size={size * 0.56} strokeWidth={1.7} />
      </span>
    );
  const brand = way === 'paypal' ? 'paypal' : way === 'wallet' ? 'wallet' : 'stripe';
  return <BrandLogo brand={brand} variant='tile' size={size} className={className} />;
}

export const WAY_COLOUR: Record<PayWay | 'wallet', string> = {
  zelle: '#6d1ed4',
  bank: '#0b3a6f',
  paypal: '#0070e0',
  link: '#635bff',
  invoice: '#635bff',
  wallet: '#1a73e8'
};
