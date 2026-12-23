import { oneLine } from '@/brain/quote';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { mirror } from '@/mirror';
import { worldBrief } from '@/world/brief';
import { headlines } from '@/world/headlines';
import { getPlayer } from '@/world/player';
import { publicServer } from './catalogue';
import { employeeOf, userOf } from './people';
import { briefOf, reputationIn } from './place';
import { guilds, serverOf, setServer } from './state';
import type { Embed, Server } from './types';
import type { Id, Ms } from '@/contracts/common';

export interface NewsFact {
  title: string;
  url: string;
  source: string;
  at: Ms;
  imageUrl?: string;
  snippet?: string;
}

/** Real news of the last days that this community would care about. */
export async function newsFor(server: Server): Promise<NewsFact[]> {
  const entry = publicServer(server.catalogueId);
  if (!entry) return [];
  const [hn, articles] = await Promise.all([
    entry.news.hackerNews ? mirror.hackerNews('top', 30) : [],
    entry.news.query ? mirror.news({ query: entry.news.query, limit: 10 }) : []
  ]);
  const wanted = new RegExp(
    [...entry.tags, entry.regulars].map((t) => t.replace(/[()[\]\\+*?]/g, '')).join('|'),
    'i'
  );
  const stories = hn.map(({ title, url, at }) => ({ title, url, at, source: hostOf(url) }));
  // What fits the server first, then a few big stories everyone in tech has seen.
  const fitting = stories.filter(({ title }) => wanted.test(title));
  const rest = stories.filter((story) => !fitting.includes(story));
  return [
    ...fitting.slice(0, 4),
    ...articles.slice(0, 4).map(({ title, url, source, publishedAt, imageUrl, snippet }) => ({
      title,
      url,
      source,
      at: publishedAt,
      imageUrl,
      snippet
    })),
    ...rest.slice(0, 3)
  ].slice(0, 8);
}
const hostOf = (url: string): string => {
  try {
    return new URL(url).host.replace(/^www\./, '');
  } catch {
    return 'news.ycombinator.com';
  }
};

export const newsEmbed = (fact: NewsFact): Embed => ({
  url: fact.url,
  site: fact.source,
  title: fact.title,
  description: fact.snippet,
  imageUrl: fact.imageUrl,
  provenance: 'mirrored'
});

/** Adds something worth talking about to a server. The same key is not raised twice. */
export function addCause(serverId: Id, key: string, text: string, at: Ms = clock.now()): boolean {
  if (serverOf(serverId)?.causes.some((cause) => cause.key === key)) return false;
  setServer(serverId, (s) => {
    s.causes = [...s.causes.filter((cause) => at - cause.at < 7 * DAY), { key, text, at }].slice(-12);
  });
  return true;
}

export const companyServers = (): Server[] =>
  Object.values(guilds.get().servers).filter(({ kind }) => kind === 'company');
export const communityServers = (): Server[] =>
  Object.values(guilds.get().servers).filter(({ kind }) => kind === 'own');

const when = (at: Ms, now: Ms): string => {
  const hours = Math.round((now - at) / HOUR);
  return hours < 1
    ? 'within the last hour'
    : hours < 48
      ? `${hours} hours ago`
      : `${Math.round(hours / 24)} days ago`;
};

/** Everything people in this server can know, as facts. */
export function factsFor(server: Server | undefined, now: Ms = clock.now()): string {
  const lines: string[] = [];
  if (!server || server.kind === 'public') {
    const home = getPlayer()?.home;
    lines.push(
      `<world>\nNow: ${new Date(now).toLocaleString('en-US', { dateStyle: 'full', timeStyle: 'short', timeZone: home?.timezone })} (${home?.timezone ?? 'UTC'}).`
    );
    const big = headlines
      .get()
      .items.filter(({ at, importance }) => now - at < 5 * DAY && importance >= 0.35)
      .slice(0, 4);
    for (const { title, at } of big) lines.push(`- ${title} (${when(at, now)})`);
    lines.push('</world>');
    const entry = publicServer(server?.catalogueId);
    const known = briefOf(entry);
    if (known)
      lines.push(
        `<the_organisation behind this server, as the public knows it>\n${known}\n</the_organisation>`
      );
    const past = reputationIn(entry);
    if (past.length)
      lines.push(
        `<the_player_and_the_organisation: its staff know this, others what was public>\n${past.map((line) => `- ${line}`).join('\n')}\n</the_player_and_the_organisation>`
      );
  } else lines.push(worldBrief({ insider: server.kind === 'company' }));

  if (server) {
    const recent = server.causes.filter(({ at }) => now - at < 4 * DAY);
    if (recent.length)
      lines.push(
        `<happened>\n${recent.map(({ text, at }) => `- ${when(at, now)}: ${text}`).join('\n')}\n</happened>`
      );
  }
  if (server?.kind === 'company') {
    const work = tryService('workforce')?.work() ?? [];
    const open = work.filter(
      ({ status, createdAt, dueAt }) =>
        status === 'doing' ||
        status === 'blocked' ||
        (status === 'done' && now - Math.max(createdAt, dueAt) < 2 * DAY)
    );
    if (open.length)
      lines.push(
        `<work>\n${open
          .slice(-14)
          .map(({ title, status, hours, createdAt, dueAt, employeeId, result }) => {
            const who = Object.keys(server.members).find((id) => employeeOf(id)?.id === employeeId);
            const said = result ? oneLine(result).slice(0, 220) : '';
            const since = work
              .filter((w) => w.employeeId === employeeId && (w.doneAt ?? 0) > createdAt && w.files?.length)
              .flatMap((w) => w.files!.map(({ name }) => `${name} (${when(w.doneAt!, now)})`));
            const due = new Date(dueAt).toLocaleDateString('en-US', {
              weekday: 'short',
              month: 'short',
              day: 'numeric',
              timeZone: getPlayer()?.home.timezone
            });
            const stands = {
              doing: `in the works${hours ? `, due ${due}` : ', only just taken on'}, nothing to show so far`,
              blocked: `stuck since ${when(createdAt, now)}, when they asked the player this: ${said}${since.length ? ` Since then they have handed over ${since.slice(-3).join(', ')}, which may be just that.` : ' Nothing written or made so far.'}`,
              done: `handed in: ${said}`,
              dropped: ''
            }[status];
            return `- ${title} (${who ? userOf(who).username : 'somebody'}): ${stands}`;
          })
          .join('\n')}\n</work>`
      );
  }
  return lines.join('\n');
}
