import { currentCompany } from '../company';
import { leaderOf, officials } from '../governments';
import { getPlayer, playerName } from '../player';
import type { Story } from './state';

/*
 * Whether somebody is talking about a story. People do not use its title: they say "the gov having its own claude". So it
 * is not the words that count but what they stand for, how much each of them says, and whether they stand close together.
 */

type Told = Pick<Story, 'calls' | 'parties' | 'facts'>;

interface Term {
  /** Stands for itself: 'Kline' is not 'Kliner'. */
  name: boolean;
  /** 2 for whoever it is about, 1 for everything else. */
  weight: number;
  /** The player and what is theirs: they are in every talk. */
  me?: boolean;
}
interface Terms {
  list: Term[];
  /** Every way to say it, with the number of its term. */
  forms: Map<string, number>;
  find: RegExp | null;
}

/** The words of a text that carry it, small letters, each once. */
export const telling = (text: string): string[] => [
  ...new Set(
    plain(text)
      .split(/[^\p{L}\p{N}]+/u)
      .filter((word) => word.length > 3 && !EMPTY_WORDS.has(word) && !/^\d+$/.test(word))
  )
];

/** So close together two words belong to one thought: some four lines of a chat. */
const NEAR = 400;
/** From here on a text is about it: somebody it is about, and one more thing out of it. */
export const ABOUT_IT = 3;

const plain = (text: string): string =>
  text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[’`]/g, "'");
const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Words that stand in every second sentence and say nothing about what it is about. */
const EMPTY_WORDS = new Set(
  `about above after again against almost along already also although always among another anybody anyone anything around away back because become been before began
  begin being below between both bring building built came cannot come comes could does doing done down each early either else enough even ever every everybody everyone
  everything few find first from gave give goes going gone good great half happen happened have having here himself however into itself just keep keeps kept knew know
  known knows large last late later least left less like little long look made make makes making many might mind month months more most much must myself never next
  nobody nothing often once only other others over part people perhaps place planned plans quite rather really right said same says seem seen several shall should show
  since small some somebody someone something soon start started starts still such take taken tell than that their them themselves then there these they thing things
  think this those though through time times today together told took toward turn under until upon used uses using very want wants week well went were what when where
  whether which while whole whom whose will with within without work works would year years yesterday your secret secretly version company business
  january february march april june july august september october november december monday tuesday wednesday thursday friday saturday sunday spring summer autumn winter
  own use new now day way big man men our out off its his her him she who why how all any can did for get got had has let may not one put saw say see the too two was yes yet you`
    .split(/\s+/)
    .filter(Boolean)
);

/** The house, what it makes, and what everybody calls such a thing: one matter, whoever says it. */
const MAKERS: string[][] = [
  ['anthropic', 'claude'],
  ['openai', 'chatgpt', 'gpt'],
  ['google', 'gemini', 'deepmind', 'google deepmind'],
  ['xai', 'grok'],
  ['meta', 'llama', 'meta ai'],
  ['microsoft', 'copilot'],
  ['mistral', 'mistral ai', 'le chat'],
  ['deepseek']
];
const SUCH_A_THING = ['ai', 'chatbot', 'chatbots', 'language model'];
const GOVERNMENT = ['government', 'goverment', 'gov', 'govt', 'the administration', 'feds'];

/** 'letters', 'letter' and 'drafting', 'drafts': the word without its ending. */
const root = (word: string): string => (word.length < 5 ? word : word.replace(/(?:ings?|ed|es|s)$/, ''));

function termsOf({ calls, parties, facts }: Told): Terms {
  const list: Term[] = [];
  const forms = new Map<string, number>();
  const add = (names: (string | undefined)[], weight: number, name: boolean, me = false): void => {
    const clean = names.map((one) => plain(one ?? '').trim()).filter((one) => one.length > 1);
    if (!clean.length) return;
    let i = clean.map((one) => forms.get(one)).find((one) => one !== undefined);
    if (i === undefined) i = list.push({ weight, name, ...(me && { me }) }) - 1;
    for (const one of clean) if (!forms.has(one)) forms.set(one, i);
  };
  const said = plain(`${calls.join(' ')} ${facts.map(({ text }) => text).join(' ')}`);
  const saidCalls = plain(calls.join(' '));

  const [self, company] = [playerName(), currentCompany()];
  const isMine = ({ name, kind }: (typeof parties)[number]): boolean =>
    kind === 'player' ||
    plain(name).includes(plain(self)) ||
    [company?.name, company?.legalName].some((one) => !!one && plain(one) === plain(name));
  if (parties.some(isMine))
    add(
      [self, company?.name, company?.legalName, 'my company', 'our company', 'your company'],
      1,
      true,
      true
    );

  // Whoever governs, their office and "the government" are one for whoever talks about it.
  const governs = parties.flatMap((party) => {
    const one = officials().find(
      ({ handle, name }) =>
        (party.handle && handle.toLowerCase() === party.handle.toLowerCase()) ||
        plain(name) === plain(party.name)
    );
    return one ? [{ party, one }] : [];
  });
  const state = /\b(?:government|gov|govt|white house|federal|administration)\b/.test(said);
  if (governs.length || state) {
    const heads = governs.flatMap(({ one }) => {
      const head = one.kind === 'office' && one.field === 'all' ? leaderOf(one.country)?.name : undefined;
      return head ? [plain(head).split(' ').at(-1)!, head] : [];
    });
    add(
      [
        ...governs.flatMap(({ party, one }) => [
          party.name,
          party.name.replace(/^the /i, ''),
          one.name,
          ...(one.kind === 'office' ? [] : [plain(one.name).split(' ').at(-1)!])
        ]),
        ...heads,
        ...(governs.some(({ one }) => one.country === 'US' && one.field === 'all')
          ? ['potus', 'white house', 'the president']
          : []),
        ...(state || governs.some(({ one }) => one.kind === 'office') ? GOVERNMENT : [])
      ],
      2,
      true
    );
  }
  const ruled = new Set(governs.map(({ party }) => party));

  // Whole houses are talked about all day in this world. Beside a larger name their own says little.
  const makers = MAKERS.filter((names) =>
    names.some((one) =>
      new RegExp(`(?<![a-z])${escape(one)}(?![a-z])`).test(
        `${saidCalls} ${parties.map(({ name }) => plain(name)).join(' ')}`
      )
    )
  );
  const others = parties.filter(
    (party) =>
      !ruled.has(party) && !isMine(party) && !makers.some((names) => names.includes(plain(party.name)))
  );
  for (const { name, kind } of others) {
    const bare = name.replace(/^the /i, '');
    const words = plain(bare).split(/\s+/);
    const last = words.at(-1)!;
    // 'Federal staff of the US government' is nobody's name.
    const called = kind !== 'organisation' && words.length < 4 && /^\p{Lu}/u.test(name);
    add(
      [
        name,
        bare,
        // 'Ruth' and 'Caldwell' are both Ruth Caldwell.
        ...(called ? words.filter((word) => word.length > 2 && !EMPTY_WORDS.has(word)) : []),
        ...(kind === 'organisation' && words.length === 2 && /^(?:inc|corp|ai|labs|ltd|llc)\.?$/.test(last)
          ? [words[0]]
          : [])
      ],
      2,
      true
    );
  }
  const heavy = list.some(({ weight }) => weight > 1);
  for (const names of makers) add([...names, ...SUCH_A_THING], heavy ? 1 : 2, true);

  // 'The government sent me a letter' is not yet about the machine that writes its letters.
  const plainWord = heavy && makers.length ? 0.75 : 1;
  const { city = '', region = '', country = '' } = getPlayer()?.home ?? {};
  const here = new Set(plain(`${city} ${region} ${country}`).split(/[^\p{L}\p{N}]+/u));
  for (const word of saidCalls.split(/[^\p{L}\p{N}]+/u))
    if (word.length > 2 && !EMPTY_WORDS.has(word) && !here.has(word)) {
      const one = root(word);
      if (!forms.has(word) && !forms.has(one)) add([one], plainWord, false);
    }

  const all = [...forms.keys()].sort((a, b) => b.length - a.length);
  return {
    list,
    forms,
    // Names stand for themselves; 'letter' is also said by who writes 'letters' or 'lettering'.
    find: all.length
      ? new RegExp(
          `(?<![\\p{L}\\p{N}]|[a-z]\\.)(${all
            .map((one) => (list[forms.get(one)!].name ? `${escape(one)}(?![\\p{L}\\p{N}])` : escape(one)))
            .join('|')})`,
          'gu'
        )
      : null
  };
}

const known = new WeakMap<object, { home: unknown; terms: Terms }>();
const termsFor = (story: Told): Terms => {
  const home = getPlayer()?.home;
  const old = known.get(story);
  if (old && old.home === home) return old.terms;
  const terms = termsOf(story);
  known.set(story, { home, terms });
  return terms;
};

/**
 * How much a text is about a story: 0 not at all, ABOUT_IT and more when somebody talks about it. Whoever it is about has
 * to be in it; that somebody writes about letters and mail says nothing.
 */
export function touches(story: Told, text: string): number {
  const { list, forms, find } = termsFor(story);
  if (!find) return 0;
  const hits: { at: number; term: number }[] = [];
  for (const match of plain(text).matchAll(find)) hits.push({ at: match.index, term: forms.get(match[1])! });
  // Whoever it is about has to be in it, when it is about anybody: many write about letters and mail.
  const named = list.some(({ weight }) => weight > 1);
  let best = 0;
  for (let from = 0, to = 0; from < hits.length; from++) {
    while (to < hits.length && hits[to].at - hits[from].at <= NEAR) to++;
    const there = [...new Set(hits.slice(from, to).map(({ term }) => term))].map((i) => list[i]);
    const sum = there.reduce((so, { weight }) => so + weight, 0);
    if (!there.some(({ me }) => !me)) continue;
    const score = !named
      ? sum + Number(sum > 1)
      : there.some(({ weight }) => weight > 1)
        ? sum
        : Math.min(sum, ABOUT_IT - 1);
    best = Math.max(best, score);
  }
  return best;
}

/** Whether a text tells of it and nothing else, for a story of any size: a small one has few words. */
export function isAbout(story: Told, text: string): boolean {
  const { list } = termsFor(story);
  const most = list.reduce((sum, { weight }) => sum + weight, 0);
  return most > 0 && touches(story, text) >= Math.max(2, Math.min(ABOUT_IT + 0.5, most));
}

/** What a text says of the story itself, word for word: a line out of the memory of the world or of a newspaper. */
export const quotes = ({ facts, title }: Pick<Story, 'facts' | 'title'>, text: string): boolean =>
  [title, ...facts.filter(({ of }) => !of).map((fact) => fact.text)].some(
    (line) => line.length > 24 && text.includes(line.slice(0, 60))
  );
