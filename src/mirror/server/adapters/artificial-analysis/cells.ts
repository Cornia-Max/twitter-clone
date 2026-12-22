import type { BarSpec, Pick } from './charts';
import { percent, whole } from './numbers';
import { numberAt } from './sources';

/* The small charts of a page that shows many benchmarks at once, by where their headings lead. */

type Cell = { [K in 'value' | 'label']: BarSpec[K] };

const share = (value: Pick): Cell => ({ value, label: percent });
const points = (value: Pick): Cell => ({ value, label: whole });

const EVALUATIONS: Record<string, Cell> = {
  'aa-briefcase': points(
    (record) => numberAt(record, 'briefcaseElo') ?? numberAt(record, 'briefcaseBreakdown.overall.elo')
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
  'gdpval-aa': points('gdpval'),
  'aa-3d': points('aa3dElo'),
  'code2video-aa': points('code2videoElo'),
  'critpt-v2?critpt-subset=hard': share('critptAgenticHard'),
  'mlcr-aa': share('mlcrOverall'),
  'mmmu-pro': share('mmmuPro')
};
const accuracy = share('omniscienceAccuracy');
const honesty = share((record) => {
  const rate = numberAt(record, 'omniscienceHallucinationRate');
  return rate === undefined ? undefined : 1 - rate;
});

const camel = (slug: string): string => slug.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase());

export function cellOf(href: string, title: string): Cell | undefined {
  const [, kind, name] = /^\/(evaluations|indexes)\/(.+)$/.exec(href) ?? [];
  if (kind === 'indexes') return points(`capabilities.${camel(name)}`);
  if (name === 'omniscience')
    return /non-hallucination/i.test(title) ? honesty : /accuracy/i.test(title) ? accuracy : undefined;
  const trait = /^aa-personalitybench\/indexes\/([\w-]+)$/.exec(name ?? '')?.[1];
  if (trait) return points(`personalitybench.indexScores.${camel(trait)}`);
  return Object.hasOwn(EVALUATIONS, name ?? '') ? EVALUATIONS[name] : undefined;
}
