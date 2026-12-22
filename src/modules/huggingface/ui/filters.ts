import {
  APPS,
  DATASET_LIBRARIES,
  FORMATS,
  LANGUAGES,
  LIBRARIES,
  LICENSES,
  MISC,
  MODALITIES,
  MODEL_TREE,
  PROVIDERS,
  TASKS
} from '../data/facets';
import type { Task, Facet } from '../data/facets';
import type { RepoRecord } from '../engine/types';
import { libraryOf, pipelineOf, relationOf, tagsOf } from '../engine/card';

export type ListKind = 'models' | 'datasets';

export interface Group {
  title: string;
  /** Name of the query parameter, as in the real addresses. */
  param: string;
  options: (Facet & Partial<Pick<Task, 'colour'>>)[];
  /** How many the Main tab shows. */
  first?: number;
  pill?: boolean;
}

const COMMON = [
  'text-generation',
  'any-to-any',
  'image-text-to-text',
  'image-to-text',
  'image-to-image',
  'text-to-image',
  'text-to-video',
  'text-to-speech'
];
const taskGroups = (): Group[] =>
  [...new Set(TASKS.map(({ group }) => group))].map((group) => ({
    title: group,
    param: 'pipeline_tag',
    options: TASKS.filter((task) => task.group === group)
  }));
const front = (options: Facet[], first: string[]): Facet[] => [
  ...first.flatMap((id) => options.filter((option) => option.id === id)),
  ...options.filter(({ id }) => !first.includes(id))
];

const withPrefix = <T extends Facet>(prefix: string, options: T[]): T[] =>
  options.map((option) => ({ ...option, id: `${prefix}:${option.id}` }));

export const TABS: Record<ListKind, { id: string; label: string; groups: Group[]; search?: string }[]> = {
  models: [
    {
      id: 'main',
      label: 'Main',
      groups: [
        { title: 'Tasks', param: 'pipeline_tag', options: front(TASKS, COMMON) as Task[], first: 8 },
        { title: 'Parameters', param: 'num_parameters', options: [] },
        {
          title: 'Libraries',
          param: 'library',
          options: front(LIBRARIES, ['pytorch', 'tf', 'jax', 'transformers', 'diffusers', 'gguf']),
          first: 6
        },
        {
          title: 'Apps',
          param: 'apps',
          options: front(APPS, ['vllm', 'llama.cpp', 'mlx-lm', 'lmstudio', 'ollama', 'jan', 'llama-app']),
          first: 7
        },
        {
          title: 'Inference Providers',
          param: 'inference_provider',
          options: PROVIDERS,
          first: 8,
          pill: true
        }
      ]
    },
    { id: 'tasks', label: 'Tasks', search: 'Filter Tasks by name', groups: taskGroups() },
    {
      id: 'libraries',
      label: 'Libraries',
      search: 'Filter Libraries by name',
      groups: [{ title: 'Libraries', param: 'library', options: LIBRARIES }]
    },
    {
      id: 'languages',
      label: 'Languages',
      search: 'Filter Languages by name',
      groups: [{ title: 'Languages', param: 'language', options: LANGUAGES, pill: true }]
    },
    {
      id: 'licenses',
      label: 'Licenses',
      search: 'Filter Licenses by name',
      groups: [{ title: 'Licenses', param: 'license', options: withPrefix('license', LICENSES), pill: true }]
    },
    {
      id: 'other',
      label: 'Other',
      search: 'Filter Other by name',
      groups: [
        { title: 'Model Tree', param: 'base_model_relation', options: MODEL_TREE, pill: true },
        { title: 'Apps', param: 'apps', options: APPS },
        { title: 'Inference Providers', param: 'inference_provider', options: PROVIDERS, pill: true },
        { title: 'Misc', param: 'other', options: MISC }
      ]
    }
  ],
  datasets: [
    {
      id: 'main',
      label: 'Main',
      groups: [
        { title: 'Modalities', param: 'modality', options: MODALITIES },
        { title: 'Size', param: 'size_categories', options: [] },
        { title: 'Format', param: 'format', options: FORMATS }
      ]
    },
    {
      id: 'tasks',
      label: 'Tasks',
      search: 'Filter Tasks by name',
      groups: taskGroups().map((g) => ({
        ...g,
        param: 'task_categories',
        options: withPrefix('task_categories', g.options)
      }))
    },
    {
      id: 'libraries',
      label: 'Libraries',
      search: 'Filter Libraries by name',
      groups: [{ title: 'Libraries', param: 'library', options: DATASET_LIBRARIES }]
    },
    {
      id: 'languages',
      label: 'Languages',
      search: 'Filter Languages by name',
      groups: [
        { title: 'Languages', param: 'language', options: withPrefix('language', LANGUAGES), pill: true }
      ]
    },
    {
      id: 'licenses',
      label: 'Licenses',
      search: 'Filter Licenses by name',
      groups: [{ title: 'Licenses', param: 'license', options: withPrefix('license', LICENSES), pill: true }]
    }
  ]
};

/** Only one of these at a time; the rest add up. */
export const SINGLE = new Set([
  'pipeline_tag',
  'num_parameters',
  'size_categories',
  'inference_provider',
  'license',
  'base_model_relation',
  'format'
]);
export const FILTERS: Record<ListKind, string[]> = {
  models: [
    'pipeline_tag',
    'num_parameters',
    'library',
    'language',
    'license',
    'other',
    'apps',
    'inference_provider',
    'base_model_relation',
    'search',
    'author'
  ],
  datasets: [
    'modality',
    'size_categories',
    'format',
    'task_categories',
    'library',
    'language',
    'license',
    'other',
    'search',
    'author',
    'benchmark'
  ]
};

export function toggled(query: URLSearchParams, param: string, id: string): URLSearchParams {
  const next = new URLSearchParams(query);
  next.delete('p');
  if (query.getAll(param).includes(id)) {
    next.delete(param);
    for (const value of query.getAll(param)) if (value !== id) next.append(param, value);
  } else if (SINGLE.has(param)) next.set(param, id);
  else next.append(param, id);
  return next;
}

/* ------------------------------------------------------- sizes ----------------------------------------------------- */

/** Stops of the parameter slider: null is open. */
export const STOPS = ['', '3B', '6B', '9B', '12B', '24B', '32B', '64B', '128B', '256B', ''];
export const stopLabel = (i: number): string =>
  i === 0 ? '< 1B' : i === STOPS.length - 1 ? '> 500B' : STOPS[i];
export function rangeOf(value: string | null): [number, number] {
  const min = value?.match(/min:(\w+)/)?.[1];
  const max = value?.match(/max:(\w+)/)?.[1];
  return [
    Math.max(0, min ? STOPS.indexOf(min) : 0),
    max && STOPS.includes(max) ? STOPS.indexOf(max) : STOPS.length - 1
  ];
}
export const rangeText = ([from, to]: [number, number]): string =>
  [from > 0 && `min:${STOPS[from]}`, to < STOPS.length - 1 && `max:${STOPS[to]}`].filter(Boolean).join(',');

const billions = (text: string): number =>
  Number.parseFloat(text) * (text.endsWith('B') ? 1e9 : text.endsWith('M') ? 1e6 : 1e12);

export const ROW_SIZES = [
  'n<1K',
  '1K<n<10K',
  '10K<n<100K',
  '100K<n<1M',
  '1M<n<10M',
  '10M<n<100M',
  '100M<n<1B',
  '1B<n<10B',
  '10B<n<100B',
  '100B<n<1T',
  'n>1T'
];

/* ------------------------------------------------ the same filters for our own ------------------------------------ */

const FORMAT_FILES: Record<string, RegExp> = {
  json: /\.jsonl?$/,
  csv: /\.[ct]sv$/,
  parquet: /\.parquet$/,
  text: /\.txt$/,
  webdataset: /\.tar$/,
  arrow: /\.arrow$/
};

const bare = (value: string): string => value.replace(/^\w+:/, '');

/** Does a repo of this world belong in a list the player filtered? Unknown things never match. */
export function matches(repo: RepoRecord, query: URLSearchParams): boolean {
  const { meta, inspection, files } = repo;
  const tags = tagsOf(repo.type, meta, files, inspection);
  const every = (param: string, test: (value: string) => boolean): boolean => query.getAll(param).every(test);
  const has = (file: RegExp): boolean => files.some(({ path }) => file.test(path));
  const words = (query.get('search') ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const range = query.get('num_parameters');
  const params = inspection.params;
  return (
    words.every((word) => repo.id.toLowerCase().includes(word)) &&
    every('author', (value) => repo.owner.toLowerCase() === value.toLowerCase()) &&
    every('pipeline_tag', (value) => pipelineOf(meta, inspection) === value) &&
    every('library', (value) => libraryOf(meta, files) === bare(value) || tags.includes(value)) &&
    every('language', (value) => meta.languages.includes(bare(value))) &&
    every('license', (value) => (meta.license ?? '') === bare(value)) &&
    every('other', (value) => tags.includes(value)) &&
    every('base_model_relation', (value) => (relationOf(meta, files) ?? 'base') === value) &&
    every('apps', (value) =>
      value === 'vllm' || value === 'sglang' ? has(/\.safetensors$/) : has(/\.gguf$/)
    ) &&
    every('modality', (value) => tags.includes(value)) &&
    every('format', (value) => !!FORMAT_FILES[bare(value)] && has(FORMAT_FILES[bare(value)])) &&
    every('size_categories', (value) => meta.sizeCategories.some((size) => value.includes(size))) &&
    every('task_categories', (value) => meta.taskCategories.includes(bare(value))) &&
    !query.has('inference_provider') &&
    !query.has('benchmark') &&
    (!range ||
      (params !== undefined &&
        params >= billions(range.match(/min:(\w+)/)?.[1] ?? '0B') &&
        params <= billions(range.match(/max:(\w+)/)?.[1] ?? '99999T')))
  );
}
