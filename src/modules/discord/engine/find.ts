import { z } from 'zod';
import { brain, brainAvailable } from '@/brain';
import { mirror } from '@/mirror';
import { findOrg } from '@/world/orgs';
import { inviteCodesIn } from './embeds';
import { LISTED } from './listed';
import { codeOf, readInvite, realServers } from './real';
import type { RealServer } from './real';

/*
 * Finds the real server of anything by its name: what everybody would try first, then where its own people link to it,
 * then a web search, and only then Claude. Every code is checked with Discord, and only a server whose name fits counts.
 */

const plain = (text: string): string =>
  text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
const NOISE = /^(the|a|an|of|official|discord|server|community|inc|ai|app|game|hub|invite|join|my|for|and)$/;
const telling = (text: string): string[] => {
  const words = plain(text).split(' ').filter(Boolean);
  const strong = words.filter((word) => !NOISE.test(word));
  return strong.length ? strong : words;
};

/** 'hugging face' fits 'Hugging Face' and 'HuggingFace Hub', not 'Face Painting'. */
export function fits(query: string, server: Pick<RealServer, 'name' | 'description' | 'code'>): boolean {
  const wanted = telling(query);
  if (!wanted.length) return false;
  const name = plain(`${server.name} ${server.code}`);
  const tight = name.replace(/ /g, '');
  const about = plain(server.description);
  const inName = wanted.filter((word) => tight.includes(word)).length;
  if (inName === wanted.length) return true;
  return inName > 0 && wanted.every((word) => tight.includes(word) || about.includes(word));
}

/** Those already known by name, code or description, listed ones first. */
export function knownReal(query: string): { code: string; server?: RealServer }[] {
  const words = plain(query).split(' ').filter(Boolean);
  if (!words.length) return [];
  const { byCode } = realServers.get();
  const text = (code: string, name: string, server?: RealServer): string =>
    `${plain(`${name} ${code} ${server?.description ?? ''} ${server?.name ?? ''}`)} ${plain(name).replace(/ /g, '')}`;
  const listed = LISTED.filter(({ code, name, org }) => {
    const all = text(code, `${name} ${org ?? ''}`, byCode[code]);
    return words.every((word) => all.includes(word));
  }).map(({ code }) => ({ code, server: byCode[code] }));
  const seen = new Set(LISTED.map(({ guildId }) => guildId));
  const others = Object.entries(byCode).flatMap(([code, server]) => {
    if (
      !server ||
      seen.has(server.id) ||
      !words.every((word) => text(code, server.name, server).includes(word))
    )
      return [];
    seen.add(server.id);
    return [{ code, server }];
  });
  return [...listed, ...others];
}

const GUESSES = 4;
/** The addresses a server of that name would have. */
export function likelyCodes(query: string): string[] {
  const words = plain(query).split(' ').filter(Boolean);
  const strong = telling(query);
  const all = [
    words.join(''),
    words.join('-'),
    strong.join(''),
    `${strong.join('')}official`,
    `${strong.join('')}game`
  ];
  return [...new Set(all)].filter((code) => /^[a-z0-9-]{2,32}$/.test(code)).slice(0, GUESSES);
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Links to Discord on a page: invites, or a page of their own ('/discord') that leads to one. */
function doorsOn(html: string, base: string): { codes: string[]; pages: string[] } {
  const pages = [...html.matchAll(/href=["']?([^"'\s>]*discord[^"'\s>]*)/gi)].flatMap(([, href]) => {
    try {
      const url = new URL(href.replace(/&amp;/g, '&'), base);
      return url.host.replace(/^www\./, '') === new URL(base).host.replace(/^www\./, '') ? [url.href] : [];
    } catch {
      return [];
    }
  });
  return { codes: inviteCodesIn(html), pages: [...new Set(pages)].slice(0, 2) };
}
const read = async (url: string): Promise<string> => {
  const page = await mirror.raw(url).catch(() => null);
  return page && page.status < 400 ? page.body.slice(0, 4_000_000) : '';
};
async function codesOfSite(domain: string): Promise<string[]> {
  const base = `https://${domain}/`;
  const { codes, pages } = doorsOn(await read(base), base);
  if (codes.length) return codes;
  for (const page of pages.length ? pages : [`${base}discord`]) {
    const [code] = inviteCodesIn(await read(page));
    if (code) return [code];
  }
  return [];
}

export type Step = 'codes' | 'site' | 'web' | 'claude';
export type Search =
  | { found: RealServer[] }
  /** Nobody has one as far as anybody can tell; or Discord could not be asked. */
  | { found: []; why: 'none' | 'offline'; org?: string };

/** Looks further than the list. `onStep` says where, so that the player sees what takes a moment. */
export async function findReal(
  query: string,
  options: { onStep?: (step: Step, detail?: string) => void; alive?: () => boolean } = {}
): Promise<Search> {
  const { onStep, alive = () => true } = options;
  const tried = new Set<string>();
  const found = new Map<string, RealServer>();
  let offline = 0;
  const tryAll = async (
    codes: string[],
    most: number,
    right: (server: RealServer) => boolean = (server) => fits(query, server)
  ): Promise<boolean> => {
    let asked = 0;
    for (const code of codes) {
      const key = codeOf(code)?.toLowerCase();
      if (!key || tried.has(key) || asked >= most || !alive()) continue;
      tried.add(key);
      if (asked++) await wait(350);
      const answer = await readInvite(code);
      if (answer.ok && right(answer.server)) found.set(answer.server.id, answer.server);
      else if (!answer.ok && answer.why === 'offline') offline++;
    }
    return found.size > 0;
  };
  // Those their own site leads to stand first, then what Discord has checked.
  const theirsBy = new Set<string>();
  const rank = ({ id, verified, partnered }: RealServer): number =>
    (theirsBy.has(id) ? 2 : 0) + (verified || partnered ? 1 : 0);
  const done = (): Search => ({
    found: [...found.values()].sort((a, b) => rank(b) - rank(a) || b.members - a.members)
  });

  /** Linked from a site that is called like that: 'Zed Industries' is what 'zed editor' meant. */
  const partly = ({ name, code }: RealServer): boolean =>
    telling(query).some((one) => plain(`${name} ${code}`).includes(one));

  onStep?.('codes');
  await tryAll(likelyCodes(query), GUESSES);
  // Anybody can own an address: a small server called like an organisation is not yet the organisation's.
  if ([...found.values()].some((one) => one.verified || one.partnered || one.members > 50_000)) return done();
  if (offline >= 2 || !alive()) return { found: [], why: 'offline' };

  const org = findOrg(query);
  // A name nobody listed: its own site is most likely there where people would type it.
  const [word] = telling(query);
  const site =
    org?.domain ?? (/^[\w-]+(\.[\w-]+)+$/.test(query.trim()) ? query.trim().toLowerCase() : undefined);
  if (site) {
    onStep?.('site', site);
    const codes = await codesOfSite(site);
    await tryAll(codes, 2, org ? () => true : partly);
    for (const code of codes) {
      const server = realServers.get().byCode[codeOf(code)?.toLowerCase() ?? ''];
      if (server) theirsBy.add(server.id);
    }
  }
  if (found.size) return done();

  onStep?.('web');
  const [hits, repos, account] = await Promise.all([
    mirror.webSearch(`${query} discord invite`).catch(() => []),
    mirror.webSearch(`${query} official site`).catch(() => []),
    org?.x ? mirror.xProfile(org.x).catch(() => null) : null
  ]);
  if (!alive()) return { found: [], why: 'none' };
  const text = [
    account?.bio,
    account?.website,
    ...(account?.latest.map((post) => post.text) ?? []),
    ...hits.flatMap(({ url, title, snippet }) => [url, title, snippet])
  ].join('\n');
  if (await tryAll(inviteCodesIn(text), 4)) return done();
  // Pages that are theirs by the look of the address, or a repository of that name: they link to their server.
  const theirs = [...hits, ...repos]
    .map(({ url }) => url)
    .filter((url) => {
      try {
        const { host, pathname } = new URL(url);
        const owner =
          host
            .replace(/^www\./, '')
            .split('.')
            .slice(-2, -1)[0] ?? '';
        const tight = plain(query).replace(/ /g, '');
        return (
          (owner.length > 2 && (tight.includes(owner.replace(/-/g, '')) || owner.includes(word))) ||
          (/^github\.com$/.test(host) && plain(pathname).replace(/ /g, '').includes(tight))
        );
      } catch {
        return false;
      }
    });
  for (const url of [
    ...new Set(theirs.map((one) => new URL(one).origin + (/github/.test(one) ? new URL(one).pathname : '/')))
  ].slice(0, 2)) {
    if (!alive()) break;
    const { host } = new URL(url);
    if (host.replace(/^www\./, '') === site) continue;
    onStep?.('site', host.replace(/^www\./, ''));
    const codes = /github/.test(host) ? doorsOn(await read(url), url).codes : await codesOfSite(host);
    if (await tryAll(codes, 2, partly)) return done();
  }

  if (brainAvailable('live') && alive()) {
    onStep?.('claude');
    const answer = await brain
      .json({
        task: 'discord.codes',
        lane: 'live',
        system:
          "You know the invite codes of public Discord servers. For the name you get, list the codes (the part after discord.gg/) of its official or largest server, most certain first. Only codes you have really seen or that are very likely the server's own address. An empty list is a good answer.",
        maxTokens: 200,
        prompt: query.slice(0, 80),
        schema: z.object({ codes: z.array(z.string()).describe('0 to 4') })
      })
      .catch(() => null);
    if (answer && (await tryAll(answer.codes, 4))) return done();
  }
  return { found: [], why: offline > 2 ? 'offline' : 'none', org: org?.name };
}
