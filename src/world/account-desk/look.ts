import { tryService } from '@/kernel/services';
import { mirror } from '@/mirror';

/** Websites of the player that are online, their own domains first. */
export const playerSites = (): string[] => [
  ...new Set(
    (tryService('web')?.projects() ?? [])
      .filter(({ productionId }) => productionId)
      .sort((a, b) => b.createdAt - a.createdAt)
      .flatMap(({ defaultHost, domains }) => [
        ...domains.filter(({ verified, redirect }) => verified && !redirect).map(({ name }) => name),
        defaultHost
      ])
  )
];

const HOST = /\b(?:https?:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,})(?:\/[^\s<>"')]*)?/gi;

/** The site somebody would open: the one that was named, or else the newest one of the player. */
export function siteNamedIn(text: string, not: string[]): string | undefined {
  const mine = playerSites();
  const lower = text.toLowerCase();
  const own = mine.find((host) => lower.includes(host));
  if (own) return own;
  const mails = new Set([...lower.matchAll(/@([a-z0-9.-]+\.[a-z]{2,})/g)].map(([, host]) => host));
  // 'rivera.alex' in an address is a person and not a site.
  const named = [...text.replace(/[\w.+-]+@[\w.-]+/g, ' ').matchAll(HOST)]
    .map(([, host]) => host.toLowerCase().replace(/^www\./, ''))
    .find(
      (host) =>
        !not.some((other) => host === other || host.endsWith(`.${other}`)) &&
        !(mails.has(host) && !lower.includes(`//${host}`)) &&
        !/\.(pdf|png|jpe?g|docx?|zip|csv|txt|py|md)$/.test(host) &&
        !/^(gmail|outlook|yahoo|icloud)\./.test(host)
    );
  return named ?? mine[0];
}

const plain = (html: string): string =>
  html
    .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Opens the page as it is served in this world and says what is on it. Null when nothing answers there. */
export async function lookAt(host: string): Promise<string | null> {
  const web = tryService('web');
  const own = await web?.read?.(`https://${host}/`).catch(() => null);
  if (own) return own.slice(0, 3200);
  const found = await web?.lookup(`https://${host}/`).catch(() => undefined);
  if (found && found.kind !== 'external') return null;
  const page = await mirror.raw(`https://${host}/`).catch(() => null);
  if (!page || page.status >= 400) return null;
  const text = plain(page.body);
  return text ? `Address: ${host}\nText of the front page:\n${text.slice(0, 2600)}` : null;
}
