import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { persona } from '@/world/personas';
import { rememberActor } from '@/world/actors';
import { actorBase, homeOf } from './cast';
import { change, courtDay, enter } from './docket';
import { notifyPlayer, nudge, submit } from './filing';
import { recordOf } from './minds';
import { caseOf } from './state';
import type { Ability } from '@/contracts/actors';
import type { Ms, Unsubscribe } from '@/contracts/common';
import type { LegalCase } from '@/contracts/law';
import type { Visit } from '@/contracts/outside';

/* People from an authority at the player's door, with a badge and a list. */

const INSPECTION = 'law.inspection';

export async function inspect(file: LegalCase, wanted: string, now: Ms): Promise<string> {
  const outside = tryService('outside');
  const at = courtDay(now + 5 * DAY, 10, homeOf().timezone);
  if (!outside) {
    // Without a place to go to, they ask for the same things in writing.
    submit(file.id, 'plaintiff', {
      type: 'request',
      title: 'Request for information',
      text: wanted,
      at: now
    });
    return '';
  }
  const who = persona(`inspector:${file.id}`);
  const inspector = rememberActor({
    ...actorBase(who.id),
    id: `insp_${who.id}`,
    kind: 'persona',
    name: who.name,
    real: false,
    simulatable: true,
    handles: {},
    headline: `Inspector, ${file.plaintiff.name}`,
    occupation: `inspector at the ${file.plaintiff.name}`,
    voice: 'courteous, unhurried, writes everything down, comes back to what was not answered',
    age: who.age
  });
  const visit = outside.arrange({
    kind: INSPECTION,
    title: `Inspection by the ${file.plaintiff.name}`,
    place: await outside.nearest('office'),
    at,
    until: at + HOUR,
    withIds: [inspector.id],
    situation: `${inspector.name} inspects the premises of ${file.defendant.name} for the ${file.plaintiff.name}: ${wanted}. They ask to see things, note what they see and what they are not shown. They cannot decide the matter here.\n${recordOf(file, { room: 1800 })}`,
    ref: file.id
  });
  change(file.id, (draft) => void (draft.hearing = { mode: 'person', visitId: visit.id }));
  const entry = enter(file.id, {
    at: now,
    by: 'plaintiff',
    kind: 'notice',
    title: 'Notice of inspection',
    text: `Our inspectors will visit your premises on **${new Date(at).toLocaleString('en-US', { dateStyle: 'full', timeStyle: 'short', timeZone: homeOf().timezone })}**.\n\n${wanted}\n\nPlease make sure that somebody with authority is present. Refusing access is taken into account in the decision.`,
    unfiled: true
  });
  notifyPlayer(caseOf(file.id) ?? file, entry, now);
  return `The ${file.plaintiff.name} announced an inspection at ${file.defendant.name}.`;
}

function outcomes(visit: Visit): Ability[] {
  const file = caseOf(visit.ref);
  if (!file || file.stage === 'closed') return [];
  return [
    {
      id: 'note_a_finding',
      what: 'The inspector writes a finding into the report: what was seen, admitted or refused. text: one factual sentence.',
      run: ({ text = '' }) => {
        enter(file.id, {
          at: clock.now(),
          by: 'plaintiff',
          kind: 'minutes',
          title: 'Inspection finding',
          text,
          unfiled: true
        });
        return `The inspector noted: ${text}`;
      }
    }
  ];
}

export function startInspections(): Unsubscribe[] {
  const outside = tryService('outside');
  return [
    ...(outside ? [outside.outcomes(INSPECTION, outcomes)] : []),
    bus.on('visit.ended', ({ visit, summary }) => {
      const file = visit.kind === INSPECTION ? caseOf(visit.ref) : undefined;
      if (!file || file.stage === 'closed') return;
      const missed = visit.status === 'missed';
      enter(file.id, {
        at: clock.now(),
        by: 'plaintiff',
        kind: 'minutes',
        title: missed ? 'Inspection: no access' : 'Inspection report',
        text: missed ? 'The inspectors came at the announced time and nobody let them in.' : summary,
        unfiled: true
      });
      change(file.id, (draft) => void (draft.hearing = undefined));
      nudge(
        file.id,
        clock.now(),
        missed ? 'Nobody let the inspectors in.' : 'The inspection has taken place.'
      );
    })
  ];
}
