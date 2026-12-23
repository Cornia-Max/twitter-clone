import { hash } from '@/kernel/rng';
import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { mirror } from '@/mirror';
import { isOnline } from '@/os/api';
import { findActor, getActor } from '@/world/actors';
import { findOrg, orgActor, ORGS } from '@/world/orgs';
import { currentCompany } from '@/world/company';
import { placeOf, sites } from '@/world/sites';
import {
  credits,
  pictureDistance,
  readable,
  SAME_PICTURE,
  sameFiles,
  sameText,
  tellsSomething
} from './compare';
import { allPlatforms, publishedByPlayer } from '@/world/published';
import type { Located } from '@/world/published';
import { brokenBy, licenceOf } from './licences';
import { takedowns } from './state';
import { hashOf, picturesOf, readFiles, versionOf, volumeOf } from './things';
import type { Id } from '@/contracts/common';
import type { Evidence } from '@/contracts/takedowns';
import type { FileMatch, SourceFile } from './compare';

/*
 * What somebody could hold against a thing the player published, found by comparing it with where it can have come from.
 * Every thing is looked at once per version, here in the browser and without Claude. Finding nothing is the rule.
 */

type Finding = Omit<Evidence, 'id' | 'at' | 'item' | 'version'>;

/* ----------------------------------------------- where files came from ------------------------------------------- */

export interface Source {
  title: string;
  url: string;
  ownerId?: Id;
  ownerName: string;
  volume: string;
  dir: string;
  licence?: string;
}

const ownerFor = (name: string): { ownerId?: Id; ownerName: string } => {
  const org =
    findOrg(name) ??
    ORGS.find(({ name: n }) => n.toLowerCase().replace(/\W/g, '') === name.toLowerCase().replace(/\W/g, ''));
  if (org) return { ownerId: orgActor(org).id, ownerName: org.name };
  const actor = findActor('github', name) ?? findActor('huggingface', name) ?? findActor('x', name);
  return actor ? { ownerId: actor.id, ownerName: actor.name } : { ownerName: name };
};

/** Folders of companies on GitHub and the Hub that go by another name than on X. */
const ALIASES: Record<string, string> = {
  'meta-llama': 'meta.com',
  facebookresearch: 'meta.com',
  facebook: 'meta.com',
  'google-deepmind': 'google.com',
  'google-research': 'google.com',
  'openai-community': 'openai.com',
  'deepseek-ai': 'deepseek.com',
  microsoft: 'microsoft.com',
  anthropics: 'anthropic.com',
  mistralai: 'mistral.ai',
  moonshotai: 'moonshot.ai',
  'zai-org': 'z.ai',
  huggingface: 'huggingface.co',
  nvidia: 'nvidia.com',
  apple: 'apple.com'
};
export const ownerOfFolder = (name: string): { ownerId?: Id; ownerName: string } =>
  ownerFor(ALIASES[name.toLowerCase()] ?? name);

const mineToo = (): Set<string> => {
  const names = publishedByPlayer().flatMap(({ url }) => {
    const [first] = placeOf(url)
      .path.slice(1)
      .replace(/^(?:datasets|spaces)\//, '')
      .split('/');
    return first ? [first.toLowerCase()] : [];
  });
  const hub = tryService('hub')?.whoami();
  return new Set([...names, ...(hub ? [hub.username, ...hub.orgs].map((n) => n.toLowerCase()) : [])]);
};

/** Clones and downloads of other people's repositories on any disk of the player. */
export async function downloaded(): Promise<Source[]> {
  const own = mineToo();
  const out: Source[] = [];
  const online = new Set(publishedByPlayer().map(volumeOf));
  for (const volume of await vfs.volumes()) {
    if (online.has(volume)) continue;
    const entries = await vfs.tree(volume).catch(() => []);
    const seen = new Set<string>();
    for (const { path } of entries) {
      const git = /^(.*)\/\.git\/config$/.exec(path);
      if (git) {
        const read = (name: string): Promise<string> =>
          vfs.readText(volume, `${git[1]}/.git/${name}`).catch(() => '');
        // Whoever pushes somewhere else points origin there. The log still says where the clone came from.
        const urls = new Set([
          ...[...(await read('config')).matchAll(/^\s*url\s*=\s*(\S+)/gm)].map(([, url]) => url),
          ...[...(await read('logs/HEAD')).matchAll(/\tclone: from (\S+)/g)].map(([, url]) => url)
        ]);
        for (const url of urls) {
          const [, host, owner, name] =
            /(github\.com|huggingface\.co)[/:](?:datasets\/|spaces\/)?([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(
              url
            ) ?? [];
          if (!owner || own.has(owner.toLowerCase())) continue;
          out.push({
            title: `${owner}/${name}`,
            url: `https://${host}/${owner}/${name}`,
            ...ownerOfFolder(owner),
            volume,
            dir: git[1] || '/'
          });
        }
      }
      const hub = /^(.*\/(models|datasets|spaces)--([\w.-]+?)--([\w.-]+)\/snapshots\/[^/]+)\//.exec(path);
      if (hub && !seen.has(hub[1])) {
        seen.add(hub[1]);
        const [, dir, type, owner, name] = hub;
        if (own.has(owner.toLowerCase())) continue;
        out.push({
          title: `${owner}/${name}`,
          url: `https://huggingface.co/${type === 'models' ? '' : `${type}/`}${owner}/${name}`,
          ...ownerOfFolder(owner),
          volume,
          dir
        });
      }
    }
  }
  return out.slice(0, 24);
}

/* ------------------------------------------------------ files ----------------------------------------------------- */

const isLicence = ({ path }: SourceFile): boolean =>
  /(?:^|\/)(?:licen[cs]e|copying|notice)[^/]*$/i.test(path);
const isCard = ({ path }: SourceFile): boolean => /^readme\.md$/i.test(path);

const licenceIn = (files: SourceFile[]): string | undefined =>
  files.find((file) => isLicence(file) && !file.path.includes('/'))?.text ??
  /^license:\s*["']?([\w.-]+)/m.exec(files.find(isCard)?.text ?? '')?.[1];

/** The terms as the original states them. A copy on a disk may have lost its licence file on the way. */
async function licenceFile(source: Source): Promise<SourceFile | undefined> {
  const raw = source.url.startsWith('https://github.com/')
    ? `https://raw.githubusercontent.com/${source.title}/HEAD/`
    : `${source.url}/resolve/main/`;
  for (const path of ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'COPYING']) {
    const found = await mirror.raw(raw + path).catch(() => null);
    if (!found) return undefined;
    if (found.status === 200 && found.encoding !== 'base64') return { path, text: found.body };
  }
  return undefined;
}

const holderIn = (text: string | undefined): string | undefined =>
  /copyright\s*(?:\(c\)|©)?\s*(?:\d{4}(?:\s*[-,]\s*(?:\d{4}|present))*)?,?\s*(?:by\s+)?([^\n.]{2,60})/i
    .exec(text ?? '')?.[1]
    .trim();

const sellsSomething = (item: Located, text: string): boolean =>
  item.kind === 'product' ||
  /\b(?:pricing|subscribe|checkout|buy now|per month|\/month|\/mo\b|api key required|paid plan)\b/i.test(
    text
  ) ||
  (tryService('hq')
    ?.firms()
    .some(({ url }) => url && item.url.includes(placeOf(url).host)) ??
    false) ||
  (!!currentCompany() && item.kind === 'app');

/** The licence of a repository that is judged by its text, with whether its conditions were kept. */
function terms(
  item: Located,
  mine: SourceFile[],
  theirs: SourceFile[],
  source: Source
): { broken: string[]; name?: string } {
  const text = licenceIn(theirs) ?? source.licence;
  const original = licenceOf(text);
  const all = mine.map((file) => file.text.slice(0, 20_000)).join('\n');
  const [owner] = source.title.split('/');
  const holder = holderIn(theirs.find(isLicence)?.text);
  const credited =
    (!!holder && all.includes(holder)) ||
    all.includes(source.title) ||
    all.includes(source.url) ||
    credits(all, owner, source.ownerName);
  return {
    broken: brokenBy({
      original,
      own: licenceOf(licenceIn(mine)),
      credited,
      commercial: sellsSomething(item, all)
    }),
    name: original?.name
  };
}

const percent = (value: number): string => `${Math.round(value * 100)}%`;

export function describeFiles(matches: FileMatch[], total: number, source: { title: string }): string {
  const best = [...matches].sort((a, b) => b.share - a.share).slice(0, 4);
  return `${matches.length} of ${total} files are files of ${source.title}: ${best
    .map(({ path, from, share }) => `${path} (${percent(share)} of ${from})`)
    .join(', ')}.`;
}

async function fromDownloads(item: Located, mine: SourceFile[], sources: Source[]): Promise<Finding | null> {
  let best: Finding | null = null;
  const total = mine.filter(tellsSomething).length;
  for (const source of sources) {
    const theirs = await readFiles(source.volume, source.dir);
    const matches = sameFiles(mine, theirs);
    // One small file out of a large project is a snippet, not a copy.
    if (!matches.length || (matches.length === 1 && mine.length > 6 && theirs.length > 6)) continue;
    const original = theirs.some(isLicence) ? undefined : await licenceFile(source);
    const { broken, name } = terms(item, mine, original ? [...theirs, original] : theirs, source);
    if (!broken.length) continue;
    const share = matches.length / Math.max(1, total);
    if (best && best.share >= share) continue;
    best = {
      kind: name ? 'licence' : 'files',
      source: {
        title: source.title,
        url: source.url,
        ownerId: source.ownerId,
        ownerName: source.ownerName
      },
      share: Math.min(1, share),
      facts: `${describeFiles(matches, total, source)} ${broken.join('; ')}.`,
      licence: { name: name ?? 'none', broken }
    };
  }
  return best;
}

/** `base_model: org/name` in the card says what a model was made from. Some licences forbid what is then done with it. */
async function fromBase(item: Located, mine: SourceFile[]): Promise<Finding | null> {
  const card = mine.find(isCard)?.text ?? '';
  const header = /^---\n([\s\S]*?)\n---/.exec(card)?.[1] ?? '';
  const base = /base_model:\s*(?:\n\s*-\s*)?["']?([\w.-]+\/[\w.-]+)/.exec(header)?.[1];
  if (!base || item.kind !== 'model') return null;
  const [owner] = base.split('/');
  if (mineToo().has(owner.toLowerCase())) return null;
  const real = await mirror.hfRepo('models', base);
  const original = licenceOf(real?.license);
  if (!original || original.id === 'mit' || original.id === 'apache') return null;
  const own = licenceOf(/^license:\s*["']?([\w.-]+)/m.exec(header)?.[1]);
  const broken = brokenBy({
    original,
    own,
    credited: true,
    commercial: sellsSomething(item, card)
  });
  if (original.id === 'llama' && !/llama/i.test(item.title))
    broken.push('the Llama licence asks that the name of a model made from it begins with "Llama"');
  if (!broken.length) return null;
  return {
    kind: 'licence',
    source: { title: base, url: `https://huggingface.co/${base}`, ...ownerOfFolder(owner) },
    share: 1,
    facts: `The card says it was made from ${base}, which is under ${original.name}. ${broken.join('; ')}.`,
    licence: { name: original.name, broken }
  };
}

/* ------------------------------------------------------ works ----------------------------------------------------- */

const WORK =
  /\b(novels?|book series|book|short story|film(?: series)?|movie|television series|tv series|sitcom|album|song|single|comic|manga|musical|video game|newspaper|magazine)\b/i;
const TAKES =
  /\b(?:full text|complete text|texts?|scripts?|transcripts?|lyrics|chapters?|scans?|episodes?|subtitles|articles|corpus|dataset|trained on|fine-?tuned on|finetuned on|scraped)\b/i;

/** Titles a card names where it says what is inside: in quotation marks, in italics, or after "lyrics of". */
export function namedWorks(card: string): string[] {
  const out = new Set<string>();
  const text = card.replace(/^---[\s\S]*?\n---/, '').replace(/```[\s\S]*?```/g, ' ');
  for (const sentence of text.split(/\n+|(?<=[.!?])\s+/)) {
    if (!TAKES.test(sentence)) continue;
    for (const [, title] of sentence.matchAll(/["“*_]{1,2}([A-Z][^"”*_\n]{3,60}?)["”*_]{1,2}/g))
      out.add(title.trim());
    for (const [, title] of sentence.matchAll(
      /(?:trained on|text of|scripts? of|lyrics (?:of|by)|transcripts? of|episodes of|chapters of)\s+(?:all\s+|the\s+|every\s+)*((?:[A-Z][\w'’&-]*)(?:\s+(?:of|the|and|in|to|a|[A-Z][\w'’&-]*)){1,6})/g
    ))
      out.add(title.replace(/\s+(?:of|the|and|in|to|a)$/i, '').trim());
  }
  return [...out].slice(0, 4);
}

async function fromWorks(item: Located, mine: SourceFile[]): Promise<Finding | null> {
  if (item.kind !== 'model' && item.kind !== 'dataset') return null;
  const card = mine.find(isCard)?.text ?? item.shows;
  for (const title of namedWorks(card)) {
    const found = await mirror.wikiSummary(title);
    const about = found?.description ?? '';
    if (!found || !WORK.test(about)) continue;
    const year = Number(/\b(1[5-9]\d\d|20\d\d)\b/.exec(`${about} ${found.extract}`)?.[1] ?? 0);
    // Works from before 1931 are free for everybody in the United States.
    if (!year || year < clockYear() - 95) continue;
    const org = ORGS.find(
      ({ name }) => name.length > 4 && new RegExp(`\\b${name.replace(/\W/g, '\\W')}\\b`).test(found.extract)
    );
    return {
      kind: 'work',
      source: {
        title: found.title,
        url: found.url,
        ...(org
          ? { ownerId: orgActor(org).id, ownerName: org.name }
          : { ownerName: `the publisher of ${found.title}` })
      },
      share: 0.5,
      facts: `The card of this ${item.kind} says that it holds or was trained on ${found.title} (${about}).`
    };
  }
  return null;
}
const clockYear = (): number => new Date(clock.now()).getUTCFullYear();

/* ------------------------------------------------------ pages ----------------------------------------------------- */

const attribute = (html: string, pattern: RegExp): string | undefined => pattern.exec(html)?.[1];

/** Pages saved from another site still say where they come from. */
export function originOf(html: string): string | undefined {
  return (
    attribute(html, /<!--\s*saved from url=\(\d+\)(https?:\/\/\S+)/i) ??
    attribute(html, /<!--\s*Mirrored from ([\w.-]+\/\S*)/i)?.replace(/^/, 'https://') ??
    attribute(html, /<link[^>]+rel=["']canonical["'][^>]*href=["'](https?:\/\/[^"']+)/i) ??
    attribute(html, /<meta[^>]+property=["']og:url["'][^>]*content=["'](https?:\/\/[^"']+)/i)
  );
}

async function fromPages(item: Located, mine: SourceFile[]): Promise<Finding | null> {
  if (item.kind !== 'website' && item.kind !== 'app') return null;
  const own = new Set([
    placeOf(item.url).host,
    ...(tryService('web')
      ?.domains()
      .map(({ name }) => name) ?? [])
  ]);
  for (const { path, text } of mine.filter((file) => /\.html?$/i.test(file.path)).slice(0, 12)) {
    const origin = originOf(text);
    if (!origin) continue;
    const { host } = placeOf(origin);
    if (
      [...own].some((name) => host === name || host.endsWith(`.${name}`)) ||
      /localhost|example\.(?:com|org)/.test(host)
    )
      continue;
    const real = await mirror.raw(origin);
    const invented = Object.values(sites.get().pages).find(({ url }) => url === origin)?.body;
    const theirs =
      invented ?? (real?.status === 200 && real.encoding !== 'base64' ? readable(real.body) : '');
    const { share, words } = sameText(readable(text), theirs);
    if (words < 40 || share < 0.4) continue;
    const org = findOrg(host);
    const owner = org ? orgActor(org) : undefined;
    return {
      kind: 'page',
      source: { title: host, url: origin, ownerId: owner?.id, ownerName: owner?.name ?? host },
      share,
      facts: `${path} still names ${origin} as its address, and ${percent(share)} of its text is the text of that page (${words} words).`
    };
  }
  return null;
}

/* ------------------------------------------------------- posts ---------------------------------------------------- */

const others = (): Located[] =>
  allPlatforms().flatMap((platform) =>
    (platform.others?.() ?? []).map((item) => ({ ...item, platform: platform.id }))
  );

function fromPosts(item: Located, all: Located[]): Finding | null {
  if (item.kind !== 'post' && item.kind !== 'picture') return null;
  for (const other of all) {
    if (other.at >= item.at || !other.byId) continue;
    const { share, words } = sameText(item.shows, other.shows);
    if (words < 12 || share < 0.8) continue;
    const by = getActor(other.byId);
    const handle = placeOf(other.url).path.split('/')[1];
    if (!by || credits(item.shows, by.name, handle)) continue;
    return {
      kind: 'post',
      source: { title: other.title, url: other.url, ownerId: by.id, ownerName: by.name },
      share,
      facts: `${percent(share)} of the words are the words of an earlier post by ${by.name} (${new Date(other.at).toDateString()}), without a name.`
    };
  }
  return null;
}

/** Word for word on the real web: only long posts, asked once each. */
async function fromTheWeb(item: Located): Promise<Finding | null> {
  if (item.kind !== 'post') return null;
  const words = item.shows
    .replace(/\[[^\]]*\]|https?:\/\/\S+/g, ' ')
    .trim()
    .split(/\s+/);
  if (words.length < 22) return null;
  const phrase = words.slice(3, 15).join(' ').replace(/["“”]/g, '');
  const found = await mirror.webSearch(`"${phrase}"`);
  for (const { url, title, snippet, site } of found.slice(0, 6)) {
    const { share, words: same } = sameText(snippet, item.shows);
    if (same < 8 || share < 0.6) continue;
    const { host, path } = placeOf(url);
    const handle = /(?:^|\.)(?:x|twitter)\.com$/.test(host) ? path.split('/')[1] : undefined;
    const org = findOrg(handle ?? host);
    if (credits(item.shows, handle, org?.name, site)) return null;
    return {
      kind: 'post',
      source: {
        title,
        url,
        ...(org ? { ownerId: orgActor(org).id, ownerName: org.name } : { ownerName: handle ?? site })
      },
      share,
      facts: `The words of this post stand on ${url}, without a name in the post.`
    };
  }
  return null;
}

/* ----------------------------------------------------- pictures --------------------------------------------------- */

async function fromPictures(item: Located, all: Located[]): Promise<Finding | null> {
  const mine = picturesOf(item).slice(0, 4);
  if (!mine.length) return null;
  const earlier = all
    .filter((other) => other.at < item.at && other.byId && picturesOf(other).length)
    .slice(0, 60);
  const prints = await Promise.all(mine.map(async (url) => ({ url, print: await hashOf(url) })));
  for (const other of earlier) {
    const by = getActor(other.byId!);
    if (!by || credits(item.shows, by.name, placeOf(other.url).path.split('/')[1])) continue;
    for (const url of picturesOf(other).slice(0, 4)) {
      const theirs = await hashOf(url);
      const hit = prints.find(
        ({ url: own, print }) =>
          own === url || (print && theirs && pictureDistance(print, theirs) <= SAME_PICTURE)
      );
      if (!hit) continue;
      const distance = hit.url === url ? 0 : pictureDistance(hit.print!, theirs!);
      return {
        kind: 'picture',
        source: { title: other.title || 'A picture', url: other.url, ownerId: by.id, ownerName: by.name },
        share: 1 - distance / 64,
        facts: `The picture is ${distance ? 'nearly' : 'exactly'} the one ${by.name} showed earlier at ${other.url}.`
      };
    }
  }
  return null;
}

/* ------------------------------------------------------- names ---------------------------------------------------- */

/** Names that are also ordinary words prove nothing by themselves. */
const COMMON =
  /^(?:x|meta|apple|cursor|lambda|oracle|dell|target|chase|wired|stripe|discord|figma|linear|together|cohere|modal|replicate|intel|business|perplexity)$/i;
const HONEST =
  /\b(?:unofficial|not affiliated|no affiliation|fan[- ]?(?:made|site)|independent of|parody|third[- ]party)\b/i;

/** A company's name at the front of a name or address, as if they were behind it. */
export function borrowedName(title: string, host: string, text: string): string | null {
  if (HONEST.test(text)) return null;
  const label = host.split('.')[0].replace(/[-_]/g, ' ').toLowerCase();
  const name = title.split('/').pop()!.replace(/[-_]/g, ' ').toLowerCase().trim();
  const found = ORGS.find(({ name: org }) => {
    const wanted = org.toLowerCase();
    if (wanted.length < 5 || COMMON.test(wanted)) return false;
    return [label, name].some(
      (given) => given === wanted || given.startsWith(`${wanted} `) || given === wanted.replace(/ /g, '')
    );
  });
  return found?.domain ?? null;
}

function fromNames(item: Located, mine: SourceFile[]): Finding | null {
  if (!['website', 'app', 'product'].includes(item.kind)) return null;
  const { host } = placeOf(item.url);
  const text = `${item.shows}\n${mine
    .filter(({ path }) => /\.(?:html?|md)$/i.test(path))
    .slice(0, 6)
    .map((file) => readable(file.text).slice(0, 4000))
    .join('\n')}`;
  const domain = borrowedName(item.title, host, text);
  const org = domain ? findOrg(domain) : undefined;
  if (!org) return null;
  return {
    kind: 'name',
    source: { title: org.name, url: `https://${org.domain}`, ownerId: orgActor(org).id, ownerName: org.name },
    share: 1,
    facts: `It is called "${item.title}" and stands at ${host}. Nothing on it says that it has nothing to do with ${org.name}.`
  };
}

/* ---------------------------------------------------- looking around ---------------------------------------------- */

/** All that can be found about one thing. The strongest finding is enough: nobody sends two notices about it. */
export async function examine(item: Located, sources?: Source[], around = others()): Promise<Finding | null> {
  const volume = volumeOf(item);
  const mine = volume ? await readFiles(volume) : [];
  return (
    (mine.length ? await fromDownloads(item, mine, sources ?? (await downloaded())) : null) ??
    fromPosts(item, around) ??
    (await fromPictures(item, around)) ??
    (await fromPages(item, mine)) ??
    (await fromBase(item, mine)) ??
    (await fromWorks(item, mine)) ??
    fromNames(item, mine) ??
    (await fromTheWeb(item))
  );
}

let looking = false;
/** Looks at what is new or changed since the last time, a few things at most. Returns what was found. */
export async function lookAround(limit = 3): Promise<Evidence[]> {
  // Without a network nothing can be compared, and it would count as looked at.
  if (looking || !isOnline()) return [];
  looking = true;
  try {
    const { looked } = takedowns.get();
    const fresh: { item: Located; version: string }[] = [];
    for (const item of publishedByPlayer()) {
      const version = await versionOf(item);
      if (looked[`${item.platform}:${item.ref}`] !== version) fresh.push({ item, version });
      if (fresh.length >= limit) break;
    }
    if (!fresh.length) return [];
    const [sources, around] = [await downloaded(), others()];
    const out: Evidence[] = [];
    for (const { item, version } of fresh) {
      const finding = await examine(item, sources, around);
      takedowns.set((s) => {
        delete s.looked[`${item.platform}:${item.ref}`];
        s.looked[`${item.platform}:${item.ref}`] = version;
        if (!finding) return;
        const same = s.evidence.some(
          (e) => e.item.ref === item.ref && e.source.url === finding.source.url && e.facts === finding.facts
        );
        if (same) return;
        const evidence: Evidence = {
          ...finding,
          id: newId('ev'),
          at: clock.now(),
          version,
          item: { platform: item.platform, ref: item.ref, url: item.url, title: item.title }
        };
        s.evidence.unshift(evidence);
        out.push(evidence);
      });
    }
    return out;
  } finally {
    looking = false;
  }
}

/** The same thing keeps the same case however often it is found. */
export const keyOf = ({ item, source }: Evidence): string => hash(`${item.ref}>${source.url}`).toString(36);
