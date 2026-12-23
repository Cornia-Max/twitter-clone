import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { tryService } from '@/kernel/services';
import { mirror } from '@/mirror';
import { actors, getActor, rememberActor } from '@/world/actors';
import { inHomeTime } from '@/world/brief';
import { whoIsCalled } from '@/world/deeds';
import { actorOfDomain } from '@/world/desks';
import { journal } from '@/world/journal';
import { findOrg, orgActor, orgOf } from '@/world/orgs';
import type { Actor } from '@/contracts/actors';
import type { Id, Ms } from '@/contracts/common';
import type { MirrorXPost, NewsItem } from '@/contracts/mirror';

/** What the real world says about an organisation. Real content, never edited, only shortened. */
interface Known {
  at: Ms;
  /** False when nothing could be reached: ask again soon. */
  complete: boolean;
  what: string;
  place?: string;
  followers?: number;
  posts: { at: Ms; text: string }[];
  news: { at: Ms; title: string; source: string }[];
}

const FRESH: Ms = 8 * HOUR;
const RETRY: Ms = 30 * MINUTE;

export const dossiers = createSlice('agencyDossiers', () => ({ byActor: {} as Record<Id, Known> }), {
  compact: (s) => ({
    byActor: Object.fromEntries(
      Object.entries(s.byActor)
        .sort(([, a], [, b]) => b.at - a.at)
        .slice(0, 90)
    )
  })
});

const short = (text: string, max: number): string => {
  const clean = text
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
};

const ORGANISATION =
  /\b(company|corporation|organi[sz]ation|university|college|newspaper|magazine|website|start-?up|firm|agency|foundation|bank|institute|developer|publisher|platform|service|non-?profit|broadcaster|retailer|network|laboratory|lab|ministry|department|government|commission|authority|office|regulator|manufacturer)\b/i;

/** Signs that a small site belongs to a business and not to a private person, who must never be made to act. */
const BUSINESS =
  /\b(we|our|us|team|teams|customers?|clients?|pricing|products?|software|apps?|tools?|shop|store|studio|group|solutions|inc|llc|ltd|gmbh|corp|deliver(?:s|y)|subscriptions?|broadband|internet|flights|airlines?|insurance|loans?|mortgages?|pay your bill|careers|checkout)\b/i;

/** Clubs, schools and causes speak of members and not of customers. */
const SOCIETY =
  /\b(club|f\.?c\.?|football|cricket|association|society|federation|union|council|church|school|academy|museum|theatre|orchestra|charity|ngo|initiative|collective|members|community|programmes?|programs?|festival|clinic|hospital|centre|center|trust)\b/i;
/** Nobody gets such an address for themselves. */
const PUBLIC_ENDING = /\.(edu|gov|mil|int|coop|museum)$|\.(edu|ac|gov|gob|gouv|org|sch|mil)\.[a-z]{2}$/i;
/** The homepage of one person says so. */
const SOMEONES_OWN =
  /\b(i am|i['\u2019]m|my (blog|portfolio|homepage|personal|name|resume|cv|work|projects)|personal (site|website|blog|page)|curriculum vitae)\b/i;

const plain = (text: string): string =>
  text
    .replace(/&(amp|#0?38|#x26);/g, '&')
    .replace(/&(quot|#34);/g, '"')
    .replace(/&(apos|#0?39|#x27|rsquo|#8217);/g, "'")
    .replace(/&\w+;|&#\d+;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Name and self-description from the head of somebody's front page. */
export function frontOf(html: string): { name?: string; says: string } {
  const meta = (wanted: string): string | undefined => {
    const tag = new RegExp(`<meta[^>]+(?:property|name)=["']${wanted}["'][^>]*>`, 'i').exec(html)?.[0];
    const content = tag && /content=(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    return content ? plain(content[1] ?? content[2] ?? '') || undefined : undefined;
  };
  const title = plain(/<title[^>]*>([^<]{2,300})/i.exec(html)?.[1] ?? '');
  const called = meta('og:site_name') ?? meta('application-name');
  const says = [title, meta('description') ?? meta('og:description')].filter(Boolean).join('. ');
  // "Home | Kingston Creative": the part that is no menu entry.
  const parts = title
    .split(/\s+[|\u2013\u2014\u00b7:-]\s+/)
    .filter((part) => !/^(home|homepage|welcome|index|start|(the )?official (web)?site)\b/i.test(part));
  const short = parts.sort((a, b) => a.length - b.length)[0];
  const name =
    called && !called.includes('.') && called.length <= 60
      ? called
      : short && short.length <= 40 && short.length > 2
        ? short
        : undefined;
  return { ...(name && { name }), says: says.slice(0, 500) };
}

const about = async (name: string): Promise<string> => {
  const wiki = await mirror.wikiSummary(name);
  // "Mistral" the wind and "Apple" the fruit are not who we are looking for.
  return wiki && ORGANISATION.test(wiki.extract) ? short(wiki.extract, 260) : '';
};

/** An authority is read for what it does in its field, not for its party or its people. */
const POLICY = ' (AI OR technology OR chips OR data OR energy OR competition OR trade)';

/** A search for a name finds a lot in which it is only the shop window. The long names of offices go by initials. */
const isAbout = ({ title, source }: NewsItem, name: string): boolean =>
  source !== name &&
  (name.split(' ').length > 2 ||
    title.toLowerCase().includes(name.toLowerCase().replace(/ (ai|group)$/, '')));

const pending = new Map<Id, Promise<Known>>();

async function look(actor: Actor): Promise<Known> {
  const old = dossiers.get().byActor[actor.id];
  const now = clock.now();
  if (old && now - old.at < (old.complete ? FRESH : RETRY)) return old;
  const running = pending.get(actor.id);
  if (running) return running;
  const job = (async (): Promise<Known> => {
    const handle = actor.handles.x;
    const sector = orgOf(actor)?.sector;
    const office = sector === 'government' || sector === 'regulator';
    const [profile, news, what] = await Promise.all([
      handle ? mirror.xProfile(handle) : null,
      mirror.news({ query: `"${actor.name}"${office ? POLICY : ''}`, limit: 9 }),
      // Whoever is in the directory is famous enough to be known by name; the encyclopedia is for the others.
      old?.what || (orgOf(actor) ? '' : about(actor.name))
    ]);
    const posts: MirrorXPost[] = profile?.latest ?? [];
    const found: Known = {
      at: now,
      complete: !!profile || news.length > 0,
      what: what || short(profile?.bio ?? actor.bio ?? '', 260),
      place: profile?.location ?? old?.place,
      followers: profile?.followers ?? old?.followers,
      posts: profile
        ? posts
            .filter(
              (p) => !p.repostOfId && !p.replyToId && p.text.length > 20 && now - p.createdAt < 21 * DAY
            )
            .slice(0, 5)
            .map((p) => ({ at: p.createdAt, text: short(p.text, 190) }))
        : (old?.posts ?? []),
      news: news.length
        ? news
            .filter((n) => now - n.publishedAt < 14 * DAY && isAbout(n, actor.name))
            .slice(0, 5)
            .map((n) => ({ at: n.publishedAt, title: short(n.title, 140), source: n.source }))
        : (old?.news ?? [])
    };
    dossiers.set((s) => void (s.byActor[actor.id] = found));
    if (profile)
      actors.set((s) => {
        const target = s.byId[actor.id];
        if (!target) return;
        target.avatarUrl ??= profile.avatarUrl;
        target.bannerUrl ??= profile.bannerUrl;
        target.bio ||= profile.bio;
        target.location ??= profile.location;
        target.reach = Math.max(1, profile.followers);
      });
    return found;
  })().finally(() => pending.delete(actor.id));
  pending.set(actor.id, job);
  return job;
}

const day = (at: Ms): string => inHomeTime(at, { month: 'short', day: 'numeric' });

/** The models of a lab as they stand in this world, its own releases included. */
function models(actor: Actor): string {
  const race = tryService('race');
  if (!race) return '';
  const handle = actor.handles.x?.toLowerCase();
  const lab = race
    .labs()
    .find((l) => (handle && l.xHandle?.toLowerCase() === handle) || l.name === actor.name);
  if (!lab) return '';
  return race
    .models()
    .filter(({ labId }) => labId === lab.id)
    .sort((a, b) => b.releasedAt - a.releasedAt)
    .slice(0, 4)
    .map(
      (m) =>
        `${m.name} (${day(m.releasedAt)}, $${m.inputPerMUsd}/$${m.outputPerMUsd} per M tokens${m.openWeights ? ', open weights' : ''})`
    )
    .join('; ');
}

/** What they did in this world, which outsiders may not know. */
const own = (actorId: Id): string[] =>
  journal
    .get()
    // What the player has made true (story:) is something they know, not something they did.
    .entries.filter((e) => e.who[0] === actorId && !e.mine && e.weight >= 0.2 && !e.key?.startsWith('story:'))
    .slice(-4)
    .map((e) => `${day(e.at)}: ${e.text}`);

/** Lines for a prompt. '' for private people, who have no public record. */
export async function dossier(actorId: Id): Promise<string> {
  const actor = getActor(actorId);
  if (!actor) return '';
  const did = own(actorId);
  const past = did.length > 0 && `Did in this world:\n${did.map((line) => `- ${line}`).join('\n')}`;
  if (!actor.real || actor.kind !== 'org') return past || '';
  const known = await look(actor);
  const org = orgOf(actor);
  const lab = models(actor);
  return [
    [known.what || (org ? `${org.name}, ${org.sector}, ${org.country}` : ''), known.place]
      .filter(Boolean)
      .join(' | '),
    lab && `Its models now: ${lab}`,
    known.posts.length > 0 &&
      `Really posted lately:\n${known.posts.map((p) => `- ${day(p.at)}: ${p.text}`).join('\n')}`,
    known.news.length > 0 &&
      `Really in the news lately:\n${known.news.map((n) => `- ${day(n.at)}: ${n.title} (${n.source})`).join('\n')}`,
    past
  ]
    .filter(Boolean)
    .join('\n');
}

const DOMAIN = /^(?:https?:\/\/)?(?:www\.)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)(?:\/.*)?$/i;

/** What only the front page of a company links to. Its headline may be a slogan in which no word gives that away. */
const COMPANY_LINKS =
  /\b(careers|contact sales|talk to (sales|an expert)|investors?( relations)?|press(room| kit)?|newsroom|pricing|customer stories|case studies|terms of (service|use)|book a demo|data processing|trust cent(?:er|re)|solutions|imprint|impressum)\b/gi;
const spoken = (html: string): string =>
  plain(html.replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' '));
const runsBusiness = (text: string): boolean =>
  new Set(text.match(COMPANY_LINKS)?.map((word) => word.toLowerCase())).size >= 4;

/** "The Ultimate AI Cloud" is on the title, but the page calls the company Nebius all along. */
export function calledOn(text: string, base: string): string | undefined {
  const forms = new Map<string, number>();
  for (const [form] of text.matchAll(new RegExp(`(?<![\\w.@/-])${base}(?![\\w-]|\\.[a-z])`, 'gi')))
    forms.set(form, (forms.get(form) ?? 0) + 1);
  const [most] = [...forms].sort((a, b) => b[1] - a[1]);
  return most && most[1] >= 3 && most[0] !== most[0].toLowerCase() ? most[0] : undefined;
}

/** An organisation outside the directory, known only by its address. */
async function organisationAt(domain: string): Promise<Actor | null> {
  const known = actorOfDomain(domain);
  // Whom an earlier look took for a private person is looked at once more.
  if (known && (known.simulatable || known.id !== `org:${domain}`)) return known;
  const registration = await mirror.domain(domain);
  if (!registration?.registered) return null;
  const [base] = domain.split('.');
  const [results, page] = await Promise.all([
    mirror.webSearch(domain),
    // What they call themselves stands at the top of their own page.
    mirror.raw(`https://${domain}/`).catch(() => null)
  ]);
  const hit = results.find(({ url }) => url.includes(domain));
  const front = page && page.status < 400 ? frontOf(page.body) : { name: undefined, says: '' };
  const text = page && page.status < 400 ? spoken(page.body) : '';
  const named = front.name
    ?.toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .includes(base.replace(/-/g, ''));
  const name =
    // In news.example.org the first part names a department.
    (named || domain.split('.').length > 2 ? undefined : calledOn(text, base)) ??
    front.name ??
    (hit?.site && !hit.site.includes('.') ? hit.site : base.charAt(0).toUpperCase() + base.slice(1));
  const encyclopedia = await about(name);
  const words = `${front.says} ${hit?.title ?? ''} ${hit?.snippet ?? ''}`;
  return rememberActor({
    id: `org:${domain}`,
    kind: 'org',
    name,
    real: true,
    simulatable:
      !!encyclopedia ||
      PUBLIC_ENDING.test(domain) ||
      (!SOMEONES_OWN.test(words) &&
        (runsBusiness(text) || BUSINESS.test(words) || ORGANISATION.test(words) || SOCIETY.test(words))),
    handles: { email: domain },
    website: `https://${domain}`,
    bio:
      encyclopedia ||
      front.says ||
      hit?.snippet ||
      `Organisation behind ${domain}. Nothing more is known about it.`,
    interests: [],
    voice: 'official and to the point',
    traits: {
      warmth: 0.4,
      skepticism: 0.7,
      humor: 0.1,
      generosity: 0.2,
      techSavvy: 0.6,
      temper: 0.4,
      activity: 0.5
    },
    reach: hit ? 5000 : 300,
    relation: { sentiment: 0, familiarity: 0, notes: [] }
  });
}

/** The one actor behind a name, a domain or an X handle, looked up in reality when this world has not met them yet. */
export async function meet(nameOrDomain: string): Promise<Actor | null> {
  const wanted = nameOrDomain.trim();
  if (wanted.length < 2) return null;
  const org = findOrg(wanted);
  let actor: Actor | null = org ? orgActor(org) : (whoIsCalled(wanted) ?? null);
  if (!actor && wanted.startsWith('@')) {
    const account = await tryService('social')?.lookup(wanted.slice(1));
    actor = getActor(account?.actorId ?? account?.id ?? '') ?? null;
  }
  const domain = DOMAIN.exec(wanted)?.[1].toLowerCase();
  if (!actor && domain) actor = await organisationAt(domain);
  if (!actor && !domain && !wanted.startsWith('@')) {
    // A name nobody here knows: the first result that is their own site settles who they are.
    const base = wanted.toLowerCase().replace(/[^a-z0-9]/g, '');
    // "Charter Communications" lives at charter.com: a long first word that is the whole address is them as well.
    const first = wanted
      .split(/\s+/)[0]
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');
    const hosts = (await mirror.webSearch(`${wanted} official site`)).map((hit) => ({
      hit,
      host: new URL(hit.url).hostname
    }));
    const { hit } =
      hosts.find(({ host }) => host.replace(/[^a-z0-9]/g, '').includes(base)) ??
      hosts.find(({ host }) => first.length >= 5 && host.split('.').at(-2) === first) ??
      {};
    if (hit) actor = await organisationAt(new URL(hit.url).hostname.replace(/^www\./, ''));
  }
  if (actor?.real && actor.kind === 'org') await look(actor);
  return actor ? (getActor(actor.id) ?? actor) : null;
}
