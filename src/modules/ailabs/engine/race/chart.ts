import { newId } from '@/kernel/ids';
import { getBrand } from '@/ui/brands';
import { labEntry } from './labs';
import { compared, comparedWith, rowsCredit } from './rows';
import type { MediaItem } from '@/contracts/common';
import type { LabModel } from '@/contracts/race';
import type { Compared } from './rows';

const escape = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** How each of them draws its charts: its ground, its colour for the new model, and what the others get. */
interface Look {
  colour: string;
  ground: string;
  ink: string;
  soft: string;
  line: string;
  /** The older model and the rivals, quiet. */
  quiet: string[];
  title: string;
  weight: number;
}
const SANS = 'Inter, Helvetica Neue, Helvetica, Arial, sans-serif';
const LIGHT: Look = {
  colour: '#5b5bd6',
  ground: '#ffffff',
  ink: '#17171a',
  soft: '#5f6068',
  line: '#d9dade',
  quiet: ['#c3c6cd', '#d5d7dc', '#e3e4e8'],
  title: SANS,
  weight: 600
};
const LOOKS: Record<string, Partial<Look>> = {
  anthropic: {
    colour: '#d97757',
    ground: '#faf9f5',
    ink: '#141413',
    soft: '#5e5d59',
    line: '#d1cfc5',
    quiet: ['#c9c5b8', '#d8d5ca', '#e5e2d9'],
    title: 'Georgia, Times New Roman, serif',
    weight: 500
  },
  openai: { colour: '#5a4ff3', quiet: ['#b9c6f5', '#d2d5dd', '#e2e4e9'] },
  google: { colour: '#1a73e8', quiet: ['#aecbfa', '#dadce0', '#e8eaed'], ink: '#202124', soft: '#5f6368' },
  grok: {
    colour: '#ffffff',
    ground: '#0a0a0a',
    ink: '#ffffff',
    soft: '#a1a1a6',
    line: '#3a3a3d',
    quiet: ['#6a6a70', '#4b4b50', '#37373b']
  },
  deepseek: { colour: '#4d6bfe', quiet: ['#b8c4fe', '#d5d9e4', '#e5e8ef'] },
  meta: { colour: '#0866ff', quiet: ['#b5d1ff', '#d8dbe1', '#e6e8ec'] },
  mistral: {
    colour: '#fa500f',
    ground: '#fffaeb',
    line: '#e5dcc3',
    quiet: ['#ffd06a', '#e2dac5', '#eee8d8']
  },
  nvidia: { colour: '#76b900', quiet: ['#c6dba0', '#d8dad6', '#e6e8e4'] },
  'qwen.ai': { colour: '#615ced', quiet: ['#c5c3f8', '#d8d9e2', '#e6e7ee'] }
};

const WIDTH = 1000;

/** 'Claude Opus 5.6' under a narrow bar: up to three short lines. */
export function wrapped(name: string, room: number): string[] {
  const lines: string[] = [];
  for (const word of name.split(' ')) {
    const last = lines.at(-1);
    if (last !== undefined && `${last} ${word}`.length <= room) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  const kept = lines.length > 3 ? [...lines.slice(0, 2), lines.slice(2).join(' ')] : lines;
  return kept.map((line) => (line.length > room + 2 ? `${line.slice(0, room + 1)}…` : line));
}

const PANELS = 4;
const has = ({ results }: Compared, test: string): boolean => results.some((entry) => entry.test === test);

/** All ways to leave some of them out, the fullest first. */
const choices = (models: Compared[]): Compared[][] =>
  models
    .reduce<Compared[][]>((sets, model) => [...sets.map((set) => [...set, model]), ...sets], [[]])
    .sort((a, b) => b.length - a.length);

/**
 * Who and what stands in a chart. Nobody publishes one with a hole in every second panel: every test shown is one for
 * which all the models shown have a result, with one gap at most in the whole chart. Rather one model less than that.
 */
export function fitted(models: Compared[], wanted?: string[]): { models: Compared[]; tests: string[] } {
  const [first, ...others] = models;
  if (!first) return { models: [], tests: [] };
  const own = first.results.map(({ test }) => test);
  // Tests somebody chose can also be ones the first has no result for; that is then the one gap.
  const asked = wanted?.length ? wanted : own;
  let best: { models: Compared[]; tests: string[]; worth: number } | undefined;
  for (const beside of choices(others.slice(0, 5))) {
    if (!beside.length || beside.length > 3) continue;
    const shown = [first, ...beside];
    const full = asked.filter((test) => shown.every((model) => has(model, test))).slice(0, PANELS);
    if (!full.length) continue;
    const gap =
      full.length === PANELS - 1
        ? asked.find((test) => shown.filter((model) => !has(model, test)).length === 1)
        : undefined;
    const tests = asked.filter((test) => full.includes(test) || test === gap);
    // What the chart is about must not go missing from it, whatever else there would be to show.
    const worth =
      tests.length * beside.length - (gap ? 0.5 : 0) + beside.filter(({ must }) => must).length * 100;
    if (!best || worth > best.worth || (worth === best.worth && tests.length > best.tests.length))
      best = { models: shown, tests, worth };
  }
  return (
    best ?? {
      models: [first],
      tests: (own.some((test) => asked.includes(test)) ? asked : own)
        .filter((test) => has(first, test))
        .slice(0, PANELS)
    }
  );
}

/** In what part of the panels that would be drawn the first one is ahead of all the others, from 0 to 1. */
export function ahead(models: Compared[]): number {
  const { models: shown, tests } = fitted(models);
  if (!tests.length) return 0;
  const first = tests.filter((test) => {
    const [own, ...theirs] = shown.map(({ results }) => results.find((entry) => entry.test === test)?.score);
    const known = theirs.filter((score) => score !== undefined);
    return own !== undefined && known.length > 0 && known.every((score) => own > score);
  });
  return first.length / tests.length;
}

export interface ChartInput {
  /** The one it is about comes first. */
  models: Compared[];
  /** Whose chart it is: their colours, their ground. */
  brand: string;
  title?: string;
  tests?: string[];
  /** Whom the results of real models come from. It stands under the chart when one of them is in it. */
  credit?: string;
}

/**
 * The chart that goes with a launch: one panel for every test, the new model in the colour of its maker, the others quiet
 * next to it, names under the bars. Where a model has no result there is a dash and no bar.
 */
export function resultsChart({ models, brand, title, tests, credit }: ChartInput): MediaItem {
  const look: Look = {
    ...LIGHT,
    colour: getBrand(brand)?.color ?? LIGHT.colour,
    ...LOOKS[brand]
  };
  const { models: shown, tests: panels } = fitted(models, tests);
  const columns = panels.length === 1 ? 1 : 2;
  const lines = Math.max(1, Math.ceil(panels.length / columns));
  // One row of panels needs no page twice as high.
  const HEIGHT = lines === 1 ? 740 : 940;
  const top = 130;
  const half = (WIDTH - 50 * 2 - 40 * (columns - 1)) / columns;
  const tall = (HEIGHT - top - 66) / lines;
  const panel = (test: string, i: number): string => {
    // The third of three has the whole line to itself.
    const wide = i === panels.length - 1 && i % columns === 0 ? WIDTH - 50 * 2 : half;
    const slot = wide / shown.length;
    const bar = Math.min(slot * 0.78, wide > half || columns === 1 ? 190 : 140);
    const room = Math.floor(slot / 14);
    const x = 50 + (i % columns) * (half + 40);
    const y = top + Math.floor(i / columns) * tall;
    const floor = y + tall - 122;
    const height = floor - y - 104;
    const bars = shown.map(({ name, results }, k) => {
      const centre = x + slot * (k + 0.5);
      const score = results.find((entry) => entry.test === test)?.score;
      const high = score === undefined ? 0 : Math.max(5, (height * score) / 100);
      const strong = k === 0;
      const label = wrapped(name, room)
        .map(
          (line, row) =>
            `<text x="${centre}" y="${floor + 34 + row * 28}" text-anchor="middle" font-size="24" font-weight="${strong ? 600 : 400}" fill="${strong ? look.ink : look.soft}">${escape(line)}</text>`
        )
        .join('');
      return `${
        score === undefined
          ? `<text x="${centre}" y="${floor - 16}" text-anchor="middle" font-size="34" fill="${look.soft}">–</text>`
          : `<rect x="${centre - bar / 2}" y="${floor - high}" width="${bar}" height="${high}" rx="7" fill="${strong ? look.colour : look.quiet[Math.min(k - 1, 2)]}"/><text x="${centre}" y="${floor - high - 14}" text-anchor="middle" font-size="${shown.length > 3 ? 29 : 34}" font-weight="${strong ? 700 : 500}" fill="${strong ? look.ink : look.soft}">${score}%</text>`
      }${label}`;
    });
    return `<text x="${x}" y="${y + 40}" font-size="${Math.min(30, Math.floor((wide / test.length) * 1.85))}" font-weight="600" fill="${look.ink}">${escape(test)}</text><line x1="${x}" x2="${x + wide}" y1="${floor}" y2="${floor}" stroke="${look.line}" stroke-width="2"/>${bars.join('')}`;
  };
  const head = title?.trim() || shown[0]?.name || '';
  // On the right: X puts its ALT badge into the left corner.
  const notes = [
    'Percent solved. Simulated chart.',
    ...(credit && shown.some(({ real }) => real) ? [`Results of real models: ${credit}.`] : [])
  ]
    .map(
      (line, i, { length }) =>
        `<text x="${WIDTH - 50}" y="${HEIGHT - 24 - (length - 1 - i) * 28}" text-anchor="end" font-size="20" fill="${look.soft}">${escape(line)}</text>`
    )
    .join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}" font-family="${SANS}"><rect width="${WIDTH}" height="${HEIGHT}" fill="${look.ground}"/><text x="50" y="88" font-size="${head.length > 38 ? 40 : 52}" font-weight="${look.weight}" font-family="${look.title}" fill="${look.ink}">${escape(head)}</text>${panels.map(panel).join('')}${notes}</svg>`;
  const words = shown.map(
    ({ name, results }) =>
      `${name}: ${panels.map((test) => `${test} ${results.find((entry) => entry.test === test)?.score ?? 'no result'}`).join(', ')}`
  );
  return {
    id: newId('media'),
    kind: 'image',
    url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
    width: WIDTH,
    height: HEIGHT,
    alt: `Bar chart in percent. ${words.join('. ')}`,
    provenance: 'simulated'
  };
}

/**
 * The chart a maker puts under the news of its own model. Nobody draws one in which the new model stands lowest
 * everywhere: then it stands next to those it can stand next to, or the news goes out without a chart.
 */
export function launchChart(model: LabModel): MediaItem | undefined {
  if (!model.results?.length) return undefined;
  const own = compared(model);
  const usual = comparedWith(model);
  const equals = comparedWith(model, 9)
    .filter((other) => ahead([own, other]))
    .map((other) => ({ ...other, must: false }));
  const others = [usual, equals.slice(0, 2), equals.slice(0, 1)].find(
    (list) => !list.length || ahead([own, ...list])
  );
  return others?.length || !usual.length
    ? resultsChart({
        models: [own, ...(others ?? [])],
        brand: labEntry(model.labId)?.brand ?? '',
        credit: rowsCredit()
      })
    : undefined;
}
