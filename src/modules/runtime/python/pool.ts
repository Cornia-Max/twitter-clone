import { WorkerLink } from './worker-link';
import type { Host } from '../shell/host/host';

/**
 * Interpreters are expensive (about three seconds and a few hundred megabytes), so one is always started ahead, finished
 * ones are kept for the next program of the same machine, and no more than a handful live at once.
 */
const IDLE_MS = 4 * 60_000;
/** Looking through the libraries takes well under a second; a fresh interpreter takes about three. */
const EXAMINED_MS = 2500;
/** Safari does not tell how much memory there is, and an iPhone closes a page long before a computer would. */
const handheld = (): boolean =>
  /iPhone|iPad|Android|Mobile/.test(navigator.userAgent) ||
  (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1);
const memory =
  typeof navigator === 'undefined'
    ? 8
    : ((navigator as { deviceMemory?: number }).deviceMemory ?? (handheld() ? 4 : 8));
export const LIMIT = memory <= 4 ? 3 : 6;

let spare: WorkerLink | null = null;
const parked = new Map<WorkerLink, ReturnType<typeof setTimeout>>();
const used = new Set<WorkerLink>();
const queue: (() => void)[] = [];

const count = (): number => used.size + parked.size + (spare ? 1 : 0);

/** Starts an interpreter before anybody asks for one. */
export function warmUp(): void {
  if (spare && !spare.dead) return;
  if (typeof Worker === 'undefined' || count() >= LIMIT) return;
  spare = new WorkerLink();
}

function retire(link: WorkerLink): void {
  clearTimeout(parked.get(link));
  parked.delete(link);
  link.close();
}

/** Waits for the answer whether the last program left something behind. Without one in time the interpreter is not used again. */
async function inTime(link: WorkerLink): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<void>((resolve) => {
    timer = setTimeout(() => {
      link.clean = false;
      resolve();
    }, EXAMINED_MS);
  });
  await Promise.race([link.examined, late]);
  clearTimeout(timer);
}

/** An interpreter for this machine; waits while the limit is reached. */
export async function take(
  host: Host,
  cwd: string,
  isWanted: () => boolean,
  venv?: string,
  /** The device cannot carry one more: somebody has to wait until another program ends. */
  onFull?: () => void
): Promise<WorkerLink | null> {
  for (;;) {
    if (!isWanted()) return null;
    const ready = [...parked.keys()].find((link) => link.host === host && link.venv === venv && !link.dead);
    if (ready) {
      clearTimeout(parked.get(ready));
      parked.delete(ready);
      used.add(ready);
      await inTime(ready);
      if (!ready.clean || ready.dead) {
        used.delete(ready);
        ready.close();
        continue;
      }
      if (!isWanted()) {
        release(ready, true);
        return null;
      }
      ready.updatePackages();
      return ready;
    }
    // Work goes on elsewhere: what an earlier machine left loaded is worth less than its hundreds of megabytes.
    for (const link of [...parked.keys()]) if (link.host !== host) retire(link);
    if (spare?.dead) spare = null;
    if (spare || count() < LIMIT || parked.size) break;
    onFull?.();
    await new Promise<void>((resolve) => queue.push(resolve));
  }
  let link = spare;
  spare = null;
  if (!link) {
    if (count() >= LIMIT) {
      const [oldest] = parked.keys();
      retire(oldest);
    }
    link = new WorkerLink();
  }
  used.add(link);
  try {
    await link.bind(host, cwd, venv);
  } catch (error) {
    release(link);
    throw error;
  }
  return link;
}

/** Hands an interpreter back. Only one that ran nothing but whole programs is kept. */
export function release(link: WorkerLink, reusable = false): void {
  if (!used.delete(link)) return;
  if (reusable && link.clean && !link.dead && parked.size < 2) {
    link.onProgress = undefined;
    link.onDeath = () => {
      clearTimeout(parked.get(link));
      parked.delete(link);
    };
    parked.set(
      link,
      setTimeout(() => retire(link), IDLE_MS)
    );
  } else link.close();
  queue.shift()?.();
}

export function closeAll(): void {
  for (const link of [...parked.keys()]) retire(link);
  spare?.close();
  spare = null;
}
