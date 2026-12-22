import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { tryService } from '@/kernel/services';
import { createSlice } from '@/kernel/slice';
import type { ReactNode } from 'react';
import type { AppManifest, ModuleDef, SiteManifest } from '@/contracts/module';
import type { Id, Ms } from '@/contracts/common';

declare module '@/kernel/bus' {
  interface WorldEvents {
    /** Chrome listens and opens a tab. */
    'os.openUrl': { url: string; newTab: boolean };
    'os.appOpened': { appId: string; path: string };
    'os.appInstalled': { appId: string };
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
  theme: 'dark' as 'dark' | 'light',
  wallpaper: 'aurora',
  dock: [] as string[],
  /** Launcher pages of app ids. */
  pages: [[]] as string[][],
  brightness: 1,
  volume: 0.6,
  quick: {
    wifi: true,
    bluetooth: true,
    dnd: false,
    airplane: false,
    autoRotate: true,
    battery: false
  } as Record<string, boolean>
}));

/** Per-session UI state that must not survive a reload. */
export const osUi = createSlice(
  'osUi',
  () => ({
    locked: true,
    shade: false,
    drawer: false,
    recents: false,
    toasts: [] as { id: Id; text: string; action?: { label: string; run: () => void }; at: Ms }[],
    sheets: [] as {
      id: Id;
      render: (close: (value?: unknown) => void) => ReactNode;
      resolve: (value?: unknown) => void;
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

/** Opens an app like tapping its icon, or at a route like tapping a notification. */
export function openApp(appId: string, path?: string): void {
  const app = getApp(appId);
  if (!app) return toast('App not found');
  if (!isInstalled(appId) && appId !== 'play') return openApp('play', `/details/${appId}`);
  os.set((s) => {
    const existing = s.tasks.find((t) => t.appId === appId);
    const task = existing ?? { appId, stack: [path ?? app.home ?? '/'], openedAt: clock.now() };
    if (existing && path && existing.stack.at(-1) !== path) existing.stack.push(path);
    task.openedAt = clock.now();
    s.tasks = [task, ...s.tasks.filter((t) => t !== existing)].slice(0, 12);
    s.front = appId;
  });
  osUi.set((s) => {
    s.shade = s.drawer = s.recents = false;
  });
  bus.emit('os.appOpened', { appId, path: os.get().tasks[0].stack.at(-1) ?? '/' });
}

export function navigateApp(appId: string, to: string, options: { replace?: boolean } = {}): void {
  os.set((s) => {
    const task = s.tasks.find((t) => t.appId === appId);
    if (!task) return;
    if (options.replace) task.stack[task.stack.length - 1] = to;
    else if (task.stack.at(-1) !== to) task.stack = [...task.stack.slice(-60), to];
  });
}

/** Back gesture inside an app; from its first screen it returns to the launcher. */
export function backApp(appId: string): void {
  const task = os.get().tasks.find((t) => t.appId === appId);
  if (!task || task.stack.length <= 1) return goHome();
  os.set((s) => void s.tasks.find((t) => t.appId === appId)?.stack.pop());
}

export function goHome(): void {
  os.set((s) => {
    s.front = null;
    if (s.mode === 'full') s.mode = 'phone';
  });
  osUi.set((s) => {
    s.shade = s.drawer = s.recents = false;
  });
}

export function closeTask(appId: string): void {
  os.set((s) => {
    s.tasks = s.tasks.filter((t) => t.appId !== appId);
    if (s.front === appId) s.front = null;
  });
}

export function setMode(mode: DeviceMode): void {
  os.set((s) => void (s.mode = mode));
}

/** Follows a link: into the native app when it claims the host and is installed, otherwise into a Chrome tab. */
export function openUrl(url: string, options: { newTab?: boolean; preferApp?: boolean } = {}): void {
  const full = /^[a-z]+:\/\//i.test(url) ? url : `https://${url}`;
  if (options.preferApp) {
    const { host, pathname, search } = new URL(full);
    const appId = findSite(host)?.site.appId;
    if (appId && isInstalled(appId)) return openApp(appId, pathname + search);
  }
  bus.emit('os.openUrl', { url: full, newTab: options.newTab ?? true });
  openApp('chrome');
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
    osUi.set(
      (s) =>
        void s.sheets.push({
          id,
          render: render as (close: (value?: unknown) => void) => ReactNode,
          resolve: resolve as (value?: unknown) => void
        })
    );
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
    if (!s.pages.some((page) => page.includes(appId)) && !s.dock.includes(appId)) {
      const page = s.pages.find((p) => p.length < 20);
      if (page) page.push(appId);
      else s.pages.push([appId]);
    }
  });
  bus.emit('os.appInstalled', { appId });
}

export function uninstallApp(appId: string): void {
  closeTask(appId);
  os.set((s) => {
    s.installed = s.installed.filter((id) => id !== appId);
    s.dock = s.dock.filter((id) => id !== appId);
    s.pages = s.pages.map((page) => page.filter((id) => id !== appId));
  });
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
