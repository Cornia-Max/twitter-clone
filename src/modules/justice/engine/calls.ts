import { clock, DAY, SECOND } from '@/kernel/clock';
import { chaos } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { deliverEmail } from '@/world/comms';
import { getPlayer, playerName } from '@/world/player';
import { policeHere } from '@/world/police';
import { fileOf, note } from './state';
import type { Ms, Unsubscribe } from '@/contracts/common';
import type { JusticeService } from '@/contracts/justice';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** The letter that comes before the car does. */
    'justice.warning': { ref: string; count: number; dialled: string };
  }
}

/** The force that answers for the player's address. */
export const forceHere = policeHere;

/** How a car that was sent about the calls themselves is recognised again. */
export const NEEDLESS = 'without an emergency from this phone';

/**
 * Somebody who has had the last letter knows what comes next. One that was still on its way when they rang the last time
 * has warned nobody.
 */
export function finalWarning(): boolean {
  const file = fileOf('police');
  const lastCall = Math.max(0, ...file.filter(({ kind }) => kind === 'call').map(({ at }) => at));
  return file.some(
    ({ kind, text, at }) => kind === 'warning' && text.startsWith('Final') && (!lastCall || at < lastCall)
  );
}

/** The control room writes down what the caller said, not what it answered. */
const ownWords = (talk: string): string => {
  if (!/\b(YOU|CALLER):/.test(talk)) return talk.trim();
  const said = [...talk.matchAll(/CALLER:\s*([\s\S]*?)(?=\s*(?:YOU|CALLER):|$)/g)].map(([, words]) =>
    words.trim()
  );
  return said.length ? `"${said.join(' ')}"` : '';
};

/** The first one is noted, then somebody writes, and at some point somebody comes. */
export const misuse: JusticeService['misuse'] = ({ ref, count, what, dialled }) => {
  note({
    office: 'police',
    kind: 'call',
    ref,
    by: 'control room',
    text: `Call to ${dialled} from this phone without an emergency${count > 1 ? `, number ${count} in 90 days` : ''}: ${ownWords(what) || 'nothing sensible was said'}`
  });
  if (count === 2 || count === 3)
    schedule(
      'justice.warning',
      { ref, count, dialled },
      // A machine writes it as soon as the call is closed: a warning is only worth something before the next one.
      { in: chaos.float(8, 25) * SECOND, key: `justice:warning:${ref}` }
    );
  if (count < 4) return null;
  const warned = fileOf('police').filter(({ kind }) => kind === 'warning').length;
  return {
    priority: 'immediate',
    // The control room says it in two sentences; what is behind it is in the direction below.
    why: `Call number ${count} ${NEEDLESS}${warned ? `, after ${warned} written warning${warned > 1 ? 's' : ''}` : ''}. ${finalWarning() ? 'The shift sergeant wants the caller brought in.' : 'Find the holder of the number and make it stop.'}`
  };
};

function warn({ ref, count, dialled }: { ref: string; count: number; dialled: string }, at: Ms): void {
  const force = forceHere();
  const last = count > 2;
  const german = getPlayer()?.home.countryCode === 'DE';
  const subject = german
    ? `${last ? 'Letzte Verwarnung' : 'Verwarnung'}: Missbrauch des Notrufs ${dialled} (${ref})`
    : `${last ? 'Final warning' : 'Warning'}: misuse of ${dialled} (${ref})`;
  // An office there writes in German. What it means stands below it.
  const original = german
    ? `Guten Tag, ${playerName()},\n\nvon Ihrem Anschluss gingen ${count} Anrufe bei der ${dialled} ein, ohne dass ein Notfall vorlag. Wer absichtlich Notrufe missbraucht, macht sich nach § 145 StGB strafbar. ${last ? 'Dies ist die letzte Verwarnung. Beim nächsten Mal kommt eine Streife zu Ihnen, und es wird Anzeige erstattet.' : 'Dies ist eine förmliche Verwarnung. Sie wird zu den Akten genommen.'}\n\n${force.unit}, ${force.name}\n\n---\nEnglish translation\n\n`
    : '';
  deliverEmail({
    from: {
      name: force.name,
      email: `${german ? 'leitstelle' : 'emergency.communications'}@${force.domain}`
    },
    subject,
    text: `${original}${playerName()}\n\nReference: ${ref}\n\nOur records show ${count} calls to ${dialled} from the telephone registered to you in which no emergency was reported. While an operator speaks to you, somebody else waits.\n\n${last ? 'You have been warned before. This is the final warning. If it happens again, officers will be sent to you at once, and you can be arrested and brought before the court.' : 'This is a formal warning. It is kept on file. Calling an emergency number without a reason is against the law.'}\n\nIf you believe this is a mistake, reply to this message and quote the reference.\n\n${force.unit}\n${force.name}`,
    category: 'primary',
    important: true,
    provenance: 'simulated',
    at
  });
  note({
    office: 'police',
    kind: 'warning',
    ref,
    by: force.unit,
    text: `${last ? 'Final written warning' : 'Written warning'} sent after ${count} calls without an emergency.`,
    at
  });
}

export const startCalls = (): Unsubscribe[] => [
  onTask('justice.warning', (job, task) => {
    if (clock.now() - task.at < 30 * DAY) warn(job, task.at);
  })
];
