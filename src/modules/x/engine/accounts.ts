import { clock, DAY } from '@/kernel/clock';
import { hash, rng } from '@/kernel/rng';
import { mirror } from '@/mirror';
import { accountsOf, updateAccount } from '@/world/accounts';
import { actors, getActor, rememberActor } from '@/world/actors';
import { isHelpDesk, actorOfDomain, ownHost } from '@/world/desks';
import { officialOf } from '@/world/governments';
import { ORGS } from '@/world/orgs';
import { getPlayer } from '@/world/player';
import { listed } from './catalogue';
import { followersAt } from './metrics';
import { personByHandle, personOf } from './population';
import { accounts, emptyActions, emptyRelations, actions, myId, posts, postIndex, relations } from './state';
import { topicOf } from './topics';
import type { Actor } from '@/contracts/actors';
import type { Id, Ms, Provenance } from '@/contracts/common';
import type { SimAccount } from '@/contracts/identity';
import type { MirrorXProfile } from '@/contracts/mirror';
import type { XAccount } from '@/contracts/social';
import type { ActResult, StoredAccount } from './types';

/** Below this, a real account that is not an organisation is a private person: shown, never spoken for. */
export const PUBLIC_FIGURE_FOLLOWERS = 100_000;

export const cleanHandle = (handle: string): string => handle.trim().replace(/^@/, '').toLowerCase();
export const realAccountId = (handle: string): Id => `x_${cleanHandle(handle)}`;

let byHandleCache: { source: Record<Id, StoredAccount>; map: Map<string, Id> } | undefined;
function handleIndex(): Map<string, Id> {
  const source = accounts.get().byId;
  if (byHandleCache?.source !== source)
    byHandleCache = {
      source,
      map: new Map(Object.values(source).map((a) => [a.handle.toLowerCase(), a.id]))
    };
  return byHandleCache.map;
}

export function findAccount(idOrHandle: string): StoredAccount | undefined {
  const { byId } = accounts.get();
  return byId[idOrHandle] ?? byId[handleIndex().get(cleanHandle(idOrHandle)) ?? ''];
}

/** Somebody of the real X, whoever runs the account here. */
export const isReal = ({ id }: Pick<StoredAccount, 'id'>): boolean => id.startsWith('x_');
/** Nobody has read its numbers yet, so nobody knows them. */
export const isUnread = (account: StoredAccount): boolean =>
  isReal(account) && !account.isPlayer && !account.mirroredAt && !account.countedAt;
/** An account nobody uses. Whoever moves to another handle leaves one behind under the old name. */
export const isShell = ({ followers, posts }: Pick<StoredAccount, 'followers' | 'posts'>): boolean =>
  !followers && !posts;
/** How many people see what somebody posts. Of somebody real only what X says, never a guess. */
export function audienceOf(actor: Actor): number {
  const account = actor.real && actor.handles.x ? findAccount(actor.handles.x) : undefined;
  if (!actor.real) return actor.reach;
  return account ? viewAccount(account).followers : 0;
}

/** How many of the player's accounts follow somebody: the only follower the real X does not know of. */
const mineFollowing = (id: Id): number =>
  Object.values(relations.get().byAccount).filter(({ following }) => following[id]).length;

/** The account as X shows it right now: follower counts move by themselves. */
export function viewAccount(account: StoredAccount, now = clock.now()): StoredAccount {
  if (isUnread(account)) {
    // What came with one of their posts is real. Anything else would have been made up.
    const told = account.provenance === 'mirrored' ? account.followers : 0;
    return { ...account, followers: told, following: 0, posts: 0, joinedAt: 0, unread: true };
  }
  if (!account.isPlayer) {
    const mine = mineFollowing(account.id);
    return account.growth?.length || mine
      ? { ...account, followers: followersAt(account.followers, account.growth, now) + mine }
      : account;
  }
  const own = relations.get().byAccount[account.id];
  const byId = posts.get().byId;
  // A company brings what it had. Its posts copied from X are already in that number.
  const before = isBrought(account);
  const written = (postIndex().byAuthor.get(account.id) ?? []).filter(
    (id) =>
      byId[id].status !== 'deleted' &&
      byId[id].status !== 'removed' &&
      byId[id].createdAt <= now &&
      !(before && byId[id].provenance === 'mirrored')
  );
  return {
    ...account,
    followers:
      followersAt(account.followers, account.growth, now) +
      Object.values(own?.followers ?? {}).filter((at) => at <= now).length,
    following: Object.keys(own?.following ?? {}).length + (before ? account.following : 0),
    posts: written.length + (before ? account.posts : 0),
    locked: account.locked && account.locked.until > now ? account.locked : undefined
  };
}

/** It existed before the player got it, together with the company it speaks for. */
export const isBrought = (account: StoredAccount | undefined): boolean =>
  !!account?.companyId && account.provenance !== 'player';

/** Whose words a new post is. What the player writes in the name of a real company is a simulation like all else here. */
export const wordsOf = ({ provenance }: StoredAccount): Provenance =>
  provenance === 'player' || provenance === 'fictional' ? provenance : 'simulated';

export const accountById = (id: Id | undefined): StoredAccount | undefined => {
  const found = id ? accounts.get().byId[id] : undefined;
  return found && viewAccount(found);
};
export const me = (): StoredAccount | undefined => accountById(myId());

export function patchAccount(id: Id, change: (account: StoredAccount) => void): void {
  accounts.set((s) => {
    if (s.byId[id]) change(s.byId[id]);
  });
}

/* ------------------------------------------------------ people ---------------------------------------------------- */

const YEAR = 365.25 * DAY;
/** Ages count back from here, so a person's join date does not wander. */
const NEWEST_JOIN = Date.UTC(2026, 0, 1);

/** Somebody real before their profile was read: who they are, and not one number. */
const unreadAccount = (actor: Actor): StoredAccount => ({
  id: realAccountId(actor.handles.x ?? `?${actor.id}`),
  actorId: actor.id,
  handle: actor.handles.x ?? '',
  name: actor.name,
  bio: actor.bio ?? '',
  avatarUrl: actor.avatarUrl ?? '',
  bannerUrl: actor.bannerUrl,
  location: actor.location,
  website: actor.website,
  joinedAt: 0,
  followers: 0,
  following: 0,
  posts: 0,
  verified: 'none',
  provenance: 'mirrored',
  sourceUrl: `https://x.com/${actor.handles.x ?? ''}`,
  dms: 'verified',
  topic: topicOf(`${actor.occupation ?? ''} ${actor.interests.join(' ')}`)
});

/** The X profile of someone who only exists in this world. Everything but the bio follows from who they are. */
export function accountForActor(actor: Actor): StoredAccount {
  const handle = actor.handles.x ?? actor.name.replace(/\W+/g, '').slice(0, 15);
  const r = rng(`x-account:${actor.id}`);
  const age = r.float(0.3, 14) * YEAR;
  return {
    id: actor.id,
    actorId: actor.id,
    handle,
    name: actor.name,
    bio: actor.bio ?? '',
    avatarUrl: actor.avatarUrl ?? '',
    bannerUrl: actor.bannerUrl,
    location: actor.location,
    website: actor.website,
    joinedAt: actor.real ? 0 : Math.max(Date.UTC(2007, 2, 1), NEWEST_JOIN - age),
    followers: actor.reach,
    following: Math.round(Math.min(7000, 40 + r.pareto(60, 1.1))),
    posts: Math.round((age / DAY) * r.pareto(0.2, 1.2)) + 3,
    verified: r.chance(actor.reach > 5000 ? 0.5 : 0.12) ? 'blue' : 'none',
    provenance: 'fictional',
    dms: r.weighted([
      { item: 'open' as const, weight: 7 },
      { item: 'verified' as const, weight: 2 },
      { item: 'closed' as const, weight: 1 }
    ]),
    topic: topicOf(`${actor.occupation ?? ''} ${actor.interests.join(' ')}`)
  };
}
/** When somebody invented came to X, also of those nobody has met yet. */
export const joinedAt = (actor: Actor): Ms =>
  accounts.get().byId[actor.id]?.joinedAt ?? accountForActor(actor).joinedAt;

/** A handle nobody has yet, as close as possible to the one that is taken. */
function otherHandle(handle: string, id: Id): string {
  for (let n = hash(id) % 97; ; n++) {
    const option = `${handle.slice(0, 11)}_${n}`;
    if (!findAccount(option)) return option;
  }
}

/** Somebody real turned out to have this handle, so whoever was invented with it gets another one. */
export function makeWay(handle: string): void {
  const holder = findAccount(handle);
  if (holder?.provenance !== 'fictional') return;
  const other = otherHandle(holder.handle, holder.id);
  patchAccount(holder.id, (account) => void (account.handle = other));
  const actor = actorOfAccount(holder);
  if (actor && getActor(actor.id)) rememberActor({ ...actor, handles: { ...actor.handles, x: other } });
}

/**
 * The account an actor posts from, created the first time they show up. Nobody invented ever gets a real one, and
 * nobody real an invented one: without a known handle (see `hasAccount`) what comes back is not on X.
 */
export function accountOfActor(actor: Actor): StoredAccount {
  const ran = accountOfCompany(actor.id);
  if (ran) return ran;
  const own = accounts.get().byId[actor.id];
  if (own && !own.isPlayer) return own;
  const handle = actor.handles.x;
  if (actor.real && handle) makeWay(handle);
  const holder = handle ? findAccount(handle) : undefined;
  if (holder && actor.real && !holder.isPlayer) return holder;
  const account = actor.real ? unreadAccount(actor) : accountForActor(actor);
  if (actor.real && !handle) return account;
  if (!actor.real && findAccount(account.handle)) account.handle = otherHandle(account.handle, actor.id);
  accounts.set((s) => void (s.byId[account.id] = account));
  return account;
}

/** The mind of a company the player founded is its id with 'co:' in front: one company, one account. */
const firm = (companyId: Id | undefined): Id | undefined => companyId?.replace(/^co:/, '');
/** The account that speaks for a company the player runs. */
export const accountOfCompany = (companyId: Id): StoredAccount | undefined =>
  playerAccounts().find((account) => account.companyId && firm(account.companyId) === firm(companyId));

/** Who is behind an account. */
export const actorOfAccount = (account: XAccount | undefined): Actor | undefined =>
  account && !account.isPlayer ? personOf(account.actorId ?? account.id) : undefined;

/** Makes sure somebody the player dealt with is remembered from now on. */
export function meet(account: XAccount): Actor | undefined {
  const actor = actorOfAccount(account);
  return actor && (getActor(actor.id) ?? rememberActor(actor));
}

/** Local people by handle, including regulars who have not posted yet. */
export function localAccount(idOrHandle: string): StoredAccount | undefined {
  const known = findAccount(idOrHandle);
  if (known) return known;
  const person = personByHandle(cleanHandle(idOrHandle)) ?? personOf(idOrHandle);
  return person && accountOfActor(person);
}

/* ------------------------------------------------------- real ----------------------------------------------------- */

const ORG_BIO =
  /\b(official|we('re| are)|our|news|support|follow us|the home of|customer|company|foundation|agency|organi[sz]ation|university|institute|magazine|store|app)\b/i;

/** Words of companies and offices, ... */
const OFFICE =
  /\b(ltd|inc|llc|plc|gmbh|limited|corporation|company|bank|utility|customer (?:service|care|support)|our (?:customers|clients|passengers|members|products|services)|official (?:account|page|handle|twitter|x)|(?:ministry|department|office|government|city|port) of|university|hospital|airport|municipal\w*|council|police)\b/i;
/** ... which speak as a group ... */
const AS_A_GROUP =
  /\b(we|we['’]re|our|(?:dm|call|contact|email|message|visit|follow|reach|tag|ask|find) us|customer (?:service|care|support))\b/i;
/** ... while a person says who they are. In doubt somebody is a person. */
const ONE_PERSON =
  /\b(i|i['’]m|my|me|myself|he\/him|she\/her|they\/them|dad|father|mom|mum|mother|husband|wife|ceo|c[oft]o|(?:co-?)?founder|owner|director|president|chair\w*|vp|manager|engineer|developer|designer|artist|author|writer|journalist|reporter|editor|photographer|actor|actress|singer|musician|student|phd|prof|professor|teacher|lecturer|dr|doctor|nurse|lawyer|attorney|researcher|scientist|consultant|freelance\w*|work(?:s|ing)? (?:at|for|with)|employee|formerly|ex-\w+|views|opinions?|retired|lover|fan|enthusiast)\b/i;

const speaksForAnOffice = ({ name, bio }: MirrorXProfile): boolean =>
  OFFICE.test(`${name}\n${bio}`) && AS_A_GROUP.test(bio) && !ONE_PERSON.test(`${name}\n${bio}`);

/** Companies of the directory also write mails, send bills and pick up the phone, however few follow them on X. */
const inDirectory = (handle: string): boolean =>
  ORGS.some(({ x }) => x?.toLowerCase() === cleanHandle(handle));
/** Met through a mail address or a website: a company or an office, never a private person. */
const isOrganisation = (actor: Actor | undefined): boolean => !!actor?.id.startsWith('org:');

export function kindOfProfile(profile: MirrorXProfile): {
  kind: 'org' | 'public_figure';
  simulatable: boolean;
} {
  const known = listed(profile.handle);
  if (known) return { kind: known.kind, simulatable: true };
  if (inDirectory(profile.handle)) return { kind: 'org', simulatable: true };
  const badge = profile.verified === 'gold' || profile.verified === 'grey';
  if (badge) return { kind: 'org', simulatable: !profile.protected };
  if (profile.followers < PUBLIC_FIGURE_FOLLOWERS)
    return speaksForAnOffice(profile)
      ? { kind: 'org', simulatable: !profile.protected }
      : { kind: 'public_figure', simulatable: false };
  return { kind: ORG_BIO.test(profile.bio) ? 'org' : 'public_figure', simulatable: !profile.protected };
}

/** How they write, shown rather than described: the model imitates examples better than adjectives. */
export function voiceFrom(profile: MirrorXProfile, kind: Actor['kind']): string {
  const samples = profile.latest
    .filter(
      ({ handle, text, repostOfId }) =>
        // Under a complaint everybody sounds like a help desk. How they talk shows in what they post by themselves.
        !text.startsWith('@') &&
        !(kind === 'org' && isHelpDesk(text)) &&
        handle.toLowerCase() === profile.handle.toLowerCase() &&
        text.replace(/https?:\/\/\S+/g, '').trim().length > 12 &&
        // Somebody else's words, passed on.
        !repostOfId &&
        !/^RT @/.test(text)
    )
    .slice(0, 3)
    .map(
      ({ text }) =>
        `"${text
          .replace(/https?:\/\/\S+/g, '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 140)}"`
    );
  const register = kind === 'org' ? 'official account' : 'public figure, own words';
  return samples.length ? `${register}, like ${samples.join(' / ')}` : register;
}

const findRealActor = (handle: string): Actor | undefined =>
  Object.values(actors.get().byId).find(
    (actor) => actor.real && actor.handles.x?.toLowerCase() === cleanHandle(handle)
  );

/** The company that already writes to the player, sends the bills or runs the website: its account on X is not a second one. */
function knownByWebsite({ website }: MirrorXProfile, kind: Actor['kind']): Actor | undefined {
  const host = website && kind === 'org' ? ownHost(website) : undefined;
  const known = host ? actorOfDomain(host) : undefined;
  return known?.real && !known.handles.x ? known : undefined;
}

/** What X says, plus what was won or lost in this world since. */
const followersNow = (
  { followers }: MirrorXProfile,
  previous: StoredAccount | undefined
): Pick<StoredAccount, 'followers' | 'asRead' | 'growth'> => ({
  followers: Math.max(
    0,
    followers + (previous?.asRead === undefined ? 0 : previous.followers - previous.asRead)
  ),
  asRead: followers,
  ...(previous?.growth && { growth: previous.growth })
});

/** The source without banners only guesses who is verified, so it does not take away a badge that is known. */
const badgeNow = (profile: MirrorXProfile, known: StoredAccount | undefined): StoredAccount['verified'] =>
  !profile.bannerUrl && known && known.verified !== 'none' ? known.verified : profile.verified;

/** Only the top of a real profile was read: its numbers, name and pictures, not its posts. */
export function saveTop(profile: MirrorXProfile, actorId?: Id): StoredAccount {
  const id = realAccountId(profile.handle);
  const known = accounts.get().byId[id];
  if (!known) makeWay(profile.handle);
  const actor = getActor(actorId ?? known?.actorId ?? id) ?? findRealActor(profile.handle);
  const { handle, name, bio, avatarUrl, location, website, joinedAt, following, posts: written } = profile;
  const account: StoredAccount = {
    ...known,
    id,
    ...(actor && { actorId: actor.id }),
    handle,
    name,
    // Some sources leave links in their short form; what is there already may be the better text.
    bio: /\/\/t\.co\//.test(bio) && known?.bio ? known.bio : bio,
    avatarUrl: avatarUrl || known?.avatarUrl || '',
    bannerUrl: profile.bannerUrl ?? known?.bannerUrl,
    location: location ?? known?.location,
    website: website ?? known?.website,
    joinedAt,
    ...followersNow(profile, known && !isUnread(known) ? known : undefined),
    following,
    posts: written,
    verified: badgeNow(profile, known),
    protected: profile.protected,
    provenance: 'mirrored',
    sourceUrl: profile.sourceUrl,
    countedAt: clock.now(),
    ...known?.changed
  };
  accounts.set((s) => void (s.byId[id] = account));
  if (actor?.real && getActor(actor.id))
    rememberActor({ ...actor, reach: profile.followers, avatarUrl: actor.avatarUrl || avatarUrl });
  return viewAccount(account);
}

/** Worlds in which a company was once taken for a private person, and fell silent everywhere: it speaks again. */
export function wakeCompanies(): void {
  const silenced = Object.values(actors.get().byId).filter(
    (actor) =>
      actor.real &&
      !actor.simulatable &&
      (isOrganisation(actor) || (!!actor.handles.x && inDirectory(actor.handles.x)))
  );
  if (!silenced.length) return;
  actors.set((s) => {
    for (const { id } of silenced) {
      const actor = s.byId[id];
      actor.kind = 'org';
      actor.simulatable = true;
      actor.voice = actor.voice.replace(/^public figure, own words/, 'official account');
      if (isOrganisation(actor)) actor.website ??= `https://${id.slice('org:'.length)}`;
    }
  });
}

/** Takes over a real profile exactly as it is, and makes organisations and public figures able to act. */
export function saveProfile(profile: MirrorXProfile): StoredAccount {
  const read = kindOfProfile(profile);
  const id = realAccountId(profile.handle);
  const topic =
    listed(profile.handle)?.topic ??
    topicOf(`${profile.bio} ${profile.latest.map(({ text }) => text).join(' ')}`);
  makeWay(profile.handle);
  const previous = accounts.get().byId[id];
  // Not every source of the mirror knows the banner.
  const bannerUrl = profile.bannerUrl ?? previous?.bannerUrl;
  const known = findRealActor(profile.handle) ?? knownByWebsite(profile, read.kind);
  const company = inDirectory(profile.handle) || isOrganisation(known);
  // The badge of a government is grey, and what has it is taken for an office. A president is a person.
  const governs = officialOf(profile.handle);
  const kind = company ? 'org' : read.kind;
  const simulatable = company || !!governs || (read.simulatable && known?.simulatable !== false);
  const actor = rememberActor({
    id: known?.id ?? id,
    kind: governs && !company ? read.kind : (known?.kind ?? kind),
    name: known && !known.handles.x ? known.name : profile.name,
    real: true,
    simulatable,
    handles: { x: profile.handle },
    avatarUrl: profile.avatarUrl,
    bannerUrl,
    bio: profile.bio,
    location: profile.location,
    website: profile.website ?? known?.website,
    interests: known?.interests.length ? known.interests : topic ? [topic] : [],
    voice: voiceFrom(profile, kind),
    traits: known?.traits ?? {
      warmth: 0.5,
      skepticism: 0.6,
      humor: 0.4,
      generosity: 0.2,
      techSavvy: 0.6,
      temper: 0.2,
      activity: 0.3
    },
    reach: profile.followers,
    relation: { sentiment: 0, familiarity: 0, notes: [] }
  });
  const kept: Partial<StoredAccount> = previous?.companyId
    ? { isPlayer: true, companyId: previous.companyId, plan: previous.plan }
    : {};
  const account: StoredAccount = {
    id,
    actorId: actor.id,
    handle: profile.handle,
    name: profile.name,
    bio: profile.bio,
    avatarUrl: profile.avatarUrl,
    bannerUrl,
    location: profile.location,
    website: profile.website,
    joinedAt: profile.joinedAt,
    ...followersNow(profile, previous),
    following: profile.following,
    posts: profile.posts,
    verified: badgeNow(profile, previous),
    affiliation: profile.affiliation && {
      name: profile.affiliation.name,
      avatarUrl: profile.affiliation.imageUrl ?? ''
    },
    protected: profile.protected,
    provenance: 'mirrored',
    sourceUrl: profile.sourceUrl,
    mirroredAt: clock.now(),
    pinnedPostId: previous?.pinnedPostId,
    // Nobody can write to a real private person here, so their inbox is shown as closed.
    dms: !simulatable
      ? 'closed'
      : governs
        ? 'open'
        : rng(`dms:${id}`).weighted([
            { item: 'open' as const, weight: kind === 'org' ? 5 : 2 },
            { item: 'verified' as const, weight: 3 },
            { item: 'closed' as const, weight: kind === 'org' ? 2 : 5 }
          ]),
    topic,
    ...kept,
    changed: previous?.changed,
    ...previous?.changed
  };
  accounts.set((s) => void (s.byId[id] = account));
  return account;
}

/* ------------------------------------------------------ player ---------------------------------------------------- */

const HANDLE = /^[A-Za-z0-9_]{4,15}$/;

/** What X says while you type a username. Asks the real X too: nobody gets to be @OpenAI here. */
export async function checkHandle(handle: string): Promise<ActResult> {
  const wanted = handle.trim().replace(/^@/, '');
  if (wanted.length < 4) return { ok: false, message: 'Your username must be longer than 4 characters.' };
  if (wanted.length > 15) return { ok: false, message: 'Your username must be shorter than 15 characters.' };
  if (!HANDLE.test(wanted))
    return { ok: false, message: "Your username can only contain letters, numbers and '_'" };
  const taken = { ok: false, message: 'That username has been taken. Please choose another.' } as const;
  if (/twitter|admin/i.test(wanted) || listed(wanted) || localAccount(wanted)) return taken;
  return (await mirror.xProfile(wanted)) ? taken : { ok: true };
}

/** Usernames X would offer for a name; free in this world, not yet checked against the real one. */
export function suggestHandles(name: string, count = 4): string[] {
  const base =
    name
      .normalize('NFKD')
      .replace(/[^A-Za-z0-9]+/g, '')
      .slice(0, 10) || 'user';
  const r = rng(`handles:${name}`);
  const out = new Set<string>();
  for (let i = 0; i < 40 && out.size < count; i++) {
    const tail = String(r.int(10, 99999));
    const option = r.pick([`${base}${tail}`, `${base}_${tail}`, `${base.slice(0, 8)}${tail}_`]).slice(0, 15);
    if (!localAccount(option)) out.add(option);
  }
  return [...out];
}

/** Turns an X login into an X profile. Runs for every login, also ones made elsewhere. */
export function openPlayerAccount(login: SimAccount): void {
  if (accounts.get().byId[login.id]) return;
  const text = (key: string): string =>
    typeof login.data?.[key] === 'string' ? String(login.data[key]) : '';
  const account: StoredAccount = {
    id: login.id,
    handle: login.username || suggestHandles(login.displayName, 1)[0],
    name: login.displayName,
    bio: text('bio'),
    avatarUrl: login.avatarUrl ?? '',
    bannerUrl: text('bannerUrl') || undefined,
    location: text('location') || undefined,
    website: text('website') || undefined,
    joinedAt: login.createdAt,
    followers: 0,
    following: 0,
    posts: 0,
    verified: 'none',
    provenance: 'player',
    isPlayer: true
  };
  if (!login.username) updateAccount(login.id, { username: account.handle });
  accounts.set((s) => void (s.byId[login.id] = account));
  relations.set((s) => void (s.byAccount[login.id] ??= emptyRelations()));
  actions.set((s) => void (s.byAccount[login.id] ??= emptyActions()));
}

export const playerAccounts = (): StoredAccount[] =>
  accountsOf('x')
    .map(({ id }) => accountById(id))
    .filter((a): a is StoredAccount => !!a);

/** Edit profile. Name, bio, location, website, avatar and banner. */
export function updateProfile(
  patch: Partial<
    Pick<XAccount, 'name' | 'bio' | 'location' | 'website' | 'avatarUrl' | 'bannerUrl' | 'protected' | 'dms'>
  >,
  accountId = myId()
): void {
  if (!accountId) return;
  patchAccount(accountId, (account) => {
    Object.assign(account, patch);
    if (isBrought(account)) account.changed = { ...account.changed, ...patch };
  });
  updateAccount(accountId, {
    ...(patch.name && { displayName: patch.name }),
    ...(patch.avatarUrl !== undefined && { avatarUrl: patch.avatarUrl })
  });
}

export const setHandle = async (handle: string, accountId = myId()): Promise<ActResult> => {
  const result = await checkHandle(handle);
  if (!result.ok || !accountId) return result;
  const username = handle.trim().replace(/^@/, '');
  patchAccount(accountId, (account) => {
    account.handle = username;
    if (isBrought(account)) account.changed = { ...account.changed, handle: username };
  });
  updateAccount(accountId, { username });
  return result;
};

/** How the player's name is known to the world, for prompts. */
export const playerLine = (account: XAccount): string =>
  `@${account.handle} (${account.name})${account.companyId ? `, the official account of ${getActor(account.companyId)?.name ?? account.name}, a company the player runs` : ''}, ${account.followers.toLocaleString('en-US')} followers, ${account.verified === 'none' ? 'not verified' : 'verified'}, joined ${new Date(account.joinedAt).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}${account.bio ? `, bio: ${account.bio}` : ''}${getPlayer() ? '' : ' (new here)'}`;
