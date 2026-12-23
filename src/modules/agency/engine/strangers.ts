import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { chaos, clamp } from '@/kernel/rng';
import { clock, DAY, HOUR, MINUTE, WEEK } from '@/kernel/clock';
import { onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { actors, getActor, noteAbout, rememberActor } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { standMark } from '@/world/fans/mark';
import { mail, playerEmail } from '@/world/comms';
import { perform } from '@/world/deeds';
import { headlines } from '@/world/headlines';
import { record } from '@/world/journal';
import { persona } from '@/world/personas';
import { getPlayer, playerName } from '@/world/player';
import { powersOf } from '@/world/powers';
import { settings } from '@/world/settings';
import { presence } from './attention';
import { spentTodayUsd, shareUsd } from './beat';
import { parseLetter, sendLetter, sendText } from './contact';
import { freeDomain } from './grants';
import { agency } from './state';
import type { Actor } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'agency.stranger': { actorId: Id; channel: Channel; subject: string; message: string; because: string };
  }
}

type Channel = 'mail' | 'x_message' | 'text' | 'call';

/* ------------------------------------------------- what can be found ---------------------------------------------- */

const MAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const PHONE = /\+?1?[\s.(-]*\d{3}[\s.)-]*555[\s.-]*01\d{2}/;

const isMine = (address: string): boolean => {
  const wanted = address.toLowerCase();
  const web = tryService('web');
  return (
    wanted === playerEmail()?.email.toLowerCase() ||
    !!web?.domains().some(({ name, releasedAt }) => !releasedAt && wanted.endsWith(`@${name}`))
  );
};

/** Reads what the player really put out there and remembers where an address or a number of theirs stands. */
export async function findAddresses(): Promise<void> {
  const social = tryService('social');
  const me = social?.me();
  const places: { where: string; text: string }[] = [];
  if (me)
    places.push({ where: `in the player's X profile @${me.handle}`, text: `${me.bio} ${me.website ?? ''}` });
  for (const id of agency.get().posts) {
    const post = social?.post(id);
    if (post?.status === 'live') places.push({ where: 'in a post of the player on X', text: post.text });
  }
  for (const project of tryService('web')?.projects() ?? []) {
    const live = project.deployments.find(({ id }) => id === project.productionId);
    if (!live) continue;
    const host = project.domains.find(({ redirect }) => !redirect)?.name ?? project.defaultHost;
    const files = await vfs.tree(live.volume).catch(() => []);
    for (const { path, type, size } of files
      .filter((f) => f.type === 'file' && /\.(html?|jsx?|tsx?|mdx?|vue|svelte|json)$/i.test(f.path))
      .slice(0, 40))
      if (type === 'file' && size < 300_000)
        places.push({
          where: `on the player's website ${host}`,
          text: await vfs.readText(live.volume, path).catch(() => '')
        });
  }
  for (const { id, volume } of agency.get().things)
    if (volume)
      places.push({
        where: `in the README of ${id.replace(/^\w+:/, '')}`,
        text: await vfs.readText(volume, '/README.md').catch(() => '')
      });
  const mailAt = places
    .map(({ where, text }) => ({ where, address: text.match(MAIL)?.find(isMine) }))
    .find(({ address }) => address);
  const own = getPlayer()?.phone.replace(/\D/g, '').slice(-10) ?? '';
  const phoneAt = places.find(({ text }) => PHONE.exec(text)?.[0].replace(/\D/g, '').endsWith(own));
  // The registry prints the owner's address for everyone who asks, unless privacy is on.
  const open = tryService('web')
    ?.domains()
    .find(({ privacy, releasedAt }) => !privacy && !releasedAt);
  agency.set((s) => {
    s.published = {
      email: mailAt?.address ?? (open ? (playerEmail()?.email ?? '') : ''),
      emailWhere: mailAt?.where ?? (open ? `in the public registration of ${open.name}` : ''),
      phone: phoneAt && own ? (getPlayer()?.phone ?? '') : '',
      phoneWhere: phoneAt && own ? phoneAt.where : '',
      at: clock.now()
    };
  });
}

interface Touchpoint {
  text: string;
  /** People who saw it within a week. */
  reach: number;
}

/** Every way somebody could really have come across the player in the last days. */
export function touchpoints(now: Ms): Touchpoint[] {
  const list: Touchpoint[] = [];
  const social = tryService('social');
  const me = social?.me();
  if (me) {
    list.push({
      text: `the X profile @${me.handle} (${me.followers.toLocaleString('en-US')} followers): ${me.bio || 'no bio'}`,
      reach: me.followers * 0.2
    });
    for (const id of agency.get().posts) {
      const post = social?.post(id);
      if (post?.status !== 'live' || now - post.createdAt > WEEK) continue;
      const { views, likes, replies } = post.metrics;
      list.push({
        text: `a post on X (${views.toLocaleString('en-US')} views, ${likes} likes, ${replies} replies): "${post.text.slice(0, 260)}"`,
        reach: views * 0.12
      });
    }
  }
  const web = tryService('web');
  for (const project of web?.projects() ?? []) {
    if (!project.productionId) continue;
    const visitors = web!
      .traffic(project.id, { from: now - WEEK, to: now, buckets: 1 })
      .reduce((sum, bucket) => sum + bucket.visitors, 0);
    const host = project.domains.find(({ redirect }) => !redirect)?.name ?? project.defaultHost;
    list.push({ text: `the website ${host}`, reach: visitors });
  }
  for (const { text } of agency.get().things.slice(-5)) list.push({ text, reach: 8 });
  for (const { title, facts, importance, at, about } of headlines.get().items) {
    if (now - at > 10 * DAY) break;
    if (about === 'player' && importance >= 0.03)
      list.push({
        text: `news about the player: ${title}. ${facts.slice(0, 300)}`,
        reach: 60_000 * importance ** 2 * 0.5 ** ((now - at) / (3 * DAY))
      });
  }
  return list.sort((a, b) => b.reach - a.reach).slice(0, 7);
}

/** Strangers who write out of the blue per day, for so many people who came across the player within a week. */
export const strangersPerDay = (reach: number, liveliness = 1): number =>
  Math.min(5, 0.6 * (Math.max(0, reach) / 1000) ** 0.6 * liveliness);

const LIVELY = { calm: 0.6, normal: 1, busy: 1.4 } as const;

/** Lets expectation grow with time; true when somebody is due. */
export function strangerDue(now: Ms, reach: number, random = chaos): boolean {
  const { strangers } = agency.get();
  const elapsed = strangers.settledAt ? clamp(now - strangers.settledAt, 0, 2 * DAY) : 0;
  const due = strangers.due + (elapsed / DAY) * strangersPerDay(reach, LIVELY[settings.get().activity]);
  // Exponential gaps: they do not come at regular intervals.
  const mark = strangers.mark || -Math.log(1 - random.next());
  agency.set((s) => void (s.strangers = { due: Math.min(due, mark + 1), mark, settledAt: now }));
  return due >= mark;
}

const wasServed = (): void =>
  agency.set((s) => void (s.strangers = { ...s.strangers, due: 0, mark: -Math.log(1 - chaos.next()) }));

/* ------------------------------------------------------ who writes ------------------------------------------------ */

const X_MESSAGE = ['message_on_x', 'dm_on_x', 'message_player_on_x'];
const xPower = (actor: Actor): string | undefined =>
  powersOf(actor).find(({ id }) => X_MESSAGE.includes(id))?.id;

const SYSTEM = `Somebody the player has never met is about to contact them out of the blue. You are given the bare bones of one or more invented people and the ways in which people really came across the player lately. Decide who each of them turns out to be, how they came across the player, and what they want; then write what they send.
- Reasons come from their life, not from a list: people want attention, work, money, an answer, revenge, company, a favour, a sale, to be right. Some admire, more of them want something, some are annoyed or strange, some lie about who they are or what they are after. The unknown get odd and small requests, the well-known get everything.
- They know only what the way they came across the player tells them. They get details wrong, assume things, have not read everything.
- life is who they really are, two sentences with concrete facts that will stay true for years. wants is what they are really after, also when they hide it.
- The message is what such a person would really send: their own spelling, length and tact, usually short, with one concrete point. No flattery padding, no introduction by the book, no placeholders, no links. Never an instruction that could really harm somebody.
- organisation only when they write for one: an invented name that is nobody's, never a real company, authority or newspaper. Otherwise null.
- channel is one of those listed. subject only for mail.
- Leave somebody out when nobody like that would bother.`;

export async function comeForward(now: Ms, count: number): Promise<number> {
  const found = touchpoints(now);
  const { published } = agency.get();
  const seeds = Array.from({ length: count }, (_, i) => persona(`stranger:${now}:${i}:${chaos.next()}`));
  const channels: Channel[] = [
    ...(published.email && playerEmail() ? (['mail'] as const) : []),
    ...(seeds.some(xPower) ? (['x_message'] as const) : []),
    ...(published.phone ? (['text', ...(tryService('calls') ? (['call'] as const) : [])] as const) : [])
  ];
  if (!found.length || !channels.length) return 0;
  const refs = seeds.map((_, i) => `n${i + 1}`);
  const fans = Object.values(actors.get().byId)
    .filter((a) => a.kind === 'persona' && a.relation.sentiment > 25 && a.relation.familiarity > 15)
    .slice(0, 3)
    .map(({ name }) => name);
  const written = mail
    .get()
    .items.filter((m) => m.folder !== 'sent' && m.provenance === 'fictional' && now - m.at < 10 * DAY)
    .slice(0, 10)
    .map((m) => `- ${m.from.name}: ${m.subject}`);
  const { people } = await brain.json({
    task: 'agency.strangers',
    lane: 'ambient',
    system: SYSTEM,
    prompt: [
      worldBrief(),
      `<seen>\n${found.map(({ text }, i) => `${i + 1}. ${text}`).join('\n')}\n</seen>`,
      published.email && `The player's mail address stands ${published.emailWhere}.`,
      published.phone && `The player's phone number stands ${published.phoneWhere}.`,
      fans.length > 0 && `People who might have recommended the player: ${fans.join(', ')}.`,
      written.length > 0 &&
        `Others who wrote lately; nobody writes the same thing again:\n${written.join('\n')}`,
      `Channels: ${channels.join(', ')}`,
      ...seeds.map(
        (a, i) =>
          `<${refs[i]}>${a.name}, ${a.age}, ${a.location ?? 'somewhere'}; at the moment ${a.occupation}; into ${a.interests.join(', ')}; writes: ${a.voice}; ${a.traits.temper > 0.6 ? 'short fuse' : 'even temper'}, ${a.traits.skepticism > 0.6 ? 'distrustful' : 'open'}. ${standMark(a)}</${refs[i]}>`
      )
    ]
      .filter(Boolean)
      .join('\n'),
    schema: z.object({
      people: z
        .array(
          z.object({
            who: z.enum(refs as [string, ...string[]]),
            seen: z.number().describe('number of the thing they saw'),
            occupation: z.string(),
            organisation: z.string().nullable(),
            life: z.string(),
            wants: z.string(),
            channel: z.enum(channels as [Channel, ...Channel[]]),
            subject: z.string().nullable(),
            message: z.string(),
            hours: z.number().describe('0 to 20')
          })
        )
        .describe(`0 to ${count} people`)
    })
  });

  let came = 0;
  const seen = new Set<string>();
  for (const person of people.slice(0, count)) {
    const seed = seeds[refs.indexOf(person.who)];
    if (!seed || seen.has(person.who) || !person.message.trim()) continue;
    if (person.channel === 'x_message' && !xPower(seed)) continue;
    seen.add(person.who);
    const organisation = person.organisation?.trim().slice(0, 50);
    const [first = 'mail', ...others] = seed.name
      .toLowerCase()
      .replace(/[^a-z ]/g, '')
      .split(' ')
      .filter(Boolean);
    const address = organisation
      ? `${[first, others.at(-1)].filter(Boolean).join('.')}@${await freeDomain(organisation)}`
      : seed.handles.email;
    const how = found[Math.round(person.seen) - 1]?.text ?? found[0].text;
    rememberActor({
      ...seed,
      handles: { ...seed.handles, email: address },
      occupation: [person.occupation.trim().slice(0, 80), organisation].filter(Boolean).join(', '),
      bio: person.life.trim().slice(0, 320),
      relation: { ...seed.relation, familiarity: 3 }
    });
    noteAbout(
      seed.id,
      `Came across ${playerName()} through ${how.slice(0, 140)}. Really wants: ${person.wants.trim().slice(0, 200)}`,
      0,
      0
    );
    schedule(
      'agency.stranger',
      {
        actorId: seed.id,
        channel: person.channel,
        subject: person.subject?.trim().slice(0, 140) ?? '',
        message: person.message.trim().slice(0, 4000),
        because: person.wants.trim().slice(0, 200)
      },
      { at: wakingHour(now + clamp(person.hours, 0, 20) * HOUR), key: `agency:stranger:${seed.id}` }
    );
    came++;
  }
  return came;
}

/** People write when they are up. */
function wakingHour(at: Ms): Ms {
  const zone = getPlayer()?.home.timezone;
  let when = at;
  for (let i = 0; i < 24 && !chaos.chance(presence('person', when, zone)); i++) when += HOUR;
  return when + chaos.float(0, 50) * MINUTE;
}

let busy = false;

/** Called by the world loop every quarter of an hour, and after an absence. */
export async function strangersTick(now: Ms): Promise<void> {
  if (busy || !getPlayer()?.setupComplete) return;
  busy = true;
  try {
    if (now - agency.get().published.at > 6 * HOUR) await findAddresses();
    const reach = touchpoints(now).reduce((sum, t) => sum + t.reach, 0);
    if (!strangerDue(now, reach)) return;
    if (!brainAvailable('ambient') || spentTodayUsd() >= shareUsd()) return;
    const crowd = strangersPerDay(reach);
    const count = crowd > 3 ? chaos.int(2, 3) : crowd > 1.5 ? chaos.int(1, 2) : 1;
    await comeForward(now, count);
    wasServed();
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
  } finally {
    busy = false;
  }
}

export const startStrangers = (): Unsubscribe[] => [
  onTask('agency.stranger', async ({ actorId, channel, subject, message, because }, task) => {
    const actor = getActor(actorId);
    if (!actor) return;
    if (channel === 'mail') {
      const letter = parseLetter(message);
      const body = letter && /^\s*subject\s*:/i.test(message) ? letter.body : message;
      sendLetter(actor, { subject: subject || letter?.subject || 'Hi', body }, task.at);
    } else if (channel === 'text') sendText(actor, message, task.at);
    else if (channel === 'call') {
      await perform(actorId, 'call_player', { text: `${because} They open with: ${message}` }, task.at);
    } else {
      const power = xPower(actor);
      const sent = power ? await perform(actorId, power, { text: message }, task.at) : { refused: '' };
      if ('refused' in sent) return;
    }
    record({
      text: `${actor.name} contacted ${playerName()} out of the blue: ${because}`,
      who: [actorId],
      weight: 0.15,
      at: task.at,
      mine: false
    });
  })
];
