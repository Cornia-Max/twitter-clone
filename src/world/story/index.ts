import { contributeKnowledge, onTheWayOut } from '@/brain/knowledge';
import { belongsToPlayer, keepsBack } from '../lookup';
import { startAfter } from './after';
import { publicLines, throughTheDoor } from './door';
import { ABOUT_IT, touches } from './match';
import { stories } from './state';
import { NOT_PRINTED, startTips } from './tip';
import { same, startSides } from './who';
import type { Unsubscribe } from '@/contracts/common';
import type { Story } from './state';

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
export { publicLines, throughTheDoor } from './door';
export { plainlyNot } from './limits';
export { harmlessText, isMarked, LINE, marked, TAG, unmarked, WHO } from './marks';
export { ABOUT_IT, touches } from './match';
export type { ProofKind } from './marks';
export { readStory } from './read';
export type { Outcome } from './read';
export { editStory, EMPTY, holds, isOut, stories, storyOf } from './state';
export type { Came, Counted, Draft, Fact, Known, Party, Proof, Reading, Story } from './state';
/** A newspaper had it and kept it to itself. */
export const keptQuiet = (story: Story): boolean => story.came.some(({ text }) => text.includes(NOT_PRINTED));
export { broughtProof, finished, FOLDER, KINDS, notInProof, saveProof, writeProof } from './write';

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
  const stopTelling = keepsBack('story', (text) =>
    stories.get().items.some((story) => touches(story, text) >= ABOUT_IT)
  );
  const stops = [stopKeeping, stopTelling, ...startAfter(), ...startTips()];
  return () => stops.forEach((stop) => stop());
}
