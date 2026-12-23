import { brainAvailable, BrainError } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { onTask, pendingTasks, schedule, waitedFor } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { openApp } from '@/os/api';
import { accountsOf } from '@/world/accounts';
import { controls, holdings } from '@/world/holdings';
import { companyIdOf } from '@/world/inname';
import { activeSeat } from '@/world/seats';
import { currentGoogle, GOOGLE } from '../state';
import { closeAccount, enterMailbox, forget, handOver, openAccount, visit } from './account';
import { fillMailbox } from './fill';
import { heard } from './spoken';
import { boxes, editBox } from './state';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Task } from '@/kernel/scheduler';

export { closeAccount, enterMailbox, mailboxOf } from './account';
export { closedAt } from './state';

/**
 * The mailbox of a company the player leads or owns: a Google account of that organisation. It comes with the chair and
 * goes with it, the same minute.
 */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Its IT writes to the private address. */
    'gmail.company.letter': { companyId: Id };
    /** What was waiting there on the first evening. */
    'gmail.company.fill': { companyId: Id };
    /** What came in from outside since somebody looked last. */
    'gmail.company.post': { companyId: Id };
  }
}

/** Not more often than that somebody unknown writes. The mail of everybody this world knows comes besides. */
const POST_EVERY = 20 * HOUR;

function sync(): void {
  for (const { companyId, control } of Object.values(holdings.get().items))
    if (control) openAccount(companyId);
  for (const account of accountsOf(GOOGLE)) {
    const companyId = companyIdOf(account);
    if (companyId && !controls(companyId)) closeAccount(companyId);
  }
}

async function fill(companyId: Id, first: boolean, task: Task): Promise<void | { retryIn: Ms }> {
  const box = boxes.get().byId[companyId];
  if (!box || !controls(companyId) || (first && box.filled)) return;
  const waited = waitedFor(task);
  if (first) {
    // The people and the matters it is about are only being found out.
    if (!tryService('hq')?.inside(companyId)?.ready && waited < DAY) return { retryIn: 20 * SECOND };
    const seat = activeSeat(companyId);
    if (seat && !(seat.board.length && seat.decisions.length) && waited < 3 * MINUTE)
      return { retryIn: 15 * SECOND };
  }
  if (!brainAvailable(first ? 'react' : 'ambient'))
    return waited < 3 * DAY ? { retryIn: 10 * MINUTE } : undefined;
  try {
    const arrived = await fillMailbox(companyId, first, clock.now());
    // An empty first evening is a slip of whoever wrote it, not a quiet company.
    if (first && !arrived && waited < 20 * MINUTE) return { retryIn: 2 * MINUTE };
    editBox(companyId, (b) => void (first ? (b.filled = b.post = clock.now()) : (b.post = clock.now())));
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
    return error.problem === 'refused' || waited > 2 * DAY ? undefined : { retryIn: 10 * MINUTE };
  }
}

/** Somebody is looking at the mailbox: the day goes on there. Nothing is written for one nobody opens. */
function lookIn(): void {
  const companyId = companyIdOf(currentGoogle());
  const box = companyId && boxes.get().byId[companyId];
  if (!companyId || !box) return;
  visit(companyId);
  const waits = pendingTasks('gmail.company.post').some(({ payload }) => payload.companyId === companyId);
  if (box.filled && !waits && clock.now() - (box.post ?? 0) > POST_EVERY)
    schedule('gmail.company.post', { companyId }, { in: 40 * SECOND, key: `gco.post:${companyId}` });
}

export function startCompanyMail(): Unsubscribe[] {
  const stops = [
    bus.on('holding.changed', ({ holding }) => {
      if (holding.control) openAccount(holding.companyId);
      else closeAccount(holding.companyId);
    }),
    bus.on('mail.sent', heard),
    bus.on('account.signedIn', ({ service }) => {
      if (service === GOOGLE) lookIn();
    }),
    bus.on('os.appOpened', ({ appId, path, asked }) => {
      if (appId !== 'gmail') return;
      const wanted = asked && /^\/company\/([^/?]+)/.exec(path)?.[1];
      if (!wanted) return lookIn();
      const companyId = decodeURIComponent(wanted);
      if (enterMailbox(companyId)) return;
      const gone = boxes.get().closed.find((one) => one.companyId === companyId);
      if (gone) openApp('google', `/closed?account=${encodeURIComponent(gone.email)}`);
    }),
    onTask('gmail.company.letter', ({ companyId }) => handOver(companyId)),
    onTask('gmail.company.fill', ({ companyId }, task) => fill(companyId, true, task)),
    onTask('gmail.company.post', ({ companyId }, task) => fill(companyId, false, task))
  ];
  sync();
  forget(clock.now());
  return stops;
}
