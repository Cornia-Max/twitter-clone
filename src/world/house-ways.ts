import type { Id } from '@/contracts/common';

/**
 * How things are done at a company, said by the module that knows its trade: what an order of the head really does there,
 * and what nobody can do. Everybody who works there has it in front of them when they answer the head, in every app.
 */
const sources = new Map<string, (companyId: Id) => string>();

/** Called once at the start of a module. '' for companies it knows nothing about. */
export const contributeWays = (moduleId: string, waysOf: (companyId: Id) => string): void =>
  void sources.set(moduleId, waysOf);

export const waysAt = (companyId: Id): string =>
  [...sources.values()]
    .map((source) => source(companyId))
    .filter(Boolean)
    .join('\n');

const DID =
  'pinned|unpinned|deleted|posted|published|removed|changed|sent|opened|closed|put|added|updated|set|switched|turned|uploaded|archived|released|raised|lowered|taken|took|moved|created|built|renamed|replaced|cancelled|canceled';
// At the beginning of a sentence these are no report but something to do: "Put it on the page".
const ALONE = DID.replace(/\|(?:put|set)(?=\|)/g, '');
const CLAIMS = [
  new RegExp(
    `\\b(?:i|we|i['’]ve|we['’]ve)\\s+(?:have\\s+)?(?:(?:just|now|already|also)\\s+)?(?:${DID})\\b`,
    'i'
  ),
  new RegExp(`^(?:done|${ALONE})\\b`, 'i'),
  new RegExp(
    `^(?:it|that|this|both|the [\\w ]{2,40}?)(?:['’]s|\\s+(?:is|are|has been|have been))\\s+(?:now\\s+)?(?:done|${DID}|gone|live|online)\\b`,
    'i'
  )
];
const NOT_YET =
  /\b(?:not|never|no longer|nothing|haven['’]t|hasn['’]t|didn['’]t|once|when|before|until|if)\b/i;

/** The sentence in which somebody says that a thing has been done, if there is one. "I have not deleted it" is none. */
export const claimIn = (messages: string[]): string | undefined =>
  messages
    .flatMap((text) => text.split(/(?<=[.!?])\s+|\n+/))
    .map((sentence) => sentence.trim())
    .find((sentence) => !NOT_YET.test(sentence) && CLAIMS.some((claim) => claim.test(sentence)));

/** Said to whoever claimed it without having done anything, so that they answer again. */
export const unfounded = (claim: string): string =>
  `You were about to answer "${claim.slice(0, 160)}", but with that answer you do nothing, and words change nothing. If the boss has just asked for it, begin it with this answer through the ability for it and say that you are on it. If it was really done earlier, it stands in what you were given; then say so. Otherwise say plainly that it has not been done.`;
