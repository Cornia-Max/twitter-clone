import { newsAbout } from '../../race/artificial-analysis';
import { labEntry } from '../../race/labs';
import { asResults, isoDay, measured } from './results';
import type { PageEdit } from '@/contracts/sites';
import type { TestSite } from './site';

const NAME = 'ARC Prize';
const TEST = 'ARC-AGI-2';
const MEDIA = 'https://arcprize.org/media/images';
/** The pictures its own cards use. */
const LOGOS: Record<string, string> = {
  anthropic: 'model-logos/claude.svg',
  openai: 'provider-logos/openai.svg',
  google: 'model-logos/gemini.svg',
  xai: 'model-logos/grok.svg',
  meta: 'provider-logos/meta-glyph.svg',
  deepseek: 'provider-logos/deepseek-glyph.svg',
  mistral: 'model-logos/mistral.svg',
  qwen: 'model-logos/qwen.svg',
  moonshot: 'model-logos/kimi.svg',
  nvidia: 'provider-logos/nvidia.svg',
  zai: 'provider-logos/zai.svg',
  minimax: 'model-logos/minimax.svg'
};

const column = (name: string): string => `[data-effort-column="${name}"]`;
const MAIN = 'v2_Semi_Private';
/** Tests this world has no result for. The card says so the way the site does. */
const UNKNOWN = ['v1_Semi_Private', 'v3_Semi_Private', 'adapter'];
/** A card that has everything, so that nothing is missing in its copy. */
const CARD = `.leaderboard-cards [data-model-key]${[MAIN, ...UNKNOWN].map((name) => `:has(${column(name)} button)`).join('')}`;

export const arcPrize: TestSite = {
  id: 'arc',
  host: 'arcprize.org',
  name: NAME,
  url: 'https://arcprize.org/leaderboard',

  async test(model, at) {
    const scores = measured(model, NAME, at, [TEST]);
    return scores[TEST] === undefined ? null : { scores };
  },

  report(model, { at, scores = {} }) {
    return {
      title: `${NAME} verifies ${model.name} on ${TEST}`,
      facts: `${NAME} tested ${model.name} by ${labEntry(model.labId)?.name} on the semi-private set of ${TEST}: ${scores[TEST]}%. It was not run on ARC-AGI-1 and ARC-AGI-3.`,
      results: asResults(scores, NAME, at)
    };
  },

  pages(listed) {
    const edits = listed.flatMap(({ model, found }): PageEdit[] => {
      const score = found.scores?.[TEST];
      if (score === undefined) return [];
      const logo = LOGOS[model.labId];
      const text = (name: string, value: string) => ({
        selector: `${column(name)} [data-result-text]`,
        op: 'text' as const,
        value
      });
      const remove = (selector: string) => ({ selector, op: 'remove' as const, value: '' });
      return [
        {
          selector: CARD,
          op: 'copy',
          value: '',
          inside: [
            { selector: '.leaderboard-model-name', op: 'text', value: model.name },
            text('release-date', isoDay(model.releasedAt)),
            logo ? { selector: 'img', op: 'image', value: `${MEDIA}/${logo}`, alt: '' } : remove('img'),
            text(MAIN, `${score}%`),
            { selector: `${column(MAIN)} a`, op: 'link', value: newsAbout(model) },
            ...UNKNOWN.map((name) => text(name, '—')),
            // The buttons are the medals of the model the card belongs to.
            ...[MAIN, ...UNKNOWN].map((name) => remove(`${column(name)} button`))
          ]
        }
      ];
    });
    return edits.length ? [{ path: '/leaderboard', edits }] : [];
  }
};
