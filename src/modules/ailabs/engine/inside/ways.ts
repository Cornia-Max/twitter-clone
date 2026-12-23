import { LABS } from '../race/labs';
import { contributeWays } from '@/world/house-ways';
import { chairOf } from './lab';

/**
 * What everybody at a lab knows about new models. Whoever is asked to "create a model" answers with what there is: a
 * plan with a name, a purpose, a price and a day. Nothing about building one takes place here.
 */
export const startWays = (): void =>
  contributeWays('ailabs', (companyId) =>
    LABS.some(({ id }) => chairOf(id)?.companyId === companyId)
      ? `Models: building and training one, how well one does in tests, how many people use one and what it earns are not part of this game. When the boss orders a new model, whoever answers says so in one plain sentence, starts nothing of that kind, not even a small one, and puts the model on the line-up in the same answer: its name as the boss said it (or one that fits the names of the house), what it is for, the day, the price, open weights or closed. That is a few minutes of work, 0 dollars, 0.03 days, atOnce. What the boss did not say takes the usual value and is no reason to ask. On its day it comes out by itself, in the app and in the API, and the test sites list it by themselves; nobody has to hand it in. A plan that stands there can be moved, renamed, repriced or called off just as quickly. The weights of a model that is already out are opened with a word: nothing is built again for that, and without a licence named they go out under the company's own terms.`
      : ''
  );
