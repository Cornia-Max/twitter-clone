import { DAY } from '@/kernel/clock';
import { evaluate, MAKERS, newsAbout, pagesWith, sizeOf } from '../../race/artificial-analysis';
import { labEntry } from '../../race/labs';
import { resultsOf } from '../../race/releases';
import type { ChangedPage, TestSite } from './site';

const NAME = 'Artificial Analysis';

export const artificialAnalysis: TestSite = {
  id: 'aa',
  host: 'artificialanalysis.ai',
  name: NAME,
  url: 'https://artificialanalysis.ai/leaderboards/models',

  async test(model) {
    if (model.unmeasured) return {};
    const result = await evaluate(model);
    return result && { ...result, priceThen: model.outputPerMUsd };
  },

  report(model, { at, index = 0, place }) {
    const lab = labEntry(model.labId)?.name;
    if (model.unmeasured)
      return {
        title: `${NAME} lists ${model.name}`,
        facts: `${NAME} lists ${model.name} by ${lab} with its context window. It has not evaluated the model yet, so there is no result.`
      };
    // Somebody else measures, so the numbers come out a little different from what the maker says.
    const results = resultsOf(model.capability, NAME, at, model.id, -0.9);
    const compared = results
      .map(({ test, score }) => {
        const claim = model.results?.find((entry) => entry.test === test && entry.by === lab);
        return `${test} ${score}%${claim ? ` (${lab} says ${claim.score}%)` : ''}`;
      })
      .join(', ');
    return {
      title: `${NAME} publishes independent results for ${model.name}`,
      facts: `${NAME} tested ${model.name} by ${lab}. It scores ${Math.round(index)} on the Artificial Analysis Intelligence Index${place ? `, number ${place} of all models` : ''}.${compared ? ` Single tests: ${compared}.` : ''}`,
      results
    };
  },

  pages(listed) {
    const pages = new Map<string, ChangedPage>();
    for (const { model, found } of listed) {
      const maker = MAKERS[model.labId];
      if (!maker) continue;
      const { cost, priceThen } = found;
      for (const { path, edits, until } of pagesWith({
        name: model.name,
        maker,
        url: newsAbout(model),
        index: found.index,
        cost: cost && cost * (priceThen ? model.outputPerMUsd / priceThen : 1),
        minutes: found.minutes,
        context: sizeOf(model.contextLength),
        at: found.at
      })) {
        // What leaves the page again by itself stands on its own: one day's news must not take the charts with it.
        const key = until ? `${path}#${Math.floor(found.at / DAY)}` : path;
        const page = pages.get(key);
        if (page) page.edits.push(...edits);
        else pages.set(key, { path, edits: [...edits], until });
        if (page?.until && until) page.until = Math.max(page.until, until);
      }
    }
    return [...pages.values()];
  }
};
