import { labEntry } from '../../race/labs';
import { leaderboard, placeOf } from '../../race/board';
import type { TestSite } from './site';

/** Arena is a page of this phone: the published ratings of real people, and the models of this world among them. */
export const arena: TestSite = {
  id: 'arena',
  host: 'arena.ai',
  name: 'Arena',
  url: 'https://arena.ai/leaderboard/text',

  async test(model, at) {
    const { elo, votes } = placeOf(model, 'overall', at);
    // Without the published ratings there is nothing to place it among.
    const others = leaderboard().filter((entry) => entry.model.id !== model.id);
    if (others.length < 8 || !votes) return null;
    return { place: 1 + others.filter((entry) => entry.elo > elo).length };
  },

  report(model, { at, place }) {
    const { elo, low, high, votes } = placeOf(model, 'overall', at);
    return {
      title: `${model.name} enters the Text Arena at number ${place}`,
      facts: `${model.name} by ${labEntry(model.labId)?.name} is on the text leaderboard of Arena: number ${place} with ${elo} points (between ${low} and ${high}) after ${votes.toLocaleString('en-US')} blind votes. The rating is preliminary until more votes are in.`
    };
  }
};
