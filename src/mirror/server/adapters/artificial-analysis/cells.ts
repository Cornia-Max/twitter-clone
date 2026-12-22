import type { Props } from '../flight';
import type { BarSpec, Pick } from './charts';
import { write, type Format } from './numbers';
import { numberAt } from './sources';

/* The small charts of a page that shows many benchmarks at once, by where their headings lead. */

interface Cell {
  value: Pick;
  label: Format;
  note?: BarSpec['note'];
  /** The site does not mark models without a public API here. */
  unmarked?: boolean;
}

const share = (value: Pick): Cell => ({ value, label: 'percent' });
const points = (value: Pick): Cell => ({ value, label: 'whole' });

const first = (record: Props, paths: string[]): number | undefined =>
  paths.map((path) => numberAt(record, path)).find((value) => value !== undefined);
/** Scores that come out of comparisons have a range they lie in. Not every page has the same name for them. */
const rated = (score: string[], lower: string[], upper: string[]): Cell => ({
  ...points((record) => first(record, score)),
  note: ({ record }) => {
    const [low, high] = [first(record, lower), first(record, upper)];
    return low === undefined || high === undefined
      ? ''
      : `95% CI ${write.whole(low)} to ${write.whole(high)}`;
  }
});
const elo = (score: string, range = `${score}Interval`): Cell =>
  rated([score], [`${range}.lower`], [`${range}.upper`]);

const EVALUATIONS: Record<string, Cell> = {
  'aa-briefcase': rated(
    ['briefcaseElo', 'briefcaseBreakdown.overall.elo'],
    ['briefcaseEloInterval.lower', 'briefcaseBreakdown.overall.lower95ci'],
    ['briefcaseEloInterval.upper', 'briefcaseBreakdown.overall.upper95ci']
  ),
  'automationbench-aa': share('automationbenchPartialScore'),
  'terminal-bench-science': share('terminalBenchScience'),
  'frontiercode-2-0': share('frontiercode20'),
  frontierphysics: share('frontierphysics'),
  'hle-diamond': share('hleDiamond'),
  'gdp-pdf': share('gdpPdfAllPass'),
  'terminalbench-4-1': share('terminalBench41'),
  'aa-analyst-agent': share('analystAgent'),
  'harvey-lab-aa': share('harveyLab'),
  'vials-aa': share('vials'),
  mka: share('mkaClimbWsr'),
  'atlas-finance-aa': share('atlasFinance'),
  'gdpval-aa': elo('gdpval'),
  'aa-3d': elo('aa3dElo'),
  'code2video-aa': elo('code2videoElo'),
  'critpt-v2?critpt-subset=hard': share('critptAgenticHard'),
  'mlcr-aa': share('mlcrOverall'),
  'mmmu-pro': share('mmmuPro')
};
const accuracy = share('omniscienceAccuracy');
const honesty = share((record) => {
  const rate = numberAt(record, 'omniscienceHallucinationRate');
  return rate === undefined ? undefined : 1 - rate;
});

export const camel = (slug: string): string =>
  slug.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase());

export function cellOf(href: string, title: string): Cell | undefined {
  const [, kind, name] = /^\/(evaluations|indexes)\/(.+)$/.exec(href) ?? [];
  if (kind === 'indexes') return { ...points(`capabilities.${camel(name)}`), unmarked: true };
  if (name === 'omniscience')
    return /non-hallucination/i.test(title) ? honesty : /accuracy/i.test(title) ? accuracy : undefined;
  const trait = /^aa-personalitybench\/indexes\/([\w-]+)$/.exec(name ?? '')?.[1];
  if (trait)
    return elo(
      `personalitybench.indexScores.${camel(trait)}`,
      `personalitybench.indexIntervals.${camel(trait)}`
    );
  return Object.hasOwn(EVALUATIONS, name ?? '') ? EVALUATIONS[name] : undefined;
}
