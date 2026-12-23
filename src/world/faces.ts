import { rng } from '@/kernel/rng';
import { actors } from './actors';
import { crowd, personaAvatar } from './personas';
import type { Picture } from './personas';

/**
 * Stock portraits of randomuser.me, sorted by the age they look; pictures that are there twice are left out. There are
 * fewer of them than people in this world, so whoever is new gets a face nobody else has as long as there is one.
 */
const PORTRAITS: { from: number; to: number; men: string; women: string }[] = [
  {
    from: 0,
    to: 32,
    men: '1 2 4 6 9 10 12 14 16 18 27 28 35 38 39 40 42 44 45 46 47 51 56 57 60 62 64 65 70 73 77 85 86 89 90 95 96 97',
    women:
      '1 5 6 8 9 10 11 12 13 15 17 18 20 21 22 25 26 27 28 29 31 33 34 35 37 38 40 42 43 44 45 46 48 50 54 55 57 60 63 66 67 68 70 71 72 74 76 77 78 79 80 82 84 88 90 92 93 94 95 97'
  },
  {
    from: 25,
    to: 46,
    men: '7 11 17 19 22 30 32 33 34 36 37 41 43 49 50 53 55 58 59 63 68 71 78 80 81 88 92 94',
    women: '2 7 16 19 24 30 32 36 41 49 52 59 64 69 73 75 81 86 87 91 96'
  },
  {
    from: 34,
    to: 64,
    men: '0 3 8 20 25 26 29 31 48 54 61 69 72 74 75 79 82 83 91',
    women: '0 3 39 53 61 83'
  },
  { from: 46, to: 200, men: '5 13 21 23 24 76', women: '4 14 23' }
];

type Someone = Extract<Picture, 'man' | 'woman'>;
const isPortrait = (picture: Picture): picture is Someone => picture === 'man' || picture === 'woman';

const everyPortrait = (who: Someone, among = PORTRAITS): string[] =>
  among.flatMap(({ men, women }) =>
    (who === 'man' ? men : women)
      .split(' ')
      .map((n) => `https://randomuser.me/api/portraits/${who === 'man' ? 'men' : 'women'}/${n}.jpg`)
  );

/** Of whom it is not known how old they are, nobody would say that they are old. */
const portraits = (who: Someone, age = 30): string[] =>
  everyPortrait(
    who,
    PORTRAITS.filter(({ from, to }) => age >= from && age <= to)
  );

/** One of the portraits this world hands out, or no portrait at all: those left out are there twice. */
export const mayKeep = (url: string): boolean =>
  !url.includes('randomuser.me') ||
  (['man', 'woman'] as const).some((who) => everyPortrait(who).includes(url));

export interface Faces {
  /** For a pass, a team page, a law firm: a portrait nobody has yet, otherwise the one the fewest have. */
  any(id: string, picture: Picture, age?: number): string;
  /**
   * What somebody put into their profile online. When every portrait of that age is taken, it is a picture of something
   * else: their dog, a boat, the garden.
   */
  profile(id: string, picture: Picture, age?: number): string;
}

/** Hands out profile pictures to several people in a row. What it gives has to be kept with the person. */
export function faces(): Faces {
  const used = new Map<string, number>();
  const take = (url: string): string => {
    used.set(url, (used.get(url) ?? 0) + 1);
    return url;
  };
  for (const { avatarUrl } of Object.values(actors.get().byId)) if (avatarUrl) take(avatarUrl);
  for (const { face } of Object.values(crowd.get().lives)) if (face) take(face);
  const least = (id: string, who: Someone, age?: number): { url: string; times: number } => {
    const all = portraits(who, age).map((url) => ({ url, times: used.get(url) ?? 0 }));
    const times = Math.min(...all.map((one) => one.times));
    return rng(`face:${id}`).pick(all.filter((one) => one.times === times));
  };
  return {
    any: (id, picture, age) =>
      isPortrait(picture) ? take(least(id, picture, age).url) : personaAvatar(id, picture),
    profile(id, picture, age) {
      if (!isPortrait(picture)) return personaAvatar(id, picture);
      const { url, times } = least(id, picture, age);
      return times ? personaAvatar(id, 'something else') : take(url);
    }
  };
}
