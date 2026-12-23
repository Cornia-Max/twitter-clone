import { DAY, MINUTE } from '@/kernel/clock';
import { clamp } from '@/kernel/rng';
import { mirror } from '@/mirror';
import { pagesOn, sites, undoSiteChange } from '@/world/sites';
import { indexOf } from './capability';
import { ratingLine } from './elo';
import { labEntry } from './labs';
import { nameKey } from './names';
import { race } from './state';
import type { Ms } from '@/contracts/common';
import type { LabModel } from '@/contracts/race';
import type { PageEdit } from '@/contracts/sites';

/* artificialanalysis.ai: the player finds the real page there, with the models of this world among the real ones. */

/** Whoever made a model. The logo is an https or data:image address. */
export interface Maker {
  name: string;
  logo: string;
  color: string;
}

const known = (name: string, file: string, color: string): Maker => ({
  name,
  logo: `https://artificialanalysis.ai/img/logos/${file}`,
  color
});
/** By `LabModel.labId`: how the site calls them, and the logo and the colour it gives them. */
export const MAKERS: Record<string, Maker> = {
  anthropic: known('Anthropic', 'anthropic.svg', '#cc785c'),
  openai: known('OpenAI', 'openai.svg', '#1f1f1f'),
  google: known('Google', 'google.svg', '#34a853'),
  xai: known('SpaceXAI', 'spacexai.svg', '#736cd3'),
  meta: known('Meta', 'meta.svg', '#0089f4'),
  deepseek: known('DeepSeek', 'deepseek.svg', '#2243e6'),
  mistral: known('Mistral', 'mistral.svg', '#f32e02'),
  qwen: known('Alibaba', 'alibaba.svg', '#ff7018'),
  moonshot: known('Kimi', 'kimi.jpg', '#047afe'),
  nvidia: known('NVIDIA', 'nvidia.svg', '#76b900'),
  zai: known('Z.ai', 'zai.svg', '#1c7ff8'),
  minimax: known('MiniMax', 'minimax.svg', '#eb3568'),
  thinky: known('Thinking Machines', 'thinking-machines.svg', '#676767'),
  cohere: known('Cohere', 'cohere.svg', '#d18ee2'),
  amazon: known('Amazon', 'amazon.svg', '#ff9900'),
  tencent: known('Tencent', 'tencent-hy.svg', '#5cb9ff'),
  xiaomi: known('Xiaomi', 'xiaomi.svg', '#ff6900'),
  perplexity: known('Perplexity', 'perplexity.svg', '#1b818e')
};

/** What Artificial Analysis found out about a model of this world, in the site's own units. */
export interface Evaluation {
  /** 'Claude Opus 6' */
  name: string;
  /** Reasoning effort as the table writes it, 'Max' or 'Xhigh'. Not for a model without levels. */
  level?: string;
  maker: Maker;
  /** Where a click leads: a page of this world, such as the lab's announcement. */
  url: string;
  /** Intelligence Index, 0 to 100. Without it the model is only listed: it has not been evaluated. */
  index?: number;
  /** US dollars and minutes for one task of the index. Without them the model is missing in those charts. */
  cost?: number;
  minutes?: number;
  /** '1M', '400k' */
  context: string;
  at: Ms;
}

type Inner = NonNullable<PageEdit['inside']>[number];

const text = (selector: string, value: string): Inner => ({ selector, op: 'text', value });
const link = (selector: string, value: string): Inner => ({ selector, op: 'link', value });
const style = (selector: string, value: string): Inner => ({ selector, op: 'style', value });
const image = (selector: string, value: string, alt: string): Inner => ({
  selector,
  op: 'image',
  value,
  alt
});
const leaveOut = (selector: string): Inner => ({ selector, op: 'remove', value: '' });
const copy = (selector: string, inside: Inner[]): PageEdit => ({ selector, op: 'copy', value: '', inside });

/** What changes on which page of artificialanalysis.ai when it has tested a model, and until when. */
export function pagesWith(found: Evaluation): { path: string; edits: PageEdit[]; until?: Ms }[] {
  const { name, level, maker, url, index, cost, minutes, context, at } = found;
  const { logo, color } = maker;
  const label = level ? `${name} (${level.toLowerCase()})` : name;
  const score = index === undefined ? '--' : String(Math.round(index));

  // Any solid bar will do as a pattern. Hatched ones mean that a model cannot be used by everybody.
  const solid = '.aa-bar:not([hidden], [style*="--checkered"], [style*="--crosshatch"]):has(> a)';
  const bar = (chart: string, value: string): PageEdit =>
    copy(`${chart} ${solid}`, [
      text(':scope > b > span', value),
      text(':scope > a', label),
      link(':scope > a', url),
      image('img', logo, ''),
      style(':scope', `--color:${color}`)
    ]);
  const point = (chart: string, x: number): PageEdit =>
    copy(`${chart} a.aa-point:has(> span)`, [
      style(':scope', `--x:${x};--y:${index ?? 0};--color:${color}`),
      text(':scope > span', label),
      link(':scope', url)
    ]);
  // Here the colour stands for a group. Another model of the same lab knows which one.
  const file = Object.values(MAKERS).includes(maker) && logo.split('/').at(-1);
  const grouped = (chart: string): PageEdit[] =>
    file
      ? [
          copy(`${chart} .aa-bar:not([hidden]):has(> a):has(img[src*="/${file}"])`, [
            text(':scope > b > span', score),
            text(':scope > a', label),
            link(':scope > a', url)
          ])
        ]
      : [];

  const charts = [
    bar('[data-measure="Intelligence"]', score),
    bar('#artificial-analysis-intelligence-index-chart', score),
    ...grouped('#artificial-analysis-intelligence-index-by-open-weights-proprietary-chart'),
    ...grouped('#artificial-analysis-intelligence-index-by-input-modality-chart')
  ];
  if (minutes !== undefined)
    charts.push(
      bar('[data-measure="Time per Task"]', minutes.toFixed(1)),
      bar('#time-per-intelligence-index-task-chart', minutes.toFixed(1)),
      point('#intelligence-index-vs-time-per-task-chart', minutes)
    );
  if (cost !== undefined)
    charts.push(
      bar('[data-measure="Cost per Task"]', `$${cost.toFixed(2)}`),
      bar('#cost-per-intelligence-index-task-chart', `$${cost.toFixed(2)}`),
      point('#intelligence-index-vs-cost-per-task-chart', cost)
    );

  const date = new Date(at).toUTCString().slice(5, 16).replace(/^0/, '');
  // The box on the home page has only the latest entries, so this one leaves it again.
  const latest = copy('[data-aa-entry]:has(a[href*="/models/"])', [
    style(':scope', 'order:-1'),
    text(
      '[data-part="news"]',
      `New language model${index === undefined ? '' : ' evaluation'} · ${date.slice(0, -5)}`
    ),
    image('a img', logo, ''),
    text('a > span', label),
    link('a', url)
  ]);

  const cell = (column: string, value: string): Inner => text(`[data-column="${column}"] > div`, value);
  const levels = ':has([data-part="level"])';
  const row = copy(`tr[data-model]${level ? levels : `:not(${levels})`}`, [
    text('[data-part="name"]', name),
    ...(level ? [text('[data-part="level"]', level)] : []),
    image('img', logo, maker.name),
    style('[data-column="model"] > div', `border-left-color:${color}`),
    cell('intelligence-index', score),
    cell('cost-per-task', cost === undefined ? '--' : `$${cost.toFixed(2)}`),
    cell('time-per-task', minutes === undefined ? '--' : minutes.toFixed(1)),
    cell('first-answer-token', '--'),
    cell('context-window', context),
    link('[data-column="links"] a:first-child', url),
    // Nobody but the lab offers it yet.
    leaveOut('[data-column="links"] a + div'),
    leaveOut('[data-column="links"] a:last-child')
  ]);

  const entry = '[data-aa-entry][data-topic="Language"]';
  const day = copy(`[data-aa-timeline] > div:has(${entry})`, [
    text('h4', date),
    text(`${entry} h3`, label),
    text(`${entry} p`, index === undefined ? 'Added, not evaluated yet' : `Intelligence Index: ${score}`),
    image(`${entry} img`, logo, label),
    link(`${entry} a`, url)
  ]);

  // A bar needs a length and a point needs a place. What nobody measured has neither.
  if (index === undefined)
    return [
      { path: '/', edits: [latest], until: at + 2 * DAY },
      { path: '/leaderboards/models', edits: [row] },
      { path: '/changelog', edits: [day] }
    ];
  return [
    { path: '/', edits: [...charts, ...grouped('#leading-models-by-country-chart')] },
    { path: '/', edits: [latest], until: at + 2 * DAY },
    {
      path: '/models',
      edits: [...charts, ...grouped('#artificial-analysis-intelligence-index-by-model-type-chart')]
    },
    { path: '/leaderboards/models', edits: [row] },
    { path: '/changelog', edits: [day] }
  ];
}

/** What the real page says about real models, to find a place for a new one among them. */
export async function realResults(): Promise<
  { name: string; index: number; cost?: number; minutes?: number }[]
> {
  const response = await fetch(mirror.pageUrl('https://artificialanalysis.ai/leaderboards/models'));
  const page = new DOMParser().parseFromString(await response.text(), 'text/html');
  return [...page.querySelectorAll('[data-aa-board] tbody > tr')].flatMap((row) => {
    const numberIn = (column: string): number | undefined => {
      const words = row.querySelector(`[data-column="${column}"]`)?.textContent ?? '';
      const number = parseFloat(words.replace('$', ''));
      return Number.isNaN(number) ? undefined : number;
    };
    const name = row.querySelector('[data-part="name"]')?.textContent;
    const index = numberIn('intelligence-index');
    if (!name || index === undefined) return [];
    return [{ name, index, cost: numberIn('cost-per-task'), minutes: numberIn('time-per-task') }];
  });
}

/** '1M', '400k' */
export const sizeOf = (tokens: number): string =>
  tokens >= 999_500 ? `${Math.round(tokens / 1e6)}M` : `${Math.round(tokens / 1000)}k`;

/** What the site's own rows say, read once for all the models that are tested around the same time. */
let rowsRead: { at: Ms; rows: ReturnType<typeof realResults> } | undefined;
function rowsNow(): ReturnType<typeof realResults> {
  const now = Date.now();
  if (!rowsRead || now - rowsRead.at > 10 * MINUTE) {
    const rows = realResults();
    rowsRead = { at: now, rows };
    // Without a network nothing was read, and the next one asks again.
    rows.catch(() => (rowsRead = undefined));
  }
  return rowsRead.rows;
}

/** What Artificial Analysis measures, and the place it takes among the real ones. Null: not now. */
export async function evaluate(
  model: LabModel
): Promise<(Pick<Evaluation, 'index' | 'cost' | 'minutes'> & { place: number }) | null> {
  const real = new Map(race.get().real.map((known) => [nameKey(known.name), known]));
  const all = await rowsNow();
  const rows = all.flatMap((row) => {
    const known = real.get(nameKey(row.name));
    return known ? [{ ...row, known }] : [];
  });
  // With nothing to compare it with, any number would be out of the blue.
  if (rows.length < 8) return null;
  const line = ratingLine(
    rows.map(({ index, known }) => ({ index: indexOf(known.capability), rating: index }))
  );
  const index = clamp(line(indexOf(model.capability)), 1, 99);

  // The closest model of the same lab says how long the test takes and, with the price of both, what it costs.
  const like = rows
    .filter(({ known, cost, minutes }) => known.labId === model.labId && cost && minutes)
    .sort((a, b) => Math.abs(a.index - index) - Math.abs(b.index - index))[0];
  const dearer = like?.known.outputPerMUsd ? model.outputPerMUsd / like.known.outputPerMUsd : 1;
  // The table names a model once for every level of effort.
  const better = new Set(all.filter((row) => row.index > index).map(({ name }) => nameKey(name)));
  return { index, cost: like?.cost && like.cost * dearer, minutes: like?.minutes, place: better.size + 1 };
}

/** The lab's own page about a model, or its home page as long as there is none. */
export function newsAbout(model: LabModel): string {
  const domain = labEntry(model.labId)?.domain ?? 'artificialanalysis.ai';
  const news = pagesOn(domain).find(({ title, body }) => `${title} ${body}`.includes(model.name));
  return news?.url ?? `https://${domain}`;
}

/** Takes off what an earlier version put there, one change for every model. */
export function takeOffSite(modelId: string): void {
  for (const { id } of sites.get().changes) if (id.startsWith(`aa:${modelId}:`)) undoSiteChange(id);
}
