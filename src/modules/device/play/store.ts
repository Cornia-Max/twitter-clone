import { z } from 'zod';
import {
  completeInstall,
  allApps,
  getApp,
  isInstalled,
  isOnline,
  os,
  toast,
  continueWithGoogle
} from '@/os/api';
import { bus } from '@/kernel/bus';
import { clock, DAY } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { cancelTask, onTask, schedule } from '@/kernel/scheduler';
import { createSlice } from '@/kernel/slice';
import { brain, BrainError } from '@/brain';
import { currentAccount } from '@/world/accounts';
import { worldBrief } from '@/world/brief';
import { record } from '@/world/journal';
import { heldUp } from '@/world/levers';
import { persona } from '@/world/personas';
import { editionOf, listed } from './catalogue';
import { isOff } from './changed';
import { lineSpeed, paused, progressOf, readyAt, resumed } from './progress';
import type { Ms, Unsubscribe } from '@/contracts/common';
import type { StoreApp } from './catalogue';
import type { Download } from './progress';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'device.install': { appId: string };
  }
}

export interface Review {
  id: string;
  name: string;
  avatarUrl?: string;
  stars: number;
  text: string;
  at: Ms;
}

export const play = createSlice('device_play', () => ({
  downloads: {} as Record<string, Download>,
  /** Which edition of an app is on the phone, and since when. */
  editions: {} as Record<string, { edition: string; at: Ms }>,
  wishlist: [] as string[],
  searches: [] as string[],
  /** Written once for each app and kept. */
  reviews: {} as Record<string, Review[]>,
  mine: {} as Record<string, { stars: number; text: string; at: Ms }>
}));

/** Pages whose reviews are being written right now. */
export const writing = createSlice(
  'device_play_writing',
  () => ({ apps: {} as Record<string, 'busy' | string> }),
  {
    persist: false
  }
);

export const storeApps = (): StoreApp[] => listed(allApps());
const keyOf = (appId: string): string => `device.install:${appId}`;
const speedNow = (): number =>
  lineSpeed((navigator as Navigator & { connection?: { downlink?: number } }).connection?.downlink);
const connected = (): boolean => isOnline() && navigator.onLine !== false;

/** Mirrors the running download into the shell and sets the alarm for its end. */
function follow(d: Download): void {
  const at = readyAt(d);
  os.set((s) => {
    if (at === null) delete s.installing[d.appId];
    else s.installing[d.appId] = { startedAt: d.queuedAt, readyAt: at };
  });
  if (at === null) cancelTask(keyOf(d.appId));
  else schedule('device.install', { appId: d.appId }, { at, key: keyOf(d.appId) });
}

/** The store loads one app after the other, and nothing without a connection. */
export function advance(): void {
  const now = clock.now();
  const line = Object.values(play.get().downloads).sort((a, b) => a.queuedAt - b.queuedAt);
  const running = line.find((d) => d.since !== null);
  if (!connected()) {
    if (!running || progressOf(running, now).phase === 'installing') return;
    const held = paused(running, now);
    play.set((s) => void (s.downloads[held.appId] = held));
    follow(held);
    return;
  }
  if (running || !line.length) return;
  const next = resumed(line[0], now, speedNow());
  play.set((s) => void (s.downloads[next.appId] = next));
  follow(next);
}

export async function install(appId: string): Promise<void> {
  const app = storeApps().find(({ id }) => id === appId);
  const held = heldUp('store_app', appId);
  if (!app || play.get().downloads[appId]) return;
  if (isOff(appId) || (held && (isInstalled(appId) || held.mode !== 'review')))
    return void toast(`${app.name} isn’t available on Google Play right now`);
  if (!currentAccount('google') && !(await continueWithGoogle({ service: 'google', appName: 'Google Play' })))
    return;
  const now = clock.now();
  play.set((s) => {
    s.downloads[appId] = {
      appId,
      bytes: app.store.sizeMb * 1e6,
      speed: speedNow(),
      since: null,
      had: 0,
      queuedAt: now + Object.keys(s.downloads).length,
      update: isInstalled(appId)
    };
    s.wishlist = s.wishlist.filter((id) => id !== appId);
  });
  if (!connected()) toast('Waiting for network');
  advance();
}

export function cancelInstall(appId: string): void {
  cancelTask(keyOf(appId));
  play.set((s) => void delete s.downloads[appId]);
  os.set((s) => void delete s.installing[appId]);
  advance();
}

function finish(appId: string): void {
  const d = play.get().downloads[appId];
  const app = storeApps().find(({ id }) => id === appId);
  if (!d || !app) return;
  play.set((s) => {
    delete s.downloads[appId];
    s.editions[appId] = { edition: editionOf(app), at: clock.now() };
  });
  completeInstall(appId);
  if (!d.update)
    record({
      text: `The player installed ${app.name} on their phone.`,
      weight: 0.05,
      mine: true,
      key: `install:${appId}`
    });
  advance();
}

/** Installed apps whose store page is newer than what is on the phone. */
export const updatesFor = (
  apps: StoreApp[],
  installed: string[],
  editions: ReturnType<typeof play.get>['editions']
): StoreApp[] =>
  apps.filter(
    (app) => installed.includes(app.id) && editions[app.id] && editions[app.id].edition !== editionOf(app)
  );

export function toggleWish(appId: string): boolean {
  const on = !play.get().wishlist.includes(appId);
  play.set((s) => void (s.wishlist = on ? [appId, ...s.wishlist] : s.wishlist.filter((id) => id !== appId)));
  return on;
}

export function rate(appId: string, stars: number, text: string): void {
  const app = getApp(appId);
  if (!app) return;
  play.set((s) => void (s.mine[appId] = { stars, text: text.trim(), at: clock.now() }));
  record({
    text: `The player rated the app ${app.name} ${stars} of 5 on Google Play${text.trim() ? `: "${text.trim().slice(0, 240)}"` : '.'}`,
    public: true,
    weight: 0.1,
    mine: true,
    key: `review:${appId}`
  });
}

/* ----------------------------------------------------- reviews --------------------------------------------------- */

const SYSTEM = `You write the public reviews that ordinary people leave under an app in a phone's app store. Every reviewer is an invented private person.
- Eight reviews that belong to this one app: what it is used for, what annoys people about apps of this kind, one concrete situation each. Nothing generic like "great app".
- The stars follow the average given. Unhappy people write more than happy ones.
- Lengths differ a lot: some are three words, one or two are a paragraph. Some are careless with spelling and capitals, one may be in another language.
- No claims of fact about the company behind the app that could be false: no invented scandals, prices, dates, version numbers or security incidents. A reviewer talks about their own experience.
- daysAgo is when it was written.`;

const schema = z.object({
  reviews: z.array(z.object({ stars: z.number(), text: z.string(), daysAgo: z.number() }))
});

export async function writeReviews(app: StoreApp): Promise<void> {
  if (play.get().reviews[app.id] || writing.get().apps[app.id] === 'busy') return;
  writing.set((s) => void (s.apps[app.id] = 'busy'));
  try {
    const { reviews } = await brain.json({
      task: 'play.reviews',
      lane: 'live',
      system: SYSTEM,
      prompt: `${worldBrief({ news: 0 })}\n\n<app>\nName: ${app.name}\nCategory: ${app.store.category}\n${app.store.rating ? `Average rating: ${app.store.rating} of 5\n` : ''}Store text: ${app.store.summary}\n${app.store.description}\n</app>`,
      schema,
      maxTokens: 2200
    });
    const now = clock.now();
    const list = reviews
      .filter(({ text }) => text.trim())
      .slice(0, 10)
      .map(({ stars, text, daysAgo }, i): Review => {
        const seed = `play:${app.id}:${i}`;
        const who = persona(seed);
        return {
          id: seed,
          name: who.name,
          avatarUrl: who.avatarUrl,
          stars: Math.min(5, Math.max(1, Math.round(stars))),
          text: text.trim().slice(0, 1200),
          at: now - Math.min(400, Math.max(0.1, daysAgo)) * DAY - rng(seed).int(0, DAY / 3)
        };
      });
    if (!list.length) throw new BrainError('bad_output', 'No reviews came back.');
    play.set((s) => void (s.reviews[app.id] = list));
    writing.set((s) => void delete s.apps[app.id]);
  } catch (error) {
    const problem = error instanceof BrainError ? error : new BrainError('bad_output', String(error));
    writing.set(
      (s) =>
        void (s.apps[app.id] =
          problem.problem === 'no_key'
            ? 'Reviews are written by Claude. Add an Anthropic API key in Settings to read what people say.'
            : problem.problem === 'budget'
              ? 'Today’s budget for Claude is used up. Reviews can be written tomorrow, or after you raise the budget in Settings.'
              : `The reviews could not be written: ${problem.message}`)
    );
  }
}

/** Shares of 1 to 5 stars, five first. */
export const histogram = (reviews: { stars: number }[]): number[] =>
  [5, 4, 3, 2, 1].map((stars) =>
    reviews.length ? reviews.filter((review) => review.stars === stars).length / reviews.length : 0
  );

/* ------------------------------------------------------ start ---------------------------------------------------- */

export function startPlay(): Unsubscribe[] {
  // Apps that came with the phone have the edition of today; updates count from there.
  play.set((s) => {
    for (const app of storeApps())
      if (isInstalled(app.id) && !s.editions[app.id])
        s.editions[app.id] = { edition: editionOf(app), at: clock.now() };
  });
  const onLine = (): void => advance();
  window.addEventListener('online', onLine);
  window.addEventListener('offline', onLine);
  return [
    onTask('device.install', ({ appId }) => finish(appId)),
    bus.on('os.appUninstalled', ({ appId }) => play.set((s) => void delete s.editions[appId])),
    bus.on('os.appInstalled', ({ appId }) => {
      const app = storeApps().find(({ id }) => id === appId);
      if (app) play.set((s) => void (s.editions[appId] ??= { edition: editionOf(app), at: clock.now() }));
    }),
    os.subscribe((now, before) => {
      if (now.quick !== before.quick) advance();
    }),
    () => {
      window.removeEventListener('online', onLine);
      window.removeEventListener('offline', onLine);
    }
  ];
}
