import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { getActor, noteAbout } from '@/world/actors';
import { founded } from '@/world/company';
import { atThere, whenNamed } from '@/world/governments/seats';
import { controls, holdings } from '@/world/holdings';
import { orgOf } from '@/world/orgs';
import { fields, no, OFF, plain, report } from '@/world/orders';
import { draw } from '@/world/pictures';
import { getPlayer } from '@/world/player';
import { grantPowers } from '@/world/powers';
import { openPublic, publicServer } from './catalogue';
import {
  announceGathering,
  callOffGathering,
  changeGathering,
  gatheringsOf,
  whenOf,
  whereOf
} from './gatherings';
import { LISTED } from './listed';
import { deleteMessage, receive, togglePin } from './messages';
import { actorOf, userOf } from './people';
import { describe, furnish, realEntry } from './place';
import { readInvite } from './real';
import {
  addEmoji,
  channelName,
  channelsOf,
  createChannel,
  createInvite,
  createRole,
  createThread,
  deleteChannel,
  deleteRole,
  emojiName,
  moderate,
  moderatorRole,
  toggleRole,
  updateChannel,
  updateServer
} from './servers';
import { channelOf, guilds, messagesIn, myId, serverOf, setServer } from './state';
import { talkSoon } from './talk';
import type { Actor } from '@/contracts/actors';
import type { Id, MediaItem, Ms, Unsubscribe } from '@/contracts/common';
import type { Line } from '@/world/orders';
import type { Power } from '@/world/powers';
import type { ModerationAction } from './servers';
import type { Channel, Message, Role, Server, UserId } from './types';

/*
 * The server of a company the player runs, in the hands of the people who work there: what its head can do there with a
 * finger they can do when they are told to, at the console, in a chat, on the phone.
 */

const domainOf = (actor: Actor): string | undefined =>
  holdings.get().items[actor.id]?.domain ?? orgOf(actor)?.domain;

/** The server as it is known here already. */
export function serverOfHouse(actor: Actor): Server | undefined {
  const domain = domainOf(actor);
  const all = Object.values(guilds.get().servers);
  const own = founded(actor.id);
  if (own) {
    // Theirs is the one that was made for the company, or another one the player made and gave its name.
    const mine = all.filter(({ kind }) => kind !== 'public');
    return (
      mine.find(({ companyId }) => companyId === own.id) ??
      mine.find(({ name }) => plain(name).includes(plain(own.name))) ??
      mine.find(({ ownerId }) => ownerId === myId())
    );
  }
  return (
    all.find(({ catalogueId }) => !!domain && publicServer(catalogueId)?.org === domain) ??
    all.find(({ companyId, kind }) => companyId === actor.id && kind !== 'public')
  );
}
const listedFor = (actor: Actor): (typeof LISTED)[number] | undefined => {
  const domain = domainOf(actor);
  return domain ? LISTED.find(({ org }) => org === domain) : undefined;
};

/** The same, read from Discord when nobody of this world was there yet. A text: why not. */
async function enter(actor: Actor): Promise<Server | string> {
  const known = serverOfHouse(actor);
  if (known) return known;
  const listed = listedFor(actor);
  if (!listed) return `${actor.name} has no Discord server`;
  const answer = await readInvite(listed.code);
  if (!answer.ok) return 'Discord cannot be reached right now';
  const entry = realEntry(answer.server);
  const server = openPublic(entry.id);
  if (!server) return 'Discord cannot be reached right now';
  if (entry.written) furnish(server.id, entry);
  // What rooms the real one has takes a moment to be known. Until then there are those any such server has.
  else await Promise.race([describe(entry.id), new Promise((resolve) => setTimeout(resolve, 25_000))]);
  return serverOf(server.id) ?? server;
}

interface House {
  actor: Actor;
  server: Server;
}
const linkOf = ({ server }: House, channelId?: Id): string =>
  `https://discord.com/channels/${server.id}${channelId ? `/${channelId}` : ''}`;

/** Whatever is changed is on the server's record as done by the company, not by the player. */
function asHouse<T>({ actor, server }: House, run: () => T): T {
  const before = new Set(serverOf(server.id)?.audit.map(({ id }) => id));
  const result = run();
  setServer(server.id, (s) => {
    for (const entry of s.audit) if (!before.has(entry.id)) entry.byId = actor.id;
  });
  return result;
}

const rooms = (server: Server): Channel[] =>
  channelsOf(server.id).filter(({ kind }) => kind !== 'category' && kind !== 'thread');
function room(server: Server, said: string): Channel | undefined {
  const wanted = channelName(said.replace(/^#|\bchannel\b/gi, ''));
  const list = rooms(server);
  if (!wanted) return undefined;
  return (
    list.find(({ name }) => channelName(name) === wanted) ??
    list.find(({ name }) => plain(name) && plain(name) === plain(wanted)) ??
    list.find(({ name }) => plain(name).includes(plain(wanted)))
  );
}
const newsroom = (server: Server): Channel | undefined => {
  const list = rooms(server);
  return (
    list.find(({ kind }) => kind === 'announcement') ??
    list.find(({ name }) => /announce|news|general/i.test(name)) ??
    list.find(({ kind }) => kind === 'text')
  );
};
const noRoom = (server: Server, said: string): string =>
  `there is no channel called "${said.slice(0, 60)}". There are ${rooms(server)
    .slice(0, 14)
    .map(({ name }) => `#${name}`)
    .join(', ')}`;

const roleNamed = (server: Server, said: string): Role | undefined =>
  server.roles.find(({ id, name }) => id !== server.id && plain(name) === plain(said)) ??
  server.roles.find(({ id, name }) => id !== server.id && plain(name).includes(plain(said)));

function memberNamed(server: Server, said: string): UserId | undefined {
  const wanted = plain(said.replace(/^@/, ''));
  if (!wanted) return undefined;
  const people = Object.keys(server.members).map((id) => ({ id, user: userOf(id) }));
  return (
    people.find(({ user }) => plain(user.username) === wanted || plain(user.name) === wanted) ??
    people.find(({ user }) => plain(user.name).includes(wanted) || plain(user.username).includes(wanted))
  )?.id;
}

/* ------------------------------------------------------- words ------------------------------------------------------ */

async function say(house: House, text: string): Promise<string> {
  const { actor, server } = house;
  const wish = fields(text, ['channel', 'text', 'picture', 'ping', 'pin'], ['text']);
  const words = [wish.text, wish.head].filter(Boolean).join('\n\n').trim();
  if (!words && !wish.picture) return no('there is nothing to say yet');
  const place = wish.channel ? room(server, wish.channel) : newsroom(server);
  if (!place) return no(noRoom(server, wish.channel ?? ''));
  if (place.kind === 'voice') return no(`#${place.name} is a voice channel`);
  const art: MediaItem | null = wish.picture
    ? await draw({
        brief: `${wish.picture}\nThe picture goes with this message on Discord: "${words.slice(0, 400)}"`,
        by: actor,
        task: 'discord.art',
        lane: 'live'
      }).catch(() => null)
    : null;
  if (wish.picture && !art && !words) return no('nobody could draw the picture just now');
  const ping = wish.ping && !OFF.test(wish.ping) ? (/here/i.test(wish.ping) ? '@here ' : '@everyone ') : '';
  let channelId = place.id;
  if (place.kind === 'forum') {
    const [title] = words.split('\n');
    const thread = createThread(place.id, { name: title.replace(/[*#_]/g, ''), ownerId: actor.id });
    if (!thread) return no(`nothing can be posted in #${place.name}`);
    channelId = thread.id;
  }
  const parts: string[] = [];
  let rest = `${ping}${words}`;
  while (rest.length > 2000) {
    const cut = Math.max(rest.lastIndexOf('\n', 2000), rest.lastIndexOf('. ', 1999) + 1, 1000);
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  parts.push(rest);
  const said = parts.map((part, i) =>
    receive({
      channelId,
      authorId: actor.id,
      kind: 'text',
      text: part,
      ...(art && !i && { attachments: [art] }),
      provenance: 'simulated'
    })
  );
  if (wish.pin && !OFF.test(wish.pin)) togglePin(channelId, said[0].id, actor.id);
  react(house, channelId, `${actor.name} just wrote this: "${words.slice(0, 500)}"`);
  return `${actor.name} posted in #${place.name} on its Discord server ${server.name}${wish.pin && !OFF.test(wish.pin) ? ' and pinned it' : ''}: "${words.slice(0, 240)}"${wish.picture && !art ? ' (without the picture, which nobody could draw just now)' : ''} ${linkOf(house, channelId)}`;
}

/** Whoever is around talks about it where people talk, because in a room for announcements nobody else can write. */
function react({ server }: House, channelId: Id, cause: string): void {
  const here = channelOf(channelId);
  const open =
    here && !here.overwrites.some(({ id, deny }) => id === server.id && deny.includes('send'))
      ? here
      : (rooms(server).find(
          ({ kind, name, overwrites }) =>
            kind === 'text' && /general|chat|lounge/i.test(name) && !overwrites.length
        ) ?? rooms(server).find(({ kind, overwrites }) => kind === 'text' && !overwrites.length));
  if (open) talkSoon(open.id, { in: 40_000, cause });
}

const LAST = /\b(?:last|latest|newest)\b/i;
function messageMeant(house: House, said: string): Message | undefined {
  const all = rooms(house.server)
    .flatMap(({ id }) => messagesIn(id))
    .filter(({ kind, text }) => kind === 'text' && text)
    .sort((a, b) => b.at - a.at);
  const own = all.filter(({ authorId }) => authorId === house.actor.id);
  const words = plain(said);
  return (
    (words.length > 3 ? all.find(({ text }) => plain(text).includes(words)) : undefined) ??
    (LAST.test(said) || !words ? own[0] : undefined)
  );
}

/* ------------------------------------------------------ the place --------------------------------------------------- */

function channel(house: House, text: string): string {
  const { server, actor } = house;
  const wish = fields(text, ['create', 'kind', 'category', 'topic', 'rename', 'slowmode', 'lock', 'delete']);
  const lines: Line[] = [];
  asHouse(house, () => {
    let place: Channel | undefined;
    if (wish.create) {
      const kind = (/voice|forum|announcement|category/i.exec(wish.kind ?? '')?.[0].toLowerCase() ??
        'text') as Channel['kind'];
      if (
        kind !== 'voice' &&
        room(server, wish.create) &&
        plain(room(server, wish.create)!.name) === plain(wish.create)
      )
        return void lines.push({ what: `create #${wish.create}`, error: 'there is one already' });
      const parent = channelsOf(server.id).find(
        ({ kind: is, name }) => is === 'category' && plain(name) === plain(wish.category ?? '')
      );
      place = createChannel(server.id, { name: wish.create, kind, parentId: parent?.id, topic: wish.topic });
      lines.push({ what: `created the channel #${place.name}, ${linkOf(house, place.id)}` });
    } else {
      const said = wish.delete || wish.head;
      place = room(server, said);
      if (!place) return void lines.push({ what: 'change a channel', error: noRoom(server, said) });
      if (wish.delete !== undefined) {
        deleteChannel(place.id);
        return void lines.push({ what: `deleted the channel #${place.name} with everything in it` });
      }
      if (wish.topic !== undefined) {
        updateChannel(place.id, { topic: OFF.test(wish.topic) ? '' : wish.topic.slice(0, 1024) });
        lines.push({ what: `changed the topic of #${place.name}` });
      }
      if (wish.rename) {
        updateChannel(place.id, { name: channelName(wish.rename) });
        lines.push({ what: `renamed #${place.name} to #${channelName(wish.rename)}` });
      }
    }
    if (wish.slowmode && place) {
      const amount = parseInt(wish.slowmode.replace(/\D*(\d+)/, '$1')) || 0;
      const sec = OFF.test(wish.slowmode)
        ? 0
        : amount * (/h/i.test(wish.slowmode) ? 3600 : /m/i.test(wish.slowmode) ? 60 : 1);
      updateChannel(place.id, { slowmodeSec: Math.min(21_600, sec) });
      lines.push({
        what: `${sec ? `set slowmode to ${sec} seconds` : 'switched slowmode off'} in #${place.name}`
      });
    }
    if (wish.lock && place) {
      const on = !OFF.test(wish.lock);
      const others = place.overwrites.filter(({ id }) => id !== server.id);
      const base = place.overwrites.find(({ id }) => id === server.id) ?? {
        id: server.id,
        allow: [],
        deny: []
      };
      const deny = [...base.deny.filter((right) => right !== 'send'), ...(on ? (['send'] as const) : [])];
      updateChannel(place.id, {
        overwrites: [...others, ...(deny.length || base.allow.length ? [{ ...base, deny }] : [])]
      });
      lines.push({ what: `${on ? 'closed' : 'opened'} #${place.name} for messages of members` });
    }
  });
  return `${report(actor.name, `its Discord server ${server.name}`, lines)}`;
}

async function face(house: House, text: string): Promise<string> {
  const { server, actor } = house;
  const wish = fields(text, ['name', 'description', 'rules', 'picture', 'emoji', 'blocked', 'invite']);
  const lines: Line[] = [];
  const art = async (brief: string): Promise<string | undefined> =>
    (await draw({ brief, by: actor, task: 'discord.art', lane: 'live' }).catch(() => null))?.url;
  const picture = wish.picture
    ? await art(`${wish.picture}\nA square picture for the Discord server of ${actor.name}.`)
    : undefined;
  if (wish.picture && !picture)
    lines.push({ what: 'change the picture', error: 'nobody could draw it just now' });
  const [, called = '', shows = ''] = /^\W*(\w+)\W*(.*)$/s.exec(wish.emoji ?? '') ?? [];
  const emoji = wish.emoji
    ? await art(`${shows || called}\nA small custom emoji: one bold motif, no text.`)
    : undefined;
  asHouse(house, () => {
    const patch = {
      ...(wish.name && { name: wish.name.slice(0, 100) }),
      ...(wish.description !== undefined && { description: wish.description.slice(0, 300) }),
      ...(picture && { iconUrl: picture }),
      ...(wish.rules && {
        rules: wish.rules
          .split('\n')
          .map((rule) => rule.replace(/^\W*\d*\W*/, '').trim())
          .filter(Boolean)
          .slice(0, 16)
      }),
      ...(wish.blocked !== undefined && {
        blockedWords: OFF.test(wish.blocked)
          ? []
          : wish.blocked
              .split(/[,\n]/)
              .map((word) => word.trim())
              .filter(Boolean)
      })
    };
    if (Object.keys(patch).length) {
      updateServer(server.id, patch);
      lines.push({
        what: `changed ${Object.keys(patch)
          .map((key) => ({ iconUrl: 'the picture', blockedWords: 'the blocked words' })[key] ?? `the ${key}`)
          .join(', ')} of the server. ${linkOf(house)}`
      });
      const board = rooms(server).find(({ kind }) => kind === 'rules');
      if (patch.rules && board) {
        for (const { id } of messagesIn(board.id)) deleteMessage(board.id, id);
        receive(
          {
            channelId: board.id,
            authorId: actor.id,
            kind: 'text',
            text: patch.rules.map((rule, i) => `**${i + 1}.** ${rule}`).join('\n'),
            provenance: 'simulated'
          },
          { silent: true }
        );
      }
    }
    if (wish.emoji) {
      const name = emojiName(called);
      const done = !!emoji && addEmoji(server.id, name, emoji);
      lines.push({
        what: `added the emoji :${name}:`,
        ...(!done && { error: emoji ? 'there is no room for another one' : 'nobody could draw it just now' })
      });
    }
    if (wish.invite) {
      const place = newsroom(server);
      const days = parseInt(/\d+/.exec(wish.invite)?.[0] ?? '7');
      const invite = place && createInvite(place.id, { expiresIn: days * DAY });
      lines.push({
        what: `made an invite that works for ${days} days: https://discord.gg/${invite?.code}`,
        ...(!invite && { error: 'there is no channel to invite to' })
      });
    }
  });
  return report(actor.name, `its Discord server ${server.name}`, lines);
}

function people(house: House, text: string): string {
  const { server, actor } = house;
  const wish = fields(text, ['do', 'reason', 'for', 'role', 'take', 'create', 'delete']);
  const lines: Line[] = [];
  asHouse(house, () => {
    if (wish.create) {
      const [name, ...colour] = wish.create.split(/[,\n]/);
      const mods = /mod/i.test(name);
      createRole(server.id, {
        ...(mods && moderatorRole()),
        name: name.trim().slice(0, 100),
        ...(/#[0-9a-f]{6}/i.test(colour.join()) && { color: /#[0-9a-f]{6}/i.exec(colour.join())![0] }),
        hoist: true,
        mentionable: true
      });
      lines.push({ what: `created the role ${name.trim()}` });
    }
    if (wish.delete) {
      const role = roleNamed(server, wish.delete);
      if (role) deleteRole(server.id, role.id);
      lines.push({
        what: `deleted the role ${role?.name ?? wish.delete}`,
        ...(!role && { error: 'there is no such role' })
      });
    }
    for (const said of wish.head
      .split(/[,\n]|\band\b/)
      .map((one) => one.trim())
      .filter(Boolean)) {
      const act = /unban|untimeout|ban|kick|timeout/i.exec(wish.do ?? '')?.[0].toLowerCase() as
        ModerationAction | undefined;
      const known = serverOf(server.id)!;
      const id =
        act === 'unban'
          ? known.bans.find(
              ({ userId }) =>
                plain(userOf(userId).name).includes(plain(said)) ||
                plain(userOf(userId).username).includes(plain(said))
            )?.userId
          : memberNamed(known, said);
      if (!id) {
        lines.push({
          what: said,
          error: `nobody called "${said.slice(0, 40)}" is ${act === 'unban' ? 'banned' : 'known'} there`
        });
        continue;
      }
      const { name } = userOf(id);
      if (act) {
        const forMs = span(wish.for);
        const done = moderate(server.id, id, act, { reason: wish.reason, forMs, byId: server.ownerId });
        const verb = {
          ban: 'banned',
          kick: 'kicked',
          timeout: 'timed out',
          unban: 'lifted the ban of',
          untimeout: 'ended the timeout of'
        }[act];
        if (done && actorOf(id)?.id !== actor.id)
          noteAbout(
            id,
            `${actor.name} ${verb} them in its Discord server${wish.reason ? `, reason given: ${wish.reason}` : ''}.`,
            act.startsWith('un') ? 8 : -20
          );
        lines.push({
          what: `${verb} ${name}${act === 'timeout' ? ` for ${Math.round(forMs / MINUTE)} minutes` : ''}`,
          ...(!done && { error: 'they stand above whoever would do it' })
        });
      }
      for (const [field, give] of [
        ['role', true],
        ['take', false]
      ] as const) {
        if (!wish[field]) continue;
        const role = roleNamed(serverOf(server.id)!, wish[field]);
        const has = !!role && !!serverOf(server.id)?.members[id]?.roleIds.includes(role.id);
        if (role && has !== give) toggleRole(server.id, id, role.id);
        lines.push({
          what: give ? `gave ${name} the role ${role?.name}` : `took the role ${role?.name} from ${name}`,
          ...(!role && { error: `there is no role called "${wish[field].slice(0, 40)}"` })
        });
      }
      if (!act && !wish.role && !wish.take)
        lines.push({ what: name, error: 'it was not said what happens to them' });
    }
  });
  return `${report(actor.name, `its Discord server ${server.name}`, lines)} ${linkOf(house)}`;
}
function span(said = ''): Ms {
  const [, amount = '1', unit = 'h'] = /(\d+)\s*(m|h|d|w)/i.exec(said) ?? [];
  return Math.min(
    28 * DAY,
    Number(amount) * ({ m: MINUTE, h: HOUR, d: DAY, w: 7 * DAY }[unit.toLowerCase()] ?? HOUR)
  );
}

/** '2026-12-29T18:00', or "Friday at six", on the clock of the head of the company. */
function moment(said: string | undefined): Ms | undefined {
  if (!said) return undefined;
  const zone = getPlayer()?.home.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  return atThere(said, zone) ?? whenNamed([said], clock.now(), zone) ?? undefined;
}

function event(house: House, text: string): string {
  const { actor, server } = house;
  const wish = fields(text, ['when', 'until', 'where', 'about', 'rename', 'do'], ['about']);
  const all = gatheringsOf(server.id);
  const named = all.find(
    ({ name }) => plain(name) === plain(wish.head) || (wish.head && plain(name).includes(plain(wish.head)))
  );
  const one = named ?? (!wish.head && all.length === 1 ? all[0] : undefined);
  if (/cancel|delete|call/i.test(wish.do ?? '')) {
    if (!one)
      return no(
        all.length
          ? `it was not said which event. There are ${all.map(({ name }) => `"${name}"`).join(', ')}`
          : 'there is no event on the server'
      );
    callOffGathering(one.id);
    return `${actor.name} called off the event "${one.name}" on its Discord server ${server.name}. ${linkOf(house)}`;
  }
  const startAt = moment(wish.when);
  if (wish.when && !startAt) return no('the day and the hour have to be there, like 2026-12-29T18:00');
  if (startAt && startAt < clock.now()) return no('that hour has passed already');
  const voice = wish.where
    ? rooms(server).find(({ kind, name }) => kind === 'voice' && plain(name) === plain(wish.where ?? ''))
    : undefined;
  const until = moment(wish.until);
  const patch = {
    ...(wish.about && { about: wish.about }),
    ...(startAt && { startAt }),
    ...(until && until > (startAt ?? one?.startAt ?? 0) && { endAt: until }),
    ...(voice ? { channelId: voice.id } : wish.where && { place: wish.where })
  };
  if (one) {
    if (!Object.keys(patch).length && !wish.rename) return no('it was not said what changes about the event');
    changeGathering(one.id, { ...patch, ...(wish.rename && { name: wish.rename }) });
    const now = gatheringsOf(server.id).find(({ id }) => id === one.id)!;
    return `${actor.name} changed the event "${now.name}" on its Discord server ${server.name}: ${whenOf(now.startAt)}, ${whereOf(now)}. ${linkOf(house)}`;
  }
  if (!wish.head) return no('the event needs a name');
  if (!startAt) return no('the event needs a day and an hour, and none was said');
  const made = announceGathering(server.id, actor.id, {
    name: wish.head.split('\n')[0],
    about: wish.about ?? '',
    startAt,
    ...patch
  });
  react(
    house,
    newsroom(server)?.id ?? '',
    `${actor.name} just put the event "${made.name}" on the server: ${whenOf(startAt)}, ${whereOf(made)}. ${made.about.slice(0, 300)}`
  );
  return `${actor.name} put the event "${made.name}" on its Discord server ${server.name}: ${whenOf(startAt)}, ${whereOf(made)}. ${linkOf(house)}`;
}

export function housePowers(actor: Actor): Power[] {
  if (!controls(actor.id) && !founded(actor.id)) return [];
  const known = serverOfHouse(actor);
  const name = known?.name ?? listedFor(actor)?.name;
  if (!name) return [];
  const list = known
    ? rooms(known)
        .slice(0, 24)
        .map(({ name: room_ }) => `#${room_}`)
        .join(' ')
    : 'read when somebody goes there';
  const within =
    (run: (house: House, text: string) => string | Promise<string>) =>
    async ({ text = '' }: { text?: string }): Promise<string> => {
      const server = await enter(actor);
      return typeof server === 'string' ? no(server) : run({ actor, server }, text);
    };
  const power = (rest: Pick<Power, 'id' | 'what' | 'run'> & Partial<Power>): Power => ({
    when: 'ordered',
    public: true,
    announces: false,
    weight: 0.15,
    allow: ({ text }) => (text?.trim() ? true : 'needs a text'),
    ...rest
  });
  return [
    power({
      id: 'dc_post',
      what: `write in the Discord server of ${actor.name}, "${name}", as the company: an announcement, or into any channel. text: the message in its final words; before it, if wanted, "channel: name" (without it the announcements), "picture: what is on it", "ping: everyone" or "here", "pin: yes", then "text: the message". Channels: ${list}`,
      weight: 0.3,
      announces: true,
      run: within(say)
    }),
    power({
      id: 'dc_event',
      what: `put an event on the Discord server of ${actor.name}, change it or call it off: an office hour, a talk, a stream, a party, anything with a day and an hour. It stands above the channels, and members press "Interested". An event is this and not a message by dc_post. text: first line the name; then "when: 2026-12-29T18:00" on the clock of the head, "until:", "where: a voice channel, a place or a link", "about: what happens there". For one that is there: its name and what changes ("rename:" for the name), or "do: cancel". There now: ${
        known && gatheringsOf(known.id).length
          ? gatheringsOf(known.id)
              .map((one) => `"${one.name}" ${whenOf(one.startAt)}`)
              .join(', ')
          : 'none'
      }`,
      announces: true,
      run: within(event)
    }),
    power({
      id: 'dc_channel',
      what: `channels of the Discord server of ${actor.name}. text: "create: name" with "kind: text, announcement, forum or voice", "category:", "topic:"; or first line the channel, then "topic:", "rename:", "slowmode: 30s" or "off", "lock: yes" or "no"; or "delete: name"`,
      run: within(channel)
    }),
    power({
      id: 'dc_server',
      what: `the Discord server of ${actor.name} itself. text: on lines of their own "name:", "description:", "rules: one on each line", "picture: what is on it", "emoji: name, what it shows", "blocked: words, or off", "invite: 7 days"`,
      run: within(face)
    }),
    power({
      id: 'dc_people',
      what: `members and roles of the Discord server of ${actor.name}. text: first line who, by name; then "do: ban", "kick", "timeout", "unban" or "untimeout", "for: 2h", "reason:", "role: one they get", "take: one they lose". Without anybody: "create: role name, #colour" or "delete: role name"`,
      run: within(people)
    }),
    power({
      id: 'dc_message',
      what: `take a message in the Discord server of ${actor.name} away, or pin it. text: first line some words out of it, or "our last one"; then "do: delete", "pin" or "unpin"`,
      run: within((house, text) => {
        const wish = fields(text, ['do', 'delete', 'pin', 'unpin']);
        const verbs = (['delete', 'pin', 'unpin'] as const).filter((verb) => wish[verb] !== undefined);
        const act = wish.do ?? (verbs.length === 1 ? verbs[0] : '');
        const said = wish.head || (verbs[0] && wish[verbs[0]]) || '';
        // What is taken away does not come back: it never happens because a word was missing.
        if (!/pin|delete|remove|take/i.test(act))
          return no('it was not said whether the message is deleted, pinned or unpinned');
        const message = messageMeant(house, said);
        if (!message) return no(`no message there says "${said.slice(0, 60)}"`);
        const place = channelOf(message.channelId)!;
        const quoted = `"${message.text.slice(0, 120)}"`;
        if (/pin/i.test(act)) {
          if (!!message.pinnedAt === !/unpin/i.test(act)) return no(`${quoted} is like that already`);
          togglePin(place.id, message.id, actor.id);
          return `${actor.name} ${/unpin/i.test(act) ? 'unpinned' : 'pinned'} ${quoted} in #${place.name} on Discord. ${linkOf(house, place.id)}`;
        }
        deleteMessage(place.id, message.id);
        return `${actor.name} deleted ${quoted} from #${place.name} on Discord. ${linkOf(house, place.id)}`;
      })
    })
  ];
}

/** The rooms of the server are looked at in advance, so that whoever is asked knows them. */
function getToKnow(): void {
  for (const { companyId } of Object.values(holdings.get().items)) {
    const actor = controls(companyId) ? getActor(companyId) : undefined;
    if (actor && !serverOfHouse(actor) && listedFor(actor)) void readInvite(listedFor(actor)!.code);
  }
}

export function startHouse(): Unsubscribe[] {
  getToKnow();
  return [grantPowers('discord.house', housePowers), bus.on('holding.changed', getToKnow)];
}
