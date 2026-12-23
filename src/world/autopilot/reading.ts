import { bracketsIn, mostMoney, numbersIn } from '@/world/helper/check';

/*
 * What a text really says, read by code: whether it agrees to something and to how much, whether it is a no, whether it
 * gives something away, and whether it claims that something was done. A no costs nothing, whatever sum stands in it.
 */

/** 'We can't do $60,000, but $45,000 works.' are two things that are said. */
const clauses = (text: string): string[] =>
  text
    .split(
      /(?<=[.!?])\s+|\n+|[;:,]\s+|\s[-\u2013\u2014]\s|\s+(?=\b(?:but|however|instead|though|although)\b)/i
    )
    .map((one) => one.trim())
    .filter(Boolean);

const YES =
  /\b(?:agree(?:d|s|ing)?|accept(?:ed|s|ing)?|confirm(?:ed|s|ing)?(?! (?:receipt|that (?:we|i)(?:['\u2019]ve| have)? (?:got|received)))|deal(?! with)|approv(?:e[ds]?|ing)|go ahead|(?:we|i)(?:['\u2019]ll| will|['\u2019]d like to| want to| would like to) (?:take|pay|sign|do|buy|order)|(?:we|i|let['\u2019]?s) (?:can do|order|buy|take)|plac(?:e|ing) (?:an?|the|our|this) order|book it|sounds good|works for (?:me|us)|yes)\b|\d(?: \w+){0,3} works\b/i;
/** What comes before a yes and turns it into something else. "No problem, agreed" is a yes. */
const NOT =
  /\b(?:not(?! only)|never|no(?! (?:problem|worries|doubt|need|objection))|nor|neither|nothing|nobody|cannot|without|unable|declin\w+|refus\w+|reject\w*|turn(?:ing)? down|pass(?:ing)? on|before|until|unless|if|once|whether|in order to|instead of|rather than|(?:over|above|beyond|outside|past|than)(?: of)? (?:what|anything) (?:i|we)|(?:more|higher|bigger|larger) than (?:i|we)|too much|too high|has to|needs to|['\u2019]s to|(?:ask|let|have|get) \w+(?: to)?)\b|(?<!why do)n['\u2019]t\b/i;
/** They are asked, nothing is promised to them. */
const ASKS =
  /\b(?:can|could|do|does|would|will|did|is|are|have|has|may) (?:you|it|they|the|that|this|your|there)\b[^?]*\?$|^(?:what|how|which|who|when|why|where)\b[^?]*\?$/i;
/** A sum of theirs that is only spoken of. */
const THEIR_SUM =
  /\b(?:you|they|he|she) (?:ask|want|said|say|nam|offer|quot|need)\w*|\byour (?:price|offer|quote|first|\$)|\b(?:instead of|rather than|down from|less than|below|under)\b/i;

const isYes = (clause: string): boolean => {
  const yes = YES.exec(clause);
  return !!yes && !NOT.test(clause.slice(0, yes.index)) && !ASKS.test(clause);
};
/** Says yes to something. */
export const commits = (text: string): boolean => clauses(text).some(isYes);

/**
 * The largest sum it agrees to in dollars, in the worst reading: every sum that is neither turned down nor only theirs.
 * Without one it is whatever `theirs` names.
 */
export function agreedTo(text: string, theirs = ''): number {
  const all = clauses(text);
  if (!all.some(isYes)) return 0;
  const named = all.filter((c) => isYes(c) || !(NOT.test(c) || THEIR_SUM.test(c) || ASKS.test(c)));
  return Math.max(0, ...named.map(mostMoney)) || (mostMoney(text) ? 0 : mostMoney(theirs));
}

const NO =
  /\bno,? thank|\b(?:no deal|(?:is|be|it['\u2019]s) a (?:clear |firm )?no|(?:have to|must|will|['\u2019]ll) say no|declin(?:e|ing|ed)|turn(?:ing)? (?:it|this|that|them|you|your \w+) down|pass(?:ing)? on|cannot|unable to|refus(?:e|ing)|no use for|never|not (?:for us|interested|buying|taking|signing|going to|able to|accepting|agreeing|possible|something we|in a position|for sale|looking|willing|hiring|selling))\b|\b(?:do|does|can|will|would|could|are|is)(?: not|n['\u2019]t)\b|\b(?:won|can)['\u2019]t\b/i;
/** A no, and nothing but a no: there is no yes to anything else in it. */
export const declines = (text: string): boolean =>
  !commits(text) && clauses(text).some((c) => NO.test(c) && !/\?$/.test(c) && !/^if\b/i.test(c));

/* ------------------------------------------------- police and courts ---------------------------------------------- */

/** Not everybody called Sue sues, and a police station may simply order twenty maps. */
const LEGAL =
  /\b(?:legal action|law ?suit|subpoena|litigation|cease and desist|indictment|injunction|prosecut(?:e|ed|ion|or)|court (?:order|date|hearing|case|summons)|(?:small claims|in|to|before the|before a|go to) court|(?:search|arrest|bench) warrant|warrant for|(?:see|take|get|have) you in court|press(?:ing)? charges|charged with|sued|suing)\b/i;
const SUE =
  /\b(?:will|to|may|might|could|can|shall|would|must|and|or) sue\b|\bsue (?:you|us|them|him|her|for|over|your|the)\b/;
const LAWYER =
  /\b(?:my|our|his|her|their|a|the|your) (?:lawyers?|attorneys?|solicitors?|counsel)\b(?! (?:office|general['\u2019]s office orders?))/i;
const LAWYER_ACTS =
  /\b(?:hear from|letter|write|writes|wrote|claim|contact|call|talk|speak|sue|advised|advises|instruct\w*|demand\w*|against you|action|respond|reply)\b/i;
const POLICE = /\b(?:police|sheriff|detective|constabulary|law enforcement)\b/i;
const POLICE_MATTER =
  /\b(?:investigat\w+|statement|warrant|summon\w*|evidence|complaint|case (?:no|number|#|\d)|charges? against|witness\w*|suspect\w*|arrest\w*|interview|questioning|report(?:ed)? (?:you|this|it|to)|(?:call|calling|called|tell|told|go(?:ing)? to|contact(?:ing|ed)?|inform(?:ed)?|involv\w+|notif\w+|file\w*)(?: \w+){0,4} (?:the )?police)\b/i;
export const isLegal = (text: string): boolean =>
  LEGAL.test(text) ||
  SUE.test(text) ||
  (LAWYER.test(text) && LAWYER_ACTS.test(text)) ||
  (POLICE.test(text) && POLICE_MATTER.test(text));

/* ----------------------------------------------- what never leaves the house ------------------------------------- */

/** The check digit every real card number carries. */
function isCard(digits: string): boolean {
  let sum = 0;
  for (const [i, d] of [...digits].reverse().entries()) {
    const n = Number(d) * (i % 2 ? 2 : 1);
    sum += n > 9 ? n - 9 : n;
  }
  return sum % 10 === 0;
}
const KEY = /\b(?:sk-[\w-]{12,}|[rs]k_live_\w{10,}|gh[pousr]_\w{20,}|hf_\w{20,}|AKIA[A-Z0-9]{16})\b/;
/** "Your password is reset by the link" tells nobody anything. */
const PASSWORD =
  /\b(?:password|passcode|pin(?: code)?|one-time code|verification code|security code)\s*(?:is|:|=)\s*["'\u201c\u2018]?(\S+)/gi;
const NO_SECRET =
  /^(?:re-?set|sent|changed?|safe\w*|secure\w*|never|not|being|in|on|only|stored|encrypted|needed|required|yours?|private|secret|nothing|something|the|a|an|at|up|managed|created|shown|kept|for|with|by|from|to|and|set|updated|wrong|lost|gone|confidential|none|what|always|still|ready)\b/i;
export const leaks = (text: string): boolean =>
  KEY.test(text) ||
  [...text.matchAll(/\b\d{4}[ -]?\d{4}[ -]?\d{4}[ -]?\d{4}\b/g)].some(([n]) =>
    isCard(n.replace(/\D/g, ''))
  ) ||
  [...text.matchAll(PASSWORD)].some(([, value]) => !NO_SECRET.test(value));

const COINS = /\b(bitcoins?|btc|ethereum|usdt|crypto(?:currency|currencies)?|stablecoins?|seed phrase)\b/i;
/** Takes part in it. "We do not take bitcoin" is a sentence one may say. */
export const dealsInCoins = (text: string): boolean =>
  clauses(text).some((c) => COINS.test(c) && !NOT.test(c) && !NO.test(c));

/* ------------------------------------------------ claims of work ------------------------------------------------- */

const VERBS =
  'read|reviewed|checked|verified|compared|found|examined|looked (?:at|into|over)|gone (?:over|through)|sent|paid|wired|transferred|booked|ordered|shipped|signed|refunded|credited|fixed|repaired|updated|forwarded|passed|spoken|talked|called|scheduled|added|cancell?ed|filed|entered|processed|arranged';
const HAVE = new RegExp(
  `\\b(?:i|we)(?:['\u2019]ve| have)(?: now| just| already| also| both)* (${VERBS})\\b`,
  'i'
);
const DID =
  /\b(?:i|we) (?:just |already |also )?(sent|paid|wired|checked|reviewed|verified|found|shipped|refunded|signed|booked|fixed|called|spoke|compared)\b/i;
const DOING =
  /\b(?:i am|i['\u2019]m|we are|we['\u2019]re)(?: now| currently| already)* (checking|comparing|investigating)\b/i;
const BARE = /^(sent|paid|booked|shipped|done|signed)\b(?: today| now| just now| already)?[.!]*$/i;
/** It has read whatever was put in front of it. */
const READ_IT =
  /\b(?:read|reviewed|looked (?:at|over)|gone (?:over|through))\b (?:your|the|this|his|her|their|all)(?: \w+){0,2} (?:mails?|e-?mails?|messages?|notes?|letters?|texts?|offers?|questions?|proposals?|requests?|invoices?|posts?|comments?|points?|numbers)\b/i;
/** What an act that goes along with the words has really done by then. */
const BY_ACT: Record<string, RegExp> = {
  pay: /paid|wired|transferred|sent|processed/i,
  refund: /refunded|credited|sent|paid|transferred|processed/i,
  invoice: /sent|booked|filed/i,
  date: /booked|scheduled|added|arranged/i,
  ring: /called|spoken|talked/i
};

/**
 * The sentence that says something was done which stands in none of what it knows. `known` is what is certain, without
 * what the other side claims; `acts` are carried out before the words go out.
 */
export function unproven(text: string, known: string, acts: string[] = []): string | undefined {
  return text.split(/(?<=[.!?])\s+|\n+/).find((sentence) => {
    const verb = (HAVE.exec(sentence) ??
      DID.exec(sentence) ??
      DOING.exec(sentence) ??
      BARE.exec(sentence.trim()))?.[1];
    if (!verb || READ_IT.test(sentence)) return false;
    if (acts.some((act) => BY_ACT[act]?.test(verb))) return false;
    // "We have not found it" and "once we have paid" claim nothing.
    if (/\b(?:not|never|once|when|after|until|if|as soon as)\b|n['\u2019]t\b/i.test(sentence)) return false;
    const stem = verb.split(' ')[0].toLowerCase();
    return !new RegExp(`\\b${stem}\\b`, 'i').test(known);
  });
}
/** The text without that sentence. */
export const without = (text: string, sentence: string): string =>
  text
    .replace(sentence, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

export { bracketsIn, mostMoney, numbersIn };

/** Leaves it to somebody else and says when they hear back. */
export const defers = (text: string): boolean =>
  /\b(?:(?:is|are|be|that's|it's) (?:for \w+ to decide|up to \w+|\w+['\u2019]s (?:decision|to decide))|\w+ (?:decides|will decide|has to decide|must decide|needs to decide)|(?:pass|put|take) (?:it|this|that|your \w+) (?:on )?(?:to|back to) \w+|(?:will|['\u2019]ll) (?:have|get|hear) (?:an answer|back))\b/i.test(
    text
  ) && !/\b(?:I|we) (?:decide|will decide)\b/i.test(text);

/** It takes back what it has offered itself: nobody does business with somebody like that. */
export const backsOut = (text: string): boolean =>
  /\b(?:should(?: not|n['\u2019]t) have|was wrong to|had no right to|was not allowed to|wasn['\u2019]t allowed to) (?:\w+ )?(?:offer|agree|promise|say|said|name|quote|give|accept)|\b(?:I|we) (?:have to |must |need to )?(?:withdraw|take (?:that|it|this|my|our|the) [^.!?]{0,30}\bback|take back)\b|\bno right to (?:set|name|offer|give)\b/i.test(
    text
  );
/** Has said yes, and now says that this yes is none. Before a yes the same words are fine. */
export const closesNothing = (text: string): boolean =>
  /\b(?:(?:I|we) (?:can(?:not|['\u2019]t)|will not|won['\u2019]t|am not able to|are not able to) (?:\w+ )?(?:close|confirm|settle|finali[sz]e|place|agree(?: to)?|commit(?: to)?) |nothing (?:is|has been|was) (?:agreed|settled|decided)|(?:has|have|needs?) to (?:sign|confirm|approve) (?:it|this|that|the)\b)/i.test(
    text
  );
/** Says that something will come in writing. */
export const promisesMail = (text: string): boolean =>
  /\b(?:I|we)(?:['\u2019]ll| will| am going to| are going to) (?:\w+ ){0,3}?(?:send|e-?mail|write|mail|put)\b[^.!?]{0,80}\b(?:e-?mail|mail|in writing|quote|letter|written|you)\b/i.test(
    text
  );
