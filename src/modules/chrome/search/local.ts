import type { GeoPlace } from '@/contracts/common';

export interface LocalSearch {
  /** What is looked for: 'pizza', 'pharmacy open now'. */
  what: string;
  /** The search with the name of the place in it, as the web has to be asked. */
  web: string;
}

const HERE = /\s*\b(?:near me|near by|nearby|around me|around here|close to me|close by|in my area)\b\s*/i;

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** 'pizza near me', 'best pizza in Kingston Jamaica' for somebody in Kingston. Null when no place around here is meant. */
export function localSearch(query: string, home: GeoPlace | undefined): LocalSearch | null {
  if (!home?.city) return null;
  const land = home.countryCode === 'US' ? home.region : home.country;
  const where = `${home.city} ${land}`.trim();
  if (HERE.test(query)) {
    const what = query.replace(HERE, ' ').replace(/\s+/g, ' ').trim();
    return what ? { what, web: `${what} ${where}` } : null;
  }
  const names = [home.city, home.region, home.country].filter(Boolean).map(escaped).join('|');
  const named = new RegExp(
    `\\s*\\b(?:in |near |around )?${escaped(home.city)}\\b(?:,?\\s*(?:${names}))*`,
    'i'
  );
  if (!named.test(query)) return null;
  const what = query.replace(named, ' ').replace(/\s+/g, ' ').trim();
  if (!what || what.split(' ').length > 4) return null;
  // There is a Kingston in Jamaica and one in New York.
  const clear = query.toLowerCase().includes(land.toLowerCase());
  return { what, web: clear ? query : `${query} ${land}` };
}

/** The kind of place without the wishes around it, as a map wants to be asked. */
export const kindOfPlace = (what: string): string =>
  what
    .replace(
      /\b(?:the|find|hire|best|top|good|cheap(?:est)?|closest|nearest|open(?: now| late| today)?|24 hours?|a|an)\b/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim() || what;
