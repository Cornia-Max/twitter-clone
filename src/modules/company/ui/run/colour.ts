import { BRANDS } from '@/ui/brands';
import { useActor } from '@/world/actors';
import { hostOf } from '@/world/employers';
import { publicFacts } from '@/world/public-facts';
import type { Id } from '@/contracts/common';

/** The colour people know a company by. White says nothing, so it does not count. */
export function useCompanyColour(id: Id): string | undefined {
  const actor = useActor(id);
  const { accent } = publicFacts.use((s) => ({ accent: s.byId[id]?.facts.accent }));
  const domain = actor?.website ? hostOf(actor.website) : undefined;
  const brand = Object.values(BRANDS).find((one) => one.domain === domain)?.color;
  return [brand, accent].find(
    (colour) => colour && /^#[0-9a-f]{6}$/i.test(colour) && !/^#f{6}$/i.test(colour)
  );
}
