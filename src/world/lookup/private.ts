import { mask } from '../hands/doors';
import { accountsState } from '../accounts-state';
import { actors } from '../actors';
import { companies } from '../company';
import { findOrg } from '../orgs';
import { getPlayer } from '../player';
import { publishedByPlayer } from '../published';
import { tryService } from '@/kernel/services';
import { fold, joined, SMALL, telling, wordsIn } from './words';
import type { Unsubscribe } from '@/contracts/common';

/*
 * A search leaves this computer. What belongs to the player, and everybody and everything invented here, stays. This is
 * decided by code alone: whoever thought up the query was asked nicely as well, but that is no lock.
 */

type Source = () => (string | null | undefined)[];
const sources = new Map<string, Source>();

/** For modules in which the player names things: servers, contacts, products. */
export function belongsToPlayer(id: string, list: Source): Unsubscribe {
  sources.set(id, list);
  return () => {
    if (sources.get(id) === list) sources.delete(id);
  };
}

/** Matters that are only so in this world. Out there nobody could confirm them, and the asking alone would tell of them. */
const matters = new Map<string, (text: string) => boolean>();
export function keepsBack(id: string, isAbout: (text: string) => boolean): Unsubscribe {
  matters.set(id, isAbout);
  return () => {
    if (matters.get(id) === isAbout) matters.delete(id);
  };
}
export const staysHere = (text: string): boolean => [...matters.values()].some((isAbout) => isAbout(text));

const LEGAL =
  /[\s,]+(llc|l\.l\.c\.|inc|inc\.|incorporated|ltd|ltd\.|limited|corp|corp\.|corporation|co|co\.|company|gmbh|plc|pbc|foundation)\.?$/i;
/** Words that half of all companies and projects have in their name. Alone they give nobody away. */
const GENERIC = new Set(
  `ai app apps api the and for new labs lab llc inc ltd corp company compute computing cloud tech technology technologies systems system data digital
  studio studios group media software solutions services service network networks online global international world web site website store shop market
  research science energy capital ventures holdings partners health care home house blue green black white red silver gold north south east west
  mountain river ocean island sun moon star city street road park model models small tiny large base test demo main default project projects repo
  dataset datasets space notes note names name text speech voice music film movie food travel tours boat water fire light power smart open first
  one two three alpha beta next chat bot agent agents code dev build tool tools hub kit work works team player user admin support sales info mail
  contact hello office king queen young long short best free fast price prices law news game games phone card bank money general national public
  center centre school college university church hospital hotel club sport sports football car cars art design marketing page pages file files
  train training inference server servers machine image images video videos language languages tagger summary report reports invoice contract
  english spanish french german american caribbean jamaican european african asian baker cook grant may june august summer winter`
    .split(/\s+/)
    .filter(Boolean)
);

interface Secret {
  /** Runs of words that are one of them, without what is between the letters. */
  whole: Set<string>;
  /** Give the player or something of theirs away on their own. */
  alone: Set<string>;
  /** Parts of the names of people the player has met here. Real companies are sometimes called the same. */
  met: Set<string>;
}

const addWhole = ({ whole }: Pick<Secret, 'whole'>, text: string | undefined): void => {
  // Worlds saved long ago may lack a field.
  const one = joined(text ?? '');
  if (one.length >= 3 && !(GENERIC.has(one) || SMALL.has(one))) whole.add(one);
};

const isTelling = (one: string): boolean => one.length >= 4 && !GENERIC.has(one) && !SMALL.has(one);

/** `parts`: names of the player count in every part, however short or ordinary. */
function addName(secret: Pick<Secret, 'whole'>, name: string, into: Set<string>, parts = false): void {
  addWhole(secret, name);
  for (const part of wordsIn(name)) {
    const one = joined(part);
    if (parts ? one.length >= 2 && !SMALL.has(one) : isTelling(one)) into.add(one);
  }
}

/** Something with a name: a company, a site, a repository. `into`: where its single telling words go, if anywhere. */
function addThing(
  secret: Pick<Secret, 'whole'>,
  text: string,
  into?: Set<string>,
  places?: Set<string>
): void {
  if (findOrg(text)) return;
  // 'https://github.com/alexr/river-names' and 'alexr/river-names' are about what comes last.
  const clean = text
    .replace(/^https?:\/\/(www\.)?/i, '')
    .replace(
      /\.(com|ai|io|dev|app|net|org|co|xyz|me|info|cloud|tech|shop|store|site|vercel\.app|[a-z]{2})(?=\/|$)/gi,
      ''
    );
  for (const piece of clean.split(/[/@|:]+/)) {
    const name = piece.replace(LEGAL, '').trim();
    addWhole(secret, piece);
    addWhole(secret, name);
    const parts = wordsIn(name.replace(/[-_.]+/g, ' '));
    // 'Blue Mountain AI' is also called Blue Mountain.
    for (let end = parts.length; end > 1; end--) {
      const short = parts.slice(0, end);
      if (end === parts.length || GENERIC.has(fold(parts[end]))) addWhole(secret, short.join(''));
    }
    for (const one of parts.map(joined)) if (isTelling(one) && !places?.has(one)) into?.add(one);
  }
}

/** Where the player lives is no secret as long as it is a town and not a street. */
const placesOf = (): Set<string> => {
  const home = getPlayer()?.home;
  return new Set(
    [home?.city, home?.region, home?.country].flatMap((place) => (place ? wordsIn(place).map(joined) : []))
  );
};

const safely = (list: () => (string | null | undefined)[]): string[] => {
  try {
    return list().filter((one): one is string => !!one?.trim());
  } catch (error) {
    // What cannot be read cannot be kept back either: the caller must not search at all then.
    console.error('[lookup] private things', error);
    throw error;
  }
};

const isMail = (text: string): boolean => /\S@\S/.test(text);

let people: { from: unknown; whole: Set<string>; met: Set<string> } | undefined;
/** Everybody who exists only here. There can be thousands, and they change seldom. */
function invented(): { whole: Set<string>; met: Set<string> } {
  const { byId } = actors.get();
  if (people?.from === byId) return people;
  const whole = new Set<string>();
  const met = new Set<string>();
  for (const { name, real, handles, relation, website, kind } of Object.values(byId)) {
    if (real || findOrg(name)) continue;
    const known = relation.familiarity > 0 || relation.notes.length > 0;
    if (kind === 'org' || kind === 'service') addThing({ whole }, name, known ? met : undefined);
    else addName({ whole }, name, known ? met : new Set());
    for (const handle of [...Object.values(handles), website])
      if (handle) addWhole({ whole }, handle.split('@')[0].replace(/^https?:\/\/(www\.)?/, ''));
  }
  people = { from: byId, whole, met };
  return people;
}

const KIN =
  'friend|wife|husband|fianc[eé]e?|ex|housekeeper|helper|nanny|maid|driver|gardener|cook|tenant|room-?mate|flat-?mate|manager|assistant|secretary|agent|therapist|dentist|nurse|teacher|coach|pastor|nephew|niece|grand(?:ma|pa|mother|father|son|daughter)|baby|co-?founder|investor|contact|girlfriend|boyfriend|partner|son|daughter|kid|brother|sister|mother|mom|mum|father|dad|cousin|uncle|aunt|boss|landlord|neighbou?r|colleague|employee|client|customer|supplier|lawyer|doctor|accountant|teacher|dog|cat|name|project|company|firm|start-?up|business|app|product|model|dataset|repo|repository|site|website|brand|band|channel|server|bot|tool|game|book|label|shop|store';
const TITLED = "\\p{Lu}[\\p{L}\\p{N}'’&.-]*(?:[ ]\\p{Lu}[\\p{L}\\p{N}'’&.-]*){0,3}";
/** What a message itself says about who is private: 'my friend Dana', 'our app is called Lanternfish', 'Regards, Alex'. */
const OWN: RegExp[] = [
  new RegExp(
    `\\b(?:[Mm]y|[Oo]ur|MY|OUR)\\s+(?:[\\p{L}-]+\\s+){0,3}?(?:${KIN})s?\\b,?\\s+(?:is\\s+|was\\s+)?(?:called\\s+|named\\s+)?["“'‘]?(${TITLED})`,
    'gu'
  ),
  new RegExp(
    `\\b(?:I am|I'm|i am|i'm|I’m|this is|my name is|My name is|(?:co-?)?(?:founder|owner|director|head|CEO|CTO)s?,? (?:of|at)|we are|We are|we're|We're|work at|work for)\\s+(${TITLED})`,
    'gu'
  ),
  new RegExp(
    `(?:^|\\n)\\s*(?:[Hh]i|[Hh]ey|[Hh]ello|[Dd]ear|[Yy]o|[Gg]ood (?:morning|afternoon|evening|day))[ ,]+(${TITLED})\\s*[,!.\\n]`,
    'gu'
  ),
  new RegExp(
    `\\n\\s*(?:[Bb]est|[Rr]egards|[Kk]ind regards|[Tt]hanks|[Tt]hank you|[Cc]heers|[Ss]incerely|[Yy]ours|[Ll]ove)[^\\n]{0,20}\\n+\\s*(${TITLED})`,
    'gu'
  )
];

/** 'We work on Project Velvet.' */
const PROJECT = new RegExp(`([^.?!\\n]{0,90})\\b[Pp]roject\\s+["“'‘]?(${TITLED})`, 'gu');
/** 'We have built something for fishermen, it is called Lanternfish', but not 'I saw a film called Dune'. */
const CALLED = new RegExp(`([^.?!\\n]{0,90})\\b(?:called|named|codenamed)\\s+["“'‘]?(${TITLED})`, 'gu');
const OURS = /\b(my|our|we|i)\b/i;
const PUBLIC =
  /\b(saw|see|seen|watch(ed|ing)?|heard|hear|read|film|movie|series|show|song|album|play(ed|ing)?|bought|buy|law|act)\b/i;

function addSaid(secret: Secret, said: string, open: string[], places: Set<string>): void {
  const known = open.map(joined);
  const add = (name: string): void => {
    // 'I work at NVIDIA', 'Hi Samsung,': who they talk to is known to everybody.
    if (findOrg(name) || findOrg(name.split(' ')[0]) || known.some((one) => one.startsWith(joined(name))))
      return;
    addThing(secret, name, secret.alone, places);
  };
  for (const pattern of OWN) for (const [, name] of said.matchAll(pattern)) add(name);
  for (const pattern of [CALLED, PROJECT])
    for (const [, before, name] of said.matchAll(pattern))
      if (OURS.test(before) && !PUBLIC.test(before)) add(name);
  for (const [address] of said.matchAll(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g)) {
    const [box, host] = address.split('@');
    addWhole(secret, box);
    if (!known.some((one) => joined(host).includes(one))) addThing(secret, host, secret.alone, places);
  }
}

/** Everything that must not be part of a search. Throws when it cannot be told: then nothing may be searched. */
export function secrets(said: string, open: string[] = []): Secret {
  const places = placesOf();
  const others = invented();
  const secret: Secret = { whole: new Set(others.whole), alone: new Set(), met: others.met };
  const me = getPlayer();
  if (me) {
    addName(secret, `${me.firstName} ${me.lastName}`, secret.alone, true);
    addWhole(secret, `${me.lastName} ${me.firstName}`);
    addWhole(secret, me.phone);
    addWhole(secret, me.birthday);
  }
  for (const { displayName, username, email, phone } of Object.values(accountsState.get().accounts)) {
    if (displayName) addThing(secret, displayName, secret.alone, places);
    if (username) addThing(secret, username.split('@')[0], secret.alone, places);
    if (email) {
      const [box, host] = email.split('@');
      addThing(secret, box, secret.alone, places);
      if (host && !findOrg(host) && !/^(gmail|outlook|hotmail|yahoo|icloud|proton(mail)?)\./.test(host))
        addThing(secret, host, secret.alone, places);
    }
    if (phone) addWhole(secret, phone);
  }
  for (const one of Object.values(companies.get().items)) {
    for (const name of [one.name, one.legalName, one.domain])
      if (name) addThing(secret, name, secret.alone, places);
    for (const line of [one.ein, one.fileNumber, one.address]) if (line) addWhole(secret, line);
    for (const { name } of one.holders) if (!findOrg(name)) addName(secret, name, secret.alone);
  }
  const things = [
    ...safely(() => (tryService('github')?.mine() ?? []).map(({ fullName }) => fullName)),
    ...safely(() => (tryService('hub')?.repos({ mine: true }) ?? []).map(({ id }) => id)),
    ...safely(() => (tryService('web')?.domains() ?? []).map(({ name }) => name)),
    ...safely(() =>
      (tryService('web')?.projects() ?? []).flatMap(({ name, domains }) => [
        name,
        ...domains.map((d) => d.name)
      ])
    ),
    // A post is a sentence, not a name.
    ...safely(() =>
      publishedByPlayer().flatMap(({ kind, title }) => (kind === 'post' || kind === 'picture' ? [] : [title]))
    ),
    ...[...sources.values()].flatMap((list) => safely(list))
  ];
  for (const thing of things)
    if (isMail(thing)) addWhole(secret, thing.split('@')[0]);
    // The name of a thing is short. A long title is a sentence, and its single words are everybody's.
    else if (wordsIn(thing).length > 6) addWhole(secret, thing);
    // 'river-names' is theirs, 'river' is everybody's.
    else addThing(secret, thing);
  addSaid(secret, said, open, places);
  return secret;
}

/** One letter wrong, missing or too many. Only for names long enough that this is no other word. */
function almost(a: string, b: string): boolean {
  if (Math.min(a.length, b.length) < 6 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const [x, y] = [a.slice(i), b.slice(i)];
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1);
}

const MONEY =
  /(?:US|CA|AU|J|JA|NZ|HK|S)?[$€£¥₹]\s?\d[\d.,]*\s?(?:k|m|bn|b|mio|million|billion|thousand)?\b|\b(?:usd|eur|gbp|jmd|jpy|cad|chf|inr)\s?\d[\d.,]*(?:\s?(?:k|m|bn|million|billion))?\b|\b\d[\d.,]*\s?(?:k|m|bn|million|billion|thousand)?\s?(?:dollars?|euros?|pounds?|bucks|usd|eur|gbp|jmd|cad|chf|inr)\b|\b\d[\d.,]*\s?(?:%|percent)/gi;
const STREET =
  /\b\d+[a-z]?\s+(?:[\p{L}.'’-]+\s+){1,4}(?:street|st|road|rd|avenue|ave|boulevard|blvd|lane|ln|drive|dr|way|close|crescent|terrace|court|plaza)\b\.?/giu;
/** After these words a number is somebody's amount and not the name of a product. */
const BEFORE_AMOUNT =
  /^(for|under|over|budget|about|around|of|pay|paid|price|cost|costs|than|rent|salary|debt|owe|owes|worth|below|above|up|to|at|only|least|most|no|nr|number|invoice|case|account|order|ein|iban|ticket|id|ref|reference)$/i;

/**
 * What may go out of this query, or null. `said`: the words of the player it is about, which are never searched for as
 * they stand. `open`: the real organisation or person who is asked, whose name is no secret.
 */
export function presentable(query: string, said: string, open: string[] = []): string | null {
  let text = query.normalize('NFKC').replace(/[\p{Cf}\p{Cc}]/gu, ' ');
  // Keys, addresses, whole links. Whoever puts such a thing into a search did not mean a search.
  if (mask(text) !== text || text.length > 300) return null;
  if (/\S@\S+\.\S|https?:\/\/|\b[\w-]+\/[\w.-]+\b/i.test(text)) return null;
  text = text.replace(MONEY, ' ').replace(STREET, ' ');

  let secret: Secret;
  try {
    secret = secrets(said, open);
  } catch {
    return null;
  }
  const words = wordsIn(text.replace(/[\\/|_:;,()[\]{}"“”<>]+/g, ' ')).map((word) =>
    word.replace(/['’]s$/i, '').replace(/[.'’-]+$/, '')
  );
  const out = new Set<number>();
  // 'Morgan Stanley' is not Fitzroy Morgan.
  const known = new Set<number>();
  words.forEach((_, i) => {
    for (const long of [3, 2, 1])
      if (i + long <= words.length && findOrg(words.slice(i, i + long).join(' ')))
        for (let j = i; j < i + long; j++) known.add(j);
  });
  words.forEach((word, i) => {
    const one = joined(word);
    if (!one) return void out.add(i);
    const digits = word.replace(/\D/g, '');
    const year = /^(19|20)\d\d$/.test(word);
    // Papers, accounts, telephones, keys: long numbers and long mixtures of both.
    if (digits.length >= 6 || (digits.length >= 3 && one.length >= 12)) out.add(i);
    if (
      /^\d[\d.,]*$/.test(word) &&
      !year &&
      (/,\d{3}\b/.test(word) ||
        digits.length >= 5 ||
        (i > 0 && BEFORE_AMOUNT.test(words[i - 1]) && digits.length >= 2))
    )
      out.add(i);
    for (const part of [one, ...word.split(/[-.]/).map(joined)])
      if (secret.alone.has(part) || (secret.met.has(part) && !known.has(i))) out.add(i);
    for (const name of secret.alone)
      // 'alexr' inside 'alexrivera': a user name is still one with something around it.
      if (almost(one, name) || (name.length >= 6 && one.length > name.length && one.includes(name)))
        out.add(i);
    let run = '';
    for (let end = i; end < Math.min(words.length, i + 6); end++) {
      run += joined(words[end]);
      if (
        secret.whole.has(run) ||
        (run.length >= 8 && end > i && [...secret.whole].some((one) => almost(run, one)))
      )
        for (let j = i; j <= end; j++) out.add(j);
    }
  });
  const left = words.filter((_, i) => !out.has(i));

  // A sentence of theirs is nothing to search for: what remains of one are its names, numbers and subject.
  const spoken = ` ${wordsIn(said).map(joined).join(' ')} `;
  const copied = left.some(
    (_, i) =>
      i + 6 <= left.length &&
      spoken.includes(
        ` ${left
          .slice(i, i + 6)
          .map(joined)
          .join(' ')} `
      )
  );
  const kept = left.filter(
    (word) => !SMALL.has(fold(word)) && (!copied || /^\p{Lu}|\d/u.test(word) || SUBJECT.test(word))
  );
  const short = kept.slice(0, 8).join(' ');
  // What was cut out was what it was about, when nothing but everyday words is left.
  if (
    telling(short).length < (out.size ? 2 : 1) ||
    (out.size && !/\p{Lu}|\d/u.test(short) && !SUBJECT.test(short))
  )
    return null;
  return short;
}

/** What people ask about in public, whoever they are. */
const SUBJECT =
  /\b(price|cost|release|date|launch|version|law|act|rule|regulation|tax|duty|visa|wage|minister|president|ceo|election|score|result|match|final|film|movie|series|album|concert|weather|forecast|hurricane|flight|route|airline|stock|merger|court|ruling|specs?|review|benchmark|update|recall|outage|rate|inflation|news|latest|new|today|gpu|phone|car|privacy|data|copyright|minimum|deadline)\b/i;
