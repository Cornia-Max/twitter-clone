import { z } from 'zod';
import { brain, brainAvailable } from '@/brain';
import { quoted } from '@/brain/quote';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { clamp, hash, rng } from '@/kernel/rng';
import { cancelTask, onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { actorCard, actors, getActor, noteAbout } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { activeEmployees, currentCompany, saveCompany } from '@/world/company';
import { deliverEmail } from '@/world/comms';
import { record } from '@/world/journal';
import { getPlayer, playerName } from '@/world/player';
import { seats } from '@/world/seats';
import { inventInvestors } from './investors';
import { introduce, keepMember, nudge, profileFor, tidy } from './folk';
import { notice } from './notices';
import { skillOf } from './pay';
import { asResume, ResumeSchema } from './candidates';
import { employeeOf, linkedin, memberOf, members } from './state';
import { askToRead } from './threads';
import type { Actor } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { CompanyPage, Me } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'people.inviteAnswer': { actorId: Id };
    /** Once a day: who looked at the profile, who wants to connect. */
    'people.networkDay': Record<string, never>;
  }
}

/* --------------------------------------------------------- me ----------------------------------------------------- */

export function completeProfile(input: Partial<Me> & Pick<Me, 'accountId' | 'firstName' | 'lastName'>): Me {
  const name = `${input.firstName} ${input.lastName}`;
  const me: Me = {
    headline: '',
    about: '',
    location: '',
    experience: [],
    education: [],
    skills: [],
    slug: `${name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')}-${hash(input.accountId).toString(36).slice(0, 7)}`,
    joinedAt: clock.now(),
    viewers: [],
    ...input
  };
  linkedin.set((s) => void (s.me = me));
  // Somebody everybody has just read about in the news is looked up at once.
  const [soon, late] = placeFollowers() > 50_000 ? [0.3, 1.5] : [9, 26];
  schedule(
    'people.networkDay',
    {},
    { in: rng(me.accountId).float(soon, late) * HOUR, key: 'people:network' }
  );
  // Whoever already works for the player is connected with them.
  for (const e of activeEmployees()) connect(e.actorId);
  return me;
}
export const editMe = (change: Partial<Me>): void =>
  linkedin.set((s) => void (s.me && Object.assign(s.me, change)));

/** Of the last 90 days: those one is told about, and those who looked in private mode. */
export function profileViews(me: Me | null, now: Ms = clock.now()): { named: Me['viewers']; hidden: number } {
  const recent = <T extends { at: Ms }>(list: T[] = []): T[] => list.filter(({ at }) => at > now - 90 * DAY);
  return {
    named: recent(me?.viewers),
    hidden: recent(me?.passers).reduce((sum, { count }) => sum + count, 0)
  };
}

/** 0..1: what a stranger sees when they look the player up. */
export function profileStrength(me: Me | null): number {
  if (!me) return 0;
  const has = [
    me.photoUrl,
    me.headline,
    me.about.length > 80,
    me.experience.length,
    me.education.length,
    me.skills.length > 2,
    me.location
  ];
  return has.filter(Boolean).length / has.length;
}

/* ----------------------------------------------------- connections ------------------------------------------------ */

export const isConnected = (id: Id): boolean => !!linkedin.get().connections[id];
export function connect(id: Id, at: Ms = clock.now()): void {
  const actor = getActor(id);
  if (!actor || isConnected(id)) return;
  if (!memberOf(id)) keepMember(id, profileFor(actor));
  linkedin.set((s) => {
    s.connections[id] = at;
    s.invites = s.invites.filter((i) => i.actorId !== id);
    delete s.following[id];
  });
  if (actor.reach) followersGrow(0);
}
export function disconnect(id: Id): void {
  linkedin.set((s) => void delete s.connections[id]);
}

export function invite(id: Id, note?: string): void {
  if (isConnected(id) || linkedin.get().invites.some((i) => i.actorId === id)) return;
  const text = note?.trim().slice(0, 300) || undefined;
  linkedin.set(
    (s) =>
      void s.invites.push({ actorId: id, at: clock.now(), direction: 'out', ...(text && { note: text }) })
  );
  const activity = getActor(id)?.traits.activity ?? 0.5;
  schedule(
    'people.inviteAnswer',
    { actorId: id },
    { in: rng(`${id}:invite`).float(0.1, 30) * HOUR * (1.4 - activity), key: `invite:${id}` }
  );
}
export function withdrawInvite(id: Id): void {
  cancelTask(`invite:${id}`);
  linkedin.set((s) => void (s.invites = s.invites.filter((i) => i.actorId !== id)));
}
export function answerInvite(id: Id, accept: boolean): void {
  const pending = linkedin.get().invites.find((i) => i.actorId === id && i.direction === 'in');
  if (!pending) return;
  if (accept) {
    connect(id);
    noteAbout(id, `${playerName()} accepted my invitation on LinkedIn.`, 2);
  } else linkedin.set((s) => void (s.invites = s.invites.filter((i) => i.actorId !== id)));
}

/** Most people on LinkedIn accept somebody with a face, a job and something in common. */
export function acceptance(actor: Actor, me: Me | null, note: string | undefined): number {
  const { sentiment, familiarity } = actor.relation;
  const shared = linkedin.get();
  const investor = memberOf(actor.id)?.investor;
  return clamp(
    0.22 +
      profileStrength(me) * 0.3 +
      sentiment / 120 +
      familiarity / 90 +
      (note ? 0.08 : 0) +
      Math.min(0.12, Object.keys(shared.connections).length / 500) +
      (tryService('social')?.buzz() ?? 0) * 0.3 +
      (actor.traits.warmth - 0.5) * 0.3 -
      (investor ? 0.12 : 0),
    0.03,
    0.97
  );
}
const INVITED = `Somebody on LinkedIn has an invitation from a person they do not know, with a note, and a thumb over Accept and Ignore. They look for a second at who it is. What decides is their own day, their own work and what the other one could be to them; nobody owes a stranger anything, and nobody hears about an Ignore.`;

/** A note is read by somebody. Without one, or without Claude, it is the look of the profile that counts. */
async function letsIn(actor: Actor, note: string | undefined, at: Ms): Promise<boolean> {
  const { me } = linkedin.get();
  if (!note || !me || !brainAvailable('react'))
    return rng(`${actor.id}:${at}`).chance(acceptance(actor, me, note));
  const { headline = '', investor } = memberOf(actor.id) ?? {};
  const { accepts } = await brain.json({
    task: 'people.invite',
    lane: 'react',
    system: INVITED,
    prompt: [
      worldBrief(),
      `<person>\n${actorCard(actor)}\n${headline}${investor ? `\n${investor.role} at ${investor.firm}. ${investor.thesis}` : ''}\n</person>`,
      `<profile_of_the_other>\n${quoted(
        [
          `${me.firstName} ${me.lastName}`,
          me.headline || '(no headline)',
          me.about || '(nothing under About)',
          ...me.experience.slice(0, 3).map(({ title, company }) => `${title}, ${company}`),
          me.photoUrl ? '' : '(no photo)',
          `${Object.keys(linkedin.get().connections).length} connections`
        ]
          .filter(Boolean)
          .join('\n')
      )}\n</profile_of_the_other>`,
      `<note>\n${quoted(note)}\n</note>`
    ].join('\n'),
    schema: z.object({ because: z.string().describe('under 12 words'), accepts: z.boolean() }),
    maxTokens: 300
  });
  return accepts;
}
export function receiveInvite(id: Id, note?: string, at: Ms = clock.now()): void {
  const actor = getActor(id);
  const { me, invites, connections } = linkedin.get();
  if (!actor || !me || connections[id] || invites.some((i) => i.actorId === id)) return;
  if (!memberOf(id)) keepMember(id, profileFor(actor));
  linkedin.set((s) => void s.invites.push({ actorId: id, at, direction: 'in', ...(note && { note }) }));
  notice({ kind: 'invite', actorId: id, text: 'invited you to connect', path: '/mynetwork', push: true, at });
}

/* -------------------------------------------------------- people ------------------------------------------------- */

const INVENT = `You invent members of LinkedIn. They are not real and neither are their employers, unless the employer is a large, well-known company. Ordinary working people: different ages, origins, trades, cities, ways of writing. Headlines as people really write them there: a plain job title at a company, a list with vertical bars, now and then a slogan.
company: where they work. place: "City, ST" or "City, Country".
skill (0 to 1) says how good they are at their main work. asksUsd: a yearly salary for which they would think about a move.`;

const Sketches = z.object({
  people: z.array(
    z.object({
      name: z.string(),
      picture: z.enum(['man', 'woman']),
      age: z.number(),
      place: z.string(),
      headline: z.string(),
      title: z.string().describe('job title'),
      company: z.string(),
      skill: z.number(),
      asksUsd: z.number(),
      open: z.boolean().describe('looks for a job right now; about one in eight'),
      voice: z.string().describe('how they write, under 10 words')
    })
  )
});

export async function inventMembers(
  count: number,
  wish: string,
  lane: 'live' | 'react' = 'live'
): Promise<Id[]> {
  const known = Object.values(members.get().byId)
    .slice(-15)
    .map(({ id }) => getActor(id)?.name);
  const { people } = await brain.json({
    task: 'people.members',
    lane,
    system: INVENT,
    prompt: `${worldBrief({ news: 1 })}\n${count} people. ${wish}\n${Array.from({ length: count }, (_, i) => `${i + 1}: ${nudge(`${wish}:${known.join()}:${i}`)}`).join('\n')}\nNot again: ${known.filter(Boolean).join(', ') || 'nobody yet'}`,
    schema: Sketches,
    maxTokens: 2200
  });
  return people.slice(0, count).flatMap((p) => {
    const met = introduce(p, {
      company: tidy(p.company, 70),
      openToWork: p.open || undefined,
      asksCents: Math.round(clamp(p.asksUsd, 15_000, 900_000)) * 100,
      skills: { [skillOf(p.title)]: clamp(p.skill, 0.05, 0.97) }
    });
    return met ? [met.actor.id] : [];
  });
}

const words = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? [];
const FILLER = new Set(['in', 'at', 'of', 'the', 'and', 'for', 'with', 'from', 'near']);

/** Everybody known who fits the words, best first. */
export function knownPeople(query: string): Id[] {
  const wanted = words(query).filter((w) => !FILLER.has(w));
  if (!wanted.length) return [];
  const people = new Set([...Object.keys(members.get().byId), ...Object.keys(linkedin.get().connections)]);
  return [...people]
    .flatMap((id) => {
      const actor = getActor(id);
      if (!actor || actor.kind === 'org') return [];
      const member = memberOf(id);
      const text =
        `${actor.name} ${member?.headline ?? ''} ${member?.company ?? ''} ${actor.location ?? ''} ${member?.investor ? `investor angel vc ${member.investor.firm}` : ''} ${member?.openToWork ? 'open to work' : ''}`.toLowerCase();
      const hits = wanted.filter((w) => text.includes(w.replace(/s$/, ''))).length;
      return hits / wanted.length >= 0.6 ? [{ id, score: hits + (isConnected(id) ? 1 : 0) }] : [];
    })
    .sort((a, b) => b.score - a.score)
    .map(({ id }) => id);
}

const INVESTOR = /investor|angel|venture|\bvcs?\b|seed fund|accelerator|capital/i;
/** Members found for a search; new ones are made up once per wording and stay. */
export async function searchPeople(query: string): Promise<Id[]> {
  const key = words(query).join(' ');
  const cached = members.get().found[key];
  if (cached) return cached.ids;
  const known = knownPeople(query);
  // A name that is known already is what was meant.
  const byName = known.some((id) => getActor(id)?.name.toLowerCase().includes(query.trim().toLowerCase()));
  if (!key || byName || !brainAvailable('live')) return known;
  const fresh = INVESTOR.test(query)
    ? await inventInvestors(5, query, 'live')
    : await inventMembers(
        6,
        `Somebody searches LinkedIn for ${JSON.stringify(query.slice(0, 120))}: these are the results, so everybody fits the words (trade, place, employer).`
      );
  const ids = [...new Set([...known, ...fresh])];
  members.set((s) => void (s.found[key] = { at: clock.now(), ids }));
  return ids;
}

/** "People you may know", renewed every few days. */
export async function suggestPeople(force = false): Promise<void> {
  const { suggested, suggestedAt } = members.get();
  const left = suggested.filter((id) => !isConnected(id));
  if (!force && left.length > 3 && clock.now() - suggestedAt < 5 * DAY) return;
  const { me } = linkedin.get();
  if (!me || !brainAvailable('live')) return;
  const fresh = await inventMembers(
    8,
    `These are "people you may know" for ${playerName()}: ${me.headline || 'no headline yet'}, ${me.location || (getPlayer()?.home.city ?? '')}${currentCompany() ? `, founder of ${currentCompany()!.name} (${currentCompany()!.sector})` : ''}. People from the same trade, the same city, the same schools, and two who have nothing to do with it.`
  );
  members.set((s) => {
    s.suggested = [...new Set([...fresh, ...left])].slice(0, 24);
    s.suggestedAt = clock.now();
  });
}
export const dismissSuggestion = (id: Id): void =>
  members.set((s) => {
    s.suggested = s.suggested.filter((i) => i !== id);
    s.dismissed.push(id);
  });

const PROFILE = `You write the LinkedIn profile of an invented member so that it fits what is known about them. Concrete and ordinary, in their own voice; most people write little. experience: 2 to 5 positions, newest first; employers that do not exist unless large and well known; text is empty or one or two lines. education: one or two entries, or none.`;

const opening = new Map<Id, Promise<void>>();
/** The full profile, written once when somebody opens it. */
export function openProfile(id: Id): Promise<void> {
  const actor = getActor(id);
  const member = memberOf(id);
  if (!actor || actor.real || actor.kind === 'org' || member?.resume || !brainAvailable('live'))
    return Promise.resolve();
  const running = opening.get(id);
  if (running) return running;
  const work = brain
    .json({
      task: 'people.profile',
      lane: 'live',
      system: PROFILE,
      prompt: `<member>\n${actor.name}, ${actor.age ? `${actor.age} years old, ` : ''}${actor.location ?? ''}\nHeadline: ${member?.headline ?? actor.headline ?? ''}\nWorks at: ${member?.company ?? actor.occupation ?? ''}\n${member?.investor ? `Invests: ${member.investor.role}, ${member.investor.firm}. ${member.investor.thesis}\n` : ''}${actor.bio ?? ''}\nVoice: ${actor.voice}\n</member>`,
      schema: ResumeSchema,
      maxTokens: 1500
    })
    .then((r) => keepMember(id, { resume: asResume(r) }))
    .finally(() => opening.delete(id));
  opening.set(id, work);
  return work;
}

/* ----------------------------------------------------- company page ----------------------------------------------- */

export function savePage(
  input: Omit<CompanyPage, 'companyId' | 'createdAt' | 'followers' | 'followersAt'>
): void {
  const company = currentCompany();
  if (!company) return;
  const fresh = !linkedin.get().page;
  linkedin.set((s) => {
    const now = clock.now();
    s.page = {
      ...input,
      companyId: company.id,
      createdAt: s.page?.createdAt ?? now,
      followers: s.page?.followers ?? 0,
      followersAt: s.page?.followersAt ?? now
    };
  });
  if (input.logoUrl && !company.logoUrl) saveCompany({ ...company, logoUrl: input.logoUrl });
  if (fresh)
    record({
      text: `${playerName()} created the LinkedIn page of ${company.name}.`,
      public: true,
      weight: 0.08,
      mine: true
    });
}
/** Followers come by themselves with buzz and size, slowly. */
export const pageFollowers = (page: CompanyPage, now: Ms = clock.now()): number =>
  Math.floor(page.followers + perDay() * Math.min(60, (now - page.followersAt) / DAY));
const perDay = (): number =>
  0.3 +
  activeEmployees().length * 0.4 +
  Object.keys(linkedin.get().connections).length * 0.02 +
  (tryService('social')?.buzz() ?? 0) * 60;
export function followersGrow(by: number): void {
  const { page } = linkedin.get();
  if (!page) return;
  const now = pageFollowers(page);
  linkedin.set((s) => {
    s.page!.followers = now + by;
    s.page!.followersAt = clock.now();
  });
}

/** Followers of the page of an organisation. The biggest have more, but no post of theirs is seen by more. */
export const followersOfPage = (org: Pick<Actor, 'reach'> | undefined): number =>
  Math.min(2_000_000, org?.reach ?? 0);

/** Those who follow a place come across what its head writes, for as long as they sit there. */
export const placeFollowers = (): number =>
  Math.max(
    0,
    ...Object.values(seats.get().byId)
      .filter(({ status }) => status === 'active')
      .map(({ companyId }) => followersOfPage(getActor(companyId)))
  );

/**
 * People who follow the player themselves, beyond their connections: whoever was put at the head of a well-known place
 * is followed for it within some weeks, and keeps those who came.
 */
export const ownFollowers = (now: Ms = clock.now()): number =>
  Object.values(seats.get().byId).reduce((sum, { companyId, since, endedAt }) => {
    const part = rng(`network:${companyId}`).float(0.02, 0.05);
    const days = Math.max(0, Math.min(now, endedAt ?? now) - since) / DAY;
    return sum + Math.floor(followersOfPage(getActor(companyId)) * part * (1 - Math.exp(-days / 8)));
  }, 0);

export function toggleFollow(id: Id): void {
  linkedin.set((s) => {
    if (s.following[id]) delete s.following[id];
    else s.following[id] = clock.now();
  });
}

/* ------------------------------------------------------- every day ------------------------------------------------ */

function networkDay(at: Ms): void {
  const { me, connections, invites } = linkedin.get();
  if (!me) return;
  const r = rng(`net:${Math.floor(at / DAY)}`);
  const buzz = tryService('social')?.buzz() ?? 0;
  const strangers = Object.values(members.get().byId).filter(
    ({ id }) => !connections[id] && !employeeOf(id) && !invites.some((i) => i.actorId === id)
  );
  // Who has just been put at the head of a well-known place is looked up by hundreds every day.
  const nameless = Math.round(placeFollowers() * r.float(0.0001, 0.0003));
  const lookers = r.sample(
    strangers,
    Math.min(strangers.length, r.int(0, 2) + Math.round(buzz * 6) + Math.min(5, nameless))
  );
  linkedin.set((s) => {
    const mine = s.me!;
    mine.viewers = [
      ...lookers.map(({ id }) => ({ actorId: id, at: at - r.int(5, 600) * MINUTE })),
      ...mine.viewers
    ].slice(0, 60);
    if (nameless) mine.passers = [{ at, count: nameless }, ...(mine.passers ?? [])].slice(0, 90);
  });
  // Without Premium one only learns how many it were, and the last of them.
  if (lookers.length)
    notice({
      kind: 'viewed',
      actorId: lookers[0].id,
      text:
        lookers.length > 1
          ? `and ${(lookers.length - 1 + nameless).toLocaleString('en-US')} more viewed your profile`
          : 'viewed your profile',
      path: '/me/profile-views',
      at
    });
  const wantTo = lookers.filter(({ id }) => {
    const actor = getActor(id);
    return !!actor && r.chance(0.16 + buzz * 0.4 + (currentCompany() ? 0.06 : 0) + actor.traits.warmth * 0.1);
  });
  for (const { id } of wantTo.slice(0, nameless ? 6 : 3)) receiveInvite(id, undefined, at);
  followersGrow(0);
}

export const startNetwork = (): Unsubscribe[] => [
  bus.on('company.changed', ({ company, previous }) => {
    const { page } = linkedin.get();
    if (page?.companyId !== company.id || !previous || company.logoUrl === previous.logoUrl) return;
    if (!page.logoUrl || page.logoUrl === previous.logoUrl)
      linkedin.set((s) => void (s.page!.logoUrl = company.logoUrl));
  }),
  bus.on('employee.joined', (e) => {
    if (linkedin.get().me) connect(e.actorId);
    const actor = getActor(e.actorId);
    const company = currentCompany();
    if (!actor || !company) return;
    keepMember(e.actorId, {
      headline: `${e.title} at ${company.name}`,
      company: company.name,
      openToWork: undefined
    });
    members.set((s) => {
      const resume = s.byId[e.actorId]?.resume;
      if (!resume) return;
      const month = new Date(e.startsAt).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
      for (const p of resume.experience) p.to ??= month;
      resume.experience.unshift({ title: e.title, company: company.name, from: month });
    });
    actors.set((s) => void (s.byId[e.actorId].headline = `${e.title} at ${company.name}`));
  }),
  bus.on('employee.left', ({ employee: e }) => {
    const until = new Date(clock.now()).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
    keepMember(e.actorId, { headline: `${e.title} | Open to work`, company: undefined, openToWork: true });
    members.set((s) => {
      const now = s.byId[e.actorId]?.resume?.experience.find((p) => !p.to);
      if (now) now.to = until;
    });
  }),
  onTask('people.inviteAnswer', async ({ actorId }, task) => {
    const pending = linkedin.get().invites.find((i) => i.actorId === actorId && i.direction === 'out');
    const actor = getActor(actorId);
    if (!pending || !actor) return;
    // No answer at all is what usually happens instead of a refusal.
    if (!(await letsIn(actor, pending.note, pending.at))) return;
    // Taken back while they looked at it.
    if (!linkedin.get().invites.some((i) => i.actorId === actorId && i.direction === 'out')) return;
    connect(actorId, task.at);
    noteAbout(actorId, `I connected with ${playerName()} on LinkedIn.`, 2, 3);
    notice({
      kind: 'accepted',
      actorId,
      text: `accepted your invitation to connect`,
      path: `/in/${actor.handles.linkedin ?? actorId}`,
      push: true,
      at: task.at
    });
    if (linkedin.get().settings.inviteMail)
      deliverEmail({
        from: { name: 'LinkedIn', email: 'invitations@linkedin.com' },
        subject: `${actor.name} accepted your invitation`,
        text: `${actor.name}\n${memberOf(actorId)?.headline ?? ''}\n\nSee their profile: https://www.linkedin.com/in/${actor.handles.linkedin ?? actorId}`,
        brand: 'linkedin',
        category: 'social',
        at: task.at
      });
    if (pending.note)
      askToRead(
        actorId,
        `They have just accepted the player's invitation. With it came this note: ${JSON.stringify(pending.note)}`
      );
  }),
  onTask('people.networkDay', (_, task) => {
    networkDay(task.at);
    schedule(
      'people.networkDay',
      {},
      { at: task.at + rng(`next:${task.at}`).float(17, 29) * HOUR, key: 'people:network' }
    );
  })
];

/** The address of a profile. */
export const profilePath = (id: Id): string => {
  const actor = getActor(id);
  return actor?.kind === 'org'
    ? `/company/${actor.handles.x?.toLowerCase() ?? id}`
    : `/in/${actor?.handles.linkedin ?? id}`;
};
export const actorBySlug = (slug: string): Actor | undefined =>
  Object.values(actors.get().byId).find(({ id, handles }) => id === slug || handles.linkedin === slug);
