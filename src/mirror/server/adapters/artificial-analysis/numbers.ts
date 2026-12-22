/* Numbers as the site writes them. */

const grouped = (value: number, digits = 0): string =>
  value.toLocaleString('en-US', { maximumFractionDigits: digits });

export const whole = (value: number): string => value.toFixed(0);
export const tenths = (value: number): string => value.toFixed(1);
export const hundredths = (value: number): string => value.toFixed(2);
export const percent = (value: number): string => `${(100 * value).toFixed(0)}%`;
export const dollars = (value: number): string => `$${value.toFixed(2)}`;
export const wholeDollars = (value: number): string => `$${grouped(value)}`;
/** Prices per million tokens stand in narrow columns, without the sign. */
export const price = (value: number): string => (value > 0 && value < 0.01 ? '<0.01' : value.toFixed(2));
export const billions = (value: number): string => grouped(value, 1);

/** The small sums that prices add up to: $0.0501, $0.067, $0.11 */
export const finerDollars = (value: number): string =>
  value > 0 && value < 0.1 ? `$${Number(value.toPrecision(3))}` : dollars(value);

const compact = new Intl.NumberFormat('en-US', { notation: 'compact' });
/** 23k, 984k, 1M, 1.2M */
export const short = (value: number): string => compact.format(value).replace('K', 'k');

/** 52.8m, 1.1h */
export const duration = (seconds: number): string =>
  seconds >= 3600 ? `${(seconds / 3600).toFixed(1)}h` : `${(seconds / 60).toFixed(1)}m`;

/* Widths of the site's typeface in hundredths of its size, to know what fits into a column. */
const LETTERS = '0123456789.,$%<kMB';
const WIDTHS = [
  66.1, 36.8, 59, 58.7, 62.4, 60.7, 61.5, 51.3, 62.6, 61, 24.5, 24.5, 58.7, 99.8, 67.8, 50.5, 88.4, 67.2
];
const SIZE = 11;
export const widthOf = (text: string): number =>
  [...text].reduce((sum, letter) => sum + (WIDTHS[LETTERS.indexOf(letter)] ?? 60), 0) * (SIZE / 100);
export const heightOf = (text: string): number => (/[$,]/.test(text) ? 11 : /[035689%]/.test(text) ? 10 : 8);
