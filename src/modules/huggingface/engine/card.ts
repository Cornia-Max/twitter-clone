import { isMap, parseYaml, yamlEntry } from './yaml';
import type { Yaml } from './yaml';
import type { CardMeta, Inspection, Relation, RepoFile } from './types';
import type { RepoType } from '@/contracts/hub';

/** Splits the YAML header off a README. */
export function splitCard(readme: string): { yaml: string | null; body: string } {
  const match = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)(?:\r?\n)?---[ \t]*(?:\r?\n|$)/.exec(readme);
  return match ? { yaml: match[1], body: readme.slice(match[0].length) } : { yaml: null, body: readme };
}

const texts = (value: Yaml | undefined): string[] =>
  (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value])
    .filter((item) => item !== null && typeof item !== 'object')
    .map(String);
const one = (value: Yaml | undefined): string | undefined => texts(value)[0]?.trim() || undefined;

function claimedResults(index: Yaml | undefined): CardMeta['results'] {
  const out: CardMeta['results'] = [];
  for (const model of Array.isArray(index) ? index : [])
    for (const result of isMap(model) && Array.isArray(model.results) ? model.results : []) {
      if (!isMap(result)) continue;
      const task = isMap(result.task) ? (one(result.task.name) ?? one(result.task.type)) : undefined;
      const dataset = isMap(result.dataset)
        ? (one(result.dataset.name) ?? one(result.dataset.type))
        : undefined;
      for (const metric of Array.isArray(result.metrics) ? result.metrics : [])
        if (isMap(metric) && metric.value !== null && metric.value !== undefined)
          out.push({
            task,
            dataset: dataset ?? 'unknown',
            metric: one(metric.name) ?? one(metric.type) ?? 'score',
            value: String(isMap(metric.value) ? JSON.stringify(metric.value) : metric.value)
          });
    }
  return out.slice(0, 60);
}

const ARXIV = /arxiv\.org\/(?:abs|pdf|html)\/(\d{4}\.\d{4,5})/gi;

export function readCard(readme: string | undefined): CardMeta {
  const { yaml, body } = splitCard(readme ?? '');
  const data = yaml === null ? {} : parseYaml(yaml);
  const relation = one(data.base_model_relation);
  return {
    license: one(data.license)?.toLowerCase(),
    licenseName: one(data.license_name),
    licenseLink: one(data.license_link),
    languages: texts(data.language),
    tags: texts(data.tags),
    pipeline: one(data.pipeline_tag),
    library: one(data.library_name),
    baseModels: texts(data.base_model).filter((id) => /^[\w.-]+\/[\w.-]+$/.test(id)),
    relation: /^(finetune|adapter|quantized|merge)$/.test(relation ?? '')
      ? (relation as Relation)
      : undefined,
    datasets: texts(data.datasets),
    metrics: texts(data.metrics),
    arxiv: [...new Set([...body.matchAll(ARXIV)].map(([, id]) => id))].slice(0, 8),
    prettyName: one(data.pretty_name),
    sizeCategories: texts(data.size_categories),
    taskCategories: texts(data.task_categories),
    results: claimedResults(data['model-index']),
    title: one(data.title),
    emoji: one(data.emoji),
    colorFrom: one(data.colorFrom),
    colorTo: one(data.colorTo),
    sdk: one(data.sdk),
    appFile: one(data.app_file),
    short: one(data.short_description),
    pinned: data.pinned === true,
    gatedPrompt: one(data.extra_gated_prompt),
    gatedFields: isMap(data.extra_gated_fields) ? Object.keys(data.extra_gated_fields).slice(0, 12) : []
  };
}

/** Changes single keys of the header and leaves every other line, comment and order as the author wrote it. */
export function setMeta(readme: string, patch: Record<string, string | string[] | boolean | null>): string {
  const { yaml, body } = splitCard(readme);
  const lines = (yaml ?? '').split(/\r?\n/).filter((line, i, all) => line.trim() || i < all.length - 1);
  if (lines.length === 1 && !lines[0].trim()) lines.pop();
  for (const [key, value] of Object.entries(patch)) {
    const start = lines.findIndex((line) => new RegExp(`^["']?${key}["']?\\s*:`).test(line));
    let end = start + 1;
    while (start >= 0 && end < lines.length && (/^[\s-]/.test(lines[end]) || !lines[end].trim())) end++;
    const empty = value === null || value === '' || (Array.isArray(value) && !value.length);
    const entry = empty ? [] : yamlEntry(key, value).split('\n');
    if (start >= 0) lines.splice(start, end - start, ...entry);
    else lines.push(...entry);
  }
  return lines.length
    ? `---\n${lines.join('\n')}\n---\n${body.replace(/^\n*/, yaml === null ? '\n' : '')}`
    : body;
}

const SPACE_COLOURS = /^(red|yellow|green|blue|indigo|purple|pink|gray)$/;

/** What the Hub refuses to accept in a header, in its own words. */
export function cardProblems(readme: string, type: RepoType, licences: readonly string[]): string[] {
  const { yaml } = splitCard(readme);
  if (yaml === null) return [];
  const data = parseYaml(yaml);
  const problems: string[] = [];
  const licence = one(data.license)?.toLowerCase();
  if (licence && !licences.includes(licence))
    problems.push(`"license" must be one of [${licences.join(', ')}]`);
  if (licence === 'other' && !data.license_name)
    problems.push('"license_name" is required when "license" is "other"');
  for (const base of texts(data.base_model))
    if (!/^[\w.-]+\/[\w.-]+$/.test(base)) problems.push(`"base_model" with value "${base}" is not valid`);
  if (type === 'space') {
    const sdk = one(data.sdk);
    if (sdk && !/^(gradio|docker|static|streamlit)$/.test(sdk))
      problems.push('"sdk" must be one of [gradio, docker, static]');
    for (const key of ['colorFrom', 'colorTo'])
      if (one(data[key]) && !SPACE_COLOURS.test(one(data[key]) ?? ''))
        problems.push(`"${key}" must be one of [red, yellow, green, blue, indigo, purple, pink, gray]`);
    if ((one(data.short_description)?.length ?? 0) > 60)
      problems.push('"short_description" length must be less than or equal to 60 characters long');
  }
  return problems;
}

const has = (files: readonly Pick<RepoFile, 'path'>[], pattern: RegExp): boolean =>
  files.some(({ path }) => pattern.test(path));

export function libraryOf(
  meta: CardMeta,
  files: readonly Pick<RepoFile, 'path'>[],
  config?: Inspection
): string | undefined {
  if (meta.library) return meta.library.toLowerCase();
  if (has(files, /^adapter_config\.json$/)) return 'peft';
  if (has(files, /^model_index\.json$/)) return 'diffusers';
  if (has(files, /^modules\.json$|^config_sentence_transformers\.json$/)) return 'sentence-transformers';
  if (has(files, /\.gguf$/) && !has(files, /^config\.json$/)) return 'gguf';
  if (has(files, /^config\.json$/) && has(files, /\.(safetensors|bin)$/))
    // Any script can write a config.json. It is one for transformers when it names a kind of model.
    return !config || config.modelType || config.architecture ? 'transformers' : undefined;
  if (has(files, /\.keras$/)) return 'keras';
  // Next to a checkpoint of torch a pickle is a vocabulary or a list of settings.
  if (has(files, /\.(joblib|pkl|skops)$/) && !has(files, /\.(pth?|ckpt|bin|safetensors)$/)) return 'sklearn';
  if (has(files, /\.onnx$/)) return 'onnx';
  return undefined;
}

const TASK_OF_CLASS: [RegExp, string][] = [
  [/ForCausalLM$|LMHeadModel$/, 'text-generation'],
  [/ForConditionalGeneration$/, 'image-text-to-text'],
  [/ForSequenceClassification$/, 'text-classification'],
  [/ForTokenClassification$/, 'token-classification'],
  [/ForQuestionAnswering$/, 'question-answering'],
  [/ForMaskedLM$/, 'fill-mask'],
  [/ForImageClassification$/, 'image-classification'],
  [/ForObjectDetection$/, 'object-detection'],
  [/ForSpeechSeq2Seq$|ForCTC$/, 'automatic-speech-recognition'],
  [/ForAudioClassification$/, 'audio-classification']
];

export const pipelineOf = (meta: CardMeta, { architecture = '' }: Inspection): string | undefined =>
  meta.pipeline ??
  (/^(T5|Bart|MBart|Pegasus|MT5)/.test(architecture)
    ? 'text2text-generation'
    : TASK_OF_CLASS.find(([pattern]) => pattern.test(architecture))?.[1]);

/** The full list the API gives, in its order. */
export function tagsOf(
  type: RepoType,
  meta: CardMeta,
  files: readonly RepoFile[],
  inspection: Inspection
): string[] {
  const formats =
    type === 'model'
      ? [
          has(files, /\.safetensors$/) && 'safetensors',
          has(files, /\.gguf$/) && 'gguf',
          has(files, /\.onnx$/) && 'onnx',
          has(files, /pytorch_model.*\.bin$/) && 'pytorch'
        ]
      : [];
  const relation = relationOf(meta, files);
  return [
    ...new Set(
      [
        type === 'model' && libraryOf(meta, files, inspection),
        ...formats,
        inspection.modelType,
        type === 'model' && pipelineOf(meta, inspection),
        ...meta.tags,
        inspection.chatTemplate && 'conversational',
        ...meta.languages,
        ...meta.datasets.map((id) => `dataset:${id}`),
        ...meta.baseModels.flatMap((id) => [`base_model:${id}`, relation && `base_model:${relation}:${id}`]),
        ...meta.arxiv.map((id) => `arxiv:${id}`),
        ...meta.taskCategories.map((id) => `task_categories:${id}`),
        ...meta.sizeCategories.map((id) => `size_categories:${id}`),
        meta.license && `license:${meta.license}`,
        'region:us'
      ].filter((tag): tag is string => !!tag)
    )
  ];
}

export function relationOf(meta: CardMeta, files: readonly Pick<RepoFile, 'path'>[]): Relation | undefined {
  if (!meta.baseModels.length) return undefined;
  if (meta.relation) return meta.relation;
  if (meta.baseModels.length > 1 || meta.tags.includes('merge')) return 'merge';
  if (has(files, /^adapter_config\.json$/) || meta.library === 'peft') return 'adapter';
  if (has(files, /\.gguf$/) || meta.tags.some((tag) => /^(gguf|gptq|awq|4-bit|8-bit|exl2)$/.test(tag)))
    return 'quantized';
  return 'finetune';
}
