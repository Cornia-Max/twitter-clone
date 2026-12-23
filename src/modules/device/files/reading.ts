/* Files that are text and mean more than text. */

const count = (line: string, char: string): number => line.split(char).length - 1;

/** The cells of a CSV file, with quoted cells that hold separators, quotes and line breaks. */
export function rowsOf(text: string, separator?: string): string[][] {
  const first = text.split('\n', 1)[0];
  const by = separator ?? (count(first, ';') > count(first, ',') ? ';' : ',');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const closeRow = (): void => {
    row.push(cell);
    if (row.length > 1 || row[0]) rows.push(row);
    row = [];
    cell = '';
  };
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (char === '"' && !cell) quoted = true;
    else if (char === by) {
      row.push(cell);
      cell = '';
    } else if (char === '\n') closeRow();
    else if (char !== '\r' && char !== '\uFEFF') cell += char;
  }
  closeRow();
  return rows;
}

export interface Cell {
  type: 'markdown' | 'code';
  source: string;
  output?: string;
  /** data: URL */
  picture?: string;
}
type Lines = string | string[] | undefined;
const joined = (lines: Lines): string => (Array.isArray(lines) ? lines.join('') : (lines ?? ''));

/** The cells of a Jupyter notebook; null when it is none. */
export function cellsOf(text: string): Cell[] | null {
  interface Output {
    text?: Lines;
    data?: Record<string, Lines>;
    ename?: string;
    evalue?: string;
  }
  try {
    const { cells } = JSON.parse(text) as {
      cells?: { cell_type: string; source: Lines; outputs?: Output[] }[];
    };
    if (!Array.isArray(cells)) return null;
    return cells.map(({ cell_type: type, source, outputs = [] }) => {
      const output = outputs
        .map(({ text: printed, data, ename, evalue }) =>
          ename ? `${ename}: ${evalue ?? ''}` : joined(printed ?? data?.['text/plain'])
        )
        .join('')
        .trimEnd();
      const png = outputs.map(({ data }) => joined(data?.['image/png'])).find(Boolean);
      return {
        type: type === 'markdown' ? 'markdown' : 'code',
        source: joined(source),
        ...(output && { output }),
        ...(png && { picture: `data:image/png;base64,${png.replace(/\s/g, '')}` })
      };
    });
  } catch {
    return null;
  }
}
