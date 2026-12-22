import type { Component, Flight, Props, Value } from '../flight';
import { barChart, type Bar, type BarChart, type Part } from './bars';
import { BARS, evaluationParts, pick, POINTS, type BarSpec, type PartSpec, type PointSpec } from './charts';
import { lighter } from './colors';
import { write } from './numbers';
import { pointChart } from './points';
import { axisList, radarChart, type Outline } from './radar';
import { isRecord, isShown, numberAt, recordsIn, slug, textAt, type Entry, type Sources } from './sources';

/** A chart with the words that belong around it. */
export interface Drawing {
  kind: 'bars' | 'points' | 'radar';
  title: string;
  link?: string;
  subtitle: string;
  /** `of` says what an entry stands for: 'color:#cc785c', 'lab:Anthropic', 'part:2', 'model:claude-opus-5-6'. */
  legend: { label: string; color: string; of: string }[];
  /** Which list of models this is, and how many of them are there to begin with. */
  from: keyof Sources;
  /** Some of its bars stand for a model without a public API. */
  checkered?: boolean;
  html: string;
  /** What the lines between points stand for. */
  lines?: string[];
  /** What belongs under the chart. */
  below?: string;
}
type Words = { [K in 'title' | 'link' | 'subtitle']: Drawing[K] };

const NAMES: Record<string, string> = {
  artificialAnalysis: 'Artificial Analysis',
  intelligenceIndexLongName: 'Artificial Analysis Intelligence Index',
  intelligenceIndexName: 'Intelligence Index'
};
const filled = (text: string): string =>
  text.replace(/\{(\w+)\}/g, (all, name: string) => NAMES[name] ?? all);

/** The grey the legend shows for a part, which every lab has in its own colour. */
const grey = (tone: number): string => `#${(0x50 + 0x20 * tone).toString(16).repeat(3)}`;
const toned = (color: string, tone: PartSpec['tone']): string =>
  typeof tone === 'string' ? tone : tone ? lighter(color, 5 * tone) : color;

/** Radar axes, clockwise from the top. */
const TRAITS = [
  'expressiveness',
  'organization',
  'informativeness',
  'transparency',
  'warmth',
  'conviction',
  'imagination',
  'slop'
];

export const barOf = (entry: Entry, value: number, label: string): Bar => ({
  model: entry.model,
  name: entry.name,
  href: entry.href,
  logos: entry.logos,
  color: entry.color,
  pattern: entry.pattern,
  hidden: !isShown(entry),
  value,
  label
});

type BarsSpec = Omit<BarSpec, 'title' | 'subtitle' | 'parts'> & { parts?: PartSpec[] };
/** The bars of a list of models: those the page has a number for, in the order of the chart. */
export function barsOf(entries: Entry[], spec: BarsSpec, words?: Value): Bar[] {
  const sign = spec.order === 'shortest first' ? 1 : -1;
  return entries
    .flatMap((entry) => {
      const value = pick(entry.record, spec.value);
      if (value === undefined) return [];
      const color = spec.group?.(entry.record).color ?? entry.color;
      const parts = spec.parts?.map((part): Part => {
        const size = pick(entry.record, part.value);
        const label = size === undefined ? '' : write[spec.partLabel ?? spec.label](size);
        return { value: size ?? 0, label, color: toned(color, part.tone) };
      });
      // Parts that do not add up would say something else than the number above them.
      const all = parts?.reduce((sum, part) => sum + part.value, 0) ?? value;
      if (!spec.grouped && Math.abs(all - value) > value / 50) return [];
      const name = spec.name?.(entry) ?? entry.name;
      const other =
        entry.record.isRouter === undefined ? undefined : textAt(entry.record, 'agentCreator.color');
      const note = spec.note?.(entry, words);
      return [{ ...barOf(entry, value, write[spec.label](value)), name, color, other, parts, note }];
    })
    .sort((a, b) => sign * (a.value - b.value));
}

/** On the page of a model all the others step back. */
export function stepBack(bars: Bar[], entries: Entry[], focus: Value | undefined): Bar[] {
  if (!Array.isArray(focus) || !focus.length) return bars;
  const near = new Set(entries.filter(({ id }) => focus.includes(id)).map(({ model }) => model));
  return bars.map((bar) => ({ ...bar, faded: !near.has(bar.model) }));
}

const labLegend = (entries: Entry[]): Drawing['legend'] =>
  [...new Map(entries.map(({ lab, color }) => [lab, color]))].map(([label, color]) => ({
    label,
    color,
    of: `lab:${label}`
  }));

/** What a component of the page draws, as far as the page brings the numbers for it. */
export function painter(flight: Flight, sources: Sources): (component: Component) => Drawing | undefined {
  const components = flight.components();
  const propsOf = ({ props }: Component): Props => {
    const { selector: _, children: __, ...rest } = props;
    const read = flight.read(rest);
    return isRecord(read) ? read : {};
  };

  const evaluations = (entries: Entry[]): PartSpec[] => {
    const path = 'metricLabels.intelligence.intelligenceIndexDescription';
    const description = components
      .map(({ props }) => textAt(flight.read(props.messages), path))
      .find(Boolean);
    const slugs = entries
      .map(({ record }) => {
        const cost = record.intelligenceIndexCostPerTask;
        return isRecord(cost)
          ? recordsIn(cost.evaluations).map((evaluation) => textAt(evaluation, 'slug'))
          : [];
      })
      .find((list) => list.length);
    return evaluationParts(description ?? '', slugs ?? []);
  };

  /** The names of measures, which one part of the page brings along for the others. */
  const shared = new Map<string, string>();
  const elsewhere = (what: string): string => {
    if (!what.startsWith('metricLabels.')) return '';
    if (!shared.has(what))
      shared.set(
        what,
        components.map(({ props }) => textAt(flight.read(props.messages), what)).find(Boolean) ?? ''
      );
    return shared.get(what)!;
  };

  const paint = (component: Component): Drawing | undefined => {
    const name = component.name.replace(/^(Home|Language)(?=[A-Z])/, '');
    const props = propsOf(component);
    const say = (what: string): string =>
      filled(textAt(props.messages, what) || textAt(props, what) || elsewhere(what) || what);
    const focus = [props.focusModelIds, props.focusIds].find(Array.isArray) as string[] | undefined;
    const isFaded = ({ id }: Entry): boolean => !!focus?.length && !focus.includes(id);
    const around = (spec: Pick<BarSpec, 'title' | 'link' | 'subtitle'>): Words => ({
      title: say(spec.title),
      link: component.name.startsWith('Home') ? spec.link : undefined,
      subtitle: spec.subtitle.map(say).join(' · ')
    });

    const bars = (spec: BarSpec): Drawing | undefined => {
      const from = spec.from ?? 'models';
      const entries = sources[from];
      const parts = spec.parts === 'evaluations' ? evaluations(entries) : spec.parts;
      const list = stepBack(barsOf(entries, { ...spec, parts }, props.messages), entries, focus);
      const shown = list.filter((bar) => !bar.hidden);
      if (!shown.length || parts?.length === 0) return undefined;
      const kind: BarChart['kind'] = spec.grouped ? 'grouped' : parts ? 'stacked' : 'plain';
      const legend = new Map<string, Drawing['legend'][number]>();
      if (spec.group)
        for (const bar of shown) {
          const { label, color } = spec.group(entries.find((entry) => entry.model === bar.model)!.record);
          legend.set(label, { label: say(label), color, of: `color:${color}` });
        }
      const pieces = (parts ?? []).map(({ label, tone }, i) => ({
        label: say(label),
        color: typeof tone === 'string' ? tone : grey(tone),
        of: `part:${i}`
      }));
      return {
        kind: 'bars',
        ...around(spec),
        from,
        legend: [...legend.values(), ...(spec.grouped ? pieces : pieces.toReversed())],
        checkered: shown.some((bar) => bar.pattern),
        html: barChart({
          bars: list,
          kind,
          from,
          format: spec.label,
          partFormat: spec.partLabel,
          names: pieces.map(({ label }) => label),
          exact: spec.exact,
          tip: textAt(props.messages, spec.tip ?? ''),
          namesLabs: spec.namesLabs
        })
      };
    };

    const points = (spec: PointSpec): Drawing | undefined => {
      const from = spec.from ?? 'models';
      const entries = sources[from];
      const placed = entries.flatMap((entry) => {
        const [x, y] = [pick(entry.record, spec.x.value), pick(entry.record, spec.y.value)];
        if (x === undefined || y === undefined || (spec.x.log && x <= 0) || (spec.y.log && y <= 0)) return [];
        return [{ entry, x, y }];
      });
      const shown = placed.filter(({ entry }) => isShown(entry));
      if (!shown.length) return undefined;
      const sign = spec.best.startsWith('top') ? -1 : 1;
      const named = spec.ranked ? shown.toSorted((a, b) => sign * (a.y - b.y)) : shown;
      const lines = recordsIn(props.connectedLines).flatMap(({ ids, label }) => {
        const models = shown.filter(({ entry }) => Array.isArray(ids) && ids.includes(entry.id));
        return models.length > 1
          ? [{ label: String(label), models: models.map(({ entry }) => entry.model) }]
          : [];
      });
      const chosen = entries.filter(isShown).length;
      const missing = chosen - shown.length;
      return {
        kind: 'points',
        ...around(spec),
        from,
        legend: labLegend(named.map(({ entry }) => entry)),
        lines: lines.map(({ label }) => label),
        below:
          from === 'safety' && missing
            ? `<div class="mt-5"><p data-aa-missing class="text-xs text-neutral-500">Only ${shown.length} of ${chosen} models shown: Intelligence Index scores aren't available for ${missing} model${missing > 1 ? 's' : ''}.</p></div>`
            : undefined,
        html: pointChart({
          points: placed.map(({ entry, x, y }) => {
            const { model, name, href, color, lab } = entry;
            return { model, name, href, color, lab, x, y, faded: isFaded(entry), hidden: !isShown(entry) };
          }),
          from,
          x: { ...spec.x, title: say(spec.x.title) },
          y: { ...spec.y, title: say(spec.y.title) },
          best: spec.best,
          lines: lines.map(({ models }) => models)
        })
      };
    };

    /** Tasks solved at the bottom of a column, tasks the model refused at the top, and in between those it failed. */
    const outcomes = (): Drawing | undefined => {
      const list = sources.cyber.flatMap((entry): Bar[] => {
        const score = numberAt(entry.record, 'score');
        const refused = numberAt(entry.record, 'refusalRate');
        if (score === undefined || refused === undefined) return [];
        const { color } = entry;
        const solved = score / 100;
        const label = write.percent(solved);
        const failed = Math.max(0, 1 - solved - refused);
        const parts: Part[] = [
          { value: solved, label, color },
          { value: failed, label: '', color, look: 'pale' },
          { value: refused, label: write.percent(refused), color, look: 'hatched' }
        ];
        return [{ ...barOf(entry, solved, label), parts }];
      });
      if (!list.length) return undefined;
      return {
        kind: 'bars',
        title: 'Artificial Analysis Cyber Index',
        subtitle: say('metricLabels.cyberIndex.cyberIndexDescription'),
        from: 'cyber',
        legend: [
          { label: 'Successes', color: '', of: 'part:0' },
          { label: 'Safety blocks', color: '', of: 'part:2' }
        ],
        html: barChart({
          bars: list.sort((a, b) => b.value - a.value),
          kind: 'share',
          from: 'cyber',
          format: 'percent',
          names: ['Successes', 'Failures', 'Safety blocks']
        })
      };
    };

    const personality = (): Drawing | undefined => {
      const outlines = sources.personality.flatMap((entry): Outline[] => {
        const values = TRAITS.map((trait) => numberAt(entry.record, `personalitybench.indexScores.${trait}`));
        if (values.some((value) => value === undefined)) return [];
        const { model, name: label, color } = entry;
        return [{ model, name: label, color, values: values as number[], faded: isFaded(entry) }];
      });
      if (!outlines.length) return undefined;
      const axes = TRAITS.map((trait) => ({
        label: say(`indexes.${trait}.label`),
        href: `/evaluations/aa-personalitybench/indexes/${trait}`
      }));
      return {
        kind: 'radar',
        title: say('charts.indexRadar.title'),
        subtitle: say('charts.indexRadar.subtitle'),
        from: 'personality',
        legend: outlines.map(({ model, name: label, color }) => ({ label, color, of: `model:${model}` })),
        html: radarChart({ axes, outlines, from: 'personality' }),
        below: axisList(axes)
      };
    };

    const capability = textAt(props, 'capability');
    if (name in BARS) return bars(BARS[name]);
    if (name in POINTS) return points(POINTS[name]);
    if (name === 'CyberIndexTaskOutcomeStackedBarChart') return outcomes();
    if (name === 'PersonalityIndexRadarChart') return personality();
    if (name === 'CapabilityIndexSimpleBarChart')
      return bars({
        from: 'capabilities',
        title: `Artificial Analysis ${say(`config.${capability}.name`)}`,
        subtitle: ['subtitle'],
        link: `/indexes/${slug(say(`config.${capability}.shortName`))}`,
        value: `capabilities.${capability}`,
        label: 'whole',
        order: 'highest first'
      });
    return undefined;
  };
  // A chart behind a tab comes up twice: with all of the page, and with its tab.
  const painted = new Map<Props, Drawing | undefined>();
  return (component) => {
    if (!painted.has(component.props)) painted.set(component.props, paint(component));
    return painted.get(component.props);
  };
}
