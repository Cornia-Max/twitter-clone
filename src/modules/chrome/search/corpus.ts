import { clock, DAY, MINUTE } from '@/kernel/clock';
import { hash, rng } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { allSites } from '@/os/api';
import { actors, getActor } from '@/world/actors';
import { currentCompany } from '@/world/company';
import { publishedByPlayer } from '@/world/published';
import { inventedOwner, inventedWeb, siteOf, sites } from '@/world/sites';
import { press } from '../press/state';
import { authorityOf, indexedAt, mayIndex } from './index-delay';
import type { Ms } from '@/contracts/common';
import type { HostingProject } from '@/contracts/web';
import type { Indexed } from './rank';

/** Everything of this world that the simulated Google has read by now. */

const PLATFORMS: Record<string, string> = {
  x: 'X',
  huggingface: 'Hugging Face',
  github: 'GitHub',
  gofundme: 'GoFundMe',
  medium: 'Medium',
  youtube: 'YouTube',
  vercel: 'Vercel'
};

export const plainText = (html: string): string =>
  html
    .replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(
      /&(amp|lt|gt|quot|#39|nbsp);/g,
      (_, name: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' })[name] ?? ' '
    )
    .replace(/\s+/g, ' ')
    .trim();

export const markdownText = (text: string): string =>
  text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`#>|]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const attribute = (html: string, pattern: RegExp): string =>
  plainText(pattern.exec(html)?.slice(1).find(Boolean) ?? '');

interface Page {
  path: string;
  title: string;
  description: string;
  text: string;
  listed: boolean;
}

/** Pages of deployments never change, so each is read once. */
const crawled = new Map<string, Promise<Page[]>>();

function crawl(volume: string): Promise<Page[]> {
  const known = crawled.get(volume);
  if (known) return known;
  const job = read(volume).catch(() => []);
  if (crawled.size > 60) crawled.clear();
  crawled.set(volume, job);
  return job;
}

async function read(volume: string): Promise<Page[]> {
  const files = (await vfs.tree(volume))
    .map(({ path }) => path)
    .filter((path) => /\.html?$/i.test(path))
    .slice(0, 25);
  const robots = (await vfs.exists(volume, '/robots.txt')) ? await vfs.readText(volume, '/robots.txt') : null;
  return Promise.all(
    files.map(async (file) => {
      const html = (await vfs.readText(volume, file)).slice(0, 400_000);
      const path = file.replace(/index\.html?$/i, '').replace(/\.html?$/i, '') || '/';
      const text = plainText(html);
      return {
        path: path.length > 1 ? path.replace(/\/$/, '') : path,
        title:
          attribute(html, /<title[^>]*>([\s\S]*?)<\/title>/i) ||
          attribute(html, /<h1[^>]*>([\s\S]*?)<\/h1>/i),
        description: attribute(
          html,
          /<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)|<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["']/i
        ),
        text: text.slice(0, 20_000),
        listed: mayIndex(robots, html, path) && !/^\/(404|500|_next|_error)/.test(path)
      };
    })
  );
}

const publicHost = (project: HostingProject): string =>
  project.domains.find(({ verified, redirect }) => verified && !redirect)?.name ?? project.defaultHost;

/** Articles and posts that mention an address, the way a crawler finds a site. */
function linksTo(host: string): { first?: Ms; articles: number } {
  const articles = press.get().articles.filter(({ body }) => body.includes(host));
  const posts = publishedByPlayer().filter(({ kind, shows }) => kind !== 'website' && shows.includes(host));
  const times = [...articles.map((a) => a.publishedAt), ...posts.map((post) => post.at)];
  return { first: times.length ? Math.min(...times) : undefined, articles: articles.length };
}

async function deployments(now: Ms): Promise<Indexed[]> {
  const web = tryService('web');
  if (!web) return [];
  const lists = await Promise.all(
    web.projects().map(async (project) => {
      const live = project.deployments.find(({ id }) => id === project.productionId);
      const first = project.deployments
        .filter(({ target, readyAt }) => target !== 'preview' && readyAt)
        .reduce((least, { readyAt = Infinity }) => Math.min(least, readyAt), Infinity);
      if (!live || !Number.isFinite(first)) return [];
      const host = publicHost(project);
      const links = linksTo(host);
      const seen = indexedAt({
        key: `${project.id}:${host}`,
        onlineAt: Math.max(first, project.domains.find(({ name }) => name === host)?.addedAt ?? 0),
        shared: host === project.defaultHost,
        linkedAt: links.first
      });
      if (now < seen) return [];
      const visitors = web
        .traffic(project.id, { from: now - 30 * DAY, to: now, buckets: 1 })
        .reduce((sum, bucket) => sum + bucket.visitors, 0);
      const authority = authorityOf({
        ageMs: now - first,
        visitorsMonth: visitors,
        articles: links.articles
      });
      const pages = await crawl(live.volume);
      return pages
        .filter((page) => page.listed && (page.title || page.text))
        .map((page, i): Indexed => ({
          url: `https://${host}${page.path}`,
          title: page.title || host,
          snippet: page.description || page.text.slice(0, 200),
          site: host,
          text: page.text,
          authority: authority * (page.path === '/' ? 1 : 0.8 - Math.min(0.3, i * 0.02)),
          world: 'player'
        }));
    })
  );
  return lists.flat();
}

function platformPages(now: Ms): Indexed[] {
  const all = publishedByPlayer()
    .filter(({ kind, platform }) => kind !== 'website' && platform !== 'vercel')
    .slice(0, 400);
  return all
    .filter((item) => now >= indexedAt({ key: item.ref, onlineAt: item.at, platform: true }))
    .map((item) => {
      const site = PLATFORMS[item.platform] ?? item.platform;
      const text = markdownText(item.shows);
      return {
        url: item.url,
        title:
          item.kind === 'post'
            ? `${text.slice(0, 64)}${text.length > 64 ? '...' : ''} - ${site}`
            : `${item.title} - ${site}`,
        snippet: text.slice(0, 300),
        site,
        text,
        at: item.at,
        authority: item.kind === 'post' ? 0.08 : 0.22,
        world: 'player' as const
      };
    });
}

const articles = (now: Ms): Indexed[] =>
  press
    .get()
    .articles.filter((a) => now >= a.publishedAt + rng(`crawl:${a.id}`).float(4, 40) * MINUTE)
    .slice(0, 200)
    .map((a) => {
      const text = markdownText(a.body);
      return {
        url: a.url,
        title: a.title,
        snippet: a.dek || text.slice(0, 200),
        site: a.outlet,
        text: `${text} ${a.tags.join(' ')}`,
        at: a.publishedAt,
        imageUrl: a.heroUrl,
        authority: 0.35 + (a.importance ?? 0) * 0.4,
        world: 'press' as const
      };
    });

function otherPages(): Indexed[] {
  const pages = Object.values(sites.get().pages).map((page): Indexed => {
    const text = markdownText(page.body);
    const site = getActor(page.byId)?.name ?? new URL(page.url).hostname;
    return {
      url: page.url,
      title: page.title,
      snippet: text.slice(0, 200),
      site,
      text,
      at: page.publishedAt,
      authority: 0.5,
      world: 'other'
    };
  });
  const invented = Object.values(inventedWeb.get().items).flatMap((site) =>
    Object.entries(site.pages)
      .filter(([, page]) => !page.missing)
      .slice(0, 6)
      .map(([path, page]): Indexed => ({
        url: `https://${site.host}${path}`,
        title: page.title,
        snippet: (page.excerpt || site.facts.slice(0, 2).join(' ') || page.title).slice(0, 300),
        site: site.name,
        text: `${page.excerpt ?? ''} ${site.facts.join(' ')}`,
        authority: 0.15,
        world: 'other'
      }))
  );
  const written = new Set(invented.map(({ url }) => new URL(url).hostname));
  // Nobody has been there yet, so all Google knows is who they are.
  const unseen = Object.values(actors.get().byId).flatMap((actor): Indexed[] => {
    const host = !actor.real && actor.website ? siteOf(actor.id) : undefined;
    if (!host || written.has(host) || !inventedOwner(host)) return [];
    written.add(host);
    const about = [actor.headline ?? actor.occupation, actor.location].filter(Boolean).join('. ');
    return [
      {
        url: `https://${host}/`,
        title: actor.name,
        snippet: about,
        site: actor.name,
        text: `${about} ${actor.interests.join(' ')}`,
        authority: 0.25,
        world: 'other'
      }
    ];
  });
  return [...pages, ...invented, ...unseen];
}

/** Sites that are built into this world and say what they are for. */
const builtIn = (): Indexed[] =>
  allSites().flatMap(({ site }) =>
    site.about
      ? [
          {
            url: `https://${site.hosts[0]}/`,
            title: site.title,
            snippet: site.about,
            site: site.title,
            text: site.about,
            // Everybody who needs one knows them.
            authority: 1.4
          }
        ]
      : []
  );

/** Published in this world, or by somebody who only exists in it. */
export async function corpus(now = clock.now()): Promise<Indexed[]> {
  return [
    ...(await deployments(now)),
    ...platformPages(now),
    ...articles(now),
    ...otherPages(),
    ...builtIn()
  ];
}

const hasWebsite = (host: string): boolean =>
  !!tryService('web')
    ?.projects()
    .some(
      ({ productionId, domains }) =>
        productionId && domains.some(({ name, verified }) => verified && name.replace(/^www\./, '') === host)
    );

/**
 * A panel about the player's company appears once it is really known: several newsrooms wrote about it, or one thing
 * about it was big. Null before that, whatever is typed.
 */
export function companyPanel(query: string): {
  name: string;
  legalName: string;
  description: string;
  logoUrl?: string;
  domain?: string;
  founded?: Ms;
  place: string;
  founders: string[];
  articles: number;
} | null {
  const company = currentCompany();
  if (!company) return null;
  const wanted = query
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  const names = [company.name, company.legalName, company.domain ?? ''].map((name) =>
    name
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
  );
  if (!wanted || !names.includes(wanted)) return null;
  const about = press
    .get()
    .articles.filter((a) => `${a.title} ${a.body}`.toLowerCase().includes(company.name.toLowerCase()));
  const papers = new Set(about.map(({ outletDomain }) => outletDomain));
  const biggest = Math.max(0, ...about.map(({ importance = 0 }) => importance));
  if (!((about.length >= 3 && papers.size >= 2) || biggest >= 0.35)) return null;
  return {
    name: company.name,
    legalName: company.legalName,
    description: company.description,
    logoUrl: company.logoUrl,
    domain: company.domain && hasWebsite(company.domain) ? company.domain : undefined,
    founded: company.incorporatedAt ?? company.filedAt,
    place: company.state,
    founders: company.holders
      .filter(({ class: kind }) => kind === 'common')
      .slice(0, 3)
      .map(({ name }) => name),
    articles: about.length
  };
}

export const resultId = (url: string): string => `r${hash(url).toString(36)}`;
