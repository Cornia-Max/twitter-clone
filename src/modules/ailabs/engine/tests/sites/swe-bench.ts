import { MAKERS, newsAbout } from '../../race/artificial-analysis';
import { labEntry } from '../../race/labs';
import { asResults, isoDay, measured } from './results';
import type { PageEdit } from '@/contracts/sites';
import type { TestSite } from './site';

const NAME = 'SWE-bench';
const TEST = 'SWE-bench Verified';
/** The agent of the site's own people, with which every handed-in model is run the same way. */
const AGENT = 'mini-SWE-agent';

/** Nobody there looks for new models: a maker hands one in, and its run is checked. */
export const sweBench: TestSite = {
  id: 'swe',
  host: 'swebench.com',
  name: NAME,
  url: 'https://www.swebench.com/',

  async test(model, at) {
    const scores = measured(model, NAME, at, [TEST]);
    return scores[TEST] === undefined ? null : { scores };
  },

  report(model, { at, scores = {} }) {
    return {
      title: `${model.name} joins the ${TEST} leaderboard`,
      facts: `${labEntry(model.labId)?.name} handed in ${model.name}. With ${AGENT} it resolves ${scores[TEST]}% of the tasks of ${TEST}.`,
      results: asResults(scores, NAME, at)
    };
  },

  pages(listed) {
    const edits = listed.flatMap(({ model, found }): PageEdit[] => {
      const score = found.scores?.[TEST];
      if (score === undefined) return [];
      const maker = MAKERS[model.labId];
      const text = (selector: string, value: string) => ({ selector, op: 'text' as const, value });
      const remove = (selector: string) => ({ selector, op: 'remove' as const, value: '' });
      // A row of the same kind, so that nothing in it claims what is not true of this model.
      const like = `:has(a):not(:has(.model-effort, .model-tag-verified))${model.openWeights ? ':has(.model-tag-open)' : ':not(:has(.model-tag-open))'}`;
      const both = [
        text('.model-name', model.name),
        text('.agent-name', AGENT),
        text('.resolved-value', score.toFixed(2)),
        maker
          ? { selector: '.org-logo', op: 'image' as const, value: maker.logo, alt: maker.name }
          : remove('.org-logo'),
        text('.label-date', isoDay(found.at))
      ];
      return [
        {
          selector: `#board-Verified-mini tbody tr${like}`,
          op: 'copy',
          value: '',
          // What the run cost, its protocol and the version of the agent are not known.
          inside: [...both, remove('.number'), remove('.centered-text a'), text('td:last-child span', '-')]
        },
        {
          selector: `#board-Verified tbody tr${like}:has(.org-logo)`,
          op: 'copy',
          value: '',
          inside: [...both, { selector: '.centered-text a', op: 'link', value: newsAbout(model) }]
        }
      ];
    });
    return edits.length ? [{ path: '/', edits }] : [];
  }
};
