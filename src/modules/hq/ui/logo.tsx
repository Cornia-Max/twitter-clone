import { Avatar } from '@/ui/avatar';
import { BrandLogo } from '@/ui/brand-logo';
import { getActor } from '@/world/actors';
import { brandKeyOf } from '../engine/opening';
import type { Firm } from '../engine/state';

/** The company's own mark: its real one, the one drawn for it, or its initial. */
export function FirmLogo({ firm, size = 24 }: { firm: Firm; size?: number }): React.JSX.Element {
  const brand = brandKeyOf(firm);
  if (brand) return <BrandLogo brand={brand} size={size} title={firm.name} />;
  return <Avatar src={firm.logoUrl ?? getActor(firm.id)?.avatarUrl} name={firm.name} size={size} square />;
}
