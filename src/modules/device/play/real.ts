import { clock, DAY, HOUR } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { mirror } from '@/mirror';
import { isOnline } from '@/os/api';
import type { Ms } from '@/contracts/common';
import type { MirrorPlayApp } from '@/contracts/mirror';
import type { StoreApp } from './catalogue';

/** The same app in the real Google Play. Those that are not here do not exist there. */
const PACKAGES: Record<string, string> = {
  claude: 'com.anthropic.claude',
  chatgpt: 'com.openai.chatgpt',
  gemini: 'com.google.android.apps.bard',
  grok: 'ai.x.grok',
  bank: 'com.chase.sig.android',
  paypal: 'com.paypal.android.p2pmobile',
  wallet: 'com.google.android.apps.walletnfcrel',
  messages: 'com.google.android.apps.messaging',
  phone: 'com.google.android.dialer',
  contacts: 'com.google.android.contacts',
  clock: 'com.google.android.deskclock',
  calculator: 'com.google.android.calculator',
  calendar: 'com.google.android.calendar',
  notes: 'com.google.android.keep',
  chrome: 'com.android.chrome',
  news: 'com.google.android.apps.magazines',
  github: 'com.github.android',
  photos: 'com.google.android.apps.photos',
  files: 'com.google.android.apps.nbu.files',
  maps: 'com.google.android.apps.maps',
  youtube: 'com.google.android.youtube',
  drive: 'com.google.android.apps.docs',
  docusign: 'com.docusign.ink',
  discord: 'com.discord',
  gmail: 'com.google.android.gm',
  robinhood: 'com.robinhood.android',
  linkedin: 'com.linkedin.android',
  amazon: 'com.amazon.mShop.android.shopping',
  gofundme: 'com.GoFundMe.GoFundMe',
  clio: 'com.themis.clientmobile',
  gusto: 'com.gusto.money',
  carta: 'com.esharesinc.android',
  stripe: 'com.stripe.android.dashboard',
  terminal: 'com.termux',
  x: 'com.twitter.android',
  safety: 'com.google.android.apps.safetyhub',
  camera: 'com.google.android.GoogleCamera',
  weather: 'com.google.android.apps.weather',
  slack: 'com.Slack'
};
/** The app of this world behind the name of a package. */
export const appOfPackage = (id: string): string | undefined =>
  Object.keys(PACKAGES).find((app) => PACKAGES[app] === id);
export const isPackage = (id: string): boolean => /^[a-zA-Z]\w*(\.\w+)+$/.test(id);

type Counted = Pick<
  MirrorPlayApp,
  'downloads' | 'rating' | 'ratings' | 'stars' | 'screenshots' | 'updatedAt' | 'whatsNew'
> & { at: Ms };
export const counted = createSlice('device_play_counted', () => ({ byApp: {} as Record<string, Counted> }));

/** Pages of real apps that this world has no copy of, by their package. `null`: the store does not have it. */
export const abroad = createSlice(
  'device_play_abroad',
  () => ({
    pages: {} as Record<string, (MirrorPlayApp & { at: Ms }) | null>,
    /** What was found for some words. */
    found: {} as Record<string, string[]>
  }),
  { persist: false }
);

export const short = (n: number): string =>
  new Intl.NumberFormat('en-US', { notation: 'compact', maximumSignificantDigits: 3 }).format(n);

/**
 * An app with the numbers its page in the real store shows, and without any as long as nobody has read them or when the
 * real store does not have it.
 */
export function withCounts(app: StoreApp, byApp = counted.get().byApp): StoreApp {
  const now = byApp[app.id];
  return {
    ...app,
    about: app.store.downloads,
    store: {
      ...app.store,
      rating: now?.rating && Math.round(now.rating * 10) / 10,
      reviews: now?.ratings ? `${short(now.ratings)} reviews` : undefined,
      // Google writes '1+' for apps that come with its own phones and are never downloaded.
      downloads: now?.downloads === '1+' ? undefined : now?.downloads
    }
  };
}

const asked = new Map<string, number>();
let queue: string[] = [];
let busy = 0;

function next(): void {
  while (busy < 2 && queue.length) {
    const id = queue.shift()!;
    busy++;
    void mirror
      .playApp(PACKAGES[id])
      .then((app) => {
        if (!app) return;
        const { downloads, rating, ratings, stars, screenshots, updatedAt, whatsNew } = app;
        counted.set(
          (s) =>
            void (s.byApp[id] = {
              ...{ downloads, rating, ratings, stars, screenshots, updatedAt, whatsNew },
              at: clock.now()
            })
        );
      })
      .catch(() => undefined)
      .finally(() => {
        busy--;
        next();
      });
  }
}

/** Reads the numbers of apps somebody looks at, once a day, two pages at a time. The first ones come first. */
export function countApps(ids: string[]): void {
  if (!isOnline()) return;
  const now = Date.now();
  const wanted = ids.filter(
    (id) =>
      PACKAGES[id] &&
      clock.now() - (counted.get().byApp[id]?.at ?? 0) > DAY &&
      now - (asked.get(id) ?? 0) > HOUR
  );
  for (const id of wanted) asked.set(id, now);
  queue = [...wanted, ...queue];
  next();
}

/** The page of a real app that is not in this world. */
export async function readAbroad(id: string): Promise<void> {
  if (abroad.get().pages[id] !== undefined || !isOnline()) return;
  const app = await mirror.playApp(id).catch(() => undefined);
  if (app === undefined) return;
  abroad.set((s) => void (s.pages[id] = app && { ...app, at: clock.now() }));
}

/** 'https://play.google.com/store/apps/details?id=com.duolingo&hl=en' → 'com.duolingo' */
export const packageIn = (link: string): string | undefined =>
  /play\.google\.com\/store\/apps\/details\?(?:[^#]*&)?id=([\w.]+)/.exec(link)?.[1];

const searching = new Set<string>();
/** Looks for real apps that are not in this world. Google's own store search is closed to programs. */
export async function searchAbroad(query: string): Promise<void> {
  const words = query.trim().toLowerCase();
  if (words.length < 2 || abroad.get().found[words] || searching.has(words) || !isOnline()) return;
  searching.add(words);
  try {
    const [known, ...hits] = await Promise.all([
      mirror.playFind(words).catch((): string[] => []),
      ...[`${words} android app play.google.com`, `site:play.google.com/store/apps/details ${words}`].map(
        (question) => mirror.webSearch(question).catch(() => [])
      )
    ]);
    const ids = [
      ...new Set([...known, ...hits.flatMap((list) => list.flatMap(({ url }) => packageIn(url) ?? []))])
    ]
      .filter((id) => !appOfPackage(id))
      .slice(0, 10);
    await Promise.all(ids.map(readAbroad));
    const { pages } = abroad.get();
    const asked = words.split(/\s+/);
    // The web search also brings what merely links to the store.
    const fits = (id: string): boolean => {
      const page = pages[id];
      const name = page && `${page.title} ${page.developer}`.toLowerCase();
      return !!name && (known.includes(id) || asked.some((word) => word.length > 1 && name.includes(word)));
    };
    const found = ids.filter(fits);
    // Nothing may also mean that nobody answered: the next time asks again.
    if (found.length) abroad.set((s) => void (s.found[words] = found));
  } finally {
    searching.delete(words);
  }
}
