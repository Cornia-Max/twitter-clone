import { z } from 'zod';
import { brain } from '@/brain';
import { rng } from '@/kernel/rng';
import { getActor } from './actors';
import { faces } from './faces';
import { COUNTRIES } from './names';
import { crowd, persona, personaId } from './personas';
import { getPlayer } from './player';
import type { Lane } from '@/brain';
import type { Life } from './personas';

const SYSTEM = `You populate a simulated world with ordinary invented people. For each reference you get a few bare facts: age, country, initials and a temperament from 0 to 1. Work out who that turns out to be: one particular person with one particular life, the way a census of the whole planet would find them, not a type.
- name: how they are shown on social media. Mostly the name somebody of that age and background would have, with these initials; for some a first name, a nickname, lower case, a joke. Nobody famous.
- handle: at most 15 letters, digits and underscores, picked on the day they signed up, years ago or last month. It belongs to this name and this person: mostly the name itself or part of it, for others a nickname, a hobby, a place, a joke that has aged. Digits are what those have who came too late for the plain one: the minority, and rarely an age.
- city: where they live, as they would put it in a profile; empty when they would not say.
- occupation: what fills their days, concretely: which work, where, for whom. People without work, in school, retired, ill or in between are people too. Few have anything to do with technology.
- interests: three to five, each specific enough to argue about: a club, a band, a tool, a game, a cause, a grudge.
- voice: how exactly they write online: length, spelling, punctuation, habits, languages they mix in, what they never do. No two alike.
- bio: what they typed into the profile field about themselves, in their own voice: a fragment, a job, a joke, a line of a song, a few emojis. Never somebody else's description of them ("Runs a bakery and loves ..."). Many leave it empty.
- picture: what their profile picture shows: themselves (man or woman), something else, or none.
The people of one answer have nothing in common with each other, unless <met> says where they were all met. Then each has a reason of their own to be there, and most of their work and interests explain it; in everything else they are as different as before.`;

/** Where people were met who did not get there by chance. */
export interface Meeting {
  /** In a few words, e.g. 'the comments of a trade journal for data centers'. */
  where: string;
  /** Where nearly all of them live, if that is part of it. */
  country?: string;
  /** Where each of them lives, when that is known already, as from the card somebody pays with. */
  homeOf?: (seed: string) => string | undefined;
}

/** Who somebody meets online is hardly ever from their own country, unless that is a large one. */
const NEARBY = 0.03;
/** Until 22 December it was this many, and every comment section sounded like the player's own town. */
const ONCE_NEARBY = 0.18;
/** Was given the player's country only because there were too many of them. */
export const wasOnceNearby = (seed: string): boolean => {
  const draw = rng(`facts:${seed}`).next();
  return draw >= NEARBY && draw < ONCE_NEARBY;
};

const PER_CALL = 20;
const HANDLE = /^[A-Za-z0-9_]{4,15}$/;

const share = (value: number): string => value.toFixed(1);

/** What is known of somebody before Claude works out who they are. The same for the same seed. */
function facts(seed: string, meeting?: Meeting): { country: string; line: string } {
  const r = rng(`facts:${seed}`);
  const { age, traits: t } = persona(seed);
  const home = meeting?.country ?? getPlayer()?.home.country;
  const country =
    meeting?.homeOf?.(seed) ??
    (home && r.chance(meeting?.country ? 0.9 : NEARBY) ? home : r.weighted(COUNTRIES));
  // Without a nudge every language model calls everybody the same dozen names.
  const letter = (): string => r.pick([...'AABBCCDDEEFFGGHHIIJJKKLLMMNNOOPPRRSSTTUVVWWXYYZZ']);
  return {
    country,
    line: `${age}, ${country}, ${letter()}. ${letter()}.; warm ${share(t.warmth)}, distrustful ${share(t.skepticism)}, funny ${share(t.humor)}, generous ${share(t.generosity)}, hot-headed ${share(t.temper)}, good with tech ${share(t.techSavvy)}, always online ${share(t.activity)}`
  };
}
/** The same for people Claude works out in another place, together with something they do there. */
export const bareFacts = (seed: string): { country: string; line: string } => facts(seed);
/** Where somebody lives who comes from this seed. */
export const countryOf = (seed: string): string => facts(seed).country;

/**
 * Has Claude work out who the people behind these seeds are, twenty a call: a few hundred cost about a cent. Whoever has
 * been met already stays who they are. Pass only people the player cannot have seen: names and pictures change here.
 */
export async function castPeople(seeds: string[], lane: Lane = 'ambient', meeting?: Meeting): Promise<void> {
  const open = seeds.filter((seed) => !crowd.get().lives[personaId(seed)] && !getActor(personaId(seed)));
  const groups = Array.from({ length: Math.ceil(open.length / PER_CALL) }, (_, i) =>
    open.slice(i * PER_CALL, (i + 1) * PER_CALL)
  );
  await Promise.all(groups.map((group) => cast(group, lane, meeting)));
}

async function cast(seeds: string[], lane: Lane, meeting?: Meeting): Promise<void> {
  const refs = seeds.map((_, i) => `p${i + 1}`);
  const known = seeds.map((seed) => facts(seed, meeting));
  const { people } = await brain.json({
    task: 'world.casting',
    lane,
    system: SYSTEM,
    prompt: [
      ...known.map(({ line }, i) => `<${refs[i]}>${line}</${refs[i]}>`),
      ...(meeting ? [`<met>${meeting.where}</met>`] : [])
    ].join('\n'),
    maxTokens: 9000,
    schema: z.object({
      people: z
        .array(
          z.object({
            ref: z.enum(refs as [string, ...string[]]),
            name: z.string(),
            handle: z.string(),
            city: z.string(),
            occupation: z.string(),
            interests: z.array(z.string()),
            voice: z.string(),
            bio: z.string(),
            picture: z.enum(['man', 'woman', 'something else', 'none'])
          })
        )
        .describe('everybody, once')
    })
  });
  crowd.set((s) => {
    const taken = new Set(Object.values(s.lives).map(({ handle }) => handle.toLowerCase()));
    const looks = faces();
    for (const { ref, ...person } of people) {
      const seed = seeds[refs.indexOf(ref)];
      const life = tidy(person);
      if (!seed || s.lives[personaId(seed)] || !life) continue;
      life.handle = freeHandle(life, taken);
      taken.add(life.handle.toLowerCase());
      s.lives[personaId(seed)] = {
        ...life,
        face: looks.profile(seed, life.picture, persona(seed).age),
        country: known[refs.indexOf(ref)].country
      };
    }
  });
}

const letters = (text: string): string =>
  text
    .normalize('NFKD')
    .replace(/[\s.-]+/g, '_')
    .replace(/\W/g, '');

/** The handle they wanted, or what they made of it because somebody else has it. */
function freeHandle({ handle, name }: Life, taken: Set<string>): string {
  const wanted =
    [handle, letters(handle), letters(name).toLowerCase()]
      .map((one) => one.slice(0, 15))
      .find((one) => HANDLE.test(one)) ?? `${letters(name) || 'user'}_`.slice(0, 11);
  const r = rng(`handle:${wanted}:${name}`);
  let free = wanted;
  while (!HANDLE.test(free) || taken.has(free.toLowerCase()))
    free = `${wanted.slice(0, 11)}${r.int(10, 9999)}`;
  return free;
}

const line = (text: string, max: number): string => text.replace(/\s+/g, ' ').trim().slice(0, max);

function tidy(person: Life): Life | null {
  const life: Life = {
    name: line(person.name, 40),
    handle: person.handle.trim().replace(/^@/, ''),
    city: line(person.city, 40),
    occupation: line(person.occupation, 120),
    interests: person.interests
      .map((interest) => line(interest, 60))
      .filter(Boolean)
      .slice(0, 5),
    voice: line(person.voice, 220),
    bio: person.bio.trim().slice(0, 160),
    picture: person.picture
  };
  return life.name && life.occupation && life.voice && life.interests.length ? life : null;
}
