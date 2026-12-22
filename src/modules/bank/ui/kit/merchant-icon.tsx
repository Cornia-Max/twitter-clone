import { useState } from 'react';
import cn from 'clsx';
import {
  ArrowLeftRight,
  Banknote,
  Cpu,
  Globe,
  HandCoins,
  Landmark,
  Megaphone,
  Plug,
  Receipt,
  Scale,
  Server,
  ShoppingBag,
  Undo2,
  Users,
  Wrench
} from 'lucide-react';
import { BrandLogo } from '@/ui/brand-logo';
import { mirror } from '@/mirror';
import { brandOf } from '../../engine/merchant';
import type { LucideIcon } from 'lucide-react';
import type { Txn, TxnCategory } from '@/contracts/money';

const ICONS: Partial<Record<TxnCategory, LucideIcon>> = {
  transfer: ArrowLeftRight,
  income: Banknote,
  sales: Banknote,
  payout: Banknote,
  compute: Cpu,
  hosting: Server,
  domains: Globe,
  software: Cpu,
  payroll: Users,
  shopping: ShoppingBag,
  fees: Receipt,
  interest: Receipt,
  taxes: Landmark,
  legal: Scale,
  marketing: Megaphone,
  loan: HandCoins,
  refund: Undo2,
  utilities: Plug,
  hardware: Wrench
};

/** Logo of the shop, or a picture of what the money was for. */
export function MerchantIcon({
  txn,
  size = 34
}: {
  txn: Pick<Txn, 'merchant' | 'category'>;
  size?: number;
}): React.JSX.Element {
  const key = brandOf(txn.merchant);
  const site = key?.includes('.') ? key : null;
  const [seen, setSeen] = useState<{ site: string; ok: boolean } | null>(null);
  const state = seen && seen.site === site ? seen : null;
  const Icon = ICONS[txn.category] ?? Receipt;
  const inner = Math.round(size * 0.58);
  return (
    <span
      className='relative flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#dfe3e6] bg-white text-[#0a4386]'
      style={{ width: size, height: size }}
    >
      {key && !site ? (
        <BrandLogo brand={key} size={inner} />
      ) : (
        !state?.ok && <Icon size={size * 0.5} strokeWidth={1.6} />
      )}
      {site && state?.ok !== false && (
        <img
          src={mirror.faviconUrl(site, 128)}
          width={inner}
          height={inner}
          alt=''
          draggable={false}
          className={cn('rounded-[22%] object-contain', !state && 'absolute opacity-0')}
          onLoad={() => setSeen({ site, ok: true })}
          onError={() => setSeen({ site, ok: false })}
        />
      )}
    </span>
  );
}
