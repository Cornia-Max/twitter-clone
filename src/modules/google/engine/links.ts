import { oneLine } from '@/brain/quote';
import { tryService } from '@/kernel/services';
import { mirror } from '@/mirror';
import { findPublished } from '@/world/published';
import { inventedSite } from '@/world/sites';
import { describeDriveLink } from './files';
import type { HubRepo } from '@/contracts/hub';

const LINK =
  /(?<![@\w.-])(?:https?:\/\/[^\s<>"')\]]+|(?:[a-z0-9-]+\.)+(?:com|org|net|io|ai|dev|app|co|me|xyz|page|site|shop|so|jm|uk|de|fr|edu|gov)(?:\/[^\s<>"')\]]*)?)(?![\w@])/gi;
const MOST = 3;

/** The addresses in a text, the first few of them. */
export const linksIn = (text: string): string[] => [
  ...new Set(
    (text.match(LINK) ?? []).map((link) => {
      const bare = link.replace(/[.,;:!?]+$/, '');
      return /^https?:/i.test(bare) ? bare : `https://${bare}`;
    })
  )
];

const short = (text: string, max: number): string => oneLine(text.replace(/\s+/g, ' ')).slice(0, max);

const repoSays = (repo: HubRepo): string =>
  `${repo.type} ${repo.id}. ${repo.downloads} downloads, ${repo.likes} likes, files: ${
    repo.files
      .slice(0, 12)
      .map(({ path }) => path)
      .join(', ') || 'none'
  }. ${repo.readme ? `README: ${short(repo.readme, 500)}` : 'No README.'}`;

async function repoAt(url: URL): Promise<HubRepo | null | undefined> {
  if (!/(^|\.)huggingface\.co$/.test(url.hostname)) return undefined;
  const [, kind, id] =
    /^\/(?:(datasets|spaces)\/)?([\w.-]+\/[\w.-]+)/.exec(url.pathname) ?? ([] as (string | undefined)[]);
  if (!id) return undefined;
  const type = kind === 'datasets' ? 'dataset' : kind === 'spaces' ? 'space' : 'model';
  return (await tryService('hub')?.repo(id, type)) ?? null;
}

/** What a WHOIS lookup shows anybody about a domain the player holds. */
function whois(host: string): string {
  const domain = tryService('web')
    ?.domains()
    .find(({ name }) => host === name || host.endsWith(`.${name}`));
  if (!domain) return 'Nobody has built a website there';
  const date = new Date(domain.registeredAt).toLocaleDateString('en-US', { dateStyle: 'long' });
  const owner = domain.privacy
    ? 'the registry hides the owner, as it does for most'
    : 'registered to the player';
  return `WHOIS: registered at ${domain.registrar} on ${date}, ${owner}. The name works; every new domain shows this page until somebody builds a website`;
}

async function behind(link: string): Promise<string> {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return 'not a working address';
  }
  const drive = await describeDriveLink(link);
  if (drive) return drive;
  const repo = await repoAt(url);
  if (repo && !repo.private) return repoSays(repo);
  if (repo !== undefined) return 'the page answers 404, there is no such repository';
  const own = findPublished(link);
  if (own) return `${own.title}. ${short(own.shows, 700)}`;
  const site = inventedSite(url.hostname);
  if (site) return `the website of ${site.name}. ${short(site.facts.join(' '), 600)}`;
  const where = await tryService('web')
    ?.lookup(link)
    .catch(() => undefined);
  if (where?.kind === 'nxdomain')
    return 'the address does not exist: nobody has registered the name, or it points nowhere';
  if (where?.kind === 'offline') return `the page does not open (${where.reason})`;
  if (where?.kind === 'parked') return `the registrar's parking page. ${whois(url.hostname)}`;
  if (where?.kind === 'deployment') return 'the page answers 404, nothing is deployed there';
  const page = await mirror.article(link);
  return page?.title || page?.text
    ? `a page of ${page.site || url.hostname}: "${short(page.title, 120)}". ${short(page.text, 500)}`
    : 'a page they could not read';
}

/** What somebody finds who opens the links in a message. '' when there are none. */
export async function followLinks(text: string): Promise<string> {
  const links = linksIn(text).slice(0, MOST);
  const found = await Promise.all(links.map(behind));
  return links.map((link, i) => `${oneLine(link)} leads to: ${found[i]}`).join('\n');
}
