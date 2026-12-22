import { current } from 'immer';
import { addToHome, addToMain, firstLayout, isFolder, isWidget, removeFromHome } from '../home-layout';
import { allApps, os } from '../api';
import type { HomeLayout } from '../home-layout';

/** What people reach for first goes on the main page, whatever order the modules are listed in. */
const FAVOURITES = [
  'x',
  'gmail',
  'discord',
  'linkedin',
  'huggingface',
  'bank',
  'company',
  'colab',
  'terminal',
  'claude',
  'calendar',
  'photos',
  'files',
  'wallet',
  'github',
  'vscode',
  'stripe',
  'runpod',
  'amazon',
  'news',
  'weather'
];
/** These come with an update and still go on the main page, where there is room. */
const ON_MAIN = new Set(['company']);
const DOCK_ORDER = ['phone', 'messages', 'x', 'chrome', 'play', 'camera', 'gmail', 'discord'];

const byRank =
  (order: string[]) =>
  (a: string, b: string): number => {
    const rank = (id: string): number => order.indexOf(id) + 1 || order.length + 1;
    return rank(a) - rank(b);
  };

/**
 * Installs and lays out the preinstalled apps on a new phone; later, adds the ones that came with an update and drops
 * what no longer exists. Apps the player removed stay removed.
 */
export function prepareHome(): void {
  const apps = allApps();
  const exists = new Set(apps.map((app) => app.id));
  const fresh = apps.filter((app) => app.preinstalled && !os.get().known.includes(app.id));
  os.set((s) => {
    const firstTime = !s.known.length;
    s.installed = [
      ...new Set([...s.installed.filter((id) => exists.has(id)), ...fresh.map((app) => app.id)])
    ];
    s.known = [...new Set([...s.known, ...fresh.map((app) => app.id)])];
    s.tasks = s.tasks.filter((t) => s.installed.includes(t.appId));
    if (s.front && !s.tasks.some((t) => t.appId === s.front)) s.front = null;
    if (s.mode === 'full' && !s.front) s.mode = s.beforeFull;

    const visible = fresh.filter((app) => !app.hidden);
    if (firstTime) {
      const dock = visible
        .filter((app) => app.dock)
        .map((app) => app.id)
        .sort(byRank(DOCK_ORDER));
      const others = visible
        .filter((app) => !app.dock)
        .map((app) => app.id)
        .sort(byRank(FAVOURITES));
      const extra = s.installed.filter(
        (id) => !visible.some((app) => app.id === id) && !apps.find((a) => a.id === id)?.hidden
      );
      Object.assign(s, firstLayout(dock, [...others, ...extra]));
      return;
    }
    const { dock, pages, folders } = current(s);
    let layout: HomeLayout = { dock, pages, folders };
    const onHome = [
      ...dock,
      ...pages.flat(),
      ...Object.values(folders).flatMap(({ apps: inside }) => inside)
    ];
    for (const id of onHome)
      if (id && !isFolder(id) && !isWidget(id) && !s.installed.includes(id) && !s.installing[id])
        layout = removeFromHome(layout, id);
    for (const { id } of visible) layout = (ON_MAIN.has(id) ? addToMain : addToHome)(layout, id);
    Object.assign(s, layout);
  });
}
