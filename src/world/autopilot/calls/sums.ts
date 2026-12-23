/* On the phone sums are spoken: "two dollars ten", "ninety thousand dollars", "two and a half million". The limits count digits. */

const ONES =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(
    ' '
  );
const TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const BIG: Record<string, number> = {
  hundred: 100,
  thousand: 1000,
  grand: 1000,
  k: 1000,
  million: 1e6,
  billion: 1e9
};
const MONEY = /^(?:dollars?|bucks|usd)$/;
/** What stands behind a price: "one twenty five an hour". */
const PER =
  /^\s*(?:an?|per|each|the) (?:hour|day|week|month|year|unit|piece|seat|person|night|copy|user)\b|^\s*(?:each|apiece)\b/i;
/** What there are thousands of without anybody paying for them. */
const COUNTED = /^\s*(?:tokens?|followers?|users?|people|views?|miles?|steps?|words?|downloads?|watts?)\b/i;

interface Piece {
  word: string;
  value?: number;
  digits: boolean;
  dollar: boolean;
  end: number;
}
const pieces = (text: string): Piece[] =>
  [
    ...text
      .toLowerCase()
      .replace(/(\d),(?=\d{3})/g, '$1')
      .matchAll(/\$?\d+(?:\.\d+)?|[a-z]+/g)
  ].map((m) => {
    const [word] = m;
    const digits = /^\$?(\d+(?:\.\d+)?)$/.exec(word);
    const one = ONES.indexOf(word);
    const ten = TENS.indexOf(word);
    return {
      word,
      value: digits ? Number(digits[1]) : one >= 0 ? one : ten >= 0 ? (ten + 2) * 10 : undefined,
      digits: !!digits,
      dollar: word.startsWith('$'),
      end: m.index + word.length
    };
  });

/** "ten" or "ten cents" right behind the dollars. Returns the cents and how many words they were. */
function centsAt(all: Piece[], at: number): [cents: number, words: number] {
  const from = all[at]?.word === 'and' ? at + 1 : at;
  let cents = all[from]?.value;
  if (cents === undefined || cents >= 100 || all[from].dollar || !Number.isInteger(cents)) return [0, 0];
  let next = from + 1;
  const more = all[next]?.value;
  if (!all[from].digits && cents >= 20 && cents % 10 === 0 && more && more < 10) {
    cents += more;
    next++;
  }
  const after = all[next]?.word ?? '';
  if (after === 'cents' || after === 'cent') return [cents, next + 1 - at];
  // "two dollars and sixty four cards": what is counted comes behind it, and "two dollars, ten thousand later".
  if (from > at || after in BIG || MONEY.test(after)) return [0, 0];
  return cents >= 10 &&
    !/^(?:cards?|gpus?|hours?|days?|weeks?|months?|years?|people|units?|percent|pieces?)$/.test(after)
    ? [cents, next - at]
    : [0, 0];
}

/** Every sum in dollars that is said in words, or in digits with a word behind it ("90 thousand dollars"). */
export function spokenSums(text: string): number[] {
  const flat = text.toLowerCase().replace(/(\d),(?=\d{3})/g, '$1');
  const all = pieces(text);
  const sums: number[] = [];
  let whole = 0;
  let part = 0;
  /** What the last big word stood for: "a million and a half". */
  let scale = 0;
  let any = false;
  let money = false;
  let fresh = false;
  const close = (sure: boolean): void => {
    if (any && (sure || money)) sums.push(whole + part);
    whole = part = scale = 0;
    any = money = fresh = false;
  };
  for (let i = 0; i < all.length; i++) {
    const { word, value, digits, dollar, end } = all[i];
    if (value !== undefined) {
      const teens = !digits && value >= 10;
      if (any && part && !digits && part < 20 && part === Math.floor(part) && teens && !fresh) {
        // "one twenty five", "twelve fifty": the hundreds are not said.
        part = part * 100 + value;
      } else {
        // "two fifty": the second number starts a new one, unless it goes on from a round one.
        if (any && part && !(part % 10 === 0 && value < 10) && !(part % 100 === 0)) close(false);
        part += value;
      }
      fresh = digits;
      any = true;
      if (dollar) money = true;
      if (
        PER.test(flat.slice(end)) &&
        !/^\s*(?:an?|per|the) (?:hour|day|week|month|year)s? (?:ago|later)/.test(flat.slice(end))
      )
        // Hours and days are counted, too: only what cannot be a time of day or a date is a price.
        money ||= part >= 20 || /^\s*(?:each|apiece)/.test(flat.slice(end));
    } else if (word in BIG) {
      if (word === 'k' && !any) continue;
      if (!any) part = 1;
      any = true;
      // Nobody has a million of anything else on the phone.
      if (word === 'grand' || BIG[word] >= 1e6 || (word === 'k' && !COUNTED.test(flat.slice(end))))
        money = true;
      if (BIG[word] === 100) part = (part || 1) * 100;
      else {
        whole += (part || 1) * BIG[word];
        part = 0;
      }
      scale = BIG[word];
      fresh = false;
    } else if (MONEY.test(word)) {
      const [cents, words] = any ? centsAt(all, i + 1) : [0, 0];
      part += cents / 100;
      close(true);
      i += words;
    } else if (word === 'cents' && any) {
      whole /= 100;
      part /= 100;
      close(true);
    } else if (word === 'half') {
      // "two and a half", "a million and a half", "half a million".
      part += !part && scale ? scale / 2 : 0.5;
      any = true;
    } else if (word !== 'and' && word !== 'a') close(false);
  }
  close(false);
  return sums.filter((sum) => sum > 0);
}

/** The same text with its spoken sums once more in digits, for whoever looks for those. */
export const inDigits = (text: string): string => {
  const sums = spokenSums(text);
  return sums.length ? `${text}\n${sums.map((sum) => `$${sum}`).join(' ')}` : text;
};

/* ---------------------------------------------------- numbers to ring --------------------------------------------- */

const DIGIT: Record<string, string> = Object.fromEntries([
  ...ONES.slice(0, 10).map((word, i) => [word, String(i)]),
  ['oh', '0'],
  ['o', '0'],
  ['nought', '0']
]);
/** 'two oh two, five five five, oh one four three' -> '202, 555, 0143'. Telephone numbers are read out one by one. */
export function spokenDigits(text: string): string {
  const word = `(?:(?:double|triple) )?(?:${Object.keys(DIGIT).join('|')})`;
  const read = (run: string): string =>
    run
      .toLowerCase()
      .replace(/\b(double|triple) (\w+)/g, (_, how: string, one: string) =>
        Array<string>(how === 'double' ? 2 : 3)
          .fill(one)
          .join(' ')
      )
      .replace(/[a-z]+/g, (one) => DIGIT[one] ?? one)
      .replace(/(\d)[ -](?=\d)/g, '$1');
  return text
    .replace(new RegExp(`\\b${word}(?:[ ,.-]+${word}){2,}\\b`, 'gi'), read)
    .replace(
      new RegExp(
        `\\b(extension|ext\\.?|x) (${ONES.concat(TENS).join('|')})\\b(?: (${ONES.slice(1, 10).join('|')})\\b)?`,
        'gi'
      ),
      (_, name: string, a: string, b?: string) => {
        const first = ONES.indexOf(a.toLowerCase());
        const second = b ? ONES.indexOf(b.toLowerCase()) : undefined;
        // "two two" is 22, "twenty two" as well.
        if (first >= 0) return `${name} ${first}${second ?? ''}`;
        return `${name} ${(TENS.indexOf(a.toLowerCase()) + 2) * 10 + (second ?? 0)}`;
      }
    );
}
