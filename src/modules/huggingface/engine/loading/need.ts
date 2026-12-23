import { vfs } from '@/kernel/vfs';
import type { RepoFile, RepoRecord } from '../types';

/** More than this is not taken apart in the memory of a phone. */
export const TOO_BIG = 600_000_000;

/** Files that may hold the code of the training. */
export const isCode = ({ path, size }: Pick<RepoFile, 'path' | 'size'>): boolean =>
  size < 3_000_000 &&
  /\.(py|ipynb|sh)$/i.test(path) &&
  !/^(modeling|configuration|tokenization)_\w+\.py$/.test(path);

/**
 * Weights alone do not say how the numbers belong together. Why nothing can load what is here, in one sentence, or null
 * when the files say it. Asked before Python is started, so that nobody waits a minute for an error.
 */
export async function unexplained({ files, volume }: RepoRecord): Promise<string | null> {
  const has = (path: string): boolean => files.some((file) => file.path === path);
  if (has('handler.py') || has('adapter_config.json')) return null;
  // Formats that carry their own description, and pickles of scikit-learn.
  if (!files.some(({ path, nominal }) => !nominal && /\.(safetensors|bin|pt|pth|ckpt)$/i.test(path)))
    return null;
  if (!has('config.json'))
    return 'These are the weights, but no file here says how the model is built: there is no config.json. So nothing can load it yet.';
  const config = await vfs
    .readText(volume, '/config.json')
    .then((text) => JSON.parse(text) as Record<string, unknown>)
    .catch(() => null);
  if (!config) return 'config.json is not valid JSON, so nothing can load this model yet.';
  if (config.model_type || config.auto_map) return null;
  return 'config.json holds numbers, but not what kind of model they belong to (there is no model_type). So nothing can load it yet.';
}

/** The same found out the hard way: transformers knows neither the name nor the way to the code. */
export const isUnexplained = (error: string): boolean =>
  /Unrecognized (?:model|configuration class)|does not recognize this architecture|should have a `model_type` key/i.test(
    error
  );
