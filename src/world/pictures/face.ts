import { mirror } from '@/mirror';
import { BRANDS, brandNamed } from '@/ui/brands';
import { actorOfDomain, ownHost } from '@/world/desks';
import { findOrg } from '@/world/orgs';
import type { Actor } from '@/contracts/actors';

const SHARED = /^(gmail|googlemail|outlook|hotmail|yahoo|icloud|proton|protonmail|gmx|aol|live)\./;

/** Where an organisation is at home on the web, as far as its picture goes. */
function homeOf(who: { name?: string; address?: string; actor?: Actor }): string | undefined {
  const { name, address, actor } = who;
  if (actor && actor.kind !== 'org' && actor.kind !== 'service') return undefined;
  const site = actor?.website && ownHost(actor.website);
  const host = (address ?? actor?.handles.email)?.split('@').pop()?.toLowerCase();
  const known = [host, site, name, actor?.name].map((key) => (key ? findOrg(key) : undefined)).find(Boolean);
  if (known) return known.domain;
  // The sender of a text message is often a word and nothing else.
  const brand = !actor && name && brandNamed(name);
  if (brand) return BRANDS[brand].domain;
  // An invented firm has no icon in the real web; asking for one would show a stranger's.
  if (!actor?.real) return undefined;
  return site ?? (host?.includes('.') && !SHARED.test(host) ? host : undefined);
}

/**
 * The picture of whoever writes or calls, the same in every app: their own one (from X, or chosen in this world), for
 * an organisation else the icon of its website. Undefined when there is none: then a letter stands there.
 */
export function pictureOf(who: { name?: string; address?: string; actor?: Actor }): string | undefined {
  if (who.actor?.avatarUrl) return who.actor.avatarUrl;
  let home = homeOf(who);
  // Only an address is known, as in the line "To": whoever answers there is known by it.
  const host = who.address?.split('@').pop()?.toLowerCase();
  if (!home && !who.actor && host && !SHARED.test(host)) {
    const actor = actorOfDomain(host);
    if (actor?.avatarUrl) return actor.avatarUrl;
    home = actor && homeOf({ ...who, actor });
  }
  return home && mirror.faviconUrl(home, 128);
}
