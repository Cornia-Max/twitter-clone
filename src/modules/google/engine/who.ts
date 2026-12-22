import { mirror } from '@/mirror';
import { mail } from '@/world/comms';
import { actors, findActor, getActor, rememberActor } from '@/world/actors';
import { activeEmployees } from '@/world/company';
import { actorOfDomain, deskFor } from '@/world/desks';
import { persona } from '@/world/personas';
import { tryService } from '@/kernel/services';
import { BRANDS } from '@/ui/brands';
import {
  departmentOf,
  domainOf,
  isFreemail,
  isUnattended,
  localOf,
  looksRandom,
  mailboxKey,
  nameFromLocal,
  privateMailboxExists,
  registrable,
  sameMailbox
} from './addresses';
import { accountAt } from './receive';
import type { BounceReason } from './bounce';
import type { Actor } from '@/contracts/actors';
import type { Desk } from '@/world/desks';

/** Who is behind an address. */
export type Recipient =
  | { kind: 'self' }
  | { kind: 'desk'; desk: Desk }
  | { kind: 'actor'; actor: Actor }
  /** An automatic mailbox nobody reads. */
  | { kind: 'void' }
  | { kind: 'bounce'; reason: BounceReason }
  /** The real world cannot be reached to find out: try again later, as mail servers do. */
  | { kind: 'unknown' };

/** A private address belongs to the same invented stranger every time. */
export function strangerAt(address: string): Actor {
  const key = mailboxKey(address);
  const person = persona(`mail:${key}`);
  const name = nameFromLocal(localOf(address));
  return {
    ...person,
    name: name ?? person.name,
    // The picture and handles of a random persona would contradict the address.
    handles: { email: key },
    avatarUrl: undefined
  };
}

const decode = (text: string): string =>
  text.replace(
    /&(amp|#38|quot|#39|apos|lt|gt);/g,
    (_, e: string) => ({ amp: '&', '#38': '&', quot: '"', '#39': "'", apos: "'", lt: '<', gt: '>' })[e]!
  );

const siteNameIn = (html: string): string | undefined => {
  const tag = /<meta[^>]+(?:property|name)=["'](?:og:site_name|application-name)["'][^>]*>/i.exec(html)?.[0];
  const name = tag && /content=["']([^"']{2,60})["']/i.exec(tag)?.[1];
  return name ? decode(name).trim() : undefined;
};

const titled = (domain: string): string => {
  const [base] = domain.split('.');
  return base.length <= 4 ? base.toUpperCase() : base[0].toUpperCase() + base.slice(1);
};

/** An organisation we know only by its domain, described with what is publicly known about it. */
export async function organisationAt(domain: string): Promise<Actor> {
  const known = actorOfDomain(domain);
  if (known) return known;
  const brand = Object.values(BRANDS).find((b) => b.domain === domain)?.name;
  const [results, page] = await Promise.all([
    mirror.webSearch(domain),
    brand ? null : mirror.raw(`https://${domain}/`)
  ]);
  const own = results.filter(({ url }) => {
    try {
      return registrable(new URL(url).host) === domain;
    } catch {
      return false;
    }
  });
  const name = brand ?? (page?.status === 200 ? siteNameIn(page.body) : undefined) ?? titled(domain);
  const wiki = await mirror.wikiSummary(name);
  // The article is about them only when it talks about an organisation; "Apple" the fruit is not.
  const described =
    wiki &&
    /\b(company|corporation|organi[sz]ation|university|college|newspaper|magazine|website|startup|firm|agency|foundation|bank|institute|developer|publisher|platform|service|non-?profit|broadcaster|retailer|network)\b/i.test(
      wiki.extract
    )
      ? wiki
      : null;
  const facts = [described?.extract.slice(0, 500), own[0]?.snippet].filter(Boolean).join(' ');
  return rememberActor({
    id: `org:${domain}`,
    kind: 'org',
    name,
    real: true,
    simulatable: true,
    handles: { email: domain },
    website: `https://${domain}`,
    bio: facts || `Organisation behind ${domain}. Nothing more is known about it.`,
    interests: [],
    voice:
      'an institutional mailbox: polite, short, correct; staff sign with a first name and the department',
    traits: {
      warmth: 0.5,
      skepticism: 0.65,
      humor: 0.1,
      generosity: 0.2,
      techSavvy: 0.6,
      temper: 0.3,
      activity: described ? 0.4 : 0.6
    },
    reach: described ? 500_000 : own.length ? 5000 : 300,
    relation: { sentiment: 0, familiarity: 0, notes: [] }
  });
}

/** Domain owned in this world: its mailboxes are the player's and the staff's. */
function atOwnDomain(address: string, domain: string): Recipient {
  if (!tryService('web')?.acceptsMail(domain)) return { kind: 'bounce', reason: 'no_mx' };
  if (accountAt(address)) return { kind: 'self' };
  const colleague = activeEmployees()
    .map(({ actorId }) => getActor(actorId))
    .find((actor) => actor?.handles.email?.toLowerCase() === address.toLowerCase());
  return colleague ? { kind: 'actor', actor: colleague } : { kind: 'bounce', reason: 'no_user' };
}

export async function whoIsAt(address: string, writtenBy?: string): Promise<Recipient> {
  const domain = registrable(domainOf(address));
  if (
    tryService('web')
      ?.domains()
      .some(({ name, releasedAt }) => name === domain && !releasedAt)
  )
    return atOwnDomain(address, domainOf(address));

  if (accountAt(address)) return { kind: 'self' };

  const desk = deskFor(address);
  if (desk) return { kind: 'desk', desk };
  if (isUnattended(address)) return { kind: 'void' };
  const person =
    (writtenBy ? getActor(writtenBy) : undefined) ??
    findActor('email', address) ??
    inventedOrganisation(address) ??
    correspondent(address);
  if (person) return { kind: 'actor', actor: person };

  if (isFreemail(domain))
    return privateMailboxExists(address)
      ? { kind: 'actor', actor: rememberActor(strangerAt(address)) }
      : { kind: 'bounce', reason: 'no_user' };

  const registration = await mirror.domain(domain);
  if (!registration) return { kind: 'unknown' };
  if (!registration.registered) return { kind: 'bounce', reason: 'no_domain' };
  if (!departmentOf(address) && looksRandom(localOf(address))) return { kind: 'bounce', reason: 'no_user' };
  return { kind: 'actor', actor: await organisationAt(domain) };
}

/** An invented person who wrote first and is no actor yet: whoever signed that mail answers. */
const correspondent = (address: string): Actor | undefined => {
  const wrote = mail
    .get()
    .items.find((m) => m.provenance === 'fictional' && sameMailbox(m.from.email, address));
  if (!wrote || departmentOf(address) || !/^\p{Lu}\S+( \p{Lu}\S+)+$/u.test(wrote.from.name)) return undefined;
  return rememberActor({ ...strangerAt(address), name: wrote.from.name });
};

/** A company that exists only here and wrote to the player before: everyone there is known by the domain. */
const inventedOrganisation = (address: string): Actor | undefined => {
  const domain = domainOf(address);
  return Object.values(actors.get().byId).find(
    ({ real, handles }) => !real && !isFreemail(domain) && handles.email?.toLowerCase().endsWith(`@${domain}`)
  );
};
