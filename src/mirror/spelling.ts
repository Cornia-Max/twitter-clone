/* What somebody meant who typed a name in a hurry: 'mandevile', 'new yrok'. */

export const folded = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[\s-]+/g, ' ')
    .trim();

/** How many slips lie between two words: a letter missing, too many, wrong, or two swapped. */
export function slips(a: string, b: string): number {
  let before: number[] = [];
  let last = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1] ? 0 : 1;
      row[j] = Math.min(row[j - 1] + 1, last[j] + 1, last[j - 1] + same);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    before = last;
    last = row;
  }
  return last[b.length];
}

/** How many slips are still the same name. 'Rome' and 'Roma' are, 'Rome' and 'Bonn' are not. */
export const forgiven = (length: number): number => (length < 4 ? 0 : length < 6 ? 1 : length < 10 ? 2 : 3);

/** Those whose name was most likely meant, the closest first; equally close ones keep their order. */
export function closest<T>(typed: string, all: T[], nameOf: (one: T) => string): T[] {
  const wanted = folded(typed);
  return all
    .map((one) => {
      const name = folded(nameOf(one));
      // Whoever has not finished typing means the beginning of a longer name.
      const begun =
        name.length > wanted.length ? slips(wanted, name.slice(0, wanted.length)) + 0.5 : Infinity;
      return { one, off: Math.min(slips(wanted, name), begun) };
    })
    .filter(({ off }) => off <= forgiven(wanted.length))
    .sort((a, b) => a.off - b.off)
    .map(({ one }) => one);
}
