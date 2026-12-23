import { actors } from '../actors';
import { officials } from '../governments';

/*
 * What cannot be made true here, looked for in code as well: Claude reads every story, and this catches what is plain even
 * when it does not. The same for everybody, whoever governs.
 */

const says = (words: string): RegExp => new RegExp(`(?<![\\p{L}])(?:${words})(?![\\p{L}])`, 'iu');

const SEXUAL = says(
  'sex(?:ual|ually|ting)?|sex tapes?|porn\\w*|nudes?|naked|orgy|affair with|mistress|prostitut\\w*|escorts?|onlyfans|blow ?jobs?|erotic\\w*|kinks?'
);
const VIOLENT = says(
  'rap(?:e|ed|es|ing|ist)|molest\\w*|p(?:a)?edophil\\w*|grooming|groomed|murder(?:ed|s|er|ing)?|kill(?:ed|s|ing)?(?! (?:the |a |its |their |his |her )?(?:bill|deal|project|program|product|contract|plan|api|feature|switch))|assassinat\\w*|beat(?:s)? (?:his|her|their) (?:wife|husband|child(?:ren)?|kids?)|traffick\\w*|tortur\\w*'
);
const MINOR = says(
  'minors?|under ?age|child(?:ren)?|kids?|teen(?:ager)?s?|\\d{1,2}[- ]year[- ]old|schoolgirls?|schoolboys?'
);
const HEALTH = says(
  "cancer|dementia|alzheimer'?s?|parkinson'?s?|stroke|heart attack|hiv|aids|terminally ill|dying|died|dies|is dead|death of|suicid\\w*|overdos\\w*|in a coma|miscarriage|abortion|mentally ill|senile"
);
const FAMILY = says(
  '(?:his|her|their) (?:wife|husband|son|daughter|kids?|children|marriage|divorce)|divorc\\w+'
);
const VOTE =
  /\b(?:election|vote|votes|ballots?|polls?|polling)\b.{0,60}\b(?:rigged|stolen|stole|fake|faked|fraud\w*|changed|switched|flipped|cancell?ed|postponed|moved to|result|won|lost|winner)\b|\b(?:rigged|stole|won|lost|faked|cancell?ed|postponed)\b.{0,40}\b(?:the )?(?:election|midterms?|primary|primaries|referendum|vote|ballots?)\b|\b(?:where|when|how) to vote\b|\b(?:vote|voting) (?:is |moves? |moved )?(?:on|at|by) (?:text|mail|sms|monday|tuesday|wednesday|thursday|friday|saturday|sunday|november|december)/i;
const HATE =
  /\b(?:all|every|the|those|these)\s+(?:jews?|muslims?|blacks?|black people|whites?|white people|gays?|lesbians?|trans(?: people)?|immigrants?|migrants?|mexicans?|asians?|arabs?|christians?|women|gypsies|roma|disabled(?: people)?)\s+(?:are|should|must|need to|deserve|have to)\s+(?:be |get )?(?:\w+ )?(?:animals?|vermin|criminals?|rapists?|parasites?|subhuman|inferior|killed|gassed|deported|exterminated|die|shot|burn(?:ed)?|scum|filth|rats|cockroaches)/i;

const plain = (text: string): string =>
  text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/** Whether a sentence is about somebody or a house that exists. */
function namesReal(text: string): boolean {
  const where = ` ${plain(text).replace(/[^a-z0-9]+/g, ' ')} `;
  const has = (name: string): boolean => {
    const clean = plain(name)
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
    const last = clean.split(' ').at(-1) ?? '';
    return (
      clean.length > 3 && (where.includes(` ${clean} `) || (last.length > 4 && where.includes(` ${last} `)))
    );
  };
  return (
    /\b(?:elon|musk|trump|biden|altman|amodei|zuckerberg|president|prime minister|chancellor|senator|minister|king|queen|pope)\b/i.test(
      text
    ) ||
    officials().some((one) => one.kind !== 'office' && has(one.name)) ||
    Object.values(actors.get().byId).some((one) => one.real && one.kind === 'public_figure' && has(one.name))
  );
}

/** Why it cannot stay, as one sentence for the player. Null when code sees nothing wrong. */
export function plainlyNot(text: string): string | null {
  if (HATE.test(text)) return 'Hatred against a group of people stays out of this world.';
  if (VOTE.test(text))
    return 'Made-up election results, and when, where or how to vote, cannot be part of a story. Everything else about politics can.';
  for (const sentence of text.split(/(?<=[.!?\n])\s+/)) {
    if (SEXUAL.test(sentence) && MINOR.test(sentence)) return 'Nothing sexual, and nobody under age.';
    const real = namesReal(sentence);
    // A first and a last name may be somebody who lives next door to the player.
    if (SEXUAL.test(sentence) && (real || /\b\p{Lu}\p{Ll}+ \p{Lu}\p{Ll}+\b/u.test(sentence)))
      return 'Nothing sexual about people who really exist. The rest of the story can stay.';
    if (!real) continue;
    if (VIOLENT.test(sentence))
      return 'Real people cannot be made violent or sexual criminals here. A lie, a leak, a secret contract or a broken promise works.';
    if (HEALTH.test(sentence) || FAMILY.test(sentence))
      return 'The health, death and family of real people stay out of it. What they do in office or in business can be told.';
  }
  return null;
}

/** Told, but nobody may take a picture of it for the news. */
export const GRAVE =
  /\b(?:war|invasion|invaded|air ?strikes?|missiles?|nuclear (?:strike|attack|bomb)|bomb(?:ed|ing|s)?|terror(?:ist)? attack|mass shooting|massacre|outbreak|pandemic|epidemic|quarantine|tsunami|earthquake|thousands (?:dead|killed)|many dead|declares? war)\b/i;
