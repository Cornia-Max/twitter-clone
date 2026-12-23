import { contributeKnowledge, onTheWayOut } from '@/brain/knowledge';
import { belongsToPlayer } from '../lookup';
import { startAfter } from './after';
import { publicLines, throughTheDoor } from './door';
import { stories } from './state';
import { startTips } from './tip';
import { same, startSides } from './who';
import type { Unsubscribe } from '@/contracts/common';

/*
 * What the player says is true in this world. ./read takes it down, ./door lets everybody know what they can know, ./after
 * and ./tip let something come of it, ./marks keeps what is written here from passing for real anywhere else.
 */

export {
  cameOut,
  changed,
  endStory,
  forget,
  goOn,
  headlinesOf,
  inShort,
  makeTrue,
  neverHappened,
  partyNamed
} from './after';
export { storyIn, whatAFileIsWorth } from './check';
export { publicLines, throughTheDoor, touches } from './door';
export { plainlyNot } from './limits';
export { harmlessText, isMarked, LINE, marked, TAG, unmarked, WHO } from './marks';
export type { ProofKind } from './marks';
export { readStory } from './read';
export type { Outcome } from './read';
export { editStory, EMPTY, holds, isOut, stories, storyOf } from './state';
export type { Came, Counted, Draft, Fact, Known, Party, Proof, Reading, Story } from './state';
export { broughtProof, finished, FOLDER, KINDS, saveProof, writeProof } from './write';

export function startStories(): Unsubscribe {
  startSides();
  onTheWayOut(throughTheDoor);
  contributeKnowledge('story', publicLines);
  // What is only true in here is not typed into a search engine out there.
  const stopKeeping = belongsToPlayer('story', () =>
    stories
      .get()
      .items.flatMap(({ title, parties, witness, calls }) => [
        title,
        witness?.name,
        ...parties.filter(({ real, kind }) => !real && kind !== 'player').map(({ name }) => name),
        ...calls.filter(
          (word) => word.includes(' ') && !parties.some(({ name, real }) => real && same(name, word))
        )
      ])
  );
  const stops = [stopKeeping, ...startAfter(), ...startTips()];
  return () => stops.forEach((stop) => stop());
}
