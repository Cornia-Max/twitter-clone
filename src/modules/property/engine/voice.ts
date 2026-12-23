import { z } from 'zod';
import { brain, brainAvailable } from '@/brain';
import { rng } from '@/kernel/rng';
import { actorCard, getActor, rememberActor } from '@/world/actors';
import { deliverEmail, sendEmail } from '@/world/comms';
import { record } from '@/world/journal';
import { FIRST_NAMES, LAST_NAMES } from '@/world/names';
import { faces } from '@/world/faces';
import { localName } from '@/world/local-names';
import { persona } from '@/world/personas';
import { playerName, simulatedPhoneNumber } from '@/world/player';
import type { Actor } from '@/contracts/actors';
import type { GeoPlace, Id, Ms } from '@/contracts/common';

export const slug = (text: string): string =>
  text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z]+/g, '-')
    .replace(/^-|-$/g, '');

/** Online people go by one word; whoever signs contracts has a first and a last name. */
export function inFull(seed: string, { countryCode }: Pick<GeoPlace, 'countryCode'>): Actor {
  const one = persona(seed);
  const known = localName(seed, countryCode);
  if (known)
    return {
      ...one,
      name: known.name,
      avatarUrl: faces().any(one.id, known.presents === 'feminine' ? 'woman' : 'man', one.age)
    };
  const [first = '', ...rest] = one.name.split(/\s+/);
  const r = rng(`name:${seed}`);
  const plain = (word: string): boolean => /^\p{Lu}\p{Ll}/u.test(word);
  return plain(first) && rest.length && plain(rest[rest.length - 1])
    ? one
    : {
        ...one,
        name: `${r.chance(0.5) && plain(first) ? first : r.pick(FIRST_NAMES)} ${r.pick(LAST_NAMES)}`
      };
}

/** Somebody with a job who can be written to. Always the same person for a seed. */
export function person(
  seed: string,
  { job, place, domain, bio }: { job: string; place: GeoPlace; domain: string; bio: string }
): Actor {
  const one = inFull(seed, place);
  const known = getActor(one.id);
  if (known) return known;
  return rememberActor({
    ...one,
    occupation: job,
    handles: {
      email: `${slug(one.name).replace(/-/g, '.')}@${domain}`,
      phone: simulatedPhoneNumber(seed, place)
    },
    location: place.city,
    headline: `${job}. ${bio}`,
    bio,
    relation: { sentiment: 0, familiarity: 0, notes: [] }
  });
}

/** Something these people now know, and only they. */
export const tellPeople = (who: Id[], text: string, at?: Ms, weight = 0.35): void =>
  void record({ text, who, public: false, weight, at });

/** The player's own words to somebody. They answer like anybody who gets mail. */
export function writeTo(actorId: Id, subject: string, text: string): boolean {
  const actor = getActor(actorId);
  if (!actor?.handles.email) return false;
  return !!sendEmail({ to: [{ name: actor.name, email: actor.handles.email }], subject, text });
}

const STYLE = `You write one business e-mail as the person described: their voice, their interests, no form letter. 40 to 130 words, plain text, line breaks between thoughts, a greeting and their name at the end. State every number from the facts exactly. Promise nothing that is not in the facts. No links, no phone numbers.`;

/**
 * A letter in the person's own words. Without Claude, and for letters where the numbers matter more than the voice, the
 * facts go out as they are.
 */
export async function letter(
  actorId: Id,
  input: { subject: string; facts: string; at?: Ms; plain?: boolean }
): Promise<void> {
  const actor = getActor(actorId);
  if (!actor) return;
  const { subject, facts, at } = input;
  tellPeople([actorId], facts, at);
  let text = `${facts}\n\n${actor.name}\n${actor.occupation}`;
  if (!input.plain && brainAvailable('react'))
    text = await brain
      .json({
        task: 'property.letter',
        lane: 'react',
        system: STYLE,
        prompt: `${actorCard(actor)}\n<to>${playerName()}</to>\n<subject>${subject}</subject>\n<facts>\n${facts}\n</facts>`,
        schema: z.object({ text: z.string() }),
        maxTokens: 420
      })
      .then((answer) => answer.text.trim() || text)
      .catch(() => text);
  deliverEmail({
    from: { name: actor.name, email: actor.handles.email ?? '' },
    subject,
    text,
    actorId,
    category: 'primary',
    important: true,
    at,
    provenance: 'simulated'
  });
}

/** Seconds and minutes that differ, so that not everything lands on the hour. */
export const jitter = (seed: string, low: number, high: number): number => rng(seed).float(low, high);
