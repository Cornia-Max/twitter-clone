import { ownHost } from './desks';
import { orgOf } from './orgs';
import type { Actor } from '@/contracts/actors';

/* Who is press. The directory has eleven houses; the player writes to any paper there is, and it is one as well. */

const WRITES =
  /\b(?:reporter|journalist|editor(?:-in-chief)?|correspondent|columnist|newsroom|news desk|tips desk)\b/i;
const HOUSE =
  /\b(?:newspaper|news (?:site|website|agency|organi[sz]ation|outlet|magazine|channel|network|service)|wire service|(?:daily|weekly|public|national) (?:paper|broadcaster|magazine)|broadcaster|tabloid|gazette)\b/i;
const CALLED =
  /\b(?:news|times|post|tribune|gazette|herald|chronicle|journal|guardian|observer|telegraph|courier|gleaner|spiegel|zeitung|le monde)\b/i;
/** A post office and a shop for news about shoes are no newspapers. */
const CARRIES =
  /\b(?:parcels?|postal|post office|deliver(?:y|ies)|mail carrier|courier service|software|store)\b/i;

export const isPress = (actor: Actor): boolean => {
  if (orgOf(actor)) return orgOf(actor)?.sector === 'media';
  const about = `${actor.occupation ?? ''} ${actor.headline ?? ''}`;
  if (actor.kind !== 'org') return WRITES.test(about);
  const said = `${about} ${actor.bio ?? ''}`;
  if (CARRIES.test(said)) return false;
  return HOUSE.test(said) || WRITES.test(about) || CALLED.test(actor.name);
};

/** Where a house prints: the address its articles stand under. */
export const pressDomain = (actor: Actor): string | undefined =>
  actor.kind !== 'org' || !isPress(actor)
    ? undefined
    : (orgOf(actor)?.domain ??
      (actor.website ? ownHost(actor.website) : undefined) ??
      actor.handles.email?.toLowerCase().split('@').pop());
