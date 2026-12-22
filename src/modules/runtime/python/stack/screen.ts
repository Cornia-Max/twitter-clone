/** What a plain log window needs of a terminal: carriage returns and cursor movements of progress bars. */
export interface Screen {
  rows: string[];
  row: number;
  column: number;
}
export const emptyScreen: Screen = { rows: [''], row: 0, column: 0 };

const PIECES = /\x1b\[([\d;?]*)([A-Za-z])|[\r\n\b]|[^\x1b\r\n\b]+/g;

export function print(screen: Screen, text: string): Screen {
  const rows = [...screen.rows];
  let { row, column } = screen;
  const reach = (to: number): void => {
    row = Math.max(0, to);
    while (rows.length <= row) rows.push('');
  };
  for (const [piece, given, command] of text.matchAll(PIECES))
    if (piece === '\n') {
      reach(row + 1);
      column = 0;
    } else if (piece === '\r') column = 0;
    else if (piece === '\b') column = Math.max(0, column - 1);
    else if (command) {
      const count = Number(given) || 1;
      if (command === 'A') reach(row - count);
      else if (command === 'B') reach(row + count);
      else if (command === 'K')
        rows[row] = given === '2' ? '' : given === '1' ? rows[row] : rows[row].slice(0, column);
    } else {
      rows[row] = rows[row].slice(0, column).padEnd(column) + piece + rows[row].slice(column + piece.length);
      column += piece.length;
    }
  return { rows, row, column };
}
