import { HOUR } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { playerEmail } from '@/world/comms';
import { publishHeadline } from '@/world/headlines';
import { record } from '@/world/journal';
import { persona } from '@/world/personas';
import { rememberActor } from '@/world/actors';
import { currentCompany } from '@/world/company';
import { playerName } from '@/world/player';
import type { Id, Ms } from '@/contracts/common';
import type { StoredIncident } from './state';

/** Something happened that whoever is behind it wants to know. They decide what follows. */
export const tellCrew = (actorId: Id, about: string): void =>
  tryService('agency')?.stir({ actorIds: [actorId], about, within: 10 * HOUR });

const victim = (): string => currentCompany()?.name ?? playerName();

/** Copied records are out: the people in them, the authority and the papers learn about it, each in their own way. */
export function dataIsOut(incident: StoredIncident, at: Ms): void {
  const { taken, target } = incident;
  if (!taken) return;
  const count = taken.records.toLocaleString('en-US');
  // Source code is about nobody: it embarrasses its owner, and that is all.
  const code = incident.ref === 'github' || incident.ref === 'huggingface';
  record({
    text: `${count} ${taken.what} of ${target} were published by strangers.`,
    public: true,
    weight: 0.6,
    at,
    key: `leak:${incident.id}`
  });
  publishHeadline({
    title: code
      ? `Private ${incident.ref === 'github' ? 'source code' : 'models'} of ${victim()} appear${incident.ref === 'github' ? 's' : ''} online`
      : `${victim()} data with ${count} records appears online`,
    facts: `${count} ${taken.what} from ${target} were posted on a forum. ${incident.opening?.kind === 'open_data' ? 'The data could be read without a login.' : 'It is unclear how they got out.'}`,
    kind: 'incident',
    about: 'player',
    importance: Math.min(0.5, 0.03 + Math.log10(taken.records + 1) * 0.09),
    tags: ['security', code ? 'opensource' : 'privacy'],
    at
  });
  if (code) return;
  tryService('law')?.complain({
    byId: concerned(incident).id,
    about: `Personal data of ${count} people (${taken.what}) from ${target}, run by ${victim()}, is freely available on the internet since ${new Date(at).toDateString()}.`
  });
}

/** One of the people it happened to. */
export const concerned = (incident: StoredIncident): ReturnType<typeof rememberActor> =>
  rememberActor(persona(`concerned:${incident.id}`));

/** The site shows somebody else's words, or money went missing: somebody outside sees it first. */
export function customerNotices(incident: StoredIncident): void {
  if (!playerEmail()) return;
  const person = concerned(incident);
  tryService('agency')?.stir({
    actorIds: [person.id],
    about: `You use ${incident.target}, made by ${victim()}. ${
      incident.kind === 'defacement'
        ? 'Today it shows a strange text that clearly was not written by them.'
        : incident.kind === 'card_testing'
          ? `Your card was charged by ${victim()} for something you never bought.`
          : 'It has been down or very slow all day.'
    }`,
    within: rng(incident.id).int(1, 9) * HOUR
  });
}
