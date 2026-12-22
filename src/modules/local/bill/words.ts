export const esc = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const SUBJECT: Record<string, string> = {
  electricity: 'Electricity',
  gas: 'Gas',
  water: 'Water',
  internet: 'Internet',
  mobile: 'Mobile',
  rent: 'Rent',
  mortgage: 'Mortgage',
  tax: 'Tax',
  fine: 'Penalty',
  other: 'Insurance'
};
export const subjectOf = (kind: string): string => SUBJECT[kind] ?? 'Account';

/** Black or white, whichever can be read on that colour. */
export function inkOn(colour: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16));
  return r * 0.299 + g * 0.587 + b * 0.114 > 160 ? '#111111' : '#ffffff';
}
