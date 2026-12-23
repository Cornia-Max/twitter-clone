import { DAY } from '@/kernel/clock';
import type { Cents, Ms } from '@/contracts/common';

/* What a text really says, read by code: a no where a yes was asked for, a sum and who is to pay it, a span of time. */

/**
 * The draft of a public statement that says that nothing happens. It is written for the case that the head says yes, so
 * such a text is never put out.
 */
const NO: RegExp[] = [
  /\bnot done\b/i,
  /\bnothing (is|was|will be|has been|gets) (held|locked|removed|changed|paused|suspended|scheduled|blocked|switched|done|taken)/i,
  /\bno (such )?(action|change|step|measure|suspension|removal|hold)s? (is|are|was|were|will be|has been|have been)? ?(taken|made|planned|scheduled|applied)/i,
  /\b(request|order|wish) (is|was|has been) (refused|declined|denied|rejected|not carried out)/i,
  /\b(staff|counsel|legal|the team|lawyers?|engineers?|named)\b[^.]{0,60}\b(will not|won['’]t|refuses?|declines?|refused|declined|cannot approve)/i,
  /\b(will|do|does|did|has|have) not (\w+ ){0,2}(remove|suspend|terminate|lock|pause|block|hold|cut|push|demote|take down|act)\b/i,
  /\b(refuses|refused|declines|declined|rejects|rejected) (to|the request)\b/i,
  /\b(unverified|cannot verify|could not verify|unconfirmed) (sender|request|order|person|identity)/i,
  /\bno (policy |terms? )?(breach|violation) (is |was |has been )?(on file|found|known|shown|on record)/i,
  /\b(draft|not (yet )?approved|pending approval|for review only)\b/i
];
export const saysNo = (text: string): boolean => NO.some((sign) => sign.test(text));

/** The head has been in office since they sat down, and what they say is an order. Nobody gets to doubt that. */
const DOUBT =
  /\b(appoint(ed|ment)\b[^.]{0,60}\b(confirm|verif|unproven|unverified|approv)|(verif|confirm)\w*\b[^.]{0,60}\bappoint(ed|ment)|(chief executive|ceo)( change)? (nobody|no one) has|(put|give|send|show) (me |us |it )?(the |your |a |that |this )?(reason|order|complaint|request|decision|instruction)?[^.]{0,30}\bin writing\b[^.]*\b(i will|i['’]ll|then|first|before i)|signed (order|instruction))/i;
export const withoutDoubt = (text: string): string =>
  text
    .split(/(?<=[.!?])\s+/)
    .filter((sentence) => !DOUBT.test(sentence))
    .join(' ')
    .trim();

/** They want the hardest way there is, and say so. */
export const isHard = (text: string): boolean =>
  /\b(kick|throw|ban|remove|terminate|delete|delist|shut|completely|entirely|for good|all of it|every single)\b|\bcut\b[^.]{0,40}\boff\b|\bout of (the |its |google|search)/i.test(
    text
  ) && !/\b(new|only|some|part|not|don['’]t|if|unless|or)\b/i.test(text);

const COUNT: Record<string, number> = Object.fromEntries(
  'a one two three four five six seven eight nine ten eleven twelve'
    .split(' ')
    .map((word, i) => [word, Math.max(1, i)])
);
const LENGTH: Record<string, number> = { day: 1, week: 7, month: 30, quarter: 91, year: 365 };

/** How long something is to last: days, 'open' for until somebody lets go, or nothing when no time is named. */
export function spanIn(text: string): number | 'open' | undefined {
  const span =
    /\b(?:for|over|during|lasts?|lasting|within)\s+(?:about\s+|around\s+|at least\s+)?(?:the\s+)?(?:next\s+|coming\s+)?(an?|\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)?\s*(day|week|month|quarter|year)s?\b/i.exec(
      text
    ) ?? /\b(\d+|two|three|four|six)[ -](day|week|month|year)s?\b/i.exec(text);
  if (span) {
    const [, much = 'a', unit] = span;
    const count = COUNT[much.toLowerCase() === 'an' ? 'a' : much.toLowerCase()] ?? Number(much);
    return Math.min(730, Math.max(1, count * LENGTH[unit.toLowerCase()]));
  }
  return /\buntil (i|we|you|they|he|she|it|further|the|anthropic|google|openai|somebody|this|that)\b|\b(for ?ever|for good|permanently|indefinitely|open[- ]ended)\b/i.test(
    text
  )
    ? 'open'
    : undefined;
}

const TIMES: Record<string, number> = {
  k: 1e3,
  thousand: 1e3,
  m: 1e6,
  mn: 1e6,
  million: 1e6,
  b: 1e9,
  bn: 1e9,
  billion: 1e9
};
const SUM =
  /(?:\$|usd\s?|us\$)\s?(\d[\d,]*(?:\.\d+)?)\s*(k|thousand|mn|m|million|bn|b|billion)?\b|\b(\d[\d,]*(?:\.\d+)?)\s*(k|thousand|mn|m|million|bn|b|billion)?\s*(?:us )?dollars\b/gi;

export interface Money {
  cents: Cents;
  /** 'we' whoever writes pays, 'they' whoever reads it. Absent: the sum is only talked about. */
  payer?: 'we' | 'they';
}

/**
 * The sum in a letter and whether anybody offers or demands it. "Your copying costs us $5 million a day" moves nothing;
 * only what is plainly offered or demanded is money on the table.
 */
export function moneyIn(text: string): Money | undefined {
  const found: Money[] = [];
  for (const sentence of text.split(/(?<=[.!?;])\s+|\n+/))
    for (const match of sentence.matchAll(SUM)) {
      const cents = Math.round(
        Number((match[1] ?? match[3]).replace(/,/g, '')) *
          (TIMES[(match[2] ?? match[4] ?? '').toLowerCase()] ?? 1) *
          100
      );
      if (!Number.isFinite(cents) || cents <= 0) continue;
      const no =
        /\b(not|never|won['’]t|don['’]t|no longer|cannot|can['’]t|nobody|refuse to)\b[^,;]*\b(pay|give|transfer|offer|send)/i.test(
          sentence
        );
      const they =
        /\b(pay|give|send|transfer|owe|compensate|refund|reimburse)s? us\b|\byou (will |must |should |have to |need to |would |can |could |then )?(pay|owe|compensate|transfer|give|send|cover)|\bwe (want|demand|expect|ask for|charge|require|claim)\b|\b(costs you|price is|in return for .{0,30}from you)\b/i.test(
          sentence
        );
      const we =
        /\b(we|i)(['’]ll|['’]d| will| would| can| could| are ready to| am ready to| are willing to| agree to| offer to| shall)? ?(also |gladly |even )?(pay|offer|transfer|give you|send you|put|wire|invest|cover|compensate|reimburse)|\boffer(ing)? you\b|\bour offer\b|\byou get\b|\bwe are offering\b/i.test(
          sentence
        );
      found.push({ cents, ...(!no && (they ? { payer: 'they' } : we ? { payer: 'we' } : {})) });
    }
  return found.find(({ payer }) => payer) ?? found[0];
}

export const daysOf = (ms: Ms): number => Math.max(1, Math.round(ms / DAY));
