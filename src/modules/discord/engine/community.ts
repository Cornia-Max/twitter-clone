import { brainAvailable } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, MINUTE } from '@/kernel/clock';
import { chaos, hash } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { isTech, travels } from '@/world/buzz';
import { castPeople } from '@/world/casting';
import { controls } from '@/world/holdings';
import { personaId } from '@/world/personas';
import { inviteCodesIn } from './embeds';
import { addCause, communityServers, companyServers } from './facts';
import { castMember, userOf } from './people';
import { addMember, channelsOf, inviteWorks, memberCount } from './servers';
import { channelOf, guilds, serverOf, setServer, talk } from './state';
import { talkSoon, talkUnprompted } from './talk';
import type { Headline } from '@/world/headlines';
import type { InviteSource, Server } from './types';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { HostingProject } from '@/contracts/web';

/** People by name in one of the player's servers. Beyond that they are counted. */
const NAMED = 140;

const ownedByCode = (code: string): Server | undefined =>
  Object.values(guilds.get().servers).find((server) => server.kind !== 'public' && inviteWorks(server, code));

function watch(server: Server, source: Omit<InviteSource, 'joined'>): void {
  if (server.sources.some(({ ref, code }) => ref === source.ref && code === source.code)) return;
  setServer(server.id, (s) => void (s.sources = [...s.sources, { ...source, joined: 0 }].slice(-40)));
}

/** On their way in, while it is worked out who they are. */
const atTheDoor = new Set<Id>();

/** `count` people used an invite. A few come in by name and are seen arriving, big waves are counted. */
export function arrive(serverId: Id, code: string, count: number, from: string, now: Ms = clock.now()): void {
  const server = serverOf(serverId);
  if (!server || count <= 0) return;
  const invite = server.invites.find((i) => i.code === code);
  const room = invite?.maxUses ? Math.max(0, invite.maxUses - invite.uses) : Infinity;
  const total = Math.min(count, room);
  if (!total) return;
  const named = Math.max(0, Math.min(total, 5, NAMED - Object.keys(server.members).length));
  const seeds: string[] = [];
  for (let n = 0; seeds.length < named && n < 40; n++) {
    const seed = `discord:${serverId}:guest:${memberCount(server) + seeds.length + n * 1000}`;
    const id = personaId(seed);
    if (!server.members[id] && !atTheDoor.has(id) && !server.bans.some(({ userId }) => userId === id))
      seeds.push(seed);
  }
  setServer(serverId, (s) => {
    s.extraMembers += total - seeds.length;
    const used = s.invites.find((i) => i.code === code);
    if (used) used.uses += total;
  });
  if (!seeds.length) return;
  const ids = seeds.map(personaId);
  for (const id of ids) atTheDoor.add(id);
  void comeIn(serverId, seeds, from, now).finally(() => {
    for (const id of ids) atTheDoor.delete(id);
  });
}

/** Who they are is worked out from how they got here; without Claude they are only sketched. */
async function comeIn(serverId: Id, seeds: string[], from: string, now: Ms): Promise<void> {
  const { name, description } = serverOf(serverId)!;
  if (brainAvailable('ambient'))
    await castPeople(seeds, 'ambient', {
      where: `the Discord server "${name}"${description ? ` (${description})` : ''}; they came in through an invite ${from}`
    }).catch(() => undefined);
  const ids = seeds.map((seed, i) => {
    const { id } = castMember(seed);
    addMember(serverId, id, { at: now - (seeds.length - i) * chaos.float(1, 20) * 1000 });
    return id;
  });
  const front = channelOf(serverOf(serverId)?.systemChannelId);
  if (!front) return;
  talkUnprompted(front.id, {
    about: ids.slice(0, 3),
    in: chaos.float(20, 150) * 1000,
    cause: `${ids
      .slice(0, 3)
      .map((id) => userOf(id).username)
      .join(
        ', '
      )} just came in through an invite ${from}. One of them may have a question or a remark that fits how they got here; most new people only read.`
  });
}

/** How many people a post brings: a small share of those who saw it, spread over days as the views grow. */
export const joinsFromViews = (views: number, seed: string): number =>
  Math.floor(views * (0.0015 + (hash(seed) % 100) / 40_000));

/** Closed form: what each source should have brought by now, minus who already came. */
export function settleSources(now: Ms = clock.now()): void {
  const social = tryService('social');
  if (!social) return;
  for (const server of Object.values(guilds.get().servers)) {
    for (const source of server.sources) {
      if (source.kind !== 'x_post' || !inviteWorks(server, source.code, now)) continue;
      const post = social.post(source.ref);
      if (!post || post.status === 'deleted' || post.status === 'removed') continue;
      const more = joinsFromViews(post.metrics.views, `${source.ref}:${source.code}`) - source.joined;
      if (more < 1) continue;
      setServer(server.id, (s) => {
        const own = s.sources.find(({ ref, code }) => ref === source.ref && code === source.code);
        if (own) own.joined += more;
      });
      arrive(server.id, source.code, more, `in the player's post on X: "${post.text.slice(0, 160)}"`, now);
    }
  }
}

/** Finds the player's invites in what a site really serves. */
async function scanSite(project: HostingProject): Promise<void> {
  const deployment = project.deployments.find(({ id }) => id === project.productionId);
  if (!deployment || !communityServers().length) return;
  const files = (await vfs.tree(deployment.volume)).filter(
    ({ type, name, size }) =>
      type === 'file' && size < 600_000 && /\.(html?|js|mjs|css|json|md|txt)$/i.test(name)
  );
  const codes = new Set<string>();
  for (const { path } of files.slice(0, 60))
    for (const code of inviteCodesIn(await vfs.readText(deployment.volume, path))) codes.add(code);
  for (const server of Object.values(guilds.get().servers)) {
    const linked = [...codes].filter((code) => ownedByCode(code)?.id === server.id);
    const stale = server.sources.some(
      ({ kind, ref, code }) => kind === 'site' && ref === project.id && !codes.has(code)
    );
    if (stale)
      setServer(
        server.id,
        (s) =>
          void (s.sources = s.sources.filter(
            ({ kind, ref, code }) => kind !== 'site' || ref !== project.id || codes.has(code)
          ))
      );
    for (const code of linked) watch(server, { kind: 'site', ref: project.id, code });
  }
}

/** The player's servers hear what happens to the player's company and products. */
function spread(key: string, text: string, size: number): void {
  for (const server of [...communityServers(), ...companyServers()]) {
    if (!addCause(server.id, key, text)) continue;
    const front = channelOf(server.systemChannelId);
    if (front && Object.keys(server.members).length > 1)
      talkUnprompted(front.id, {
        in: Math.min(9 * MINUTE, travels(Math.max(0.2, size), 'x') ?? MINUTE),
        cause: `the news listed last in <happened>: ${text}`
      });
  }
}

/** Where people of the trade meet, they talk about what everybody in it has just heard. */
function spreadInTrade({ id, title, facts, importance, tags, url }: Headline): void {
  const wait = travels(importance, 'trade');
  if (wait === null || importance < 0.2 || !isTech(`${title} ${facts} ${tags.join(' ')}`)) return;
  const { visitedAt } = talk.get();
  const servers = Object.values(guilds.get().servers)
    .filter((server) => server.kind === 'public' && isTech(`${server.name} ${server.description ?? ''}`))
    .flatMap((server) => {
      const rooms = channelsOf(server.id).filter(({ kind }) => kind === 'text');
      const room = [...rooms].sort((a, b) => (visitedAt[b.id] ?? 0) - (visitedAt[a.id] ?? 0))[0];
      return room ? [{ server, room }] : [];
    })
    // The one the player was in last is the one they will look at again.
    .sort((a, b) => (visitedAt[b.room.id] ?? 0) - (visitedAt[a.room.id] ?? 0));
  for (const { server, room } of servers.slice(0, importance > 0.45 ? 2 : 1)) {
    const text = `${title}. ${facts}${url ? ` ${url}` : ''}`.slice(0, 420);
    if (addCause(server.id, `headline:${id}`, text))
      talkUnprompted(room.id, { in: wait, cause: `somebody just brought this up here: ${text}` });
  }
}

export function startCommunity(): Unsubscribe[] {
  return [
    bus.on('x.posted', (post) => {
      for (const code of inviteCodesIn(post.text)) {
        const server = ownedByCode(code);
        if (server) watch(server, { kind: 'x_post', ref: post.id, code });
      }
    }),
    bus.on('site.deployed', ({ project }) => void scanSite(project).catch(() => undefined)),
    bus.on('site.signups', ({ project, count }) => {
      for (const server of Object.values(guilds.get().servers))
        for (const source of server.sources) {
          if (source.kind !== 'site' || source.ref !== project.id || !inviteWorks(server, source.code))
            continue;
          // One in eight who sign up also looks at the community. Fractions are decided by chance.
          const exact = count / 8;
          const joined = Math.floor(exact) + (chaos.chance(exact % 1) ? 1 : 0);
          if (!joined) continue;
          setServer(server.id, (s) => {
            const own = s.sources.find(({ ref, code }) => ref === source.ref && code === source.code);
            if (own) own.joined += joined;
          });
          arrive(
            server.id,
            source.code,
            joined,
            `on the player's website ${project.domains[0]?.name ?? project.defaultHost}, where they signed up`
          );
        }
    }),
    bus.on('headline', (headline) => {
      spreadInTrade(headline);
      if (headline.about !== 'player' && !(headline.actorId && controls(headline.actorId))) return;
      spread(
        `headline:${headline.id}`,
        `${headline.title} ${headline.facts}`.slice(0, 420),
        headline.importance
      );
    }),
    bus.on('hazard.started', (hazard) => {
      for (const server of companyServers())
        addCause(server.id, `hazard:${hazard.id}`, `${hazard.title}: ${hazard.detail}`.slice(0, 300));
    }),
    bus.on('discord.moderated', ({ serverId, userId, action, reason }) => {
      const server = serverOf(serverId);
      const front = channelOf(server?.systemChannelId);
      if (server?.kind === 'own' && front && action !== 'timeout')
        talkSoon(front.id, {
          in: chaos.float(20, 100) * 1000,
          cause: `the player just ${action === 'ban' ? 'banned' : 'kicked'} ${userOf(userId).username}${reason ? ` (${reason})` : ''}. Whoever saw it may have an opinion, or not.`
        });
    })
  ];
}
