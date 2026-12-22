import { MirrorError } from '../guard';
import { getJson, requestPage } from '../http';
import { Lru } from '../limits';
import { permit } from '../raw';
import { hostOf } from '../text';
import { profileFromVx } from './embed';
import { denies, expandLinks, fxAuthor, fxProfile, recall, settled, VX } from './index';
import type { VxUser } from './embed';
import type { MirrorXCounts, MirrorXFound, MirrorXProfile } from '@/contracts/mirror';

/* The numbers of many accounts at once, and which account belongs to an organisation. */

const HOUR = 3_600_000;
/** Null: both sources agree that there is no such account. */
const read = new Lru<{ profile: MirrorXProfile | null }>(3000);
const running = new Map<string, Promise<MirrorXProfile | null | undefined>>();

/** The top of a profile, without its posts. Undefined when nobody answered. */
async function load(handle: string): Promise<MirrorXProfile | null | undefined> {
  const first = await settled(fxProfile(handle));
  let profile = first.value;
  if (!profile) {
    const second = await settled(getJson<VxUser>(`${VX}/${handle}`, { redirects: 0 }).then(profileFromVx));
    profile = second.value;
    // One source alone says "no such account" when it is busy.
    if (!profile) {
      if (first.value !== null || !denies(second)) return undefined;
      profile = null;
    } else {
      // This one knows the numbers and only guesses at the check mark: ask the better one's posts who wrote them.
      const named =
        recall('fx', handle, null) ??
        (profile.verified === 'none' && profile.posts ? (await settled(fxAuthor(handle))).value : null);
      if (named) {
        const { verified, bannerUrl, website } = named;
        profile = { ...profile, verified, bannerUrl, website };
      }
    }
  } else recall('fx', handle, profile);
  if (profile) profile = { ...profile, bio: await expandLinks(profile.bio) };
  read.set(handle, { profile }, profile ? 3 * HOUR : HOUR);
  return profile;
}

export async function xTop(handle: string): Promise<MirrorXProfile | null | undefined> {
  const key = handle.toLowerCase();
  const known = read.get(key);
  if (known) return known.profile;
  let work = running.get(key);
  if (!work) {
    work = load(key).finally(() => running.delete(key));
    running.set(key, work);
  }
  const fresh = await work;
  // Nobody answered: the last known numbers are better than none.
  return fresh === undefined ? read.stale(key)?.profile : fresh;
}

/** What is left out could not be read right now. */
export async function xCounts(handles: string[]): Promise<MirrorXCounts> {
  const answer: MirrorXCounts = { profiles: [], missing: [] };
  const queue = [...handles];
  await Promise.all(
    Array.from({ length: Math.min(6, queue.length) }, async () => {
      for (let handle = queue.shift(); handle; handle = queue.shift()) {
        const profile = await xTop(handle);
        if (profile) answer.profiles.push(profile);
        else if (profile === null) answer.missing.push(handle);
      }
    })
  );
  return answer;
}

/* ------------------------------------------------- whose account ------------------------------------------------- */

const NOT_A_HANDLE =
  /^(intent|share|sharer|home|search|hashtag|login|signup|privacy|tos|explore|settings|messages|compose|widgets|about|status|account|download|jobs|notifications)$/i;

/** Accounts a page links to, the most linked first. A share button leads elsewhere, a single post is not an address. */
export function handlesOn(html: string): string[] {
  const count = new Map<string, number>();
  const link =
    /(?:\/\/|\\\/\\\/)(?:www\.|mobile\.)?(?:twitter|x)\.com(?:\/|\\\/)(?:#!\/)?@?(\w{1,15})(?=["'?\\\s/#<&]|$)(?!\\?\/status)/gi;
  for (const [, handle] of html.matchAll(link))
    if (!NOT_A_HANDLE.test(handle))
      count.set(handle.toLowerCase(), (count.get(handle.toLowerCase()) ?? 0) + 1);
  return [...count].sort(([, a], [, b]) => b - a).map(([handle]) => handle);
}

interface Claim {
  rank?: string;
  mainsnak?: { datavalue?: { value?: unknown } };
  qualifiers?: Record<string, unknown>;
}
export interface WikidataEntities {
  entities?: Record<string, { claims?: Record<string, Claim[]> }>;
}
const siteOf = (url: string): string => hostOf(url).replace(/^www\./, '');

/** P2002 is the X account, P856 the official website; "end time" (P582) marks what somebody no longer uses. */
export function handlesInWikidata({ entities = {} }: WikidataEntities, site?: string): string[] {
  const values = (claims: Claim[] = []): string[] =>
    claims
      .filter(({ rank, qualifiers }) => rank !== 'deprecated' && !qualifiers?.P582)
      .sort((a, b) => Number(b.rank === 'preferred') - Number(a.rank === 'preferred'))
      .flatMap(({ mainsnak }) => {
        const value = mainsnak?.datavalue?.value;
        return typeof value === 'string' ? value : [];
      });
  return Object.values(entities)
    .filter(({ claims }) => !site || values(claims?.P856).some((url) => siteOf(url) === site))
    .flatMap(({ claims }) => values(claims?.P2002));
}

async function inWikidata(name: string, site?: string): Promise<string[]> {
  const api = 'https://www.wikidata.org/w/api.php?format=json&';
  const { search = [] } = await getJson<{ search?: { id: string; label?: string }[] }>(
    `${api}action=wbsearchentities&language=en&uselang=en&type=item&limit=7&search=${encodeURIComponent(name)}`
  );
  // Without a website to compare, only somebody who is called exactly that.
  const ids = search
    .filter(({ label }) => site || plainName(label ?? '') === plainName(name))
    .map(({ id }) => id);
  if (!ids.length) return [];
  return handlesInWikidata(
    await getJson<WikidataEntities>(`${api}action=wbgetentities&props=claims&ids=${ids.join('|')}`, {
      maxBytes: 8_000_000
    }),
    site
  );
}

const plainName = (name: string): string =>
  name
    .toLowerCase()
    .replace(/\b(inc|ltd|llc|plc|corp|corporation|company|co|the|official)\b/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '');

/** The account says itself that it belongs to them: the same website, or their name and nobody else's. */
export function belongs(profile: MirrorXProfile, name: string, site?: string, linked = false): boolean {
  const own = [
    profile.website ?? '',
    ...(profile.bio.match(/https?:\/\/\S+|\b[\w-]+(?:\.[\w-]+)+\b/g) ?? [])
  ];
  const hosts = own.map((url) => siteOf(url.includes('//') ? url : `https://${url}`));
  if (site && hosts.some((host) => host === site || host.endsWith(`.${site}`))) return true;
  const [theirs, wanted] = [plainName(profile.name), plainName(name)];
  if (!theirs || !wanted) return false;
  return theirs === wanted || (linked && (theirs.includes(wanted) || wanted.includes(theirs)));
}

/**
 * Which account speaks for somebody real: the one their own website links to, the one Wikidata lists, or one of the
 * guesses, and only when the profile itself agrees. Null when there is none.
 */
export async function xFind(name: string, site = '', guesses: string[] = []): Promise<MirrorXFound> {
  const host = site && siteOf(/^https?:/.test(site) ? site : `https://${site}`);
  let unsure = false;
  const from = async (
    list: () => Promise<string[]>,
    linked: boolean,
    needed = true
  ): Promise<MirrorXProfile | null> => {
    const { value = [], error } = await settled(list());
    // A company site that turns programs away will do so tomorrow as well: the others have to know without it.
    if (error && needed) unsure = true;
    for (const handle of value.slice(0, 5)) {
      if (!/^\w{1,15}$/.test(handle)) continue;
      const profile = await xTop(handle);
      if (profile === undefined) unsure = true;
      // Without a website only the name can agree, and many people share one.
      if (profile && !host && profile.verified === 'none' && profile.followers < 5000) continue;
      // An empty shell keeps the old name of an account that moved.
      if (
        profile &&
        (profile.followers || profile.posts) &&
        belongs(profile, name, host || undefined, linked)
      )
        return profile;
    }
    return null;
  };
  const found =
    (host &&
      (await from(
        async () => {
          const page = await requestPage(`https://${host}/`, {
            maxBytes: 3_000_000,
            timeoutMs: 9000,
            permit
          });
          return page.status < 400 ? handlesOn(page.text()) : [];
        },
        true,
        false
      ))) ||
    (await from(async () => guesses, false)) ||
    (await from(() => inWikidata(name, host || undefined), !!host));
  if (!found && unsure) throw new MirrorError('unreachable', 'Nobody could say whose account it is');
  return { profile: found || null };
}
