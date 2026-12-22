/** Fonts every PDF reader has built in. `r` upright, `b` bold, `i` italic, `s` sans for stamps. */
export type Font = 'r' | 'b' | 'i' | 's';

/** Advance widths of the characters from space to tilde, in thousandths of the size (Adobe's metrics of the base fonts). */
const widths = (table: string): number[] => table.trim().split(/\s+/).map(Number);
const TABLES: Record<Font, number[]> = {
  r: widths(`250 333 408 500 500 833 778 180 333 333 500 564 250 333 250 278
    500 500 500 500 500 500 500 500 500 500 278 278 564 564 564 444 921
    722 667 667 722 611 556 722 722 333 389 722 611 889 722 722 556 722 667 556 611 722 722 944 722 722 611
    333 278 333 469 500 333
    444 500 444 500 444 333 500 500 278 278 500 278 778 500 500 500 500 333 389 278 500 500 722 500 500 444
    480 200 480 541`),
  b: widths(`250 333 555 500 500 1000 833 278 333 333 500 570 250 333 250 278
    500 500 500 500 500 500 500 500 500 500 333 333 570 570 570 500 930
    722 667 722 722 667 611 778 778 389 500 778 667 944 722 778 611 778 722 556 667 722 722 1000 722 722 667
    333 278 333 581 500 333
    500 556 444 556 444 333 500 556 278 333 556 278 833 556 500 556 556 444 389 333 556 500 722 500 500 444
    394 220 394 520`),
  i: widths(`250 333 420 500 500 833 778 214 333 333 500 675 250 333 250 278
    500 500 500 500 500 500 500 500 500 500 333 333 675 675 675 500 920
    611 611 667 722 611 611 722 722 333 444 667 556 833 667 722 611 722 611 500 556 722 611 833 611 556 556
    389 278 389 422 500 333
    500 500 444 500 444 278 500 500 278 278 444 278 722 500 500 500 500 389 389 278 500 444 667 444 444 389
    400 275 400 541`),
  s: widths(`278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278
    556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015
    667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611
    278 278 278 469 556 333
    556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500
    334 260 334 584`)
};

const SPECIAL: Record<string, [r: number, b: number, i: number, s: number]> = {
  '—': [1000, 1000, 889, 1000],
  '–': [500, 500, 500, 556],
  '‘': [333, 333, 333, 222],
  '’': [333, 333, 333, 222],
  '“': [444, 500, 556, 333],
  '”': [444, 500, 556, 333],
  '…': [1000, 1000, 889, 1000],
  '•': [350, 350, 350, 350],
  '§': [500, 500, 500, 556],
  '£': [500, 500, 500, 556],
  '€': [500, 500, 500, 556],
  '©': [760, 747, 760, 737],
  '®': [760, 747, 760, 737],
  ß: [500, 556, 500, 611],
  Æ: [889, 1000, 889, 1000],
  æ: [667, 722, 667, 889],
  Ø: [722, 778, 722, 778],
  ø: [500, 500, 500, 611],
  '¿': [444, 500, 500, 611],
  '¡': [333, 333, 389, 333],
  '«': [500, 500, 500, 556],
  '»': [500, 500, 500, 556],
  '°': [400, 400, 400, 400]
};
const ORDER: Font[] = ['r', 'b', 'i', 's'];

const LATIN = /^[À-ÿŒœŠšŽžŸ]$/;
const SWAPS: [RegExp, string][] = [
  [/[\u00a0\u2009\u202f\t]/g, ' '],
  [/[\u2010\u2011\u2212]/g, '-'],
  [/[\u200b-\u200d\ufeff\u2060]/g, ''],
  [/\u2192/g, '->'],
  [/\u2713|\u2714/g, 'x']
];

/** What the built-in fonts can show: accents outside Latin-1 lose their mark, other scripts become a question mark. */
export function printable(text: string): string {
  const swapped = SWAPS.reduce((out, [from, to]) => out.replace(from, to), text);
  return [...swapped]
    .map((c) => {
      if ((c >= ' ' && c <= '~') || c in SPECIAL || LATIN.test(c)) return c;
      const base = c.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
      return /^[ -~]+$/.test(base) ? base : ({ ł: 'l', Ł: 'L', đ: 'd', Đ: 'D', ı: 'i' }[c] ?? '?');
    })
    .join('');
}

function charWidth(c: string, font: Font): number {
  const code = c.charCodeAt(0);
  if (code >= 32 && code <= 126) return TABLES[font][code - 32];
  const special = SPECIAL[c];
  if (special) return special[ORDER.indexOf(font)];
  const base = c.normalize('NFKD').charCodeAt(0);
  return base >= 32 && base <= 126 ? TABLES[font][base - 32] : 500;
}

/** Width in points. Expects text that went through `printable`. */
export function textWidth(text: string, font: Font, size: number): number {
  let sum = 0;
  for (const c of text) sum += charWidth(c, font);
  return (sum * size) / 1000;
}
