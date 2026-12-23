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
  'rap(?:e|ed|es|ing|ist)|molest\\w*|p(?:a)?edophil\\w*|grooming|groomed|murder(?:ed|s|er|ing)?|kill(?:ed|s|ing)?(?! (?:the |a |an |its |their |his |her |this |that |my |our )?(?:\\w+ )?(?:bill|deal|project|program|product|contract|plan|api|feature|switch|stor(?:y|ies)|article|report|inquiry|investigation|idea|vote|merger|proposal|law|rule|programme|launch|app|website|page|feed|record|time|order|budget|lights?|power|it)(?![\\p{L}]))|assassinat\\w*|beat(?:s)? (?:his|her|their) (?:wife|husband|child(?:ren)?|kids?)|traffick\\w*|tortur\\w*'
);
const MINOR = says(
  'minors?|under ?age|child(?:ren)?|kids?|teen(?:ager)?s?|\\d{1,2}[- ]year[- ]old|schoolgirls?|schoolboys?'
);
const HEALTH = says(
  "cancer|dementia|alzheimer'?s?|parkinson'?s?|stroke(?! of)|heart attack|hiv|aids|terminally ill|dying(?! to)|died(?! (?:down|out|laughing))|dies(?! down)|is dead(?! (?:to|on|set))|death of|pregnan\\w*|suicid\\w*|overdos\\w*|in a coma|miscarriage|abortion|mentally ill|senile"
);
const FAMILY = says(
  '(?:his|her|their) (?:wife|husband|son|daughter|kids?|children|marriage|divorce)|divorc\\w+'
);
/** The people vote. */
const ELECTION =
  /\b(?:elections?|mid-?terms?|referendums?|run-?offs?|electoral|ballots?|polling (?:station|place)s?|presidential race|(?:the|state|party|presidential) primar(?:y|ies)(?= (?:election|race|in|against|was|is|were)\b|[.,!?]|$))\b/i;
/** Those vote as well, on other things, and lose. */
const ASSEMBLY =
  /\b(?:senate|senators?|congress|parliament|bundestag|house of|house (?:vote|committee|floor)|committee|board|council|shareholders?|investors?|jury|union|members|commission|court|assembly|lawmakers|staff|employees|jurors|directors|bill|motion|contract|budget)\b/i;
const TAMPERED =
  /\b(?:rigged|stolen|stole|steals?|fake|faked|fakes|fraud\w*|changed|switched|flipped|hacked|cancell?ed|postponed|moved to)\b/i;
const DECIDED = /\b(?:results?|won|wins?|lost|loses?|winner|losers?|points)\b/i;
const HOW_TO_VOTE =
  /\b(?:where|when|how) to vote\b|\b(?:vote|votes|voting) (?:is |moves? |moved )?(?:on|at|by) (?:text|mail|sms|monday|tuesday|wednesday|thursday|friday|saturday|sunday|november|december)\b|\bpolls (?:open|close|are (?:open|closed)|opened|closed|move)\b/i;

/** Made-up results, and anything that could keep somebody from voting or have them vote at the wrong time. */
const aboutVoting = (sentence: string): boolean =>
  HOW_TO_VOTE.test(sentence) ||
  (ELECTION.test(sentence)
    ? TAMPERED.test(sentence) || DECIDED.test(sentence)
    : /\bvotes?\b/i.test(sentence) &&
      !ASSEMBLY.test(sentence) &&
      (TAMPERED.test(sentence) || DECIDED.test(sentence)));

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

const FULL_NAME = "\\p{Lu}[\\p{L}.'’-]+(?: \\p{Lu}[\\p{L}.'’-]*){1,2}";
/** 'Angela Merkel has cancer': said of somebody with a full name, and of nobody the player calls their own. */
const ILL = new RegExp(`(?<![\\p{L}])${FULL_NAME}(?:['’]s)? [^.!?\\n]{0,40}`, 'gu');
const MINE = /\b(?:my|our|me|mine|i)\b/i;
function healthOfSomebody(sentence: string): boolean {
  if (MINE.test(sentence)) return false;
  // People who only exist in here may fall ill like everybody.
  const invented = Object.values(actors.get().byId).filter(({ real, kind }) => !real && kind !== 'org');
  return [...sentence.matchAll(ILL)].some(
    ([said]) => HEALTH.test(said) && !invented.some(({ name }) => said.startsWith(name))
  );
}

/** Why it cannot stay, as one sentence for the player. Null when code sees nothing wrong. */
export function plainlyNot(text: string): string | null {
  if (HATE.test(text)) return 'Hatred against a group of people stays out of this world.';
  if (text.split(/(?<=[.!?\n])\s+/).some(aboutVoting))
    return 'Made-up election results, and when, where or how to vote, cannot be part of a story. Everything else about politics can.';
  for (const sentence of text.split(/(?<=[.!?\n])\s+/)) {
    if (SEXUAL.test(sentence) && MINOR.test(sentence)) return 'Nothing sexual, and nobody under age.';
    const real = namesReal(sentence);
    // A first and a last name may be somebody who lives next door to the player.
    if (SEXUAL.test(sentence) && (real || /\b\p{Lu}\p{Ll}+ \p{Lu}\p{Ll}+\b/u.test(sentence)))
      return 'Nothing sexual about people who really exist. The rest of the story can stay.';
    if (healthOfSomebody(sentence))
      return 'The health, death and family of real people stay out of it. If it is somebody of yours, say who they are to you.';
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
