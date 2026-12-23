import { createElement } from 'react';
import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { tryService } from '@/kernel/services';
import { closeSkip, skip } from '@/kernel/skip';
import { createSlice } from '@/kernel/slice';
import { addToHome, removeFromHome } from './home-layout';
import type { Folder } from './home-layout';
import type { ReactNode } from 'react';
import type { Bill } from '@/contracts/bills';
import type { AppManifest, ModuleDef, SiteManifest } from '@/contracts/module';
import type { Id, Ms } from '@/contracts/common';

declare module '@/kernel/bus' {
  interface WorldEvents {
    /** Chrome listens and opens a tab. */
    'os.openUrl': { url: string; newTab: boolean };
    /** `asked`: a link or a notification led to this screen, as opposed to the app being opened where it was. */
    'os.appOpened': { appId: string; path: string; asked: boolean };
    'os.appInstalled': { appId: string };
    'os.appUninstalled': { appId: string };
  }
}
declare module '@/kernel/services' {
  interface Services {
    /** Shows the Google account chooser over the current app. Resolves with the chosen Google account, or null. */
    googleSignIn: (request: {
      service: string;
      appName: string;
    }) => Promise<{ id: Id; name: string; email: string; avatarUrl?: string } | null>;
  }
}

/** An app in the background or foreground, with its own back stack. */
export interface OsTask {
  appId: string;
  stack: string[];
  openedAt: Ms;
  /** The app whose link opened this one, and how many screens it had then. Back from there returns to that app. */
  from?: { appId: string; depth: number };
}

/**
 * - `phone`  a phone in the middle of the screen (or full-bleed on a real phone)
 * - `wide`   unfolded: the same device as a tablet
 * - `full`   the front app fills the whole browser window, for coding and dashboards
 */
export type DeviceMode = 'phone' | 'wide' | 'full';

export const os = createSlice('os', () => ({
  installed: [] as string[],
  installing: {} as Record<string, { startedAt: Ms; readyAt: Ms }>,
  /** Most recent first. */
  tasks: [] as OsTask[],
  front: null as string | null,
  mode: 'phone' as DeviceMode,
  /** What closing a full-window app returns to. */
  beforeFull: 'phone' as Exclude<DeviceMode, 'full'>,
  theme: 'dark' as 'dark' | 'light',
  wallpaper: 'aurora',
  dock: [] as string[],
  /** Launcher pages, 5 x 5 cells each: an app id, a folder, a widget or '' for nothing. Change them with ./home-layout. */
  pages: [[]] as string[][],
  folders: {} as Record<string, Folder>,
  /** Preinstalled apps already handed to this phone, so an uninstalled one does not come back after an update. */
  known: [] as string[],
  /** Apps whose notifications are switched off (App info). */
  muted: [] as string[],
  brightness: 1,
  /** Android's display size: how large everything is drawn. */
  size: 1,
  volume: 0.6,
  /** How to get around: Android's gestures, or its three buttons at the bottom. */
  navigation: 'gestures' as 'gestures' | 'buttons',
  quick: {
    wifi: true,
    bluetooth: true,
    dnd: false,
    airplane: false,
    autoRotate: true,
    battery: false
  } as Record<string, boolean>,
  /** What is cut off at home right now (./connection.ts). */
  cut: [] as Bill['kind'][]
}));

/** Per-session UI state that must not survive a reload. */
export const osUi = createSlice(
  'osUi',
  () => ({
    locked: true,
    /** The display is off (power button). Implies `locked`. */
    asleep: false,
    /** Shut down from the power menu; the power key starts the phone again. The world itself keeps going. */
    off: false,
    /** The PIN pad is up; `then` runs after unlocking (the notification or shortcut that was tapped). */
    unlocking: null as { then?: () => void } | null,
    powerMenu: false,
    /** The volume panel is visible until then (real time). */
    volumeUntil: 0,
    shade: false,
    drawer: false,
    recents: false,
    toasts: [] as { id: Id; text: string; action?: { label: string; run: () => void }; at: Ms }[],
    sheets: [] as {
      id: Id;
      render: (close: (value?: unknown) => void) => ReactNode;
      resolve: (value?: unknown) => void;
      /** The address of a web page that fills the screen instead of a sheet. */
      page?: string;
    }[]
  }),
  { persist: false }
);

/* ---------------------------------------------------- registry ---------------------------------------------------- */

let modules: ModuleDef[] = [];
export function registerModules(defs: ModuleDef[]): void {
  modules = defs;
}
export const allApps = (): AppManifest[] => modules.flatMap((m) => m.apps ?? []);
export const getApp = (id: string): AppManifest | undefined => allApps().find((app) => app.id === id);
export const isInstalled = (id: string): boolean => os.get().installed.includes(id);
/** Whether the player can be looking at this app: apps in the background go on running, and nothing there has been read. */
export const useOnScreen = (id: string): boolean => {
  const open = os.use(
    // The same screens are websites in Chrome.
    ({ front, tasks }) => front === id || front === 'chrome' || !tasks.some(({ appId }) => appId === id)
  );
  const locked = osUi.use((s) => s.locked);
  return open && !locked;
};

export function allSites(): { moduleId: string; site: SiteManifest }[] {
  return modules.flatMap((m) => (m.sites ?? []).map((site) => ({ moduleId: m.id, site })));
}
/** Exact hosts beat wildcards; 'www.' is ignored. */
export function findSite(host: string): { moduleId: string; site: SiteManifest } | undefined {
  const wanted = host.toLowerCase().replace(/^www\./, '');
  const sites = allSites();
  return (
    sites.find(({ site }) => site.hosts.includes(wanted)) ??
    sites.find(({ site }) => site.hosts.some((h) => h.startsWith('*.') && wanted.endsWith(h.slice(1))))
  );
}

/* --------------------------------------------------- navigation --------------------------------------------------- */

/**
 * Opens an app like tapping its icon, or at a route like following a link in the app in front, which Back then leads to.
 * What a notification points to lies above the app's first screen instead, as on Android.
 */
export function openApp(
  appId: string,
  path?: string,
  by: 'link' | 'notification' = path ? 'link' : 'notification'
): void {
  const app = getApp(appId);
  if (!app) return toast('App not found');
  if (!isInstalled(appId) && appId !== 'play') return openApp('play', `/details/${appId}`);
  const home = app.home ?? '/';
  os.set((s) => {
    const existing = s.tasks.find((t) => t.appId === appId);
    const fresh = path && path !== home && by === 'notification' ? [home, path] : [path ?? home];
    const task: OsTask = existing ?? { appId, stack: fresh, openedAt: clock.now() };
    if (existing && path && existing.stack.at(-1) !== path) existing.stack.push(path);
    if (by === 'link' && s.front && s.front !== appId)
      task.from = { appId: s.front, depth: task.stack.length };
    else delete task.from;
    task.openedAt = clock.now();
    s.tasks = [task, ...s.tasks.filter((t) => t !== existing)].slice(0, 12);
    s.front = appId;
  });
  osUi.set((s) => {
    s.shade = s.drawer = s.recents = false;
  });
  bus.emit('os.appOpened', { appId, path: os.get().tasks[0].stack.at(-1) ?? '/', asked: !!path });
}

export function navigateApp(appId: string, to: string, options: { replace?: boolean } = {}): void {
  os.set((s) => {
    const task = s.tasks.find((t) => t.appId === appId);
    if (!task) return;
    if (options.replace) task.stack[task.stack.length - 1] = to;
    else if (task.stack.at(-1) !== to) task.stack = [...task.stack.slice(-60), to];
  });
}

/** Back gesture inside an app; from its first screen it returns to the app with the link, or to the launcher. */
export function backApp(appId: string): void {
  const { tasks } = os.get();
  const task = tasks.find((t) => t.appId === appId);
  const from = task?.from;
  const before = from && task.stack.length <= from.depth && tasks.some((t) => t.appId === from.appId);
  if (!task || (task.stack.length <= 1 && !before)) return goHome();
  os.set((s) => {
    const left = s.tasks.find((t) => t.appId === appId)!;
    if (left.stack.length > 1) left.stack.pop();
    if (!before) return;
    delete left.from;
    s.tasks.sort((a, b) => Number(b.appId === from.appId) - Number(a.appId === from.appId));
    s.front = from.appId;
  });
}

export function goHome(): void {
  os.set((s) => {
    s.front = null;
    if (s.mode === 'full') s.mode = s.beforeFull;
  });
  osUi.set((s) => {
    s.shade = s.drawer = s.recents = false;
  });
}

export function closeTask(appId: string): void {
  os.set((s) => {
    s.tasks = s.tasks.filter((t) => t.appId !== appId);
    if (s.front !== appId) return;
    s.front = null;
    if (s.mode === 'full') s.mode = s.beforeFull;
  });
}

export function openRecents(): void {
  osUi.set((s) => {
    s.shade = s.drawer = false;
    s.recents = true;
  });
}

/** Turns the display off and locks, like the power button. */
export function sleep(): void {
  osUi.set((s) => {
    s.asleep = s.locked = true;
    s.shade = s.drawer = s.recents = s.powerMenu = false;
    s.unlocking = null;
  });
}

const backHandlers: { app: string | null; handler: () => boolean }[] = [];
let setupBack: (() => void) | null = null;
/**
 * First refusal on the Back gesture, for screens that hold something back should close first (a full-screen photo, a
 * selection). Return true when it was handled. Only asked while the app it was registered in is in front. Dialogs and
 * menus from src/ui need none of this. Returns unregister.
 */
export function onBack(handler: () => boolean): () => void {
  const entry = { app: os.get().front, handler };
  backHandlers.push(entry);
  return () => void backHandlers.splice(backHandlers.indexOf(entry), 1);
}

let pageBack: (() => boolean) | null = null;
/** For the web page on top of everything: true when there was a page before this one. */
export function onPageBack(handler: () => boolean): () => void {
  pageBack = handler;
  return () => {
    if (pageBack === handler) pageBack = null;
  };
}

/** What Back does while the phone is being set up, when no app is open yet. */
export function onSetupBack(handler: () => void): () => void {
  setupBack = handler;
  return () => {
    if (setupBack === handler) setupBack = null;
  };
}

/** An open dialog, sheet or menu of the app in front gets Back as Escape. True when one took it. */
function closeAppOverlay(appId: string): boolean {
  const roots = document.querySelectorAll<HTMLElement>(`[data-window="${appId}"] [data-overlay-root]`);
  const open = [...roots].filter((root) => root.childElementCount).at(-1);
  if (!open) return false;
  const modal = [...open.querySelectorAll('[role=dialog],[role=alertdialog],[role=menu],[role=listbox]')].at(
    -1
  );
  return !(modal ?? open.lastElementChild)?.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
  );
}

/** Android's Back: closes the topmost thing, then goes back inside the app, then home. */
export function systemBack(): void {
  // Nothing behind a skip may move. Once it is over, Back leaves what it tells.
  if (skip.get().now) return closeSkip();
  const ui = osUi.get();
  if (ui.powerMenu) return osUi.set((s) => void (s.powerMenu = false));
  const sheet = ui.sheets.at(-1);
  if (sheet) return void ((sheet.page && pageBack?.()) || closeSheet(sheet.id));
  if (ui.shade) return osUi.set((s) => void (s.shade = false));
  if (ui.unlocking) return osUi.set((s) => void (s.unlocking = null));
  if (setupBack) return setupBack();
  if (ui.locked) return;
  if (ui.recents) return osUi.set((s) => void (s.recents = false));
  if (ui.drawer) return osUi.set((s) => void (s.drawer = false));
  const { front } = os.get();
  for (const { app, handler } of [...backHandlers].reverse()) if (app === front && handler()) return;
  if (front && !closeAppOverlay(front)) backApp(front);
}

export { hasMobile, isOnline, wifiState } from './connection';

export function setMode(mode: DeviceMode): void {
  os.set((s) => {
    if (mode !== 'full') s.beforeFull = mode;
    s.mode = mode;
  });
}

/** Follows a link: into the native app when it claims the host and is installed, otherwise into a Chrome tab. */
export function openUrl(url: string, options: { newTab?: boolean; preferApp?: boolean } = {}): void {
  const full = /^[a-z]+:\/\//i.test(url) ? url : `https://${url}`;
  if (options.preferApp) {
    const { host, pathname, search } = new URL(full);
    const { appId, notInApp } = findSite(host)?.site ?? {};
    if (appId && isInstalled(appId) && !notInApp?.test(pathname)) return openApp(appId, pathname + search);
  }
  // Chrome would open under whatever lies on top of the phone, and nothing seems to happen.
  if (setupBack || (osUi.get().sheets.length && !findSite(new URL(full).host)))
    return osUi.set(
      (s) =>
        void s.sheets.push({ id: newId('sheet'), page: full, render: () => null, resolve: () => undefined })
    );
  bus.emit('os.openUrl', { url: full, newTab: options.newTab ?? true });
  openApp('chrome', undefined, 'link');
}

/* ------------------------------------------------- toasts & dialogs ----------------------------------------------- */

export function toast(text: string, action?: { label: string; run: () => void }): void {
  const id = newId('toast');
  osUi.set((s) => void (s.toasts = [...s.toasts.slice(-2), { id, text, action, at: Date.now() }]));
  setTimeout(
    () => osUi.set((s) => void (s.toasts = s.toasts.filter((t) => t.id !== id))),
    action ? 6000 : 3200
  );
}

/** System-level bottom sheet / dialog above every app. Resolves with whatever is passed to `close`. */
export function openSheet<T>(render: (close: (value?: T) => void) => ReactNode): Promise<T | undefined> {
  return new Promise((resolve) => {
    const id = newId('sheet');
    osUi.set((s) => {
      // A message from before would cover the sheet's buttons.
      s.toasts = [];
      s.sheets.push({
        id,
        render: render as (close: (value?: unknown) => void) => ReactNode,
        resolve: resolve as (value?: unknown) => void
      });
    });
  });
}
export function closeSheet(id: Id, value?: unknown): void {
  const sheet = osUi.get().sheets.find((s) => s.id === id);
  osUi.set((s) => void (s.sheets = s.sheets.filter((other) => other.id !== id)));
  sheet?.resolve(value);
}

/* ------------------------------------------------------- apps ----------------------------------------------------- */

export function completeInstall(appId: string): void {
  os.set((s) => {
    delete s.installing[appId];
    if (!s.installed.includes(appId)) s.installed.push(appId);
    if (!getApp(appId)?.hidden)
      Object.assign(s, addToHome({ dock: s.dock, pages: s.pages, folders: s.folders }, appId));
  });
  bus.emit('os.appInstalled', { appId });
}

export function uninstallApp(appId: string): void {
  closeTask(appId);
  os.set((s) => {
    s.installed = s.installed.filter((id) => id !== appId);
    Object.assign(s, removeFromHome({ dock: s.dock, pages: s.pages, folders: s.folders }, appId));
  });
  bus.emit('os.appUninstalled', { appId });
}

/** Android's share sheet: X, Gmail, Messages, Discord, LinkedIn or the clipboard. `media` are `vfs:` or https URLs. */
export async function share(content: ShareContent): Promise<void> {
  const { ShareSheet } = await import('./share-sheet');
  await openSheet<void>((close) => createElement(ShareSheet, { content, close: () => close() }));
}
export interface ShareContent {
  text?: string;
  url?: string;
  media?: string | string[];
  /** Subject line for mail. */
  title?: string;
  /** The same as a picture, for places that take no files. */
  picture?: string;
}

/** "Continue with Google" for any app or site. Sends the player to Google sign-up when they have no account yet. */
export async function continueWithGoogle(request: {
  service: string;
  appName: string;
}): Promise<{ id: Id; name: string; email: string; avatarUrl?: string } | null> {
  const chooser = tryService('googleSignIn');
  if (chooser) return chooser(request);
  toast('Google services are not available');
  return null;
}
