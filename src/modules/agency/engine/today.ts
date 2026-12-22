import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { mirror } from '@/mirror';
import { getPlayer } from '@/world/player';
import type { Ms } from '@/contracts/common';
import type { NewsItem } from '@/contracts/mirror';

/** The real front page of these days: what everybody in the world has in front of them, whoever they are. */
export const realNews = createSlice(
  'agencyNews',
  () => ({ at: 0 as Ms, items: [] as { at: Ms; title: string; source: string }[] }),
  { compact: (s) => ({ ...s, items: s.items.slice(0, 40) }) }
);

const FRESH: Ms = 3 * HOUR;
/** Another corner of the world with every edition, so that not everything is about technology. */
const CORNERS = ['SPORTS', 'ENTERTAINMENT', 'SCIENCE', 'WORLD', 'HEALTH'];

const some = (items: NewsItem[], count: number): NewsItem[] => items.slice(0, count);

async function refresh(now: Ms): Promise<void> {
  if (now - realNews.get().at < FRESH) return;
  const country = getPlayer()?.home.countryCode || 'US';
  const corner = CORNERS[Math.floor(now / FRESH) % CORNERS.length];
  const [front, home, tech, business, other] = await Promise.all([
    mirror.news({ countryCode: 'US', limit: 6 }),
    country === 'US' ? [] : mirror.news({ countryCode: country, limit: 6 }),
    mirror.news({ topic: 'TECHNOLOGY', countryCode: 'US', limit: 6 }),
    mirror.news({ topic: 'BUSINESS', countryCode: 'US', limit: 6 }),
    mirror.news({ topic: corner, countryCode: 'US', limit: 6 })
  ]);
  const found = [
    ...some(front, 3),
    ...some(home, 3),
    ...some(tech, 4),
    ...some(business, 2),
    ...some(other, 3)
  ];
  realNews.set((s) => {
    // Nothing could be reached: ask again soon.
    s.at = found.length ? now : now - FRESH + 20 * MINUTE;
    const known = new Set(s.items.map(({ title }) => title));
    s.items.unshift(
      ...found
        .filter(({ title }) => !known.has(title))
        .map(({ title, source, publishedAt }) => ({ at: publishedAt, title: title.slice(0, 130), source }))
    );
    s.items.splice(40);
  });
}

/** The real headlines of the day before a moment. After an absence that is what was in the papers back then. */
export async function newsOf(at: Ms): Promise<string[]> {
  await refresh(clock.now());
  return realNews
    .get()
    .items.filter((n) => n.at <= at && at - n.at < 1.5 * DAY)
    .slice(0, 14)
    .map(({ title, source }) => `${title} (${source})`);
}
