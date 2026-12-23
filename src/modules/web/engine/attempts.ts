import type { Id } from '@/contracts/common';

/** What a look says about a page that froze. */
export const HUNG = 'The page stopped responding';

/**
 * A page that hangs takes the whole app with it, and would do so again at every start. So before a deployment is opened
 * out of sight that is noted in the one store that keeps it whatever happens next; the note goes when the page is done.
 */
const key = (deploymentId: Id): string => `web.opening:${deploymentId}`;
/** The app can also be closed the hard way in those seconds, so one note alone proves nothing. */
const MAX_ATTEMPTS = 2;
/** Even two can be chance. After a while the page gets another try, and each time it hangs again it waits longer. */
const FIRST_REST = 10 * 60_000;
const LONGEST_REST = 24 * 3_600_000;

interface Note {
  /** How many times the app went away while this page was open. */
  times: number;
  /** Real time: this is about the browser, not about the world. */
  at: number;
}

function noteOf(deploymentId: Id): Note | undefined {
  const text = localStorage.getItem(key(deploymentId));
  if (!text) return undefined;
  // Older notes were a bare number, without a time: long enough ago.
  const [times, at] = text.split('@').map(Number);
  return { times: times || 0, at: at || 0 };
}

export function isStuck(deploymentId: Id): boolean {
  const note = noteOf(deploymentId);
  if (!note || looking.has(deploymentId) || note.times < MAX_ATTEMPTS) return false;
  const rest = Math.min(LONGEST_REST, FIRST_REST * 4 ** (note.times - MAX_ATTEMPTS));
  return Date.now() - note.at < rest;
}

/** Looks that are open right now. Several at a time are one attempt: if the app goes away, it went away once. */
const looking = new Map<Id, { open: number; before: Note | undefined }>();

function leave(deploymentId: Id): void {
  const before = looking.get(deploymentId)?.before;
  if (before) localStorage.setItem(key(deploymentId), `${before.times}@${before.at}`);
  else localStorage.removeItem(key(deploymentId));
}

export async function noted<T>(deploymentId: Id, open: () => Promise<T>): Promise<T> {
  const mine = looking.get(deploymentId) ?? { open: 0, before: noteOf(deploymentId) };
  looking.set(deploymentId, mine);
  if (!mine.open++) localStorage.setItem(key(deploymentId), `${(mine.before?.times ?? 0) + 1}@${Date.now()}`);
  const away = (): void => leave(deploymentId);
  window.addEventListener('pagehide', away);
  try {
    return await open();
  } finally {
    window.removeEventListener('pagehide', away);
    // One that is through proves that the page does not hang.
    mine.before = undefined;
    if (!--mine.open) {
      looking.delete(deploymentId);
      localStorage.removeItem(key(deploymentId));
    }
  }
}

/** The app was closed or started again: what was open then is not open any more. Tests need it too. */
export const forgetLooks = (): void => looking.clear();
