import type { Flight, Props } from '../flight';
import type { Format } from './numbers';
import { numberAt, recordsIn, textAt } from './sources';

/* The big table of all models. The page arrives with its main columns and with one effort level of every model; the
   other columns and levels are in its data, and the script of the page draws them when they are asked for. */

export interface Column {
  id: string;
  title: string;
  /** The small line below it. */
  more?: string;
  format: Format;
  /** In px. */
  width: number;
  /** In the table from the start, and always. */
  isMain?: boolean;
  /** Nothing counts as less than any number here; elsewhere what has no number always comes last. */
  isLow?: boolean;
  /** The same for all effort levels of a model. */
  isShared?: boolean;
  /** What its numbers stand for. */
  names?: string[];
}
export interface Filter {
  options: { label: string; detail?: string }[];
  /** For numbers between two others, up to the highest there is. */
  range?: { label: string; note: string; most: number };
  /** Why its one option cannot be taken away. */
  note?: string;
}
/** One effort level: where it belongs in every filter (-1: nowhere), its parameters, and the numbers of all columns. */
export type Level = [
  model: string,
  level: string,
  places: number[],
  parameters: number | null,
  values: string
];
export interface Leaderboard {
  /** The columns below 'Intelligence', 'Price', 'Speed', 'Latency' and 'Features'. */
  groups: Column[][];
  filters: Filter[];
  levels: Level[];
  words: { expand: string; collapse: string; all: string };
}

/** Benchmarks: [key of the score, format, line below the title, title where the menu of the page has none for it]. */
const SCORES: [key: string, format: Format, more: string, title?: string][] = [
  ['aa-briefcase', 'whole', 'Agentic knowledge work, Elo'],
  ['omniscience-accuracy', 'finestPercent', 'Knowledge', 'AA-Omniscience v1.1 Accuracy'],
  [
    'omniscience-non-hallucination',
    'finestPercent',
    '1 - hallucination rate',
    'AA-Omniscience v1.1 Non-Hallucination Rate'
  ],
  ['automationbench-aa', 'finePercent', 'Agentic SaaS workflows'],
  ['terminal-bench-science', 'finePercent', 'Agentic scientific research workflows in a terminal'],
  ['frontiercode-2-0', 'finePercent', 'Agentic software engineering in open-source repositories'],
  ['frontierphysics', 'finePercent', 'Agentic physics research, Score'],
  ['hle-diamond', 'finePercent', 'Reasoning & knowledge'],
  ['gdp-pdf', 'finePercent', 'Professional document reasoning, All-pass'],
  ['terminalbench-4-1', 'finePercent', 'Agentic coding & terminal use'],
  ['aa-analyst-agent', 'finePercent', 'Quantitative analysis on spreadsheets & documents'],
  ['harvey-lab-aa', 'finePercent', 'Legal agentic work, Hallucination-Gated All-Pass Rate'],
  ['vials-aa', 'percent', 'Scientific image reasoning, pass^3'],
  ['mka', 'percent', 'Multimodal agentic knowledge work, Climb WSR'],
  ['atlas-finance-aa', 'finePercent', 'Agentic financial modeling, Pass Rate'],
  ['gdpval-aa-normalized', 'whole', 'Agentic real-world work tasks, Elo', 'GDPval-AA v2.1'],
  ['aa-3d', 'whole', 'Agentic interactive 3D experiences, Elo'],
  ['code2video-aa', 'whole', 'Product and brand videos designed in code, Elo'],
  ['critpt-v2-hard', 'finePercent', 'Physics reasoning', 'CritPt v2 (Hard Subset)'],
  ['mlcr-aa', 'finePercent', 'Medical long context reasoning'],
  ['mmmu-pro', 'percent', 'Visual reasoning'],
  ['frontiercode', 'finePercent', 'Agentic software engineering in open-source repositories'],
  ['healthbench', 'finePercent', 'Health conversations, length-adjusted'],
  [
    'healthbench-professional',
    'finePercent',
    'Clinician conversations, length-adjusted',
    'HealthBench Professional'
  ],
  ['aa-calendarbench', 'finePercent', 'Agentic calendar assistant, pass^5'],
  ['tinkerbench-aa', 'tenths', 'Agentic model fine-tuning, Pareto Lift Score'],
  ['enterprise-ops-gym-aa', 'finePercent', 'Agentic business operations'],
  ['humanitys-last-exam', 'finePercent', 'Reasoning & knowledge'],
  ['artificial-analysis-long-context-reasoning', 'finePercent', 'Long context reasoning'],
  ['scicode', 'finePercent', 'Coding'],
  ['critpt', 'finePercent', 'Physics reasoning'],
  ['itbench-aa', 'finePercent', 'Kubernetes incident root-cause analysis'],
  ['terminalbench-hard', 'finePercent', 'Agentic coding & terminal use'],
  ['terminalbench-2-1', 'finePercent', 'Agentic coding & terminal use'],
  ['terminalbench-4-0', 'finePercent', 'Agentic coding & terminal use'],
  ['tau2-bench', 'finePercent', 'Agentic tool use'],
  ['gpqa-diamond', 'finePercent', 'Scientific reasoning'],
  ['ifbench', 'finePercent', 'Instruction following'],
  ['tau3-banking', 'finePercent', 'Agentic tool use'],
  ['apex-agents-aa', 'finePercent', 'Long-horizon agentic tasks'],
  ['livecodebench', 'finePercent', 'Coding'],
  ['aime-2025', 'finePercent', 'Competition math']
];

type Texts = (key: string, filled?: Record<string, string>) => string;

type Read = (record: Props) => number | undefined;
const from =
  (path: string): Read =>
  (record) =>
    numberAt(record, path);

/** Every column, and how a record gives the number for it. */
function columnsOf(text: Texts, titles: Map<string, string>): (Column & { read: Read })[][] {
  const word = (key: string): string => text(`columns.${key}`);
  const price = (id: string, path: string): Column & { read: Read } => ({
    id: `${id}-price`,
    read: from(path),
    title: word(`${id.replace(/-(\w)/, (_, letter: string) => letter.toUpperCase())}Price`),
    more: word('usdPer1mTokens'),
    format: 'finerDollars',
    width: 120
  });
  const scores = SCORES.map(([key, format, more, title = titles.get(key) ?? '']) => ({
    id: key,
    read: from(`scores.${key}`),
    title,
    more,
    format,
    width: 180
  }));
  return [
    [
      {
        id: 'intelligence-index',
        read: from('intelligenceIndex'),
        title: text('columns.intelligenceIndex', { artificialAnalysis: 'Artificial Analysis' }),
        format: 'whole',
        width: 160,
        isMain: true,
        isLow: true
      },
      {
        id: 'omniscience',
        read: from('omniscience'),
        title: text('columns.omniscienceNetScore', { evalName: 'AA-Omniscience' }),
        format: 'whole',
        width: 160,
        isLow: true
      },
      ...scores.filter(({ title }) => title)
    ],
    [
      {
        id: 'cost-per-task',
        read: from('intelligenceIndexCostPerTask'),
        title: word('costPerTask'),
        more: word('usd'),
        format: 'finerDollars',
        width: 120,
        isMain: true
      },
      price('input', 'price1mInputTokens'),
      price('output', 'price1mOutputTokens'),
      price('cache-hit', 'cacheHitPrice'),
      price('cache-write', 'cacheWritePrice')
    ],
    [
      {
        id: 'time-per-task',
        read: (record) => {
          const seconds = numberAt(record, 'intelligenceIndexTimePerTask');
          return seconds === undefined ? undefined : seconds / 60;
        },
        title: word('timePerTask'),
        more: word('minutes'),
        format: 'minutes',
        width: 120,
        isMain: true
      },
      {
        id: 'output-speed',
        read: from('outputSpeed'),
        title: word('average'),
        more: word('tokensPerSecond'),
        format: 'count',
        width: 20,
        isLow: true
      }
    ],
    [
      {
        id: 'first-answer-token',
        read: from('timeToFirstAnswerToken'),
        title: word('firstAnswer'),
        more: word('firstAnswerTokenSeconds'),
        format: 'hundredths',
        width: 120,
        isMain: true
      },
      {
        id: 'first-token',
        read: from('timeToFirstToken'),
        title: word('first'),
        more: word('firstTokenSeconds'),
        format: 'hundredths',
        width: 120
      }
    ],
    [
      {
        id: 'context-window',
        read: from('contextWindowTokens'),
        title: word('contextWindow'),
        format: 'brief',
        width: 20,
        isMain: true,
        isLow: true,
        isShared: true
      },
      {
        id: 'license',
        read: ({ isOpenWeights }) => (isOpenWeights ? 1 : 0),
        title: word('license'),
        format: 'whole',
        width: 100,
        isShared: true,
        names: [text('filters.proprietary'), text('filters.open')]
      }
    ]
  ];
}

const PRICES = ['low', 'medium', 'high'];
/** Billions of parameters: from here on a model is small, medium or large. */
const sizeOf = (parameters: number | undefined): number =>
  parameters === undefined ? 4 : parameters > 150 ? 3 : parameters > 40 ? 2 : parameters >= 4.5 ? 1 : 0;

function filtersOf(text: Texts, custom: string, note: string, most: number): Filter[] {
  const word = (key: string): string => text(`filters.${key}`);
  const option = (key: string, detail = '', from = '', to = ''): Filter['options'][number] => ({
    label: word(key),
    detail: detail && text(`filters.${detail}`, { minimum: from, maximum: to })
  });
  return [
    { options: [option('open'), option('proprietary')] },
    {
      options: [
        option('tiny', 'tinyDetail', '', '4B'),
        option('small', 'smallDetail', '4B', '40B'),
        option('medium', 'mediumDetail', '40B', '150B'),
        option('large', 'largeDetail', '150B'),
        option('unknown')
      ],
      range: { label: custom, note, most }
    },
    {
      options: [
        option('low', 'lowDetail', '', '$0.15'),
        option('medium', 'mediumDetailPrice', '$0.15', '$1'),
        option('high', 'highDetail', '$1')
      ]
    },
    { options: [option('reasoning'), option('nonReasoning')] },
    { options: [option('current')], note: 'Only current models are listed here.' }
  ];
}

/** Names every row and cell after what it is about, and gives what else the page knows about its models. */
export function fillLeaderboard(document: Document, flight: Flight): Leaderboard | undefined {
  const component = flight.components().find(({ name }) => name === 'ModelLeaderboard');
  const table = document.querySelector('thead > tr + tr')?.closest('table');
  const board = table?.parentElement?.parentElement;
  if (!component || !table || !board) return undefined;

  const { initialModels, messages } = flight.read({ ...component.props, manifest: null }) as Props;
  const text: Texts = (key, filled = {}) =>
    textAt(messages, `page.${key}`).replace(/\{(\w+)\}/g, (_, name: string) => filled[name] ?? '');
  const nav = flight.components().find(({ name }) => name === 'Nav')?.props.evaluations;
  const evaluations = recordsIn((flight.read(nav) as Props | undefined)?.generalEvaluations);
  const titles = new Map(
    evaluations.map((one) => [textAt(one, 'href').split('/').at(-1)!, textAt(one, 'shortName')])
  );
  const groups = columnsOf(text, titles);
  const records = recordsIn(initialModels).filter(({ deprecated }) => !deprecated);
  const parameters = records.map((record) => numberAt(record, 'parameters'));

  const main = groups.flat().filter(({ isMain }) => isMain);
  const ids = ['model', ...main.map(({ id }) => id), 'links'];
  const [groupRow, ...rows] = table.querySelectorAll('tr');
  if (!records.length || rows.some((row) => row.children.length !== ids.length)) return undefined;
  board.setAttribute('data-aa-board', '');
  [...groupRow.children].slice(1, -1).forEach((head, i) => head.setAttribute('data-aa-group', String(i)));
  for (const row of rows) {
    [...row.children].forEach((cell, i) => cell.setAttribute('data-column', ids[i]));
    const link = row.querySelector('a')?.getAttribute('href');
    if (!link) continue;
    row.setAttribute('data-model', link.split('/models/')[1].split('/')[0]);
    // "Claude Opus 5.6" and "Max": each in an element of its own, so that both can be changed.
    const words = row.querySelector('img')?.parentElement;
    const name = [...(words?.childNodes ?? [])].find(({ nodeType }) => nodeType === 3);
    if (name) {
      const part = document.createElement('span');
      part.setAttribute('data-part', 'name');
      name.replaceWith(part);
      part.append(name);
    }
    words?.querySelector('.text-neutral-500')?.setAttribute('data-part', 'level');
  }
  board.querySelector('input')?.setAttribute('aria-label', text('searchPlaceholder'));
  const [expand, ...filters] = board.querySelectorAll('button:not(table button)');
  expand.setAttribute('data-aa-expand', '');
  expand.setAttribute('aria-label', text('expandColumns'));
  filters.forEach((button, i) => button.setAttribute('data-aa-filter', String(i)));

  const columns = groups.flat();
  return {
    groups: groups.map((group) => group.map(({ read: _, ...column }) => column)),
    filters: filtersOf(
      text,
      textAt(messages, 'shared.filters.customRange'),
      textAt(messages, 'shared.filters.knownParametersOnly'),
      Math.max(0, ...parameters.map((one) => one ?? 0))
    ),
    levels: records.map((record, i) => [
      textAt(record, 'release.slug'),
      textAt(record, 'suffix'),
      [
        record.isOpenWeights ? 0 : 1,
        sizeOf(parameters[i]),
        PRICES.indexOf(textAt(record, 'priceClass')),
        record.isReasoning ? 0 : 1,
        0
      ],
      parameters[i] ?? null,
      columns.map(({ read }) => read(record)).join('|')
    ]),
    words: { expand: text('expandColumns'), collapse: text('collapseColumns'), all: text('all') }
  };
}
