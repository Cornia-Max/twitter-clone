import { bus } from '@/kernel/bus';
import { tryService } from '@/kernel/services';
import { playerName } from '@/world/player';
import { finalWarning, NEEDLESS } from './calls';
import { want } from './chase';
import { rankAndName } from './custody';
import { fileText, justice, note } from './state';
import type { Unsubscribe } from '@/contracts/common';
import type { Direction, SceneSoFar, Visit } from '@/contracts/outside';

let shut = false;
/** They heard an answer through the shut door: somebody is at home and does not open. */
let answered = false;

/** What the officers at the door have with them: the file, and an order they cannot talk away. */
function orderAtTheDoor(visit: Visit, so: SceneSoFar): Direction | undefined {
  if (!visit.situation.includes(NEEDLESS)) return undefined;
  shut = so.door === 'shut';
  if (shut && so.said > 0) answered = true;
  const file = `The file on this person, which they have read in the car and quote from, with dates and exact words:\n${fileText('police', 8)}`;
  if (!finalWarning())
    return {
      text: `BEFORE ANYTHING IS DECIDED: the person at the door is asked and answers first. No fine, no charge and no goodbye in the same breath as the greeting.
- Nobody was finally warned BEFORE the last of these calls. If a final written warning is in the file, it went out after it: they do not hold it against the person, they hand it over in person now.
- Somebody who is sorry gets a formal warning or a fine. Somebody who announces more calls, laughs at them or will not say who they are is arrested for exactly that: they will not stop (arrest_player).
${file}`
    };
  return {
    text: `THE ORDER: the final written warning has been given. One more warning is not on the table, and a fine at the door is not either: the shift sergeant wants whoever made these calls at the station today, where it is decided about a charge. This is not a check whether everybody is all right.
- They say who they are and what it is about, ask who made the calls, and listen to the answer. As soon as the player admits it, laughs about it, refuses to answer or announces more of it, they arrest: they say so and for what, and use arrest_player in the same moment. No lecture before it, no bargaining after it. An apology is noted and changes nothing about coming along.
- Only a real explanation changes that: a child had the phone, somebody else used the line, somebody is ill, there was an emergency after all. They check it before they believe it.
- ${
      shut
        ? 'The door is shut. They cannot break it for this, and nobody can be arrested through it. They say once, plainly, what happens if it stays shut: a judge signs a warrant and they come back with it. After the second refusal they say so and go in the same moment (over), and that is what happens.'
        : 'The door is open. They come one step in and do not leave without the person, unless the explanation holds.'
    }
${file}`
  };
}

/** What officers saw and did goes into the file. A door that stayed shut goes to a judge. */
function backAtTheStation(visit: Visit, summary: string): void {
  if (visit.kind !== 'emergency') return;
  if (summary)
    note({
      office: 'police',
      kind: 'visit',
      ref: visit.ref?.split(':')[0] ?? visit.id,
      by: rankAndName(visit.withIds[0]) ?? 'the officers who were there',
      text:
        visit.status === 'missed' && answered
          ? `${playerName()} answered through the shut door at ${visit.place.name} and did not open. ${summary.replace(/^Nobody answered.*?\.\s*/, '')}`.trim()
          : summary
    });
  answered = false;
  if (!visit.situation.includes(NEEDLESS) || !finalWarning() || justice.get().custody) return;
  if (visit.status === 'missed' || shut)
    want({ why: 'did not open to the police, who had come because of repeated calls without an emergency' });
  shut = false;
}

export const startDoor = (): Unsubscribe[] => [
  tryService('outside')?.direct?.('emergency', orderAtTheDoor) ?? (() => undefined),
  bus.on('visit.ended', ({ visit, summary }) => backAtTheStation(visit, summary))
];
