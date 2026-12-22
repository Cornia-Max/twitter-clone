/**
 * Numbers as the site writes them, and how much room they take. The page's script writes numbers, too: it is sent this
 * function as its own text, so everything it needs is inside.
 */
export function makeNumbers() {
  /** 1,234.50 */
  const fixed = (value: number, digits = 0): string =>
    value.toFixed(digits).replace(/\d+/, (whole) => Number(whole).toLocaleString('en-US'));
  /** 1,234.5 */
  const trimmed = (value: number, digits: number): string =>
    fixed(value, digits).replace(/\.0+$|(\.\d*?)0+$/, '$1');
  const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 });
  /** 23k, 1M, 1.05M */
  const short = (value: number): string => compact.format(value).replace('K', 'k');
  const minutes = (value: number): string => (value > 0 && value < 0.1 ? '<0.1' : fixed(value, 1));

  const write = {
    whole: (value: number): string => value.toFixed(0).replace('-', '−'),
    count: (value: number): string => fixed(value),
    tenths: (value: number): string => fixed(value, 1),
    hundredths: (value: number): string => fixed(value, 2),
    /** No more digits than it has. */
    about: (value: number): string => trimmed(value, 2),
    percent: (value: number): string => `${(100 * value).toFixed(0)}%`,
    finePercent: (value: number): string => `${(100 * value).toFixed(1)}%`,
    finestPercent: (value: number): string => `${(100 * value).toFixed(2)}%`,
    dollars: (value: number): string =>
      value > 0 && Math.round(1e4 * value) < 100 ? '<$0.01' : `$${fixed(value, 2)}`,
    wholeDollars: (value: number): string => `$${fixed(value)}`,
    /** Sums below ten cents have up to four digits: $0.0501, $0.067, $0.11 */
    finerDollars: (value: number): string =>
      `$${value >= 0.1 || Math.round(1e4 * value) % 100 === 0 ? fixed(value, 2) : trimmed(value, 4)}`,
    /** $6,218, $8.5, $0.42 */
    roundDollars: (value: number): string => `$${value < 10 ? Number(value.toPrecision(2)) : fixed(value)}`,
    /** Prices per million tokens stand in narrow columns, without the sign. */
    price: (value: number): string => (value > 0 && value < 0.01 ? '<0.01' : fixed(value, 2)),
    /** The size of a model: 4.5B, 2.8T */
    parameters: (billions: number): string =>
      Math.round(10 * billions) >= 1e4 ? `${trimmed(billions / 1000, 1)}T` : `${trimmed(billions, 1)}B`,
    short,
    /** The same without any fraction: 1M for 1,310,720 */
    brief: (value: number): string =>
      short(value < 1 ? value : Number(value.toPrecision((Math.floor(Math.log10(value)) % 3) + 1))),
    minutes,
    inMinutes: (value: number): string => `${minutes(value)} min`,
    inSeconds: (value: number): string => `${fixed(value, 2)}s`,
    /** 48s, 52.8m, 1.1h */
    duration: (seconds: number): string =>
      Math.round(seconds / 6) >= 600
        ? `${fixed(seconds / 3600, 1)}h`
        : Math.round(seconds) >= 60
          ? `${fixed(seconds / 60, 1)}m`
          : `${fixed(seconds)}s`,
    /** `$0.1`, `$20`, `$1k` on an axis. */
    money: (value: number): string => `$${value < 1000 ? value : short(value)}`
  };

  const UNITS: Record<string, number> = { k: 1e3, M: 1e6, B: 1e9, '%': 0.01, s: 1, m: 60, h: 3600 };
  /** The number in a text like those above. */
  const numberIn = (text: string): number | undefined => {
    const [, sign, digits, unit = ''] =
      /^\s*([-−]?)\s*[$<]*\s*(\d[\d,]*(?:\.\d+)?)\s*([kKMB%]|[smh]\b)?/.exec(text) ?? [];
    if (!digits) return undefined;
    const size = Number(digits.replaceAll(',', '')) * (UNITS[unit.replace('K', 'k')] ?? 1);
    return sign ? -size : size;
  };

  /** How high the digits of a label are, in px. */
  const heightOf = (text: string): number => (/[$,]/.test(text) ? 11 : /[035689%]/.test(text) ? 10 : 8);

  return { write, numberIn, heightOf };
}

export type Format = keyof ReturnType<typeof makeNumbers>['write'];
export const { write, numberIn, heightOf } = makeNumbers();

/* Widths of the site's typeface in hundredths of its size, to know what fits into a column. */
const LETTERS = '0123456789.,$%<kMB';
const WIDTHS = [
  66.1, 36.8, 59, 58.7, 62.4, 60.7, 61.5, 51.3, 62.6, 61, 24.5, 24.5, 58.7, 99.8, 67.8, 50.5, 88.4, 67.2
];
const SIZE = 11;
export const widthOf = (text: string): number =>
  [...text].reduce((sum, letter) => sum + (WIDTHS[LETTERS.indexOf(letter)] ?? 60), 0) * (SIZE / 100);
