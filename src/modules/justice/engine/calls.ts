import { clock, DAY, MINUTE } from '@/kernel/clock';
import { chaos } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { deliverEmail } from '@/world/comms';
import { getPlayer, playerName } from '@/world/player';
import { fileOf, fileText, note } from './state';
import type { Ms, Unsubscribe } from '@/contracts/common';
import type { JusticeService } from '@/contracts/justice';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** The letter that comes before the car does. */
    'justice.warning': { ref: string; count: number; dialled: string };
  }
}

/** The force that answers for the player's address. */
export const FORCES: Record<string, { name: string; domain: string; unit: string }> = {
  JM: {
    name: 'Jamaica Constabulary Force',
    domain: 'jcf.gov.jm',
    unit: 'Police Emergency Communication Centre'
  },
  IE: { name: 'An Garda Síochána', domain: 'garda.ie', unit: 'Command and Control Centre' },
  NZ: { name: 'New Zealand Police', domain: 'police.govt.nz', unit: 'Emergency Communications Centre' }
};
export const forceHere = (): { name: string; domain: string; unit: string } => {
  const home = getPlayer()?.home;
  return (
    FORCES[home?.countryCode ?? ''] ?? {
      name: `${home?.city ?? 'City'} Police`,
      domain: 'police.example',
      unit: 'Control room'
    }
  );
};

/** How a car that was sent about the calls themselves is recognised again. */
export const NEEDLESS = 'without an emergency from this phone';

/** Somebody who has had the last letter knows what comes next. */
export const finalWarning = (): boolean =>
  fileOf('police').some(({ kind, text }) => kind === 'warning' && text.startsWith('Final'));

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
      { in: chaos.float(1, 3) * MINUTE, key: `justice:warning:${ref}` }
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
  const subject = `${last ? 'Final warning' : 'Warning'}: misuse of ${dialled} (${ref})`;
  deliverEmail({
    from: { name: force.name, email: `emergency.communications@${force.domain}` },
    subject,
    text: `${playerName()}\n\nReference: ${ref}\n\nOur records show ${count} calls to ${dialled} from the telephone registered to you in which no emergency was reported. While an operator speaks to you, somebody else waits.\n\n${last ? 'You have been warned before. This is the final warning. If it happens again, officers will be sent to you at once, and you can be arrested and brought before the court.' : 'This is a formal warning. It is kept on file. Calling an emergency number without a reason is an offence.'}\n\nIf you believe this is a mistake, reply to this message and quote the reference.\n\n${force.unit}\n${force.name}`,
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
