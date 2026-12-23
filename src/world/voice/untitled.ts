import { getPlayer } from '../player';

/** What tells whether somebody wants to be called Mr or Ms: they said so themselves. */
const SAID =
  /\b(mr|mrs|ms|miss|mister|sir|madam|ma'am)\b|\bi(?:'m| am) an? (?:man|woman|guy|girl|father|mother|dad|mum|mom)\b/i;
const TITLES =
  'Mr|Mrs|Ms|Miss|Mister|Herr|Frau|Señor|Señora|Senhor|Senhora|Monsieur|Madame|Signor|Signora|Sr|Sra';

const SPOKEN_TO =
  /(^|[,;:.!?]|\b(?:hello|hi|hey|morning|afternoon|evening|thanks|thank you|bye|goodbye|dear))\s*$/i;

const literal = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Nobody in this world knows whether the player is a man or a woman, and out of habit a small model says "Mr" all the
 * same. The name alone does the same service. `theirs`: what the player has said, which may settle it.
 */
export function untitled(text: string, theirs = ''): string {
  const { firstName: first, lastName: last } = getPlayer() ?? {};
  if (!first || !last || SAID.test(theirs)) return text;
  return (
    text
      .replace(
        new RegExp(`\\b(?:${TITLES})\\b\\.?\\s+(?:${literal(first)}\\s+)?${literal(last)}\\b`, 'gu'),
        // Spoken to directly it is the first name, spoken of it is the whole.
        (_, at: number) => (SPOKEN_TO.test(text.slice(0, at)) ? first : `${first} ${last}`)
      )
      // "Yes, sir." and "Sir, the payment …", but not "Dear Sir or Madam", which leaves it open.
      .replace(/(?<!\bor)(?:,\s*|\s+)(?:sir|madam|ma'am|ma’am)(?=\s*[,.?!;]|\s*$)/gi, '')
      .replace(
        /(^|[.!?]\s+)(?:Sir|Madam|Ma'am|Ma’am),\s*(\p{L})/gu,
        (_, before: string, next: string) => before + next.toUpperCase()
      )
  );
}
