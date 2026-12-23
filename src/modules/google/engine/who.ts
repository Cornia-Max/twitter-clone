import { mirror } from '@/mirror';
import { mail } from '@/world/comms';
import { findActor, getActor, rememberActor } from '@/world/actors';
import { activeEmployees } from '@/world/company';
import { actorOfDomain, deskFor } from '@/world/desks';
import { buyerAt } from '@/world/fans';
import { employerOf } from '@/world/hands';
import { findOrg, orgActor } from '@/world/orgs';
import { persona } from '@/world/personas';
import { inventedOwner } from '@/world/sites';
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
    // The picture and handles of a random persona would contradict the address, which stays as it was written: with its dots.
    handles: { email: address.trim().toLowerCase() },
    avatarUrl: undefined
  };
}

/** The same mailbox can be written in several ways; whoever is there has been somebody since the first mail. */
const known = (stranger: Actor): Actor => getActor(stranger.id) ?? rememberActor(stranger);

const titled = (domain: string): string => {
  const [base] = domain.split('.');
  return base.length <= 4 ? base.toUpperCase() : base[0].toUpperCase() + base.slice(1);
};

/** An organisation known only by its domain. Who it really is turns out when somebody opens the mail (readers.ts). */
export function organisationAt(domain: string): Actor {
  const org = findOrg(domain);
  const known = org ? orgActor(org) : actorOfDomain(domain);
  return (
    known ??
    rememberActor({
      id: `org:${domain}`,
      kind: 'org',
      name: Object.values(BRANDS).find((b) => b.domain === domain)?.name ?? titled(domain),
      real: true,
      simulatable: true,
      handles: { email: domain },
      website: `https://${domain}`,
      interests: [],
      voice: 'short and correct',
      traits: {
        warmth: 0.5,
        skepticism: 0.65,
        humor: 0.1,
        generosity: 0.2,
        techSavvy: 0.6,
        temper: 0.3,
        activity: 0.5
      },
      reach: 5000,
      relation: { sentiment: 0, familiarity: 0, notes: [] }
    })
  );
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

  // Whoever works for the player reads their own mail. The office of the company only gets what is meant for nobody there.
  const mailbox = departmentOf(address) ? undefined : findActor('email', address);
  if (mailbox && employerOf(mailbox.id)) return { kind: 'actor', actor: mailbox };

  const desk = deskFor(address);
  if (desk) return { kind: 'desk', desk };
  if (isUnattended(address)) return { kind: 'void' };
  const person =
    (writtenBy ? getActor(writtenBy) : undefined) ??
    buyerAt(address)?.person ??
    findActor('email', address) ??
    correspondent(address);
  if (person) return { kind: 'actor', actor: person };
  const invented = inventedOwner(domainOf(address));
  if (invented) return atInventedDomain(address, invented);

  if (isFreemail(domain))
    return privateMailboxExists(address)
      ? { kind: 'actor', actor: known(strangerAt(address)) }
      : { kind: 'bounce', reason: 'no_user' };

  const registration = await mirror.domain(domain);
  if (!registration) return { kind: 'unknown' };
  if (!registration.registered) return { kind: 'bounce', reason: 'no_domain' };
  if (!departmentOf(address) && looksRandom(localOf(address))) return { kind: 'bounce', reason: 'no_user' };
  return { kind: 'actor', actor: organisationAt(domain) };
}

/** An invented person who wrote first and is no actor yet: whoever signed that mail answers. */
const correspondent = (address: string): Actor | undefined => {
  const wrote = mail
    .get()
    .items.find((m) => m.provenance === 'fictional' && sameMailbox(m.from.email, address));
  if (!wrote || departmentOf(address) || !/^\p{Lu}\S+( \p{Lu}\S+)+$/u.test(wrote.from.name)) return undefined;
  return known({ ...strangerAt(address), name: wrote.from.name });
};

/** A company or a person's site that exists only here. Its offices read what comes in; anybody else there has to exist. */
const atInventedDomain = (address: string, owner: Actor): Recipient =>
  owner.kind !== 'org' || departmentOf(address)
    ? { kind: 'actor', actor: owner }
    : { kind: 'bounce', reason: 'no_user' };
