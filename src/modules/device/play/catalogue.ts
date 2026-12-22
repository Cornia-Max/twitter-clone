import { hash } from '@/kernel/rng';
import { bossOf, changed } from './changed';
import type { AppManifest } from '@/contracts/module';

export type StoreApp = AppManifest & {
  store: NonNullable<AppManifest['store']>;
  /** About how many have it. Only keeps the lists in order until the real number is there; never shown. */
  about?: string;
};

/** What the store lists: the apps of this world that have a store page. */
export const listed = (apps: AppManifest[], byApp = changed.get().byApp): StoreApp[] => {
  return apps
    .filter((app): app is StoreApp => !!app.store && !app.hidden && app.id !== 'play')
    .flatMap((app) => {
      const change = byApp[app.id];
      if (!change) return app;
      // Its own company still sees what it took out, or nobody could put it back.
      if (change.off && !bossOf(app.id)) return [];
      const { summary = app.store.summary, description = app.store.description } = change;
      return { ...app, store: { ...app.store, summary, description } };
    });
};

/** 'Developer tools' and 'Developer Tools' are one shelf; Google writes it 'Developer Tools'. */
export const categoryOf = ({ store }: StoreApp): string =>
  store.category.trim().replace(/\b[a-z]/g, (letter) => letter.toUpperCase());

const UNIT: Record<string, number> = { K: 1e3, M: 1e6, B: 1e9 };
/** '10B+' → 10_000_000_000. Texts without a number count as nothing. */
export function countOf(text = ''): number {
  const match = /([\d.,]+)\s*([KMB])?/i.exec(text);
  return match ? Number(match[1].replace(/,/g, '')) * (UNIT[match[2]?.toUpperCase()] ?? 1) : 0;
}

export const topApps = (apps: StoreApp[], category?: string): StoreApp[] =>
  apps
    .filter((app) => !category || categoryOf(app) === category)
    .sort(
      (a, b) =>
        countOf(b.store.downloads ?? b.about) - countOf(a.store.downloads ?? a.about) ||
        countOf(b.store.reviews) - countOf(a.store.reviews) ||
        a.name.localeCompare(b.name)
    );

/** Shelves with the most apps first; a single app does not make a shelf. */
export function shelves(apps: StoreApp[]): { category: string; apps: StoreApp[] }[] {
  return [...Map.groupBy(apps, categoryOf)]
    .map(([category, list]) => ({ category, apps: topApps(list) }))
    .sort((a, b) => b.apps.length - a.apps.length || a.category.localeCompare(b.category));
}

/** Names first, then who made it, then what the page says. */
export function searchApps(apps: StoreApp[], query: string): StoreApp[] {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const score = (app: StoreApp): number => {
    const name = app.name.toLowerCase();
    const near = `${app.id} ${app.store.developer} ${categoryOf(app)}`.toLowerCase();
    const far = `${app.store.summary} ${app.store.description}`.toLowerCase();
    let total = 0;
    for (const word of words) {
      const hit = name.startsWith(word)
        ? 12
        : name.includes(word)
          ? 8
          : near.includes(word)
            ? 4
            : far.includes(word)
              ? 1
              : 0;
      if (!hit) return 0;
      total += hit;
    }
    return total + (name === words.join(' ') ? 40 : 0);
  };
  return topApps(apps)
    .map((app) => ({ app, points: score(app) }))
    .filter(({ points }) => points > 0)
    .sort((a, b) => b.points - a.points)
    .map(({ app }) => app);
}

/** Changes when the store page of an app does: then there is an update for it. */
export const editionOf = (app: StoreApp): string =>
  hash(JSON.stringify([app.name, app.store.sizeMb, app.store.description, app.store.summary])).toString(36);
