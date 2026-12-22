import { provide } from '@/kernel/services';
import { contributeBrief } from '@/world/brief';
import { clock, DAY } from '@/kernel/clock';
import { getPlayer, player } from '@/world/player';
import { openComments } from './comments';
import { openDesk } from './desk';
import { outletActor, outlets, staff } from './outlets';
import { grantPressPowers } from './powers';
import { press } from './state';
import { openWritersRoom } from './write';
import type { Article } from './state';
import type { Unsubscribe } from '@/contracts/common';

const bare = (url: string): string =>
  url
    .replace(/^https?:\/\/(www\.)?/, '')
    .replace(/[?#].*$/, '')
    .replace(/\/$/, '');

export const findArticle = (url: string, all: Article[] = press.get().articles): Article | undefined => {
  const wanted = bare(url);
  return all.find((article) => bare(article.url) === wanted);
};

provide('press', { articles: () => press.get().articles, article: (url) => findArticle(url) });

/** Hires everybody, once it is known which town the local paper is in. */
function staffUp(): boolean {
  if (!getPlayer()) return false;
  for (const outlet of outlets()) {
    outletActor(outlet);
    staff(outlet);
  }
  return true;
}

/** The people of the newsrooms exist from the start, so anybody can write to them. */
export function openNewsrooms(): Unsubscribe {
  const waiting = staffUp() ? undefined : player.subscribe(() => staffUp() && waiting?.());
  contributeBrief('press', () => {
    const recent = press
      .get()
      .articles.filter((a) => clock.now() - a.publishedAt < 7 * DAY)
      .slice(0, 2);
    return recent.map((a) => `${a.outlet} wrote: "${a.title}"`);
  });
  const stops = [openDesk(), openWritersRoom(), openComments(), grantPressPowers(), () => waiting?.()];
  return () => stops.forEach((stop) => stop());
}
