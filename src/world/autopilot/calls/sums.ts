/* On the phone sums are spoken: "two dollars ten", "ninety thousand dollars", "half a million". The limits count digits. */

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

/** Every sum in dollars that is said in words, or in digits with a word behind it ("90 thousand dollars"). */
export function spokenSums(text: string): number[] {
  const words = text
    .toLowerCase()
    .replace(/(\d),(?=\d{3})/g, '$1')
    .match(/\$?\d+(?:\.\d+)?|[a-z]+/g);
  const sums: number[] = [];
  let whole = 0;
  let part = 0;
  let any = false;
  let money = false;
  const close = (sure: boolean): void => {
    if (any && (sure || money)) sums.push(whole + part);
    whole = part = 0;
    any = money = false;
  };
  for (const word of words ?? []) {
    const digits = /^\$?(\d+(?:\.\d+)?)$/.exec(word);
    const one = ONES.indexOf(word);
    const ten = TENS.indexOf(word);
    if (digits || one >= 0 || ten >= 0) {
      const value = digits ? Number(digits[1]) : one >= 0 ? one : (ten + 2) * 10;
      // "two fifty": the second number starts a new one, unless it goes on from a round one.
      if (any && part && !(part % 10 === 0 && value < 10) && !(part % 100 === 0)) close(false);
      part += value;
      any = true;
      if (word.startsWith('$')) money = true;
    } else if (word in BIG) {
      if (!any) part = word === 'k' ? 0 : 1;
      any = any || word !== 'k';
      // Nobody has a million of anything else on the phone.
      if (word === 'grand' || BIG[word] >= 1e6) money = true;
      if (BIG[word] === 100) part *= 100;
      else {
        whole += (part || 1) * BIG[word];
        part = 0;
      }
    } else if (MONEY.test(word)) close(true);
    else if (word === 'half') {
      part = 0.5;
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
