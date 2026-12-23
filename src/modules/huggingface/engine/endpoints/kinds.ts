import { getHub, getHubText } from '../../data/client';
import { apiOf } from '../../data/api';
import { pipelineOf } from '../card';
import { accountNamed, me } from '../me';
import { canSee, settled } from '../repos';
import { accessOf } from '../service';
import { findRepo } from '../state';
import { unexplained } from '../loading/need';
import type { RepoInfo, TreeEntry } from '../../data/api';
import type { RepoRecord } from '../types';

/**
 * Who answers when somebody asks a model. There are three kinds and they are never mixed:
 * - `computes`  its files hold real numbers, so Python on this device runs them and the answer is theirs;
 * - `played`    an open model that really exists, or one a lab of this world gave away: Claude answers in its role;
 * - `empty`     nothing to run. Claude never stands in for a model the player says they have made.
 */
export type Kind = 'computes' | 'played' | 'empty';

export interface Answerer {
  id: string;
  kind: Kind;
  /** Why it cannot run, for people. Only when it is empty. */
  why?: string;
  /** What to do about it. */
  help?: string;
  task: string;
  chat: boolean;
  /** Bytes of the weights as the repository lists them, 0 when unknown. */
  bytes: number;
  params?: number;
  /** The size of the real one is not public, this one was made up. */
  sizeInvented?: true;
  context: number;
  /** Changes with every commit. */
  head: string;
  private: boolean;
  /** Runs through its own handler.py. */
  handler: boolean;
  /** The weights are there, but nothing says how the network around them is built. In one sentence. */
  unexplained?: string;
  record?: RepoRecord;
  base?: string;
  labels?: string[];
  gated: boolean;
}

export type Lookup = { ok: true; model: Answerer } | { ok: false; status: 401 | 403 | 404; error: string };

const WEIGHTS = /\.(safetensors|gguf|bin|pt|pth|ckpt|onnx|h5|msgpack|joblib|pkl|npz)$/i;
const NOT_WEIGHTS = /(^|\/)(training_args|optimizer|scheduler|rng_state|scaler)[\w.-]*$|^onnx\/|^openvino\//i;
export const isWeights = (path: string): boolean => WEIGHTS.test(path) && !NOT_WEIGHTS.test(path);

/** What can honestly be said in words. Pictures, sound and vectors are not among it. */
const IN_WORDS = new Set([
  'text-generation',
  'image-text-to-text',
  'any-to-any',
  'text2text-generation',
  'summarization',
  'translation',
  'question-answering',
  'text-classification',
  'zero-shot-classification'
]);
export const saysInWords = (task: string): boolean => IN_WORDS.has(task);
/** These look at pictures too. Here they are only read to. */
export const isChatTask = (task: string): boolean =>
  task === 'text-generation' || task === 'image-text-to-text' || task === 'any-to-any';

const gb = (bytes: number): string =>
  bytes >= 1e9
    ? `${(bytes / 1e9).toFixed(1)} GB`
    : bytes >= 1e6
      ? `${Math.round(bytes / 1e6)} MB`
      : `${Math.max(1, Math.round(bytes / 1e3))} KB`;

/** One set of weights: a repository often holds the same ones in several formats or sizes. */
function weightOf(files: { path: string; size: number }[]): number {
  const kept = files.filter(({ path }) => isWeights(path) && !path.includes('/'));
  const some = kept.length ? kept : files.filter(({ path }) => isWeights(path));
  for (const kind of [/\.safetensors$/i, /\.(bin|pt|pth|ckpt)$/i, /\.gguf$/i]) {
    const same = some.filter(({ path }) => kind.test(path));
    if (!same.length) continue;
    // A mirror of the shards under another name ("consolidated.safetensors") is not loaded as well.
    const shards = same.filter(({ path }) => /-\d{5}-of-\d{5}\./.test(path));
    if (shards.length) return shards.reduce((sum, { size }) => sum + size, 0);
    if (/gguf/.test(kind.source)) return Math.min(...same.map(({ size }) => size));
    return Math.max(...same.map(({ size }) => size));
  }
  return some.reduce((sum, { size }) => sum + size, 0);
}

const cannotBePlayed = (task: string): Pick<Answerer, 'kind' | 'why' | 'help'> => ({
  kind: 'empty',
  why: `The real model does ${task.replaceAll('-', ' ')}, and its weights cannot run here. Claude only stands in where words are enough, so nothing answers for it.`,
  help: 'Models for chat, completion, classification, summaries, translation and questions can be used here.'
});

function ofThisWorld(repo: RepoRecord): Answerer {
  const { files, inspection, meta } = repo;
  const handler = files.some(({ path }) => path === 'handler.py');
  const weights = files.filter(({ path }) => isWeights(path));
  const bytes = weightOf(files);
  const task = pipelineOf(meta, inspection) ?? (handler ? 'custom' : 'text-generation');
  const base = {
    id: repo.id,
    task,
    chat: isChatTask(task) && !!inspection.chatTemplate,
    bytes,
    params: inspection.params,
    ...(repo.sizeInvented && { sizeInvented: true as const }),
    context: inspection.contextLength ?? 4096,
    head: repo.head,
    private: repo.private,
    handler,
    record: repo,
    base: meta.baseModels[0],
    gated: !!repo.gated
  };
  const described = weights.filter(({ nominal }) => nominal);
  if (weights.length > described.length || (handler && !weights.length)) return { ...base, kind: 'computes' };
  // A lab of this world gave it away, or a stranger built on such a model. Nobody claims the player made it.
  if (described.length && repo.by !== 'player') return { ...base, kind: 'played', chat: isChatTask(task) };
  // The very files of another model, under a new name: what answers there answers here.
  if (described.length && repo.copyOf && described.every(({ sha }) => sha === repo.copyOf?.sha))
    return saysInWords(task)
      ? { ...base, kind: 'played', chat: isChatTask(task), base: repo.copyOf.id }
      : { ...base, ...cannotBePlayed(task) };
  if (!weights.length)
    return {
      ...base,
      kind: 'empty',
      why: 'There are no weights in this repository.',
      help: 'Push them with model.push_to_hub() or hf upload, or add a handler.py that answers without weights.'
    };
  return {
    ...base,
    kind: 'empty',
    why: `The weights in ${described[0].path} (${gb(described.reduce((sum, { size }) => sum + size, 0))}) were only described by the script that wrote them. No numbers were ever computed, so there is nothing to run.`,
    help: 'A small model works: up to a few million parameters, trained for real by a script, answers with what it has learned.'
  };
}

const labelsOf = async (id: string): Promise<string[] | undefined> => {
  const { text } = await getHubText(`/${id}/resolve/main/config.json`);
  try {
    const names = Object.values(
      (JSON.parse(text ?? '') as { id2label?: Record<string, string> }).id2label ?? {}
    );
    return names.length ? names.map(String).slice(0, 60) : undefined;
  } catch {
    return undefined;
  }
};

/** `account` is whoever asks: null for a stranger without a token. */
export async function lookUp(id: string, account = me()): Promise<Lookup> {
  const missing = (status: 401 | 404 = 404): Lookup => ({
    ok: false,
    status,
    error: `Repository ${id} does not exist, or it is private and this account may not see it.`
  });
  const own = findRepo('model', id);
  if (own) {
    if (!canSee(own, account) || own.disabled) return missing();
    if (accessOf(id, 'model', !!own.gated, account) !== 'granted')
      return {
        ok: false,
        status: 403,
        error: `Access to model ${id} is restricted. Ask for access on its page first.`
      };
    await settled(own.key);
    const repo = findRepo('model', id) ?? own;
    const model = ofThisWorld(repo);
    const lacks = model.kind === 'computes' ? await unexplained(repo) : null;
    return { ok: true, model: lacks ? { ...model, unexplained: lacks } : model };
  }
  if (!/^[\w.-]+(\/[\w.-]+)?$/.test(id)) return missing();
  const [{ data }, tree] = await Promise.all([
    getHub<RepoInfo>(apiOf('model', id)),
    getHub<TreeEntry[]>(`${apiOf('model', id)}/tree/main?recursive=true`)
  ]);
  if (!data) return missing();
  if (data.gated && accessOf(data.id, 'model', true, account) !== 'granted')
    return {
      ok: false,
      status: 403,
      error: `Access to model ${data.id} is restricted. Ask for access on its page first.`
    };
  const task = data.pipeline_tag ?? 'text-generation';
  const files = (tree.data ?? []).filter(({ type }) => type === 'file');
  const listed = files.length
    ? files
    : (data.siblings ?? []).map((one) => ({ path: one.rfilename, size: 0 }));
  const template = data.config?.tokenizer_config?.chat_template ?? data.gguf?.chat_template;
  const model: Answerer = {
    id: data.id,
    kind: 'played',
    task,
    chat:
      isChatTask(task) &&
      (!!template || (data.tags ?? []).includes('conversational') || task !== 'text-generation'),
    bytes: weightOf(listed),
    params: data.safetensors?.total ?? data.gguf?.total,
    context: data.gguf?.context_length ?? 32_768,
    head: data.sha ?? 'main',
    private: !!data.private,
    handler: false,
    gated: !!data.gated
  };
  if (!listed.some(({ path }) => isWeights(path)))
    return { ok: true, model: { ...model, kind: 'empty', why: 'There are no weights in this repository.' } };
  if (!saysInWords(task)) return { ok: true, model: { ...model, ...cannotBePlayed(task) } };
  if (task === 'text-classification') model.labels = await labelsOf(data.id);
  return { ok: true, model };
}

export const lookUpAs = (id: string, username: string | null): Promise<Lookup> =>
  lookUp(id, username ? accountNamed(username) : null);

export { gb };
