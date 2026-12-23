import { newId } from '@/kernel/ids';
import { rng } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { mirror } from '@/mirror';
import { getActor, rememberActor } from '@/world/actors';
import { placeOf } from '@/world/sites';
import { localName } from '@/world/local-names';
import { FIRST_NAMES, LAST_NAMES } from '@/world/names';
import { persona } from '@/world/personas';
import { getPlayer } from '@/world/player';
import type { Actor } from '@/contracts/actors';
import type { Id } from '@/contracts/common';
import type { CaseParty, LegalCase } from '@/contracts/law';
import type { Court } from './courts';

/** Letters and digits of a name, for an address. */
const slugOf = (name: string): string =>
  name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/&/g, ' ')
    .replace(/\b(llp|llc|pllc|pc|apc|ltd|law|offices?|of|the|and|co|gmbh|chambers|attorneys?|at)\b/g, '')
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 24) || 'counsel';

const mailName = (name: string): string =>
  name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z ]+/g, '')
    .trim()
    .replace(/\s+/g, '.');

/** An address nobody in the real world uses. Null when that cannot be found out right now. */
export async function freeDomain(name: string): Promise<string | null> {
  const slug = slugOf(name);
  for (const host of [`${slug}law.com`, `${slug}-legal.com`, `${slug}.legal`, `${slug}-lawyers.net`]) {
    const status = await mirror.domain(host).catch(() => null);
    if (!status) return null;
    if (!status.registered) return host;
  }
  return null;
}

export const actorBase = (seed: string): Pick<Actor, 'traits' | 'relation' | 'interests' | 'reach'> => ({
  traits: persona(seed).traits,
  relation: { sentiment: 0, familiarity: 0, notes: [] },
  interests: ['law'],
  reach: 400
});

/** An invented lawyer as somebody in the world: they read mail, pick up the phone and remember. */
export function lawyerActor(input: {
  id?: Id;
  seed: string;
  name: string;
  firm: string;
  domain: string;
  city: string;
  headline: string;
  bio?: string;
  voice?: string;
  avatarUrl?: string;
}): Actor {
  const { seed, name, firm, domain, city } = input;
  return rememberActor({
    ...actorBase(seed),
    id: input.id ?? newId('law'),
    kind: 'persona',
    name,
    real: false,
    simulatable: true,
    handles: { email: `${mailName(name)}@${domain}` },
    website: `https://${domain}`,
    headline: input.headline,
    bio: input.bio,
    ...(input.avatarUrl && { avatarUrl: input.avatarUrl }),
    occupation: `lawyer at ${firm}`,
    location: city,
    voice:
      input.voice ??
      'precise, dry, short sentences, signs with the name of the firm, never says more than necessary',
    age: rng(`age:${seed}`).int(31, 66)
  });
}

/** Somebody who works there is called as people there are. */
export function nameIn(seed: string, country: string): string {
  const r = rng(`somebody:${seed}`);
  return localName(seed, country)?.name ?? `${r.pick(FIRST_NAMES)} ${r.pick(LAST_NAMES)}`;
}

/** Two surnames, as law firms are really named. */
export function firmName(seed: string, country: string): string {
  const r = rng(`firm:${seed}`);
  const partners = Array.from({ length: 12 }, (_, i) => nameIn(`${seed}:${i}`, country).split(' ').at(-1)!);
  const [a, b, c] = [...new Set([...partners, ...r.sample(LAST_NAMES, 3)])];
  const end = country === 'US' ? r.pick([' LLP', ' LLP', ' PC']) : country === 'GB' ? ' LLP' : '';
  return r.chance(0.35) ? `${a}, ${b} & ${c}${end}` : `${a} & ${b}${end}`;
}

/**
 * Who writes for the other side. A company keeps the firm it has, whatever the case; private people take whoever takes
 * them. Always invented: no real law firm is given words it never said.
 */
export async function counselFor(
  party: CaseParty,
  court: Court,
  seed: string
): Promise<CaseParty['counsel']> {
  const client = party.actorId ? getActor(party.actorId) : undefined;
  const steady = client?.kind === 'org' ? `${client.id}:counsel` : seed;
  const id = `counsel_${rng(steady)
    .int(1, 2 ** 40)
    .toString(36)}`;
  const known = getActor(id);
  const firm = known?.occupation?.replace(/^lawyer at /, '') ?? firmName(steady, court.country);
  if (known) return { firm, lawyer: known.name, actorId: id };
  const domain = await freeDomain(firm);
  const name = nameIn(`counsel:${steady}`, court.country);
  if (!domain) return { firm, lawyer: name };
  lawyerActor({
    id,
    seed: steady,
    name,
    firm,
    domain,
    city: court.city,
    headline: `Counsel for ${party.name} at ${firm}`
  });
  return { firm, lawyer: name, actorId: id };
}

/** A court has a handful of judges, and people meet the same one again. */
export const seatOf = (court: Pick<Court, 'id' | 'small'>, caseId: Id): string =>
  `judge:${court.id}:${rng(`seat:${caseId}`).int(1, court.small ? 2 : 5)}`;

/** Judges are invented too, one name per court and case. */
export function judgeFor(court: Court, caseId: Id): NonNullable<LegalCase['judge']> {
  const seed = seatOf(court, caseId);
  const r = rng(seed);
  const middle = r.pick([...'ABCDEFGHJKLMNPRSTW']);
  const id = `judge_${r.int(1, 2 ** 40).toString(36)}`;
  const known = getActor(id);
  const [first, surname] = nameIn(seed, court.country).split(' ');
  const last = known?.name.split(' ').at(-1) ?? surname;
  const name = court.country === 'US' ? `${first} ${middle}. ${last}` : `${first} ${last}`;
  if (!known)
    rememberActor({
      ...actorBase(seed),
      id,
      kind: 'persona',
      name: `Judge ${first} ${last}`,
      real: false,
      simulatable: true,
      handles: {},
      headline: `Judge, ${court.name}`,
      occupation: `judge at the ${court.name}, ${court.division}`,
      location: court.city,
      voice:
        'patient until interrupted, asks short exact questions, wants documents, rules in plain sentences',
      age: r.int(46, 69)
    });
  return { name, initials: `${first[0]}${middle}${last[0]}`, actorId: id };
}

/** Website for a firm: designed by the `sites` module, or at least an address of its own. */
export async function settleFirm(actorId: Id): Promise<string | null> {
  const actor = getActor(actorId);
  if (!actor) return null;
  if (actor.website) return placeOf(actor.website).host;
  const host =
    (await tryService('sites')
      ?.openSite(actorId)
      .catch(() => null)) ?? (await freeDomain(actor.name));
  if (host)
    rememberActor({
      ...actor,
      website: `https://${host}`,
      handles: { ...actor.handles, email: `office@${host}` }
    });
  return host;
}

export const homeOf = (): {
  city: string;
  region: string;
  country: string;
  countryCode: string;
  timezone: string;
} => {
  const home = getPlayer()?.home;
  return {
    city: home?.city || 'Wilmington',
    region: home?.region || 'Delaware',
    country: home?.country || 'United States',
    countryCode: home?.countryCode || 'US',
    timezone: home?.timezone || 'UTC'
  };
};
