import { vfs } from '@/kernel/vfs';
import type { Inspection, RepoFile } from './types';

/** Reads what the files say about themselves. Never guesses: what is not written there stays unknown. */

const BINARY =
  /\.(safetensors|bin|gguf|pt|pth|ckpt|onnx|h5|keras|msgpack|npz|npy|pkl|joblib|parquet|arrow|zip|gz|tar|7z|wav|mp3|flac|ogg|mp4|webm|mov|png|jpe?g|gif|webp|avif|pdf|woff2?|ttf|model|tflite|mlmodel|spm)$/i;
const TEXT_LIMIT = 400_000;

export const isBinary = (path: string): boolean => BINARY.test(path);
export const isLfs = (path: string, size: number): boolean => size > 10_000_000 || BINARY.test(path);
export const isText = (path: string, size: number): boolean => !BINARY.test(path) && size <= TEXT_LIMIT;

/** git-lfs keeps this in place of a big file; so does whoever has the size but not the bytes. */
export function pointerSize(content: string | Uint8Array): number | null {
  if (content.length > 400) return null;
  const text = typeof content === 'string' ? content : new TextDecoder().decode(content);
  const match = /^version https:\/\/git-lfs\.github\.com\/spec\/v1\n[\s\S]*?^size (\d+)$/m.exec(text);
  return match ? Number(match[1]) : null;
}

interface TensorHeader {
  dtype: string;
  shape: number[];
}

/** The JSON at the front of a .safetensors file. */
export function readSafetensors(bytes: Uint8Array): Record<string, number> | null {
  if (bytes.length < 10) return null;
  const length = Number(new DataView(bytes.buffer, bytes.byteOffset, 8).getBigUint64(0, true));
  if (length < 2 || length > bytes.length - 8 || length > 50_000_000) return null;
  try {
    const header = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + length))) as Record<
      string,
      TensorHeader
    >;
    const counts: Record<string, number> = {};
    for (const [name, tensor] of Object.entries(header))
      if (name !== '__metadata__' && Array.isArray(tensor.shape))
        counts[tensor.dtype] = (counts[tensor.dtype] ?? 0) + tensor.shape.reduce((a, b) => a * b, 1);
    return counts;
  } catch {
    return null;
  }
}

const json = async (volume: string, path: string): Promise<Record<string, unknown> | null> => {
  try {
    const value: unknown = JSON.parse(await vfs.readText(volume, `/${path}`));
    return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};
const text = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined);
const number = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;

/** Bytes per parameter of the types config.json and file names speak of. */
const WIDTH: Record<string, [string, number]> = {
  float32: ['F32', 4],
  float16: ['F16', 2],
  bfloat16: ['BF16', 2],
  float64: ['F64', 8],
  int8: ['I8', 1]
};

export async function inspect(volume: string, files: readonly RepoFile[]): Promise<Inspection> {
  const has = (path: string): boolean => files.some((file) => file.path === path);
  const config = has('config.json') ? await json(volume, 'config.json') : null;
  const inner = (config?.text_config ?? config) as Record<string, unknown> | null;
  const tokenizer = has('tokenizer_config.json') ? await json(volume, 'tokenizer_config.json') : null;
  const out: Inspection = {
    architecture: Array.isArray(config?.architectures) ? text(config.architectures[0]) : undefined,
    modelType: text(config?.model_type),
    contextLength: number(inner?.max_position_embeddings) ?? number(inner?.n_positions),
    chatTemplate: has('chat_template.jinja')
      ? await vfs.readText(volume, '/chat_template.jinja').catch(() => undefined)
      : text(tokenizer?.chat_template),
    quantization: files
      .map(({ path }) => /[-._](I?Q\d(?:_[A-Z0-9]+)*|F16|BF16|F32)\.gguf$/i.exec(path)?.[1])
      .find(Boolean)
      ?.toUpperCase()
  };

  const weights = files.filter(({ path }) => /^[^/]*\.safetensors$/.test(path));
  const dtypes: Record<string, number> = {};
  let complete = weights.length > 0;
  for (const file of weights) {
    const counts = file.nominal
      ? null
      : readSafetensors(await vfs.read(volume, `/${file.path}`).catch(() => new Uint8Array()));
    if (!counts) complete = false;
    else for (const [dtype, count] of Object.entries(counts)) dtypes[dtype] = (dtypes[dtype] ?? 0) + count;
  }
  if (complete && Object.keys(dtypes).length) {
    out.dtypes = dtypes;
    out.params = Object.values(dtypes).reduce((a, b) => a + b, 0);
  } else if (weights.length) {
    // The bytes are elsewhere: size and declared type still give the count, as the index file does.
    const [dtype, width] =
      WIDTH[text(config?.dtype) ?? text(config?.torch_dtype) ?? text(inner?.dtype) ?? ''] ?? [];
    if (dtype && width) {
      out.params = Math.round(weights.reduce((sum, { size }) => sum + size, 0) / width);
      out.dtypes = { [dtype]: out.params };
    }
  }
  return out;
}

/** First rows of a data file, for the viewer. */
export function parseRows(path: string, content: string, limit = 100): Record<string, unknown>[] | null {
  try {
    if (/\.(jsonl|ndjson)$/i.test(path))
      return content
        .split('\n')
        .filter((line) => line.trim())
        .slice(0, limit)
        .map((line) => asRow(JSON.parse(line)));
    if (/\.json$/i.test(path)) {
      const data: unknown = JSON.parse(content);
      const list = Array.isArray(data) ? data : (data as { data?: unknown }).data;
      return Array.isArray(list) ? list.slice(0, limit).map(asRow) : null;
    }
    if (/\.(csv|tsv)$/i.test(path)) {
      const [header, ...rows] = parseCsv(content, /\.tsv$/i.test(path) ? '\t' : ',', limit + 1);
      if (!header) return null;
      return rows.map((row) =>
        Object.fromEntries(
          header.map((name, i) => [
            name,
            row[i] !== '' && !Number.isNaN(Number(row[i])) ? Number(row[i]) : (row[i] ?? '')
          ])
        )
      );
    }
    if (/\.txt$/i.test(path))
      return content
        .split('\n')
        .slice(0, limit)
        .map((line) => ({ text: line }));
  } catch {
    return null;
  }
  return null;
}

const asRow = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : { value };

export function parseCsv(content: string, separator = ',', limit = Infinity): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < content.length && rows.length < limit; i++) {
    const c = content[i];
    if (quoted) {
      if (c === '"' && content[i + 1] === '"') field += content[++i];
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && !field) quoted = true;
    else if (c === separator) {
      row.push(field);
      field = '';
    } else if (c === '\n') {
      rows.push([...row, field.replace(/\r$/, '')]);
      row = [];
      field = '';
    } else field += c;
  }
  if ((field || row.length) && rows.length < limit) rows.push([...row, field]);
  return rows;
}

const DATA_FILE = /\.(jsonl|ndjson|json|csv|tsv|txt|parquet|arrow)$/i;
/** Splits the way `load_dataset` would: by folder or file name, everything else is train. */
export function splitsOf(
  files: readonly { path: string; size: number }[]
): { split: string; files: string[] }[] {
  const splits = new Map<string, string[]>();
  for (const { path } of files) {
    if (
      !DATA_FILE.test(path) ||
      /(^|\/)(dataset_infos?|config|package|tokenizer[^/]*|vocab)\.json$/i.test(path)
    )
      continue;
    if (/(^|\/)(requirements|license|notice)[^/]*\.txt$/i.test(path)) continue;
    const split = /(^|[/_.-])(test|validation|valid|val|dev|eval)([/_.-]|$)/i.exec(path)?.[2].toLowerCase();
    const name = !split ? 'train' : /^test|eval$/.test(split) ? 'test' : 'validation';
    splits.set(name, [...(splits.get(name) ?? []), path]);
  }
  return ['train', 'validation', 'test'].flatMap((split) => {
    const list = splits.get(split);
    return list ? [{ split, files: list }] : [];
  });
}
