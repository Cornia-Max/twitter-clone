import { provide } from '@/kernel/services';
import { contributeBrief } from '@/world/brief';
import { clock, DAY } from '@/kernel/clock';
import { getActor } from '@/world/actors';
import { headlines } from '@/world/headlines';
import { getPlayer, player } from '@/world/player';
import { pressDomain } from '@/world/press-house';
import { openComments } from './comments';
import { openDesk, startStory } from './desk';
import { outletActor, outletOfActor, outlets, staff } from './outlets';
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

provide('press', {
  articles: () => press.get().articles,
  article: (url) => findArticle(url),
  cover: ({ outletActorId, headlineId, angle, at }) => {
    const event = headlines.get().items.find(({ id }) => id === headlineId);
    const actor = getActor(outletActorId);
    const ours = outletOfActor(outletActorId);
    const domain = !ours && actor ? pressDomain(actor) : undefined;
    if (!event || !(ours || domain)) return;
    startStory({
      outlet: ours?.id ?? domain!,
      event,
      angle,
      kind: ours ? 'article' : 'brief',
      // The one who was told it writes it, unless it was told to the paper as a whole.
      authorId: ours && actor?.kind === 'persona' ? actor.id : undefined,
      at
    });
  },
  drop: (headlineIds) =>
    press.set((s) => {
      s.inbox = s.inbox.filter((id) => !headlineIds.includes(id));
      for (const story of s.stories)
        if (story.headlineId && headlineIds.includes(story.headlineId) && story.stage !== 'published')
          story.stage = 'spiked';
    })
});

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
