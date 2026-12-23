import { newsAbout } from '../../race/artificial-analysis';
import { labEntry } from '../../race/labs';
import { asResults, isoDay, measured } from './results';
import type { TestSite } from './site';

const NAME = 'Epoch AI';
/** The tests it runs itself, by the page of its hub. */
const PAGES: Record<string, string> = {
  'GPQA Diamond': '/benchmarks/gpqa-diamond',
  'FrontierMath Tiers 1–3': '/benchmarks/frontiermath-tiers-1-3-v2',
  'SWE-bench Verified': '/benchmarks/swe-bench-verified'
};

/** Its index over all tests has no source for a model of this world, so only the single tests list it. */
export const epoch: TestSite = {
  id: 'epoch',
  host: 'epoch.ai',
  name: NAME,
  url: `https://epoch.ai${PAGES['GPQA Diamond']}`,

  async test(model, at) {
    const scores = measured(model, NAME, at, Object.keys(PAGES));
    return scores['GPQA Diamond'] === undefined ? null : { scores };
  },

  report(model, { at, scores = {} }) {
    const all = Object.entries(scores).map(([test, score]) => `${test} ${score}%`);
    return {
      title: `${NAME} adds ${model.name} to its benchmarking hub`,
      facts: `${NAME} ran its own tests on ${model.name} by ${labEntry(model.labId)?.name}: ${all.join(', ')}. It has no Epoch Capabilities Index yet.`,
      results: asResults(scores, NAME, at)
    };
  },

  pages(listed) {
    return Object.entries(PAGES).flatMap(([test, path]) => {
      const edits = listed.flatMap(({ model, found }) => {
        const score = found.scores?.[test];
        if (score === undefined) return [];
        const text = (part: string, value: string) => ({
          selector: `[data-part="${part}"]`,
          op: 'text' as const,
          value
        });
        return [
          {
            selector: '.mirror-epoch tr[data-result]',
            op: 'copy' as const,
            value: '',
            inside: [
              text('name', model.name),
              { selector: '[data-part="name"]', op: 'link' as const, value: newsAbout(model) },
              text('org', labEntry(model.labId)?.name ?? ''),
              text('date', isoDay(model.releasedAt)),
              text('score', `${score}%`)
            ]
          }
        ];
      });
      return edits.length ? [{ path, edits }] : [];
    });
  }
};
