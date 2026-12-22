/** Jupyter notebooks on disk: nbformat 4, exactly as Jupyter, VS Code and the real Colab read and write them. */

export type MimeBundle = Record<string, unknown>;

export type CellOutput =
  | { kind: 'stream'; name: 'stdout' | 'stderr'; text: string }
  | { kind: 'result'; data: MimeBundle; metadata?: Record<string, unknown>; count?: number | null }
  | { kind: 'display'; data: MimeBundle; metadata?: Record<string, unknown>; displayId?: string }
  | { kind: 'error'; ename: string; evalue: string; traceback: string };

export interface Cell {
  id: string;
  type: 'code' | 'markdown' | 'raw';
  source: string;
  outputs: CellOutput[];
  count: number | null;
  metadata: Record<string, unknown>;
}

export interface NotebookFile {
  cells: Cell[];
  metadata: Record<string, unknown>;
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
/** 'xOQ1rqDFfpuT': twelve url-safe characters, as Colab names its cells. */
export function newCellId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(bytes, (byte) => ALPHABET[byte & 63]).join('');
}

export const newCell = (type: Cell['type'], source = ''): Cell => ({
  id: newCellId(),
  type,
  source,
  outputs: [],
  count: null,
  metadata: {}
});

export const emptyNotebook = (): NotebookFile => ({
  cells: [newCell('code')],
  metadata: {
    colab: { provenance: [] },
    kernelspec: { name: 'python3', display_name: 'Python 3' },
    language_info: { name: 'python' }
  }
});

type Json = Record<string, unknown>;
const isRecord = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const record = (value: unknown): Json => (isRecord(value) ? value : {});

/** Text is stored as a string or as a list of lines that keep their line ends. */
const joined = (value: unknown): string =>
  Array.isArray(value) ? value.map(String).join('') : value == null ? '' : String(value);
export const splitLines = (text: string): string[] => (text ? (text.match(/[^\n]*\n|[^\n]+$/g) ?? []) : []);

const isText = (mime: string): boolean =>
  /^text\/|^image\/svg|^application\/(javascript|x-latex)$/.test(mime);
const isJson = (mime: string): boolean => /^application\/(.*\+)?json$/.test(mime);

const readBundle = (value: unknown): MimeBundle =>
  Object.fromEntries(
    Object.entries(record(value)).map(([mime, data]) => [mime, isJson(mime) ? data : joined(data)])
  );
const writeBundle = (data: MimeBundle): Json =>
  Object.fromEntries(
    Object.entries(data).map(([mime, value]) => [
      mime,
      isText(mime) && typeof value === 'string' ? splitLines(value) : value
    ])
  );

/** Names mime types had before version 4. */
const OLD_MIMES: Record<string, string> = {
  text: 'text/plain',
  html: 'text/html',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpeg: 'image/jpeg',
  latex: 'text/latex',
  json: 'application/json',
  javascript: 'application/javascript'
};

function readOutput(raw: unknown): CellOutput | null {
  const output = record(raw);
  const metadata =
    isRecord(output.metadata) && Object.keys(output.metadata).length ? output.metadata : undefined;
  switch (output.output_type) {
    case 'stream':
      return {
        kind: 'stream',
        name: (output.name ?? output.stream) === 'stderr' ? 'stderr' : 'stdout',
        text: joined(output.text)
      };
    case 'error':
    case 'pyerr':
      return {
        kind: 'error',
        ename: String(output.ename ?? 'Error'),
        evalue: String(output.evalue ?? ''),
        traceback: Array.isArray(output.traceback) ? output.traceback.map(String).join('\n') : ''
      };
    case 'execute_result':
    case 'pyout':
    case 'display_data': {
      const data = isRecord(output.data)
        ? readBundle(output.data)
        : readBundle(
            Object.fromEntries(
              Object.entries(OLD_MIMES)
                .filter(([old]) => old in output)
                .map(([old, mime]) => [mime, output[old]])
            )
          );
      return output.output_type === 'display_data'
        ? { kind: 'display', data, metadata }
        : {
            kind: 'result',
            data,
            metadata,
            count: typeof output.execution_count === 'number' ? output.execution_count : null
          };
    }
    default:
      return null;
  }
}

function writeOutput(output: CellOutput): Json {
  if (output.kind === 'stream')
    return { output_type: 'stream', name: output.name, text: splitLines(output.text) };
  if (output.kind === 'error')
    return {
      output_type: 'error',
      ename: output.ename,
      evalue: output.evalue,
      traceback: output.traceback.split('\n')
    };
  const data = writeBundle(output.data);
  const metadata = output.metadata ?? {};
  return output.kind === 'result'
    ? { output_type: 'execute_result', data, metadata, execution_count: output.count ?? null }
    : { output_type: 'display_data', data, metadata };
}

export class NotebookFormatError extends Error {}

/** Reads any notebook since version 3. Throws `NotebookFormatError` with a message for the player. */
export function parseNotebook(text: string): NotebookFile {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    throw new NotebookFormatError('This file is not valid JSON, so it is not a notebook.');
  }
  if (!isRecord(file)) throw new NotebookFormatError('This file does not contain a notebook.');
  const version = Number(file.nbformat ?? 4);
  const rawCells = Array.isArray(file.cells)
    ? file.cells
    : Array.isArray(file.worksheets)
      ? file.worksheets.flatMap((sheet) => record(sheet).cells ?? [])
      : null;
  if (!rawCells) throw new NotebookFormatError('This file does not contain a notebook.');
  if (version < 3 || version > 4)
    throw new NotebookFormatError(`Notebooks of format version ${version} are not supported.`);

  const seen = new Set<string>();
  const cells = rawCells.filter(isRecord).map((raw): Cell => {
    const metadata = { ...record(raw.metadata) };
    const wanted = raw.id ?? metadata.id;
    delete metadata.id;
    const id = typeof wanted === 'string' && wanted && !seen.has(wanted) ? wanted : newCellId();
    seen.add(id);
    const kind = String(raw.cell_type);
    const source = joined(raw.source ?? raw.input);
    const count = raw.execution_count ?? raw.prompt_number;
    if (kind === 'code')
      return {
        id,
        type: 'code',
        source,
        metadata,
        count: typeof count === 'number' ? count : null,
        outputs: (Array.isArray(raw.outputs) ? raw.outputs : []).flatMap((o) => readOutput(o) ?? [])
      };
    const heading = kind === 'heading' ? `${'#'.repeat(Number(raw.level) || 1)} ` : '';
    return {
      id,
      type: kind === 'raw' ? 'raw' : 'markdown',
      source: heading + source,
      metadata: raw.attachments ? { ...metadata, attachments: raw.attachments } : metadata,
      count: null,
      outputs: []
    };
  });
  return { cells, metadata: record(file.metadata) };
}

/** The .ipynb text. `omitOutputs`: the notebook setting of the same name. */
export function serializeNotebook(
  { cells, metadata }: NotebookFile,
  options: { omitOutputs?: boolean } = {}
): string {
  const omit = options.omitOutputs || record(metadata.colab).private_outputs === true;
  const file = {
    nbformat: 4,
    nbformat_minor: 0,
    metadata,
    cells: cells.map((cell) => {
      const { attachments, ...rest } = cell.metadata;
      return {
        cell_type: cell.type,
        source: splitLines(cell.source),
        metadata: { ...rest, id: cell.id },
        ...(attachments !== undefined && { attachments }),
        ...(cell.type === 'code' && {
          execution_count: omit ? null : cell.count,
          outputs: omit ? [] : cell.outputs.map(writeOutput)
        })
      };
    })
  };
  return JSON.stringify(file, null, 2);
}

/** "Download .py": code as it is, magics and text as comments, the way Colab writes it. */
export function toPython({ cells }: NotebookFile, title: string, url: string): string {
  const parts = [
    '# -*- coding: utf-8 -*-',
    `"""${title}\n\nAutomatically generated by Colab.\n\nOriginal file is located at\n    ${url}\n"""`
  ];
  for (const cell of cells) {
    if (!cell.source.trim()) continue;
    if (cell.type === 'code')
      parts.push(
        /^\s*%%/.test(cell.source)
          ? cell.source.replace(/^/gm, '# ')
          : cell.source.replace(/^(\s*)([%!].*)$/gm, '$1# $2')
      );
    else parts.push(`"""${cell.source.replace(/"""/g, '\\"\\"\\"')}\n"""`);
  }
  return `${parts.join('\n\n')}\n`;
}
