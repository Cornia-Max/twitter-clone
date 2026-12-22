import { brainState } from '@/brain';
import { bus } from '@/kernel/bus';
import { MINUTE, SECOND } from '@/kernel/clock';
import { keeping } from '@/kernel/keep';
import { tryService } from '@/kernel/services';
import { skip } from '@/kernel/skip';
import { heldBy, runningPrograms } from '@/kernel/time';
import { runtimeState } from '@/kernel/world';
import { dismissNotifications, notifications, notify } from '@/world/comms';
import { player } from '@/world/player';
import { openApp, os, osUi } from '../api';
import { hasUnsent, watchTyping } from './unsent';
import {
  buildId,
  builtAt,
  checkForUpdate,
  installUpdate,
  lossInWords,
  READY,
  remindLater,
  update,
  versions,
  withdraw
} from './updates';
import { latest, newSince } from './whats-new';
import type { Loss } from './updates';
import type { Ms, Unsubscribe } from '@/contracts/common';

/* System updates the way a Pixel does them: it looks by itself, installs while nobody needs the phone, and asks first
   when a restart would cost something. Nothing in here is about the world, so all times are real ones. */

const LOOK_EVERY: Ms = 5 * MINUTE;
const BEAT: Ms = 5 * SECOND;
/** Away for longer than this, the player does not notice a restart. Unused for this long, the phone may restart. */
const AWAY: Ms = MINUTE;
/** So long after coming back it still counts as part of it. */
const ARRIVING: Ms = 20 * SECOND;

const DONE = 'system-updated';
const APP = 'settings';

/** What a terminal shows while nothing runs in it. */
const WAITS = /^-?(bash|sh|zsh|ash|dash|ssh|su|sudo|login)$/;

function programs(): string[] {
  const scripts = runningPrograms().map(({ name, where }) => `${name} on ${where}`);
  const others = (tryService('terminals')?.list() ?? [])
    // Python is in the list above, by the name of its script.
    .filter(({ status, foreground }) => status === 'running' && !WAITS.test(foreground))
    .filter(({ foreground }) => !(scripts.length && /^(python|torchrun|accelerate)/.test(foreground)))
    .map(({ foreground, host, machineId }) => `${foreground} on ${machineId ? host : 'this phone'}`);
  return [...new Set([...scripts, ...others])];
}

/** What a restart would cost the player right now. */
export function wouldLose(): Loss {
  let hold = heldBy();
  // A journey goes on by the clock, with or without this page.
  if (hold?.mayRunFast) hold = heldBy(hold.why);
  return { programs: programs(), going: hold?.why ?? null, typed: hasUnsent() };
}
const isNothing = ({ programs: running, going, typed }: Loss): boolean => !running.length && !going && !typed;

function tell(loss: Loss): void {
  if (update.get().quietUntil) return;
  const body = `Restart to get what is new. ${lossInWords(loss) || 'Everything is saved.'}`;
  const shown = notifications.get().items.find(({ group }) => group === READY);
  if (shown?.body === body) return;
  if (shown)
    return notifications.set((s) => {
      const item = s.items.find(({ id }) => id === shown.id);
      if (item) item.body = body;
    });
  notify({
    appId: APP,
    title: 'System update ready',
    body,
    path: '/system/update',
    group: READY,
    ongoing: true,
    actions: [
      { id: 'restart', label: 'Restart now' },
      { id: 'later', label: 'Later' }
    ]
  });
}

const LIST = new Intl.ListFormat('en', { type: 'conjunction' });

/** Runs once at the start, before anything is on the screen. */
function tellWhatIsNew(): void {
  const id = buildId();
  if (!id) return;
  const { build, seen, unread } = versions.get();
  // Somebody new finds everything as it is.
  if (!player.get().me?.setupComplete)
    return versions.set((s) => void Object.assign(s, { build: id, seen: latest(), since: latest() }));
  const news = newSince(seen);
  if (!news.length && (!build || id === build)) return void versions.set((s) => void (s.build = id));
  versions.set((s) => {
    s.build = id;
    s.seen = latest();
    if (!news.length) return;
    // What was not read yet is still new.
    if (!unread) s.since = seen;
    s.unread = true;
  });
  dismissNotifications(({ group }) => group === DONE);
  const { unread: untold, since } = versions.get();
  const [first, second, ...more] = (untold ? newSince(since) : []).map(({ title }) => title);
  const made = builtAt()?.toLocaleString([], {
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  });
  notify({
    appId: APP,
    title: 'Your phone was updated',
    body: first
      ? LIST.format([first, second, more.length ? `${more.length} more` : ''].filter(Boolean))
      : `The version of ${made ?? 'today'} is installed.`,
    path: first ? '/system/whats-new' : '/system/update',
    group: DONE,
    ...(first && { actions: [{ id: 'new', label: 'See what is new' }] })
  });
}

/** The browser had deleted the world, and the phone brought it back from its copy (kernel/keep.ts). */
function tellOfRescue(): void {
  const { rescuedFrom } = keeping.get();
  if (!rescuedFrom || !player.get().me?.setupComplete) return;
  notify({
    appId: APP,
    title: 'Your world is back',
    body: `Your browser had deleted it. This is the copy from ${new Date(rescuedFrom).toLocaleString([], { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.`,
    path: '/data',
    group: 'world-back'
  });
}

export function followUpdates(): Unsubscribe {
  withdraw();
  tellOfRescue();
  tellWhatIsNew();
  if (!buildId()) return () => undefined;

  let seenAt = Date.now();
  let touchedAt = Date.now();
  let lookedAt = 0;
  /** The player has just come back from somewhere else. `busy`: an answer was being written when they did. */
  let back: { at: Ms; busy: boolean } | null = null;
  /** It could not be loaded a moment ago. */
  let notBefore = 0;
  let trying = false;

  const isIdle = (): boolean => {
    const { locked, sheets } = osUi.get();
    return (locked || !os.get().front) && !sheets.length && Date.now() - touchedAt >= AWAY;
  };

  /** Nobody would notice more than a dark screen for a moment. */
  const mayRestart = (): boolean => {
    // Restarted once for this version, and the old one came back: from here on it is up to the player.
    if (versions.get().tried === buildId() || !isNothing(wouldLose())) return false;
    const arriving =
      back !== null && Date.now() - back.at < ARRIVING && !(back.busy && brainState.get().active);
    return arriving || (isIdle() && !brainState.get().active && !update.get().quietUntil);
  };
  const consider = async (): Promise<void> => {
    if (update.get().quietUntil && update.get().quietUntil < Date.now())
      update.set((s) => void (s.quietUntil = 0));
    if (!update.get().ready || update.get().installing || trying) return;
    if (runtimeState.get().phase !== 'running' || !player.get().me?.setupComplete || skip.get().now) return;
    if (Date.now() >= notBefore && mayRestart()) {
      trying = true;
      const restarted = await installUpdate(mayRestart);
      trying = false;
      if (restarted || !update.get().ready) return;
      notBefore = Date.now() + LOOK_EVERY;
    }
    const loss = wouldLose();
    if (lossInWords(loss) !== lossInWords(update.get().loss)) update.set((s) => void (s.loss = loss));
    tell(loss);
  };
  const look = async (): Promise<void> => {
    lookedAt = Date.now();
    if (!update.get().installing) await checkForUpdate();
    if (!update.get().ready) return withdraw();
    await consider();
  };

  const cameBack = (): void => {
    back = { at: Date.now(), busy: brainState.get().active > 0 };
  };
  const onVisibility = (): void => {
    if (document.hidden) return void (seenAt = Date.now());
    if (Date.now() - seenAt > AWAY) cameBack();
    seenAt = Date.now();
    void look();
  };
  const onTouch = (): void => void (touchedAt = Date.now());
  const beat = setInterval(() => {
    if (document.hidden) return;
    // A phone that was asleep does not always say so.
    if (Date.now() - seenAt > AWAY) {
      cameBack();
      lookedAt = 0;
    }
    seenAt = Date.now();
    if (Date.now() - lookedAt >= LOOK_EVERY) void look();
    else void consider();
  }, BEAT);

  // Ahead of the world itself, which starts to think as soon as somebody looks at it.
  window.addEventListener('visibilitychange', onVisibility, true);
  const touches = ['pointerdown', 'keydown', 'wheel', 'touchmove'] as const;
  for (const kind of touches) window.addEventListener(kind, onTouch, { capture: true, passive: true });
  const stops = [
    watchTyping(),
    bus.on('notification.action', ({ item, action }) => {
      if (item.appId !== APP) return;
      if (action === 'restart') void installUpdate();
      if (action === 'later') remindLater();
      if (action === 'new' && item.path) openApp(APP, item.path, 'notification');
    }),
    () => clearInterval(beat),
    () => window.removeEventListener('visibilitychange', onVisibility, true),
    () => touches.forEach((kind) => window.removeEventListener(kind, onTouch, true))
  ];
  return () => stops.forEach((stop) => stop());
}
