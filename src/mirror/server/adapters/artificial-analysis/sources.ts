import type { Flight, Props, Value } from '../flight';
import type { Pattern } from './colors';

/* The lists of models the page brings along. */

export interface Entry {
  id: string;
  /** 'claude-opus-5-6' */
  model: string;
  name: string;
  /** With everything there is to say: 'Claude Opus 5.6 (Max, Default Fallback)'. */
  fullName: string;
  href?: string;
  logos: string[];
  color: string;
  lab: string;
  /** 'checkered': no publicly available API. 'crosshatch': only for those the lab trusts. */
  pattern?: Pattern;
  /** Not one of those the charts start with. */
  hidden?: boolean;
  /** Of another kind than the others: only there while the switch of its chart is on. */
  extra?: boolean;
  record: Props;
}
export type Sources = Record<
  'models' | 'agents' | 'safety' | 'cyber' | 'decisions' | 'capabilities' | 'ranks' | 'personality',
  Entry[]
>;

/** Whether the charts start with it. */
export const isShown = ({ hidden, extra }: Entry): boolean => !hidden && !extra;

export const isRecord = (value: Value): value is Props =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
export const at = (value: Value, path: string): Value =>
  path
    .split('.')
    .reduce(
      (found, key) => (Array.isArray(found) ? found[Number(key)] : isRecord(found) ? found[key] : undefined),
      value
    );
export const numberAt = (value: Value, path: string): number | undefined => {
  const found = at(value, path);
  return typeof found === 'number' && Number.isFinite(found) ? found : undefined;
};
export const textAt = (value: Value, path: string): string => {
  const found = at(value, path);
  return typeof found === 'string' ? found : '';
};
export const recordsIn = (value: Value): Props[] => (Array.isArray(value) ? value.filter(isRecord) : []);
export const slug = (text: string): string =>
  text
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const best = (records: Props[], path: string): Props[] =>
  [...records].sort((a, b) => (numberAt(b, path) ?? 0) - (numberAt(a, path) ?? 0));

/** Some charts start with a choice, the `leaders` best releases, and then the next best ones until there are 27. */
function filledUp(records: Props[], isChosen: (record: Props) => boolean, leaders: number): Set<Props> {
  const chosen = records.filter(isChosen);
  const releases = new Set(chosen.map((record) => textAt(record, 'release.slug')));
  const seen = new Set<string>();
  for (const record of best(records, 'score')) {
    const release = textAt(record, 'release.slug');
    if (seen.has(release)) continue;
    seen.add(release);
    if (seen.size > leaders && chosen.length >= 27) break;
    if (!releases.has(release)) chosen.push(record);
  }
  return new Set(chosen);
}

/** The ranks are about those with a number for every capability, and start with the best 15 of them. */
function rankedOf(entries: Entry[]): Entry[] {
  const scores = (record: Props): number[] =>
    Object.values(isRecord(record.capabilities) ? record.capabilities : {}).filter(
      (score) => typeof score === 'number'
    );
  const sum = (entry: Entry): number => scores(entry.record).reduce((total, score) => total + score, 0);
  const count = Math.max(0, ...entries.map(({ record }) => scores(record).length));
  return entries
    .filter(({ record }) => scores(record).length === count)
    .sort((a, b) => sum(b) - sum(a))
    .map((entry, i) => ({ ...entry, hidden: i >= 15 }));
}

/** Who runs a coding agent, where the site has another word for it than the page's data. */
const HOSTS: Record<string, string> = {
  anthropic: 'Anthropic',
  artificialanalysis: 'Self-hosted',
  azure_openai: 'Microsoft Azure',
  bedrock: 'Bedrock',
  cognition: 'Cognition',
  cursor: 'Cursor',
  deepinfra: 'DeepInfra',
  deepseek: 'DeepSeek',
  gemini: 'Gemini',
  google: 'Google',
  meta: 'Meta',
  minimax: 'MiniMax',
  mistral: 'Mistral',
  moonshotai: 'Moonshot AI',
  openai: 'OpenAI',
  openrouter: 'OpenRouter',
  stepfun: 'StepFun',
  togetherai: 'Together AI',
  xai: 'SpaceXAI',
  zai: 'Z.ai'
};
export const hostOf = (record: Props): string => {
  const host = textAt(record, 'provider');
  return HOSTS[host.toLowerCase()] ?? host;
};

/** The page marks this one in its script, not in its data. */
const UNPUBLISHED = ['reflection-beam-2-0-pre-rl-checkpoint'];

export function sourcesOf(flight: Flight): Sources {
  const components = flight.components();
  const list = (provider: string, ...names: string[]): Props[] => {
    const props = components.find(({ name }) => name === provider)?.props;
    const name = names.find((n) => props?.[n]);
    return name ? recordsIn(flight.read(props![name])) : [];
  };
  const unavailable = new Set(
    components
      .filter(({ name }) => name === 'HighlightBarChart')
      .flatMap(({ props }) => recordsIn(flight.read(props.data)))
      .filter((bar) => bar.pattern === 'checkered')
      .map((bar) => textAt(bar, 'id'))
  );
  const model = (record: Props): Entry => ({
    id: textAt(record, 'id'),
    model: textAt(record, 'slug'),
    name: textAt(record, 'shortName') || textAt(record, 'name'),
    fullName: textAt(record, 'name'),
    href: `/models/${textAt(record, 'slug')}`,
    logos: [textAt(record, 'creator.logo')],
    color: textAt(record, 'creator.color'),
    lab: textAt(record, 'creator.name'),
    pattern:
      record.mitigationStatus === 'unmitigated'
        ? 'crosshatch'
        : unavailable.has(textAt(record, 'id')) || UNPUBLISHED.includes(textAt(record, 'slug'))
          ? 'checkered'
          : undefined,
    record
  });
  const agent = (record: Props): Entry => ({
    id: textAt(record, 'id'),
    model: slug(textAt(record, 'shortLabel')),
    name: textAt(record, 'shortLabel'),
    fullName: textAt(record, 'displayLabel') || textAt(record, 'shortLabel'),
    href: `/agents/coding-agents/${textAt(record, 'agentSlug')}`,
    logos: [
      textAt(record, 'agentCreator.logo'),
      ...recordsIn(record.modelCreators).map((lab) => textAt(lab, 'logo'))
    ],
    color: textAt(recordsIn(record.modelCreators)[0], 'color'),
    lab: textAt(recordsIn(record.modelCreators)[0], 'name'),
    pattern: record.isUnavailable === true ? 'checkered' : undefined,
    hidden: !record.isDefault,
    extra: record.isRouter === true,
    record
  });
  const decision = (record: Props): Entry => ({
    id: textAt(record, 'contestantSlug'),
    model: textAt(record, 'modelSlug'),
    name: textAt(record, 'name'),
    fullName: textAt(record, 'name'),
    href: `/decision-models/${textAt(record, 'modelSlug')}`,
    logos: [textAt(record, 'creatorLogo')],
    color: textAt(record, 'creatorColor'),
    lab: textAt(record, 'creatorName'),
    hidden: !record.isDefault,
    extra: record.kind !== 'decisionModel',
    record
  });
  /** All of a list, of which the charts start with some. */
  const startingWith = (records: Props[], shown: Set<Props>): Entry[] =>
    records.map((record) => ({ ...model(record), hidden: !shown.has(record) }));

  const models = (
    components.some(({ name }) => name === 'HomeModelContextProvider')
      ? list('HomeModelContextProvider', 'initialData').filter((record) => record.chartDefaultSelected)
      : list('LanguageModelContextProvider', 'defaultModels', 'initialModels')
  ).map(model);
  const capabilities = list('HomeCapabilityModelContextProvider', 'initialData')
    .filter((record) => record.chartDefaultSelected)
    .map(model);
  const safety = list('HomeSafetyIndexModelContextProvider', 'models');
  const cyber = list('HomeCyberIndexModelContextProvider', 'models');
  return {
    models,
    agents: list('HomeCodingAgentsContextProvider', 'benchmarkRows').map(agent),
    safety: startingWith(
      safety,
      filledUp(safety, (record) => record.chartDefaultSelected === true, 3)
    ),
    cyber: startingWith(
      cyber,
      filledUp(
        cyber,
        (record) => record.chartDefaultSelected === true || record.mitigationStatus === 'unmitigated',
        0
      )
    ),
    decisions: list('HomeDecisionContestantsContextProvider', 'contestants').map(decision),
    capabilities: capabilities.length ? capabilities : models,
    ranks: rankedOf(capabilities),
    personality: models.filter(({ record }) => isRecord(at(record, 'personalitybench.indexScores')))
  };
}
