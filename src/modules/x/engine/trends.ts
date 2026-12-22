import { clock, HOUR, MINUTE } from '@/kernel/clock';
import { hash, rng } from '@/kernel/rng';
import { mirror } from '@/mirror';
import { getPlayer } from '@/world/player';
import { progress } from './metrics';
import { isOut, life, posts, setBusy, trendState } from './state';
import type { Ms } from '@/contracts/common';
import type { XTrend } from '@/contracts/social';

type Story = ReturnType<typeof life.get>['stories'][number];

/** Subjects of this world that are being talked about, with a count that follows the interest they get. */
export function worldTrends(now: Ms): XTrend[] {
  const subjects = new Map<string, Story[]>();
  for (const story of life.get().stories) {
    if (story.importance < 0.12 || now - story.at >= 30 * HOUR || story.at > now) continue;
    const key = story.phrase.toLowerCase();
    subjects.set(key, [...(subjects.get(key) ?? []), story]);
  }
  return [...subjects]
    .map(([key, stories]) => {
      const written = Object.values(posts.get().byId).filter(
        (p) => isOut(p, now) && p.text.toLowerCase().includes(key)
      ).length;
      const count = stories.reduce((sum, { at, phrase, importance }) => {
        const peak = 250_000 * importance ** 2.2 * rng(`trend:${phrase}`).float(0.6, 1.5);
        return sum + Math.round(peak * progress(at, 5 * HOUR, now));
      }, written);
      const main = stories.reduce((a, b) => (b.importance >= a.importance ? b : a));
      return {
        // The real trends can have the same subject: the two are listed next to each other.
        id: `trend_world_${hash(key).toString(36)}`,
        title: main.phrase,
        category: 'Trending',
        posts: count,
        summary: main.title,
        provenance: 'fictional' as const
      };
    })
    .sort((a, b) => (b.posts ?? 0) - (a.posts ?? 0));
}

/** Real trends of the player's country, plus whatever this world cannot stop talking about. */
export async function refreshTrends(maxAge = 15 * MINUTE): Promise<void> {
  const now = clock.now();
  if (now - trendState.get().at < maxAge) return;
  trendState.set((s) => void (s.at = now));
  setBusy('trends', true);
  try {
    const home = getPlayer()?.home;
    const [searches, news] = await Promise.all([
      mirror.trends(home?.countryCode || 'US'),
      mirror.news({ countryCode: home?.countryCode || 'US', limit: 12 })
    ]);
    const real: XTrend[] = searches.slice(0, 20).map((item) => ({
      id: `trend_${hash(item.title).toString(36)}`,
      title: item.title,
      category: home?.country ? `Trending in ${home.country}` : 'Trending',
      summary: item.news[0]?.title,
      provenance: 'mirrored'
    }));
    const stories: XTrend[] = news.map((item) => ({
      id: `news_${hash(item.url).toString(36)}`,
      title: item.title,
      category: `News · ${item.source}`,
      summary: item.snippet,
      provenance: 'mirrored'
    }));
    if (real.length || stories.length) trendState.set((s) => void (s.items = [...real, ...stories]));
    // Nothing came back: try again in a minute instead of waiting for the next round.
    else trendState.set((s) => void (s.at = now - maxAge + MINUTE));
  } finally {
    setBusy('trends', false);
  }
}

/** In-world subjects first come second and fourth, the way promoted relevance feels on X, never on top of real news. */
export function mixTrends(real: XTrend[], invented: XTrend[]): XTrend[] {
  const out = [...real];
  invented.slice(0, 5).forEach((trend, i) => out.splice(Math.min(out.length, 1 + i * 2), 0, trend));
  return out;
}
