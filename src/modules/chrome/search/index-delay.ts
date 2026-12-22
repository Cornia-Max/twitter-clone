import { DAY, HOUR } from '@/kernel/clock';
import { clamp, rng } from '@/kernel/rng';
import type { Ms } from '@/contracts/common';

/**
 * When Google first shows a new page. A new site waits for days; a link from somewhere it already crawls brings it
 * forward; big platforms are read all the time.
 */
export function indexedAt(page: {
  key: string;
  onlineAt: Ms;
  /** Hosted by a platform that is crawled constantly (X, Hugging Face, GitHub, Medium). */
  platform?: boolean;
  /** *.vercel.app and friends: crawled later than a domain of one's own. */
  shared?: boolean;
  /** When the first known page linked to it. */
  linkedAt?: Ms;
}): Ms {
  const r = rng(`crawl:${page.key}`);
  if (page.platform) return page.onlineAt + r.float(1.5, 14) * HOUR;
  const own = page.onlineAt + (page.shared ? r.float(5, 16) : r.float(2.5, 9)) * DAY;
  if (page.linkedAt === undefined) return own;
  return Math.min(own, Math.max(page.onlineAt, page.linkedAt) + r.float(4, 30) * HOUR);
}

/** How much Google trusts a site of the player: age, people who come, articles that link to it. */
export const authorityOf = (site: { ageMs: Ms; visitorsMonth: number; articles: number }): number =>
  clamp(
    0.03 +
      0.12 * (1 - Math.exp(-site.ageMs / (200 * DAY))) +
      0.1 * Math.log10(1 + site.visitorsMonth) +
      0.07 * Math.min(6, site.articles),
    0,
    0.95
  );

/** What robots.txt and the page itself say about being listed. */
export function mayIndex(robots: string | null, html: string, path = '/'): boolean {
  if (/<meta[^>]+name=["']?(robots|googlebot)["']?[^>]+content=["'][^"']*noindex/i.test(html)) return false;
  if (!robots) return true;
  let applies = false;
  let grouped = false;
  let best: { length: number; allow: boolean } | null = null;
  for (const raw of robots.split(/\r?\n/)) {
    const [name, ...rest] = raw.replace(/#.*$/, '').split(':');
    const field = name.trim().toLowerCase();
    const value = rest.join(':').trim();
    if (field === 'user-agent') {
      if (grouped) applies = false;
      grouped = false;
      applies ||= value === '*' || /googlebot/i.test(value);
      continue;
    }
    if (field !== 'allow' && field !== 'disallow') continue;
    grouped = true;
    if (!applies || !value || !path.startsWith(value.replace(/\*.*$/, ''))) continue;
    if (!best || value.length >= best.length) best = { length: value.length, allow: field === 'allow' };
  }
  return best?.allow ?? true;
}
