/* Whether somebody meant a name they did not spell right: "antropic", "elon mask", "nvida". */

const plain = (text: string): string =>
  text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');

/** How many letters are missing, too many, wrong or swapped with their neighbour; `most` + 1 when it is more. */
export function lettersOff(a: string, b: string, most = 2): number {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  let before: number[] = [];
  let last = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    [before, last] = [last, row];
  }
  return Math.min(last[b.length], most + 1);
}

/** One slip in a short name, two in a long one. Hardly anybody gets the first letter wrong. */
export function isMisspelt(typed: string, name: string): boolean {
  const [wanted, right] = [plain(typed), plain(name)];
  if (wanted.length < 5 || right.length < 5 || wanted[0] !== right[0] || right.includes(wanted)) return false;
  const most = wanted.length < 8 ? 1 : 2;
  if (lettersOff(wanted, right, most) <= most) return true;
  // Still typing: the beginning of the name with one slip in it.
  return (
    right.length > wanted.length &&
    wanted.length > 5 &&
    [-1, 0, 1].some((more) => lettersOff(wanted, right.slice(0, wanted.length + more), 1) <= 1)
  );
}
