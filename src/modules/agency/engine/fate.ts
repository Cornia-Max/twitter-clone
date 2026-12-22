import type { Actor } from '@/contracts/actors';
import type { Rng } from '@/kernel/rng';
import type { Sector } from '@/world/orgs';

export const FUNNY = 'something odd and funny';

/**
 * Left to themselves, minds find that everything takes its course. Life does not ask: it brings money trouble to one and
 * a rival to the next. Which side it comes from is chance; what it is and what they make of it is theirs.
 */
const PERSON = [
  'money',
  'their work',
  'family',
  'a neighbour',
  'something that broke',
  'a friend',
  'a bargain',
  'something in the news',
  'a quarrel',
  'a joke that has to get out',
  'their body',
  'a plan of their own',
  'love',
  'an authority',
  'a bill',
  'their hobby'
];
const COMPANY = [
  'a rival',
  'a customer they are about to lose',
  'a customer they want',
  'a mistake of their own',
  'costs and prices',
  'somebody who quits or is hired',
  'a quarrel inside the house',
  'a supplier or partner',
  'a product that is ready',
  'a product that is late',
  'something nobody uses any more',
  'the law',
  'something that broke down',
  'a promise that comes due',
  'a customer who has had enough',
  'an offer to buy or to be bought',
  FUNNY
];
const OFFICE = [
  'a rule in draft',
  'a permit or licence',
  'a programme and its money',
  'a complaint on the desk',
  'a mistake of their own',
  'a deadline that passed',
  'another authority',
  'a company that did not answer',
  'a report',
  'something in the news'
];
const NEWSROOM = [
  'a document somebody sent in',
  'a company that does not call back',
  'a correction',
  'a rival who was faster',
  'readers who are angry',
  'an investigation that gets on',
  'subscriptions and advertising'
];

export function fateOf({ kind }: Actor, sector: Sector | undefined, random: Rng): string {
  if (kind !== 'org' && kind !== 'service') return random.pick(PERSON);
  if (sector === 'government' || sector === 'regulator') return random.pick(OFFICE);
  return random.pick(sector === 'media' ? NEWSROOM : COMPANY);
}
