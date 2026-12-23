import { createSlice } from '@/kernel/slice';
import { LEADERS, OFFICES, READ_ON } from './data';
import type { Actor } from '@/contracts/actors';
import type { Ms } from '@/contracts/common';

export { CHARACTERS } from './characters';

/** Somebody who governs, or an office that speaks for a government. */
export interface Official {
  /** On X. Empty when there is none that is known for sure. */
  handle: string;
  name: string;
  /** 'Prime Minister', 'Secretary of Commerce', or for an office what it is. */
  role: string;
  /** ISO code; 'EU' and 'UN' for the institutions. */
  country: string;
  of: string;
  kind: 'leader' | 'minister' | 'office';
  /** What it decides about. */
  field: string;
}

/** What Wikidata says has changed since the list was made. */
export const changes = createSlice('governments', () => ({
  at: 0 as Ms,
  leaders: [] as { country: string; role: 's' | 'g'; name: string; handle: string; since: string }[]
}));

const rows = (table: string): string[][] =>
  table
    .trim()
    .split('\n')
    .map((row) => row.split('|'));

const COUNTRIES = new Map(rows(LEADERS).map(([code, name]) => [code, name]));
export const countryName = (code: string): string => COUNTRIES.get(code) ?? code;

const BUILT_IN: Official[] = [
  ...rows(LEADERS).flatMap(([country, of, list]) =>
    list.split(';').map((one): Official => {
      const [role, name, handle] = one.split(':');
      return { country, of, role, name, handle, kind: 'leader', field: 'all' };
    })
  ),
  ...rows(OFFICES).map(([country, handle, name, role, kind, field]): Official => ({
    country,
    of: countryName(country),
    handle,
    name,
    role,
    kind: kind === 'person' ? 'minister' : 'office',
    field
  }))
];

const MONARCH = /^(king|queen|emperor|emir|sultan|prince|grand duke|pope)$/i;

let cached: { source: unknown; list: Official[]; byHandle: Map<string, Official> } | undefined;
function directory(): { list: Official[]; byHandle: Map<string, Official> } {
  const source = changes.get().leaders;
  if (cached?.source !== source) {
    const list = BUILT_IN.map((one): Official => {
      if (one.kind !== 'leader') return one;
      const heads = BUILT_IN.filter((o) => o.kind === 'leader' && o.country === one.country);
      const runs = /minister|chancellor|premier/i.test(one.role) ? 'g' : 's';
      const now = source.find((c) => c.country === one.country && (c.role === runs || heads.length === 1));
      return now ? { ...one, name: now.name, handle: now.handle } : one;
    });
    const byHandle = new Map<string, Official>();
    for (const one of list)
      if (one.handle && !byHandle.has(one.handle.toLowerCase())) byHandle.set(one.handle.toLowerCase(), one);
    cached = { source, list, byHandle };
  }
  return cached as { list: Official[]; byHandle: Map<string, Official> };
}

export const officials = (): Official[] => directory().list;
export const officialOf = (handle: string | undefined): Official | undefined =>
  handle ? directory().byHandle.get(handle.trim().replace(/^@/, '').toLowerCase()) : undefined;
/** The office behind somebody of this world. What the player's own accounts are called makes nobody a minister. */
export const officeOf = (actor: Pick<Actor, 'handles' | 'real'> | undefined): Official | undefined =>
  actor?.real ? officialOf(actor.handles.x) : undefined;
/** Whoever really runs a country, first. */
export const leaderOf = (country: string): Official | undefined =>
  officials().find((o) => o.kind === 'leader' && o.country === country && !MONARCH.test(o.role)) ??
  officials().find((o) => o.kind === 'leader' && o.country === country);
export const officialsOf = (country: string): Official[] => officials().filter((o) => o.country === country);

/** Those a company in the AI business has to do with first, and whom everybody follows. */
export const FRONT_ROW = [
  'realDonaldTrump',
  'POTUS',
  'VP',
  'PressSec',
  'EmmanuelMacron',
  'andyburnham',
  '_FriedrichMerz',
  'vonderleyen',
  'narendramodi',
  'MarkJCarney',
  'ZelenskyyUa',
  'GiorgiaMeloni'
];

/* ------------------------------------------------------ finding -------------------------------------------------- */

const ALSO: Record<string, string> = {
  US: 'america american usa us washington',
  GB: 'uk britain british england english london',
  EU: 'europe european brussels eu',
  UN: 'un',
  AE: 'uae emirates emirati dubai abu dhabi',
  KR: 'korea korean',
  CN: 'chinese beijing',
  FR: 'french paris',
  DE: 'german berlin',
  IT: 'italian rome',
  JM: 'jamaican kingston',
  CA: 'canadian ottawa',
  MX: 'mexican',
  BR: 'brazilian brasil',
  UA: 'ukrainian kyiv',
  IL: 'israeli',
  SA: 'saudi riyadh',
  IN: 'indian delhi',
  JP: 'japanese tokyo',
  NG: 'nigerian',
  KE: 'kenyan',
  ZA: 'african',
  AR: 'argentinian',
  ES: 'spanish',
  TR: 'turkish turkiye',
  RU: 'russian kremlin',
  AU: 'australian',
  NL: 'dutch holland'
};
const NICK: Record<string, string> = {
  realdonaldtrump: 'potus maga',
  vp: 'jd vance',
  whitehouse: 'white house government administration',
  jisnews: 'government',
  elysee: 'elysee',
  zelenskyyua: 'zelensky zelenskiy',
  mohamedbinzayed: 'mbz',
  _friedrichmerz: 'kanzler',
  eu_commission: 'commission',
  // He has no account of his own that could be confirmed; the royal one speaks for the house.
  kingsalman: 'mbs mohammed salman crown prince'
};
const FILLER = new Set([
  'of',
  'the',
  'mr',
  'mrs',
  'ms',
  'and',
  'for',
  'de',
  'la',
  'da',
  'bin',
  'al',
  'a',
  'on',
  'x',
  'twitter'
]);

const plain = (text: string): string =>
  text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
const wordsOf = (text: string): string[] =>
  plain(text)
    .split(/[^\p{L}\p{N}_]+/u)
    .filter((word) => word && !FILLER.has(word));

/** Slips of a thumb: one letter wrong, missing, doubled or swapped; two in long words. */
function near(a: string, b: string): boolean {
  if (a === b) return true;
  const [short, long] = [Math.min(a.length, b.length), Math.max(a.length, b.length)];
  // 'trmp' for Trump: with four letters one may be missing, when the first and the last are right.
  const dropped = short === 4 && long === 5 && a[0] === b[0] && a.at(-1) === b.at(-1);
  const most = short >= 8 ? 2 : short >= 5 || dropped ? 1 : 0;
  if (!most || Math.abs(a.length - b.length) > most) return false;
  let before: number[] = [];
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + Number(a[i - 1] !== b[j - 1]));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        next[j] = Math.min(next[j], before[j - 2] + 1);
    }
    before = row;
    row = next;
  }
  return row[b.length] <= most;
}

const fits = (word: string, among: string[]): number =>
  Math.max(
    0,
    ...among.map((other) =>
      other === word ? 1 : word.length >= 4 && other.startsWith(word) ? 0.9 : near(word, other) ? 0.8 : 0
    )
  );

/** How sure a first name alone is, for whom. */
const firstNameAlone = (one: Official): number => (FRONT_ROW.includes(one.handle) ? 0.8 : 0.45);

/**
 * Those a search means: a name, also misspelled, an office ('president', 'treasury'), a country, or 'prime minister of
 * Jamaica'. `home` comes first where only the office was named. Every word has to fit, so that nobody turns up for a
 * football club.
 */
export function findOfficials(query: string, home = 'US', limit = 4): Official[] {
  const asked = wordsOf(query);
  if (!asked.length || asked.length > 7) return [];
  const joined = plain(query).replace(/^@/, '').replace(/\s+/g, '');
  return officials()
    .flatMap((one, order) => {
      if (!one.handle) return [];
      const handle = one.handle.toLowerCase();
      const names = wordsOf(one.name);
      const roles = [
        ...wordsOf(one.role),
        ...(one.kind === 'leader' ? ['leader', 'head', 'government'] : [])
      ];
      const places = [...wordsOf(one.of), ...(ALSO[one.country] ?? '').split(' ')];
      const nick = (NICK[handle] ?? '').split(' ');
      let named = false;
      let sum = 0;
      for (const word of asked) {
        const byName = Math.max(fits(word, [...names, ...nick]), word === handle ? 1 : 0);
        const only = asked.length === 1 && names.length > 1 && names[0] === word;
        const value = Math.max(
          only ? firstNameAlone(one) * byName : byName,
          fits(word, roles) * 0.9,
          word.length > 1 ? fits(word, places) * 0.85 : 0
        );
        if (value < 0.6) {
          if (handle !== joined) return [];
        }
        named ||= byName > 0.7;
        sum += value;
      }
      const near_ = one.country === home ? 0.25 : one.country === 'US' ? 0.12 : 0;
      const weight = one.kind === 'leader' ? 0.45 : one.kind === 'minister' ? 0.15 : 0.1;
      const known = FRONT_ROW.includes(one.handle) ? 0.12 : 0;
      const exact = handle === joined ? 1 : named ? 0.2 : 0;
      return [
        {
          one,
          score:
            sum / asked.length +
            near_ +
            weight +
            known +
            exact -
            (MONARCH.test(one.role) ? 0.1 : 0) -
            order / 1e5
        }
      ];
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ one }) => one);
}

export { READ_ON };
