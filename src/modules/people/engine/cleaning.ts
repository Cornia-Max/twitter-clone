import { z } from 'zod';

/* A data engineer decides what to do with a file; code does it, so the counts in their report are real. */

export const CleaningStep = z.object({
  op: z.enum([
    'dedupe',
    'drop_empty',
    'trim',
    'min_length',
    'max_length',
    'drop_matching',
    'replace',
    'drop_column'
  ]),
  field: z.string().describe('column or key it applies to; empty for the whole row or line'),
  value: z
    .string()
    .describe('min_length/max_length: characters; drop_matching/replace: a regular expression'),
  with: z.string().describe('replace: what to put there, otherwise empty')
});
export type CleaningStep = z.infer<typeof CleaningStep>;

type Row = Record<string, unknown>;
interface Table {
  kind: 'jsonl' | 'json' | 'csv' | 'tsv' | 'text';
  rows: Row[];
  columns: string[];
  /** Lines that could not be read at all. */
  broken: number;
}

const TEXT = 'text';

function parseCsv(text: string, separator: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === separator) {
      row.push(cell);
      cell = '';
    } else if (c === '\n') {
      rows.push([...row, cell.replace(/\r$/, '')]);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows;
}
const csvCell = (value: unknown, separator: string): string => {
  const text = value === null || value === undefined ? '' : String(value);
  return new RegExp(`["\n\r${separator === '\t' ? '\\t' : separator}]`).test(text)
    ? `"${text.replaceAll('"', '""')}"`
    : text;
};
const isRow = (value: unknown): value is Row => !!value && typeof value === 'object' && !Array.isArray(value);

export function readTable(name: string, content: string): Table {
  const end = name.split('.').at(-1)?.toLowerCase();
  if (end === 'jsonl' || end === 'ndjson') {
    let broken = 0;
    const rows = content.split('\n').flatMap((line): Row[] => {
      if (!line.trim()) return [];
      try {
        const value: unknown = JSON.parse(line);
        return [isRow(value) ? value : { [TEXT]: value }];
      } catch {
        broken++;
        return [];
      }
    });
    return { kind: 'jsonl', rows, columns: [...new Set(rows.slice(0, 200).flatMap(Object.keys))], broken };
  }
  if (end === 'json') {
    const value: unknown = JSON.parse(content);
    if (!Array.isArray(value)) throw new Error('The file is JSON, but not a list of records.');
    const rows = value.map((v): Row => (isRow(v) ? v : { [TEXT]: v }));
    return { kind: 'json', rows, columns: [...new Set(rows.slice(0, 200).flatMap(Object.keys))], broken: 0 };
  }
  if (end === 'csv' || end === 'tsv') {
    const [head = [], ...body] = parseCsv(content, end === 'csv' ? ',' : '\t');
    const good = body.filter((cells) => cells.length === head.length);
    return {
      kind: end,
      columns: head,
      rows: good.map((cells) => Object.fromEntries(head.map((key, i) => [key, cells[i]]))),
      broken: body.filter((cells) => cells.length !== head.length && cells.some(Boolean)).length
    };
  }
  return {
    kind: 'text',
    columns: [TEXT],
    rows: content.split('\n').map((line) => ({ [TEXT]: line })),
    broken: 0
  };
}

export function writeTable({ kind, rows, columns }: Table): string {
  if (kind === 'jsonl') return rows.map((row) => JSON.stringify(row)).join('\n') + (rows.length ? '\n' : '');
  if (kind === 'json') return `${JSON.stringify(rows, null, 2)}\n`;
  if (kind === 'text') return rows.map((row) => String(row[TEXT])).join('\n');
  const separator = kind === 'csv' ? ',' : '\t';
  return `${[columns, ...rows.map((row) => columns.map((c) => row[c]))]
    .map((cells) => cells.map((c) => csvCell(c, separator)).join(separator))
    .join('\n')}\n`;
}

const textOf = (row: Row, field: string): string => {
  const value = field ? row[field] : row;
  return typeof value === 'string'
    ? value
    : value === undefined || value === null
      ? ''
      : JSON.stringify(value);
};
const lengthOf = (row: Row, field: string): number =>
  field
    ? textOf(row, field).length
    : Object.values(row).reduce<number>((n, v) => n + String(v ?? '').length, 0);

export interface CleaningReport {
  before: number;
  after: number;
  steps: { step: CleaningStep; removed: number; changed: number; error?: string }[];
}

export function clean(table: Table, steps: CleaningStep[]): { table: Table; report: CleaningReport } {
  let { rows, columns } = table;
  const report: CleaningReport = { before: rows.length, after: 0, steps: [] };
  for (const step of steps.slice(0, 12)) {
    const { op, value } = step;
    const field = columns.includes(step.field) ? step.field : '';
    const count = rows.length;
    let changed = 0;
    let error: string | undefined;
    const edit = (change: (text: string) => string): void => {
      rows = rows.map((row) => {
        const next: Row = { ...row };
        let touched = false;
        for (const key of field ? [field] : columns)
          if (typeof next[key] === 'string') {
            const text = change(next[key]);
            touched ||= text !== next[key];
            next[key] = text;
          }
        if (touched) changed++;
        return next;
      });
    };
    try {
      if (op === 'dedupe') {
        const seen = new Set<string>();
        rows = rows.filter((row) => {
          const key = textOf(row, field);
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
      } else if (op === 'drop_empty')
        rows = rows.filter((row) =>
          field ? textOf(row, field).trim() !== '' : columns.some((c) => textOf(row, c).trim() !== '')
        );
      else if (op === 'trim') edit((text) => text.replace(/[ \t]+/g, ' ').trim());
      else if (op === 'min_length') rows = rows.filter((row) => lengthOf(row, field) >= Number(value));
      else if (op === 'max_length') rows = rows.filter((row) => lengthOf(row, field) <= Number(value));
      else if (op === 'drop_matching') {
        const pattern = new RegExp(value, 'i');
        rows = rows.filter((row) => !pattern.test(textOf(row, field)));
      } else if (op === 'replace') {
        const pattern = new RegExp(value, 'g');
        edit((text) => text.replace(pattern, step.with));
      } else if (field) {
        columns = columns.filter((c) => c !== field);
        rows = rows.map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => key !== field)));
        changed = rows.length;
      }
    } catch (problem) {
      error = problem instanceof Error ? problem.message : 'could not be done';
    }
    report.steps.push({ step, removed: count - rows.length, changed, ...(error && { error }) });
  }
  report.after = rows.length;
  return { table: { ...table, rows, columns }, report };
}

/** What somebody sees who looks at the file for the first time. */
export function describeTable(table: Table): string {
  const { rows, columns, kind, broken } = table;
  const texts = rows.map((row) => JSON.stringify(row));
  const duplicates = rows.length - new Set(texts).size;
  const pick = [0, 1, 2, Math.floor(rows.length / 2), rows.length - 1].filter(
    (n, i, all) => n >= 0 && n < rows.length && all.indexOf(n) === i
  );
  return [
    `${kind}, ${rows.length} rows, columns: ${columns.join(', ')}. ${duplicates} exact duplicates, ${broken} unreadable lines.`,
    ...columns.slice(0, 8).map((c) => {
      const lengths = rows.map((row) => textOf(row, c).length).sort((a, b) => a - b);
      const empty = lengths.filter((n) => n === 0).length;
      return `${c}: ${empty} empty; length median ${lengths[lengths.length >> 1] ?? 0}, longest ${lengths.at(-1) ?? 0}`;
    }),
    ...pick.map((n) => `row ${n + 1}: ${texts[n].slice(0, 260)}`)
  ].join('\n');
}
export const sayReport = ({ before, after, steps }: CleaningReport): string =>
  [
    `${before} rows before, ${after} after.`,
    ...steps.map(
      ({ step, removed, changed, error }) =>
        `${step.op}${step.field ? ` (${step.field})` : ''}${step.value ? ` ${step.value}` : ''}: ${error ? `failed, ${error}` : `${removed} rows removed${changed ? `, ${changed} changed` : ''}`}`
    )
  ].join('\n');
