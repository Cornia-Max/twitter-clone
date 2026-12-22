import { HOUR, SECOND } from '@/kernel/clock';
import { keepNow } from '@/kernel/keep';
import { saving, slices, createSlice } from '@/kernel/slice';
import { vfs } from '@/kernel/vfs';
import { dismissNotifications, notifications } from '@/world/comms';
import { fileIsDue, saveFile } from './save-file';
import type { Ms } from '@/contracts/common';

/** The part of an entry of ./whats-new.ts that outlives the entry itself. */
export interface Seen {
  id: string;
  at: string;
}

/** Which versions this world has been through. */
export const versions = createSlice('updates', () => ({
  /** The version that ran last. */
  build: '',
  /** The version that was left for a newer one. Whoever finds itself here again does not restart by itself. */
  tried: '',
  /** The newest entry of "What is new" the phone had when it ran last. */
  seen: null as Seen | null,
  /** And the one before the update "What is new" tells about. */
  since: null as Seen | null,
  /** The player has not opened "What is new" since the last update. */
  unread: false
}));

/** What would be gone after a restart. */
export interface Loss {
  /** 'train.py on vast-7f21' */
  programs: string[];
  /** 'You are on the phone with Maria' */
  going: string | null;
  /** Something was typed and not sent. */
  typed: boolean;
}

export const update = createSlice(
  'update',
  () => ({
    /** A newer version is online than the one this page runs. */
    ready: false,
    checking: false,
    /** The last time the site answered, really. */
    checkedAt: 0 as Ms,
    /** It did not answer the last time. */
    unreachable: false,
    installing: false,
    /** Before that, the world goes into a file on the real phone. */
    filing: false,
    /**
     * - `offline`  the site did not answer
     * - `cached`   somebody on the way still hands out the old version
     * - `unsaved`  the browser cannot save the world, so nothing is restarted
     */
    problem: null as 'offline' | 'cached' | 'unsaved' | null,
    loss: { programs: [], going: null, typed: false } as Loss,
    /** "Later": until then the phone does not mention it. 0 when it may. */
    quietUntil: 0 as Ms
  }),
  { persist: false }
);

/** The version this page runs; empty in development, where pages renew themselves. */
export function buildId(): string {
  const { buildId: id } = (window as { __NEXT_DATA__?: { buildId?: string } }).__NEXT_DATA__ ?? {};
  return id && id !== 'development' ? id : '';
}
/** When it was made (next.config.js). */
export const builtAt = (): Date | null => (process.env.BUILT_AT ? new Date(process.env.BUILT_AT) : null);

/**
 * A page that stays open for days outlives the version of the site it came from, and then cannot load the screens of
 * apps that were not opened before.
 */
export async function askSite(): Promise<'newer' | 'same' | 'unknown'> {
  const id = buildId();
  if (!id) return 'same';
  if (!navigator.onLine) return 'unknown';
  try {
    // What a build leaves behind on the server is gone as soon as a newer one is online.
    const found = await fetch(`/_next/static/${id}/_buildManifest.js`, { method: 'HEAD', cache: 'no-store' });
    return found.status === 404 ? 'newer' : found.ok ? 'same' : 'unknown';
  } catch {
    return 'unknown';
  }
}
export const isOutdated = async (): Promise<boolean> => (await askSite()) === 'newer';

/** Looks for a newer version and remembers the answer. */
export async function checkForUpdate(): Promise<'newer' | 'same' | 'unknown'> {
  update.set((s) => void (s.checking = true));
  const answer = await askSite();
  update.set((s) => {
    s.checking = false;
    s.unreachable = answer === 'unknown';
    if (s.unreachable) return;
    s.checkedAt = Date.now();
    s.ready = answer === 'newer';
    s.problem = null;
  });
  return answer;
}

const save = async (): Promise<void> => void (await Promise.all([slices.flushAll(), vfs.flush()]));
export async function reload(): Promise<void> {
  await save();
  location.reload();
}

const within = <T>(ms: Ms, work: Promise<T>): Promise<T> =>
  Promise.race([
    work,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('It takes too long')), ms))
  ]);

/** The version the site hands out. `reload` also replaces the copy of the page this browser has kept. */
async function versionOnline(): Promise<string | null> {
  try {
    const page = await within(15 * SECOND, fetch(location.pathname, { cache: 'reload' }));
    const [, id] = /"buildId":"([^"]+)"/.exec(page.ok ? await page.text() : '') ?? [];
    return id ?? null;
  } catch {
    return null;
  }
}

const INSTALLING = 'mirrorworld:installing';
/** This page was loaded to install a new version. */
export const isInstalling = (): boolean => sessionStorage.getItem(INSTALLING) === '1';
export const installed = (): void => sessionStorage.removeItem(INSTALLING);

/** Long enough to read why the screen went dark. */
const SHOW_FOR: Ms = 1.2 * SECOND;

/**
 * Saves and restarts into the newer version. It makes sure first that there is one to restart into: without a
 * connection a restart would end on an empty page. Returns false when nothing was restarted, and `problem` says why.
 * `ifStill`: the phone does it by itself, so nothing shows before it is certain, and the player may have come between.
 */
export async function installUpdate(ifStill?: () => boolean): Promise<boolean> {
  if (update.get().installing) return false;
  const stay = (problem: 'offline' | 'cached' | 'unsaved' | null): false => {
    update.set((s) => Object.assign(s, { installing: false, problem }));
    return false;
  };
  let began = 0;
  const cover = (): void => {
    if (began) return;
    began = performance.now();
    (document.activeElement as HTMLElement | null)?.blur?.();
    update.set((s) => Object.assign(s, { installing: true, problem: null }));
  };
  if (!ifStill) cover();

  const online = await versionOnline();
  if (!online) return stay('offline');
  // Unless it has been taken back; then there is nothing to install.
  if (online === buildId()) return stay((await checkForUpdate()) === 'newer' ? 'cached' : null);
  if (ifStill && !ifStill()) return false;
  cover();
  versions.set((s) => void (s.tried = buildId()));
  try {
    await within(20 * SECOND, save());
  } catch {
    return stay('unsaved');
  }
  if (saving.get().problem) return stay('unsaved');
  // The world as this version leaves it. The next one keeps it apart, in case it breaks something.
  await within(10 * SECOND, keepNow({ files: true })).catch(() => undefined);
  if (!ifStill && fileIsDue()) {
    update.set((s) => void (s.filing = true));
    const filed = await within(45 * SECOND, saveFile({ quick: true })).catch(() => null);
    // The browser has to have taken it over before the page goes.
    if (filed) await new Promise((resolve) => setTimeout(resolve, 2.5 * SECOND));
    update.set((s) => void (s.filing = false));
  }
  await new Promise((resolve) => setTimeout(resolve, Math.max(0, SHOW_FOR - (performance.now() - began))));
  sessionStorage.setItem(INSTALLING, '1');
  await reload();
  return true;
}

/** One sentence for the notification, the strip and Settings. */
export function lossInWords({ programs: running, going, typed }: Loss): string {
  if (going) return `${going}. Restart when that is over.`;
  if (running.length > 2) return `A restart stops ${running[0]} and ${running.length - 1} other programs.`;
  if (running.length) return `A restart stops ${running.join(' and ')}.`;
  if (typed) return 'What you have typed and not sent would be gone.';
  return '';
}

/** The notification that an update is ready. */
export const READY = 'system-update';
export const withdraw = (): void => {
  if (notifications.get().items.some(({ group }) => group === READY))
    dismissNotifications(({ group }) => group === READY);
};

const LATER: Ms = HOUR;
/** The player does not want to hear about it now. Settings still has it. */
export function remindLater(): void {
  withdraw();
  update.set((s) => void (s.quietUntil = Date.now() + LATER));
}

export const PROBLEMS = {
  offline: 'The new version could not be loaded. Check your internet connection.',
  cached: 'The new version is not here yet. Try again in a few minutes.',
  unsaved: 'Your world could not be saved, so the phone was not restarted. Free up space and try again.'
};
