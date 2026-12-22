import type { Props, Value } from '../flight';
import type { AxisKind } from './axis';
import type { Format } from './numbers';
import { hostOf, isRecord, numberAt, textAt, type Entry, type Sources } from './sources';

/*
 * What each chart of the site shows, by the name of the part that draws it there (without the 'Home' or 'Language' in
 * front, both draw the same). Words are paths into the texts the page brings along for that part; a chart that stands in
 * the page from the start keeps the ones that are there, so only those behind a tab need all of them.
 */

export type Pick = string | ((record: Props) => number | undefined);
export const pick = (record: Props, what: Pick): number | undefined =>
  typeof what === 'string' ? numberAt(record, what) : what(record);

interface Words {
  from?: keyof Sources;
  title: string;
  subtitle: string[];
  /** Where the title leads on the home page. */
  link?: string;
}
export interface PartSpec {
  label: string;
  value: Pick;
  /** How many steps lighter than the lab's colour, or a colour that is the same for every lab. */
  tone: number | string;
}
export interface BarSpec extends Words {
  value: Pick;
  label: Format;
  order: 'shortest first' | 'highest first';
  /** From the bottom up. 'evaluations': one for each benchmark of the index. */
  parts?: PartSpec[] | 'evaluations';
  /** The parts stand next to each other. */
  grouped?: boolean;
  partLabel?: Format;
  /** How the box over a bar writes its numbers, and the path of the sentence there. */
  exact?: Format;
  tip?: string;
  /** What else it says about a number, in the words the page brings along. */
  note?: (entry: Entry, words: Value) => string;
  namesLabs?: boolean;
  /** Colours by kind instead of by lab. */
  group?: (record: Props) => { label: string; color: string };
  name?: (entry: Entry) => string;
}
interface AxisSpec extends AxisKind {
  title: string;
  value: Pick;
  format: Format;
  exact?: Format;
}
export interface PointSpec extends Words {
  x: AxisSpec;
  y: AxisSpec;
  best: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
  /** The legend names the labs from the best model down, not in the order of the page's list. */
  ranked?: boolean;
}

const INDEX = 'Artificial Analysis Intelligence Index';
const LOWER = 'metricLabels.common.lowerIsBetter';
const HIGHER = 'metricLabels.common.higherIsBetter';
const TIME = 'metricLabels.intelligence.outputTokensOverEndToEndSpeedPerIntelligenceIndexTask';
const ENDPOINT = 'metricLabels.performance.speedAtOwnEndpointOrProviderMedian';
const BLEND = [
  'metricLabels.performance.blendedAt.blend_7_2_1',
  'metricLabels.performance.usdPer1MTokensBlended'
];
const SPEED = 'metricLabels.performance.outputSpeedOverTotalRequestTime';

const perTask =
  (part: string) =>
  (record: Props): number | undefined =>
    numberAt(record, `intelligenceIndexCostPerTask.cost.${part}`) ??
    numberAt(record, `intelligenceIndexCostPerTask.${part}`);
const costPerTask = perTask('total');
const minutesPerTask = (record: Props): number | undefined => {
  const seconds = numberAt(record, 'intelligenceIndexTimePerTask');
  return seconds === undefined ? undefined : seconds / 60;
};
const blended = 'price1mBlended7To2To1';
const thinking = (record: Props): number | undefined => {
  const first = numberAt(record, 'headline.timeToFirstToken');
  const answer = numberAt(record, 'headline.timeToFirstAnswerToken');
  return first === undefined || answer === undefined ? undefined : answer - first;
};
const share = (value: Pick, factor: number) => (record: Props) => {
  const found = pick(record, value);
  return found === undefined ? undefined : found * factor;
};
const inAndOut = (record: Props): number | undefined => {
  const prices = [numberAt(record, 'price1mInputTokens'), numberAt(record, 'price1mOutputTokens')];
  return prices.every((value) => value !== undefined) ? prices[0] + prices[1] : undefined;
};
/** A model without experts uses all of itself for every token. */
const active = (record: Props): number | undefined =>
  numberAt(record, 'inferenceParametersActiveBillions') ?? numberAt(record, 'parameters');

const index: BarSpec = {
  title: 'intelligence.title',
  subtitle: ['metricLabels.intelligence.intelligenceIndexDescription'],
  link: '/evaluations/artificial-analysis-intelligence-index',
  value: 'intelligenceIndex',
  label: 'whole',
  order: 'highest first',
  tip: 'intelligence.tooltip'
};
const LICENSES: Record<string, string> = {
  proprietary: '#000000',
  permissive: '#57A8FB',
  'commercial-license': '#2563EB',
  'non-commercial': '#1C359E'
};
const COUNTRIES: Record<string, [string, string]> = {
  us: ['United States', '#0b1e47'],
  cn: ['China', '#c00002'],
  kr: ['South Korea', '#0F64CD'],
  ae: ['United Arab Emirates', '#00a651'],
  fr: ['France', '#fc7000'],
  il: ['Israel', '#6173b7'],
  ca: ['Canada', '#a02b93'],
  in: ['India', '#FF9933'],
  nz: ['New Zealand', '#000000'],
  es: ['Spain', '#f1bf00']
};

const DAY = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' });
/** 'Coverage: 3/3 · Agent Release: Dec 9, 2026' */
const coverage = ({ record }: Entry, words: Value): string => {
  const { evalCount, indexComponentCount, versions } = record;
  const latest = Object.values(isRecord(versions) ? versions : {})
    .flatMap((version) => ['min', 'max'].map((end) => textAt(version, `${end}.dateReleased`)))
    .sort()
    .at(-1);
  const say = (what: string, value: string): string =>
    textAt(words, `codingAgents.tooltip.${what}`).replace(/\{[^}]*\}/, value);
  return [
    say('coverage', `${evalCount}/${indexComponentCount}`),
    latest ? say('agentRelease', DAY.format(new Date(latest))) : ''
  ]
    .filter(Boolean)
    .join(' · ');
};

const tokens = (path: string): PartSpec[] => [
  { label: 'reasoning', value: `${path}.reasoning`, tone: 2 },
  { label: 'answer', value: `${path}.answer`, tone: 0 }
];
const price = (path: string, label: string, tone: number | string, factor = 1): PartSpec => ({
  label: `pricing.${label}`,
  value: factor === 1 ? path : share(path, factor),
  tone
});

/** The benchmarks of the index in the order in which its description names them. */
const EVALUATION_COLORS = [
  '#8341F0',
  '#409CFA',
  '#33A852',
  '#FFA500',
  '#EA4335',
  '#7E57C2',
  '#00ACC1',
  '#FF7043',
  '#9E9D24'
];
/**
 * 'The index incorporates 3 evaluations: A, B, and C' and what the page calls them in its data → one part for each, the
 * first one on top. Nothing when the two do not go together.
 */
export function evaluationParts(description: string, slugs: string[]): PartSpec[] {
  const labels = (/evaluations: (.+)$/.exec(description)?.[1] ?? '').split(/, and |, | and /);
  const agree = labels.every((label, i) => {
    const word = slugs[i]?.replace(/^aa-/, '').split('-')[0];
    return (
      word &&
      label
        .toLowerCase()
        .replace(/[^a-z]/g, '')
        .includes(word)
    );
  });
  if (!agree || labels.length !== slugs.length) return [];
  return labels
    .map((label, i) => ({
      label,
      value: `intelligenceIndexCostPerTask.evaluations.${i}.weightedCostPerTask`,
      tone: EVALUATION_COLORS[i] ?? '#888888'
    }))
    .reverse();
}

export const BARS: Record<string, BarSpec> = {
  IntelligenceIndexSimpleBarChart: { ...index, namesLabs: true },
  IntelligenceIndexByLicenseSimpleBarChart: {
    ...index,
    link: undefined,
    group: (record) => {
      const license = textAt(record, 'openSourceCategorization');
      return { label: `intelligence.categories.${license}`, color: LICENSES[license] ?? '#888888' };
    }
  },
  IntelligenceIndexByTypeSimpleBarChart: {
    ...index,
    link: undefined,
    group: ({ isReasoning }) =>
      isReasoning
        ? { label: 'intelligence.reasoningModel', color: '#8341F0' }
        : { label: 'intelligence.nonReasoningModel', color: '#409CFA' }
  },
  IntelligenceIndexByInputModalitySimpleBarChart: {
    ...index,
    link: undefined,
    group: ({ inputModalityImage, inputModalityVideo }) =>
      inputModalityImage || inputModalityVideo
        ? { label: 'intelligence.multimodal', color: '#409CFA' }
        : { label: 'intelligence.textOnly', color: '#000000' }
  },
  IntelligenceIndexByCountrySimpleBarChart: {
    ...index,
    title: 'title',
    subtitle: [INDEX, 'leadingModels'],
    link: undefined,
    tip: 'tooltip',
    group: (record) => {
      const [label, color] = COUNTRIES[textAt(record, 'creator.country')] ?? ['other', '#888888'];
      return { label, color };
    }
  },
  IntelligenceIndexCostPerTaskStackedBarChart: {
    title: 'cost.title',
    subtitle: [
      'metricLabels.intelligence.weightedAverageCostUsdPerIntelligenceIndexTask',
      'cost.segmentedByTokenType',
      LOWER
    ],
    link: '/models#price-cost',
    value: costPerTask,
    label: 'dollars',
    exact: 'finerDollars',
    order: 'shortest first',
    parts: [
      { label: 'cost.input', value: perTask('nonCacheInput'), tone: 4 },
      { label: 'cost.cacheHit', value: perTask('cacheRead'), tone: 3 },
      { label: 'cost.cacheWrite', value: perTask('cacheWrite'), tone: 2 },
      { label: 'cost.reasoning', value: perTask('reasoning'), tone: 1 },
      { label: 'cost.answer', value: perTask('answer'), tone: 0 }
    ]
  },
  IntelligenceIndexCostPerTaskByEvaluationStackedBarChart: {
    title: 'title',
    subtitle: [
      'Weighted average cost (USD) per Artificial Analysis Intelligence Index task, segmented by contribution'
    ],
    value: costPerTask,
    label: 'dollars',
    exact: 'finerDollars',
    order: 'shortest first',
    parts: 'evaluations'
  },
  IntelligenceIndexCostStackedBarChart: {
    title: 'title',
    subtitle: ['Cost (USD) to run all evaluations in the Artificial Analysis Intelligence Index'],
    value: 'intelligenceIndexCost.total',
    label: 'wholeDollars',
    exact: 'dollars',
    order: 'shortest first',
    parts: [
      { label: 'nonCacheInput', value: 'intelligenceIndexCost.nonCacheInput', tone: 4 },
      { label: 'cacheRead', value: 'intelligenceIndexCost.cacheRead', tone: 3 },
      { label: 'cacheWrite', value: 'intelligenceIndexCost.cacheWrite', tone: 2 },
      { label: 'reasoning', value: 'intelligenceIndexCost.reasoning', tone: 1 },
      { label: 'output', value: 'intelligenceIndexCost.answer', tone: 0 }
    ]
  },
  TimePerTaskSimpleBarChart: {
    title: 'performance.title',
    subtitle: [TIME, ENDPOINT, LOWER],
    link: '/models#performance',
    value: minutesPerTask,
    label: 'minutes',
    tip: 'performance.tooltip',
    order: 'shortest first'
  },
  OutputTokensPerTaskStackedBarChart: {
    title: 'title',
    subtitle: ['subtitle'],
    link: '/models#token-use',
    value: 'intelligenceIndexOutputTokensPerTask.output',
    label: 'brief',
    exact: 'count',
    order: 'shortest first',
    parts: tokens('intelligenceIndexOutputTokensPerTask')
  },
  IntelligenceIndexTokensStackedBarChart: {
    title: 'title',
    subtitle: ['Tokens used to run all evaluations in the Artificial Analysis Intelligence Index'],
    value: 'canonicalIntelligenceIndexTokenCount.output',
    label: 'brief',
    exact: 'count',
    order: 'shortest first',
    parts: tokens('canonicalIntelligenceIndexTokenCount').map((part) => ({
      ...part,
      label: `${part.label}Tokens`
    }))
  },
  PricingClusteredBarChart: {
    title: 'pricing.title',
    subtitle: ['metricLabels.performance.priceUsdPerMTokens'],
    value: inAndOut,
    label: 'price',
    exact: 'finerDollars',
    order: 'shortest first',
    grouped: true,
    parts: [
      price('cacheHitPrice', 'cacheHit', '#409CFA'),
      price('price1mInputTokens', 'input', '#8341F0'),
      price('price1mOutputTokens', 'output', '#33A852')
    ]
  },
  PricingSimpleBarChart: {
    title: 'pricing.title',
    subtitle: [...BLEND, LOWER],
    value: blended,
    label: 'price',
    exact: 'finerDollars',
    tip: 'pricing.tooltip',
    order: 'shortest first'
  },
  PricingStackedBarChart: {
    title: 'pricing.title',
    subtitle: [...BLEND, LOWER],
    value: blended,
    label: 'finerDollars',
    partLabel: 'price',
    exact: 'finerDollars',
    order: 'shortest first',
    parts: [
      price('cacheHitPrice', 'cacheHit', 4, 0.7),
      price('price1mInputTokens', 'input', 2, 0.2),
      price('price1mOutputTokens', 'output', 0, 0.1)
    ]
  },
  CacheDiscountSimpleBarChart: {
    title: 'pricing.title',
    subtitle: ['pricing.formula', HIGHER],
    value: (record) => numberAt(record, 'cacheHitDiscountPercent') ?? 0,
    label: 'percent',
    tip: 'pricing.tooltip',
    order: 'highest first'
  },
  ImageInputPricingSimpleBarChart: {
    title: 'pricing.title',
    subtitle: ['metricLabels.performance.imageInputPriceUsdPer1kImages'],
    value: 'pricePer1k1mpImages',
    label: 'hundredths',
    exact: 'dollars',
    tip: 'pricing.tooltip',
    order: 'shortest first'
  },
  OutputSpeedSimpleBarChart: {
    title: 'performance.title',
    subtitle: ['metricLabels.performance.outputTokensOverTotalRequestTime', HIGHER],
    value: 'headline.outputSpeed',
    label: 'count',
    tip: 'performance.tooltip',
    order: 'highest first'
  },
  LatencyStackedBarChart: {
    title: 'title',
    subtitle: ['subtitle'],
    value: 'headline.timeToFirstAnswerToken',
    label: 'hundredths',
    exact: 'inSeconds',
    order: 'shortest first',
    parts: [
      { label: 'thinkingReasoningModelsWhenApplicable', value: thinking, tone: 0 },
      { label: 'inputProcessing', value: 'headline.timeToFirstToken', tone: 4 }
    ]
  },
  LatencySimpleBarChart: {
    title: 'performance.title',
    subtitle: ['metricLabels.performance.secondsToFirstTokenReceived', LOWER],
    value: 'headline.timeToFirstToken',
    label: 'hundredths',
    tip: 'performance.tooltip',
    order: 'shortest first'
  },
  TimeToFirstTokenByWorkloadClusteredBarChart: {
    title: 'title',
    subtitle: ['description', 'sortedByAverage', 'lowerIsBetter'],
    value: 'headline.timeToFirstToken',
    label: 'hundredths',
    exact: 'inSeconds',
    order: 'shortest first',
    grouped: true,
    parts: [
      { label: 'workloads.1k', value: 'workloads.1k.timeToFirstToken', tone: '#B4A8FF' },
      { label: 'workloads.10k', value: 'workloads.10k.timeToFirstToken', tone: '#9D7BFF' },
      { label: 'workloads.100k', value: 'workloads.100k.timeToFirstToken', tone: '#8842FD' },
      { label: 'workloads.multiTurn', value: 'multiTurn.timeToFirstToken', tone: '#5A1976' }
    ]
  },
  ContextWindowSimpleBarChart: {
    title: 'title',
    subtitle: ['metricLabels.intelligence.contextWindowTokensLimit', HIGHER],
    value: 'contextWindowTokens',
    label: 'brief',
    exact: 'count',
    tip: 'tooltip',
    order: 'highest first'
  },
  ParametersStackedBarChart: {
    title: 'title',
    subtitle: ['Comparison between total model parameters and parameters active during inference (billions)'],
    value: 'parameters',
    label: 'about',
    order: 'highest first',
    parts: [
      {
        label: 'passiveParameters',
        value: (record) => (numberAt(record, 'parameters') ?? 0) - (active(record) ?? 0),
        tone: 4
      },
      { label: 'activeParameters', value: active, tone: 0 }
    ]
  },
  CodingAgentsIndexSimpleBarChart: {
    from: 'agents',
    title: 'title',
    subtitle: [],
    value: share('indexScore', 100),
    label: 'whole',
    note: coverage,
    order: 'highest first'
  },
  CodingAgentsCostSimpleBarChart: {
    from: 'agents',
    title: 'title',
    subtitle: ['codingAgents.subtitles.costPerTask', 'Lower is better'],
    value: 'mean.costUsd',
    label: 'dollars',
    exact: 'finerDollars',
    note: coverage,
    order: 'shortest first',
    name: ({ name, record }) => `${name} (${hostOf(record)})`
  },
  CodingAgentsExecutionTimeSimpleBarChart: {
    from: 'agents',
    title: 'title',
    subtitle: ['codingAgents.subtitles.wallTime', 'Lower is better'],
    value: 'mean.agentWallTimeSec',
    label: 'duration',
    tip: 'codingAgents.tooltip.durationAverage',
    note: coverage,
    order: 'shortest first',
    name: ({ name, record }) => `${name} (${hostOf(record)})`
  },
  SafetyIndexScoreSimpleBarChart: {
    from: 'safety',
    title: 'Artificial Analysis Safety Index',
    subtitle: [],
    value: 'score',
    label: 'whole',
    order: 'highest first'
  },
  DecisionScoreSimpleBarChart: {
    from: 'decisions',
    title: 'title',
    subtitle: ['subtitle'],
    value: 'indexScore',
    label: 'whole',
    note: ({ record }) => textAt(record, 'hostName'),
    order: 'highest first'
  }
};

const intelligence: AxisSpec = { title: INDEX, value: 'intelligenceIndex', format: 'whole' };
const perIndexTask: AxisSpec = {
  title: 'costPerTaskUsdLogScale',
  value: costPerTask,
  format: 'money',
  exact: 'finerDollars',
  log: true
};
const minutes: AxisSpec = {
  title: 'intelligence.timePerTaskMinutes',
  value: minutesPerTask,
  format: 'about',
  exact: 'inMinutes'
};
const blendedPrice: AxisSpec = {
  title: 'metricLabels.performance.priceUsdPerMTokens',
  value: blended,
  format: 'money',
  exact: 'finerDollars'
};
const outputSpeed: AxisSpec = {
  title: 'metricLabels.performance.outputSpeedOutputTokensPerSecond',
  value: 'headline.outputSpeed',
  format: 'count'
};

export const POINTS: Record<string, PointSpec> = {
  IntelligenceVsCostPerTaskScatterChart: {
    title: 'title',
    subtitle: [INDEX, 'subtitle'],
    link: '/models#price-cost',
    x: perIndexTask,
    y: intelligence,
    best: 'top-left'
  },
  IntelligenceVsTimePerTaskScatterChart: {
    title: 'intelligence.title',
    subtitle: [INDEX, TIME, ENDPOINT],
    link: '/models#performance',
    x: minutes,
    y: intelligence,
    best: 'top-left'
  },
  IntelligenceVsOutputTokensPerTaskScatterChart: {
    title: 'title',
    subtitle: [INDEX, 'subtitle'],
    link: '/models#token-use',
    x: {
      title: 'outputTokensPerIntelligenceIndexTaskLogScale',
      value: 'intelligenceIndexOutputTokensPerTask.output',
      format: 'short',
      exact: 'count',
      log: true
    },
    y: intelligence,
    best: 'top-left'
  },
  IntelligenceVsCostScatterChart: {
    title: 'title',
    subtitle: [INDEX, 'subtitle'],
    x: {
      title: 'costToRunIntelligenceIndexUsdLogScale',
      value: 'intelligenceIndexCost.total',
      format: 'money',
      exact: 'dollars',
      log: true
    },
    y: intelligence,
    best: 'top-left'
  },
  IntelligenceVsPriceScatterChart: {
    title: 'intelligence.title',
    subtitle: BLEND,
    x: blendedPrice,
    y: intelligence,
    best: 'top-left'
  },
  IntelligenceVsReversePriceScatterChart: {
    title: 'intelligence.title',
    subtitle: [
      BLEND[0],
      'Price (USD per M tokens, log scale, more expensive to cheaper)',
      'Inspired by prior analysis by Swyx'
    ],
    x: {
      title: 'metricLabels.performance.priceUsdPerMTokensLogScaleMoreExpensiveToCheaper',
      value: blended,
      format: 'money',
      exact: 'finerDollars',
      log: true,
      reverse: true
    },
    y: intelligence,
    best: 'top-right'
  },
  CostVsTimePerTaskScatterChart: {
    title: 'cost.title',
    subtitle: ['cost.subtitle', TIME, ENDPOINT],
    x: { ...minutes, title: 'cost.timePerTaskMinutes', fit: true },
    y: {
      ...perIndexTask,
      title: 'cost.costPerTaskUsdLogScale',
      fit: true
    },
    best: 'bottom-left'
  },
  OutputSpeedVsPriceScatterChart: {
    title: 'performance.title',
    subtitle: [SPEED, 'metricLabels.performance.usdPer1MTokensBlended'],
    x: blendedPrice,
    y: outputSpeed,
    best: 'top-left',
    ranked: true
  },
  LatencyVsOutputSpeedScatterChart: {
    title: 'performance.title',
    subtitle: ['metricLabels.performance.timeToFirstAnswerTokenInSeconds', SPEED],
    x: outputSpeed,
    y: {
      title: 'performance.timeToFirstAnswerTokenSeconds',
      value: 'headline.timeToFirstAnswerToken',
      format: 'about',
      exact: 'hundredths'
    },
    best: 'bottom-right',
    ranked: true
  },
  IntelligenceVsOutputTokensScatterChart: {
    title: 'title',
    subtitle: [INDEX, 'subtitle'],
    x: {
      title: 'outputTokensUsedInArtificialAnalysisIntelligenceIndexLogScale',
      value: 'canonicalIntelligenceIndexTokenCount.output',
      format: 'short',
      exact: 'count',
      log: true
    },
    y: intelligence,
    best: 'top-left'
  },
  IntelligenceVsContextWindowScatterChart: {
    title: 'intelligence.title',
    subtitle: [INDEX, 'metricLabels.intelligence.contextWindowTokensLimit'],
    x: {
      title: 'metricLabels.intelligence.contextWindowTokens',
      value: 'contextWindowTokens',
      format: 'short',
      exact: 'count'
    },
    y: intelligence,
    best: 'top-right',
    ranked: true
  },
  IntelligenceVsActiveParametersScatterChart: {
    title: 'intelligence.title',
    subtitle: [INDEX, 'intelligence.subtitle'],
    x: {
      title: 'metricLabels.intelligence.activeParametersBillionsLogScale',
      value: active,
      format: 'about',
      log: true
    },
    y: intelligence,
    best: 'top-left',
    ranked: true
  },
  IntelligenceVsTotalParametersScatterChart: {
    title: 'intelligence.title',
    subtitle: [INDEX, 'metricLabels.intelligence.sizeInParametersBillions'],
    x: {
      title: 'metricLabels.intelligence.totalParametersBillionsLogScale',
      value: 'parameters',
      format: 'about',
      log: true
    },
    y: intelligence,
    best: 'top-left',
    ranked: true
  },
  SafetyIndexVsIntelligenceIndexScatterChart: {
    from: 'safety',
    title: 'Artificial Analysis Safety Index: Score vs. Intelligence Index',
    subtitle: ['Artificial Analysis Safety Index score vs. Artificial Analysis Intelligence Index'],
    x: intelligence,
    y: {
      title: 'Artificial Analysis Safety Index',
      value: 'score',
      format: 'whole',
      ends: [50, 100]
    },
    best: 'top-right'
  },
  CyberIndexVsCostPerTaskScatterChart: {
    from: 'cyber',
    title: 'Artificial Analysis Cyber Index: Score vs. Cost per Task',
    subtitle: [
      'Artificial Analysis Cyber Index score vs. average cost per task (USD)',
      'refusalEstimateNote'
    ],
    x: {
      title: 'axes.costPerTaskUsdLogScale',
      value: 'costPerTask',
      format: 'money',
      exact: 'finerDollars',
      log: true
    },
    y: { title: 'Artificial Analysis Cyber Index', value: 'score', format: 'whole', ends: [0, 100] },
    best: 'top-left'
  },
  DecisionScoreVsCostPer1MTasksScatterChart: {
    from: 'decisions',
    title: 'title',
    subtitle: ['Artificial Analysis Decision Index score vs. average cost per 1 million tasks (USD)'],
    x: {
      title: 'axes.costPer1MTasksUsdLogScale',
      value: (record) => {
        const cost = numberAt(record, 'costPerTaskUsd');
        return cost ? cost * 1e6 : undefined;
      },
      format: 'money',
      exact: 'roundDollars',
      log: true
    },
    y: { title: 'yLabel', value: 'indexScore', format: 'whole' },
    best: 'top-left'
  }
};
