import { openDocument } from '../../dom';
import type { Props, Value } from '../flight';
import { write } from './numbers';
import { slug } from './sources';

/*
 * A small page for the tests, with everything where the site has it: two highlights, a chart, tabs, a chart without
 * numbers, the leaderboard and the changelog. Its labs, its models and all their numbers are made up.
 */

const LABS = {
  heron: { name: 'Heron Labs', logo: '/img/logos/heron.svg', color: '#cc785c' },
  tern: { name: 'Tern', logo: '/img/logos/tern.svg', color: '#1f1f1f' },
  plover: { name: 'Plover', logo: '/img/logos/plover.svg', color: '#2243e6' }
};
/** Points, dollars per task, minutes per task, and seconds until the answer begins. */
type Numbers = [index: number, cost: number, time: number, wait: number];

/** `size` is in billions of parameters and only known where the weights are open. */
const model = (name: string, level: string, lab: keyof typeof LABS, numbers?: Numbers, size?: number) => {
  const [index, cost, time, wait] = numbers ?? [];
  const fullName = level ? `${name} (${level})` : name;
  return { name, level, fullName, slug: slug(name), lab: LABS[lab], index, cost, time, wait, size };
};
type Model = ReturnType<typeof model>;
const MODELS = [
  model('Plover 7B', '', 'plover', [22.41, 0.0672, 3.62, 0.41], 7),
  model('Heron 5', 'Max', 'heron', [64.82, 9.836, 26.14, 120.74]),
  model('Heron 5', 'Low', 'heron', [51.2, 1.114, 4.1, 2.5]),
  model('Tern 2', 'High', 'tern', [58.25, 5.25, 16.38, 48.2]),
  model('Tern Next', '', 'tern')
];
const isUsual = ({ level }: Model): boolean => level !== 'Low';
const usual = MODELS.filter(isUsual).sort((a, b) => (b.index ?? 0) - (a.index ?? 0));

/* The data of the page. */

const names: string[] = [];
/** Something that a script of the site draws, with what it is given to draw. */
const part = (name: string, props: Props = {}): Value => {
  if (!names.includes(name)) names.push(name);
  return ['$', `$L${10 + names.indexOf(name)}`, null, props];
};

const costs = (total: number): Props => ({
  total,
  nonCacheInput: total * 0.1,
  cacheRead: total * 0.3,
  cacheWrite: total * 0.1,
  reasoning: total * 0.2,
  answer: total * 0.3
});
/** How the charts know a model. */
const charted = (model: Model): Props => ({
  id: `id of ${model.fullName}`,
  slug: isUsual(model) ? model.slug : `${model.slug}-low`,
  name: model.fullName,
  shortName: model.fullName.replace(model.level, model.level.toLowerCase()),
  chartDefaultSelected: isUsual(model),
  release: { slug: model.slug, name: model.name },
  intelligenceIndex: model.index ?? null,
  intelligenceIndexTimePerTask: model.time ? model.time * 60 : null,
  intelligenceIndexCostPerTask: model.cost ? costs(model.cost) : null,
  creator: model.lab
});
/** How the leaderboard knows it. */
const listed = ({ slug, name, level, lab, index, cost, time, wait, size }: Model): Props => ({
  release: { slug, name },
  suffix: level || null,
  isReasoning: !!level,
  isOpenWeights: !!size,
  parameters: size ?? null,
  priceClass: cost ? (cost > 5 ? 'high' : 'low') : null,
  modelCreatorName: lab.name,
  contextWindowTokens: 131_072,
  intelligenceIndex: index ?? null,
  intelligenceIndexCostPerTask: cost ?? null,
  intelligenceIndexTimePerTask: time ? time * 60 : null,
  timeToFirstAnswerToken: wait ?? null,
  scores: { 'gdp-pdf': index ? index / 100 : null }
});

/** One of the charts at the top, which come with their finished labels. */
const highlight = (models: Model[], measure: 'index' | 'cost', labelOf: (value: number) => string): Value =>
  part('HighlightBarChart', {
    data: models
      .filter((model) => model[measure])
      .map((model) => ({
        id: `id of ${model.fullName}`,
        label: model.fullName,
        color: model.lab.color,
        logo: model.lab.logo,
        url: `/models/${model.slug}`,
        value: model[measure],
        displayValue: labelOf(model[measure]!),
        pattern: model.name === 'Tern 2' ? 'checkered' : undefined
      }))
  });
const highlights = (value: string, models: Model[]): Props => ({
  value,
  content: [
    highlight(models, 'index', write.whole),
    // A dollar sign at the start of a text stands there twice.
    highlight(models, 'cost', (dollars) => `$${write.dollars(dollars)}`)
  ]
});

const PARTS = [
  part('Nav', {
    messages: { nav: { config: { actions: { premium: 'Premium', logIn: 'Log in' } } } },
    evaluations: { generalEvaluations: [{ shortName: 'GDP.pdf', href: '/evaluations/gdp-pdf' }] }
  }),
  part('HomeModelContextProvider', { initialData: MODELS.map(charted) }),
  part('ToggleSwitch', {
    param: 'highlights',
    options: [highlights('highest', usual), highlights('low', [MODELS[2]])]
  }),
  part('HomeIntelligenceIndexSimpleBarChart', {
    messages: { intelligence: { title: '{artificialAnalysis} Intelligence Index' } }
  }),
  part('ChartTabs', {
    param: 'efficiency',
    tabs: [
      {
        value: 'cost',
        panel: part('HomeIntelligenceIndexCostPerTaskStackedBarChart', {
          messages: { cost: { title: 'Cost per Task', cacheHit: 'Cache Hit' } }
        })
      },
      {
        value: 'time',
        panel: part('HomeIntelligenceVsTimePerTaskScatterChart', {
          messages: { intelligence: { title: 'Intelligence vs. Time per Task' } }
        })
      },
      { value: 'openness', panel: part('HomeOpennessChart') }
    ]
  }),
  part('HomeProgressOverTimeChart'),
  part('ChangelogPage', { messages: { timeline: { noEntriesTitle: 'No entries found' } } }),
  part('ModelLeaderboard', {
    initialModels: MODELS.map(listed),
    messages: {
      page: {
        all: 'All',
        expandColumns: 'Expand columns',
        collapseColumns: 'Collapse columns',
        filters: { open: 'Open', proprietary: 'Proprietary' },
        columns: { costPerTask: 'Cost per Task', outputPrice: 'Output Price', license: 'License' }
      }
    }
  })
];

/** Rows of text, as the site hands them over. */
const dataOf = (parts: Value[]): string => {
  const rows = [...names.map((name, i) => `${10 + i}:I["1",[],"${name}"]`), `0:${JSON.stringify(parts)}`];
  return `<script>self.__next_f.push(${JSON.stringify([1, `${rows.join('\n')}\n`])})</script>`;
};

/* The page as its server delivers it. */

const all = <Item>(items: Item[], htmlOf: (item: Item, i: number) => string): string =>
  items.map(htmlOf).join('');

const card = (title: string): string =>
  `<div id="${slug(title)}-chart"><h3><span>${title}</span></h3><div>Higher is better</div><div><div><div class="relative"><div data-chart-scroll="true"><div style="height:330px"></div></div></div></div></div></div>`;
const TABS = ['cost', 'time', 'openness'];
const tabs = `<div id="efficiency-tabs"><div role="tablist">${all(
  TABS,
  (name) => `<button role="tab" id="r-trigger-${name}">${name}</button>`
)}</div>${all(
  TABS,
  (name, i) =>
    `<div role="tabpanel" id="r-content-${name}" aria-labelledby="r-trigger-${name}"${i ? ' hidden' : ''}>${i ? '' : card('Cost per Task')}</div>`
)}</div>`;

const row = ({ slug, name, level, lab, index, cost, time, wait }: Model): string => {
  const texts = [
    index && write.whole(index),
    cost && write.finerDollars(cost),
    time && write.minutes(time),
    wait && write.hundredths(wait),
    '131k'
  ];
  return `<tr><td><div style="border-left-color:${lab.color}"><button aria-expanded="false"><img alt="${lab.name}" src="${lab.logo}">${name} <span class="text-neutral-500">${level}</span><svg></svg></button></div></td>${all(
    texts,
    (text) => `<td><div>${text ?? '--'}</div></td>`
  )}<td><a href="/models/${slug}">Model</a><a href="/models/${slug}/providers">Providers</a></td></tr>`;
};
const GROUPS = ['Intelligence', 'Price', 'Speed', 'Latency', 'Features'];
const COLUMNS = ['Model', 'Index', 'Cost per Task', 'Time per Task', 'First Answer', 'Context Window'];
const board = `<div><div><input placeholder="Filter"><button><span>Expand columns</span><svg></svg></button></div><div>${all(
  ['Weights', 'Size', 'Price', 'Reasoning', 'Status'],
  (name) => `<button type="button"><span>${name}:</span><span>All</span></button>`
)}</div><div><table><thead><tr><th></th>${all(
  GROUPS,
  (name) => `<th><button>${name}<svg></svg></button></th>`
)}<th></th></tr><tr>${all(
  COLUMNS,
  (name, i) =>
    `<th><button><span><span>${name}</span><span>USD</span></span><svg class="${i === 1 ? 'lucide-arrow-down' : 'lucide-arrow-up-down'}"></svg></button></th>`
)}<th>More</th></tr></thead><tbody>${all(usual, row)}</tbody></table></div></div>`;

const NEWS = [
  { day: '3 May', topic: 'megaphone', what: 'New article published', title: 'Heron 5 leads the index' },
  { day: '3 May', topic: 'message-square', what: 'New language model evaluation', title: 'Heron 5' },
  { day: '2 May', topic: 'message-square', what: 'New language model evaluation', title: 'Tern 2' }
];
const sign = (topic: string): string => `<svg class="lucide-${topic}"></svg>`;
/** The newest entries in a box, each of them four cells, and all of them on a page of their own, day by day. */
const latest = `<div class="flex-col"><a aria-label="Open changelog" href="/changelog"></a><div class="grid">${all(
  NEWS,
  ({ day, what, title }) =>
    `<div></div><div class="text-xs">${what} · ${day}</div><div></div><a href="/models/${slug(title)}"><span>${title}</span></a>`
)}<a href="/changelog">See more</a></div></div>`;
const timeline = `<div><div role="group">${all(
  ['megaphone', 'message-square'],
  (topic) => `<button aria-label="${topic}" aria-pressed="false" tabindex="-1">${sign(topic)}</button>`
)}</div><button>Clear</button><button id="hide-hosts" role="checkbox"></button></div>
  <div><div>${all(
    ['3 May', '2 May'],
    (day) =>
      `<div><h4 class="text-xs">${day}</h4><div></div><div>${all(
        NEWS.filter((entry) => entry.day === day),
        ({ topic, what, title }) =>
          `<div>${sign(topic)}<a href="/models/${slug(title)}"><span class="text-xs">${what}</span><h3>${title}</h3></a></div>`
      )}</div></div>`
  )}</div><div>Loading</div></div>`;

const BODY = `<nav><a aria-label="Loading" aria-busy="true" href="/login"></a></nav><main>
  <div class="grid">${all(
    ['Intelligence', 'Cost per Task'],
    (title) => `<div class="border"><h3>${title}</h3><div class="recharts-responsive-container"></div></div>`
  )}</div>
  <section id="intelligence">${card('Artificial Analysis Intelligence Index')}</section>
  <section id="efficiency">${tabs}</section>
  <a href="#progress">Progress</a><section id="progress">${card('Progress Over Time')}</section>
  ${board}
  ${latest}
  ${timeline}
</main>`;

export const samplePage = (): Document =>
  openDocument(`<html lang="en"><body>${BODY}${dataOf(PARTS)}</body></html>`);
