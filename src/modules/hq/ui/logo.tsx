import { Avatar } from '@/ui/avatar';
import { BrandLogo } from '@/ui/brand-logo';
import { CompanyLogo } from '@/ui/run-company/logo';
import { getActor } from '@/world/actors';
import { brandKeyOf } from '../engine/opening';
import type { Firm } from '../engine/state';

/** The company's own mark: its real one, the one drawn for it, or its initial. */
export function FirmLogo({ firm, size = 24 }: { firm: Firm; size?: number }): React.JSX.Element {
  const brand = brandKeyOf(firm);
  if (brand) return <BrandLogo brand={brand} variant='tile' size={size} title={firm.name} />;
  const drawn = firm.logoUrl ?? getActor(firm.id)?.avatarUrl;
  if (firm.real && !drawn) return <CompanyLogo name={firm.name} domain={firm.domain} size={size} />;
  return <Avatar src={drawn} name={firm.name} size={size} square />;
}
