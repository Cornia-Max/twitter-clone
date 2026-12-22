import { getActor } from '../actors';
import { headlines } from '../headlines';
import { overlap } from '../journal';
import { findOrg } from '../orgs';
import { sites } from '../sites';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Headline } from '../headlines';

/* Everything people of this world say about a page, wherever they say it. Each app knows its own rooms. */

/** What is looked for: a page, and what happened to it. */
export interface Subject {
  /** Without www. */
  host: string;
  path: string;
  /** Words by which one recognises the page or its change without its address. */
  words: string[];
  /** Whose page it is: the names people call them by. */
  names: string[];
  /** News of this world that is about it. */
  news: Headline[];
  /** When the oldest of all this happened. What was said before is about something else. */
  since: Ms;
}

export interface Heard {
  id: string;
  /** App it opens in, for the mark beside it. */
  brand: string;
  /** 'X', 'Hacker News', 'Slack · #general'. */
  where: string;
  who: string;
  actorId?: Id;
  text: string;
  at: Ms;
  /** What more there is behind it: '14 comments'. */
  more?: string;
  open: { app: string; path: string } | { url: string };
}

type Ask = (subject: Subject) => Heard[];
const rooms = new Map<string, Ask>();
export function tellTalk(id: string, ask: Ask): Unsubscribe {
  rooms.set(id, ask);
  return () => void rooms.delete(id);
}

const bare = (host: string): string => host.toLowerCase().replace(/^www\./, '');
const spelled = (text: string): string => ` ${text.toLowerCase().replace(/[^\p{L}\p{N}./-]+/gu, ' ')} `;

/** Whether words somebody said at that time are about it. */
export function isAbout(text: string, at: Ms, { host, path, words, names, news, since }: Subject): boolean {
  const lower = text.toLowerCase();
  if (host && lower.includes(host)) {
    if (path === '/' || lower.includes(`${host}${path}`)) return true;
    // Another page of the same site is another page.
    if (!new RegExp(`${host.replace(/[.]/g, '\\.')}/\\w`).test(lower)) return true;
  }
  if (!since || at < since - 60_000) return false;
  if (words.some((word) => overlap(word, text) > 0.6)) return true;
  if (news.some(({ title, url }) => (url && text.includes(url)) || overlap(title, text) > 0.55)) return true;
  const said = spelled(text);
  const named = names.some((name) => name.length > 2 && said.includes(` ${name.toLowerCase()} `));
  return (
    named &&
    [...words, ...news.map(({ title, facts }) => `${title} ${facts}`)].some((word) =>
      shares(word, said, names)
    )
  );
}

/** Two rarer words in common, beside the name everybody uses. */
function shares(source: string, said: string, names: string[]): boolean {
  const own = new Set(names.flatMap((name) => name.toLowerCase().split(/\s+/)));
  const terms = new Set(
    (source.toLowerCase().match(/\p{L}{4,}|\d[\d.]+/gu) ?? []).filter(
      (term) => !own.has(term) && !COMMON.has(term)
    )
  );
  let hits = 0;
  for (const term of terms) if (said.includes(` ${term}`)) hits++;
  return hits >= 2;
}
const COMMON = new Set(
  'about after again also have this that with from into just only more most over some than then them they when were your what will page site home much very been does make made said says their there these those which while would could should website changed change company people today since visible front saying other every because where being'.split(
    ' '
  )
);

/** Puts together what is known about a page: its changes in this world and the news about it. */
export function subjectOf(url: string, names: string[] = [], extra: string[] = []): Subject {
  const { hostname, pathname } = URL.canParse(url) ? new URL(url) : { hostname: '', pathname: '/' };
  const host = bare(hostname);
  const changes = sites
    .get()
    .changes.filter(
      (one) => bare(one.host) === host && (one.path === '*' || one.path === pathname || pathname === '/')
    );
  const pages = Object.values(sites.get().pages).filter(
    (page) =>
      page.url === url ||
      (pathname === '/' && URL.canParse(page.url) && bare(new URL(page.url).hostname) === host)
  );
  const words = [
    ...changes
      .slice(0, 6)
      .flatMap(({ summary, edits }) => [
        summary,
        ...edits
          .map(({ value }) => value.replace(/<[^>]*>/g, ' ').trim())
          .filter((text) => text.length > 24 && text.length < 200)
      ]),
    ...pages.slice(0, 4).map(({ title }) => title),
    ...extra
  ].slice(0, 24);
  const owners = new Set([...changes.map(({ byId }) => byId), ...pages.map(({ byId }) => byId)]);
  const known = headlines
    .get()
    .items.filter(
      ({ title, facts, url: at, actorId }) =>
        (host && `${title} ${facts} ${at ?? ''}`.toLowerCase().includes(host)) ||
        (actorId && owners.has(actorId) && words.some((word) => overlap(word, `${title} ${facts}`) > 0.6))
    );
  const times = [
    ...changes.map(({ at }) => at),
    ...pages.map(({ publishedAt }) => publishedAt),
    ...known.map(({ at }) => at)
  ];
  const called = [
    ...names,
    ...[...owners].flatMap((id) => getActor(id)?.name ?? []),
    findOrg(host)?.name ?? '',
    host.split('.').at(-2) ?? ''
  ].filter((name) => name.length > 2 && name.length < 40);
  return {
    host,
    path: pathname,
    words,
    names: [...new Set(called)],
    news: known.slice(0, 12),
    since: times.length ? Math.min(...times) : 0
  };
}

/** Newest first. */
export const heardAbout = (subject: Subject): Heard[] => {
  const seen = new Set<string>();
  return [...rooms.values()]
    .flatMap((ask) => {
      try {
        return ask(subject);
      } catch {
        // One app that cannot say what it has does not take the others along.
        return [];
      }
    })
    .filter(({ id }) => !seen.has(id) && seen.add(id))
    .sort((a, b) => b.at - a.at)
    .slice(0, 150);
};
