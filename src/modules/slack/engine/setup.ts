import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos, hash } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { completeInstall, isInstalled } from '@/os/api';
import { worldBrief } from '@/world/brief';
import { notify } from '@/world/comms';
import { insert } from './messages';
import { atWork, realZone, staffOf, userOf } from './people';
import { dmIdOf, editWs, keyOf, newChannelId, slack, wsOf } from './state';
import { ME } from './types';
import type { Channel, Message, Workspace } from './types';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** The company has a staff now: who else is there, and what channels do they have? */
    'slack.found': { ws: Id };
  }
}

/** Those whom one can run into. A company of thousands has them all, but only some have a life. */
const FACES = 26;

const FOUND = `A company has a Slack workspace, and you know it from the inside. You give the channels it has and some more of the people who work there.
Channels
- Exactly those this very company would have at its size and in its trade: one for everybody with news from the top, one for general talk, one where things that are broken are handled, one for customers' complaints and questions, one each for legal, press and money matters, then the teams, products, offices and projects under the names they use among themselves, and the silly ones (food, pets, one running joke). A bakery with nine people has five channels, a company of thousands shows its twenty busiest.
- Names as in Slack: lowercase, digits, hyphens, short. A purpose is one plain line as an employee wrote it.
- Members are those of the list who would be in there; "everyone" only for channels the whole company is in.
People
- They round off those already known: other departments, ranks, ages, offices and places on earth, above all the ones who keep the place running and whom no org chart shows. No celebrities, no well-known names, nobody who really works or worked there. Two or three do not get along with somebody on the list. Each has a voice of their own (how they type) and an opinion about the new boss.
- Zones are names of the IANA database ("America/Los_Angeles").
- A status line is what people put there: rare, short, true for a normal week.
Never: teams or channels whose subject is how the training of a model goes, scores of models, or how much people use them.`;

const slug = (name: string): string =>
  name
    .toLowerCase()
    .replace(/^#/, '')
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
export { slug as channelName };

const blank = (id: Id, name: string): Workspace => ({
  id,
  key: keyOf(id),
  name,
  at: clock.now(),
  stage: 'people',
  channels: {},
  profiles: {},
  removed: [],
  tools: {},
  read: {},
  starred: [],
  muted: [],
  saved: [],
  drafts: {},
  me: {},
  activityAt: clock.now(),
  searches: [],
  notify: 'mentions',
  follows: {},
  known: [],
  reported: [],
  writtenUntil: {},
  livedAt: clock.now()
});

/** Opens the workspace of a company. It fills as soon as the console knows who works there. */
export function begin(companyId: Id): Workspace | undefined {
  const inside = tryService('hq')?.inside(companyId);
  if (!inside) return undefined;
  if (!wsOf(companyId)) slack.set((s) => void (s.byId[companyId] = blank(companyId, inside.name)));
  if (wsOf(companyId)?.stage === 'people' && inside.ready)
    schedule('slack.found', { ws: companyId }, { in: 0, key: `slack:found:${companyId}` });
  return wsOf(companyId);
}

const roster = (ws: Workspace): string =>
  staffOf(ws)
    .map(({ actorId, title, department }) => {
      const { handle, actor } = userOf(ws, actorId);
      return `${handle}: ${title}, ${department}${actor?.location ? `, ${actor.location}` : ''}`;
    })
    .join('\n');

async function found(wsId: Id): Promise<void> {
  const ws = wsOf(wsId);
  const hq = tryService('hq');
  const inside = hq?.inside(wsId);
  if (!ws || !hq || !inside || ws.stage !== 'people') return;
  const known = staffOf(ws);
  const extra = inside.own ? 0 : Math.max(0, Math.min(FACES, inside.headcount) - known.length);
  const channels = Math.round(inside.headcount < 12 ? 6 : inside.headcount < 60 ? 10 : 16);
  const departments = inside.departments.map(({ name }) => name);
  const answer = await brain.json({
    task: 'slack.found',
    lane: 'react',
    maxTokens: 9000,
    system: FOUND,
    prompt: [
      worldBrief({ news: 0 }),
      `<company>\n${hq.facts(wsId)}\n${inside.headcount} people. Sector: ${inside.sector}. Offices: ${inside.offices.join('; ') || 'one'}.\nDepartments: ${inside.departments.map(({ name, count }) => `${name} (${count})`).join(', ') || 'none'}\n</company>`,
      `<known_people>\n${roster(ws) || '(nobody but the boss)'}\n</known_people>`,
      `Give ${channels} channels${extra ? ` and ${extra} more people` : ' and no further people'}.`
    ].join('\n'),
    schema: z.object({
      people: z
        .array(
          z.object({
            name: z.string(),
            title: z.string(),
            department: departments.length ? z.enum(departments as [string, ...string[]]) : z.string(),
            picture: z.enum(['man', 'woman']),
            age: z.number(),
            city: z.string(),
            sinceYear: z.number(),
            salaryUsd: z.number(),
            voice: z.string().describe('how they type, under 16 words'),
            stance: z.string().describe('what they think of the new boss and of whom else, under 20 words'),
            mood: z.number().describe('0 to 1'),
            temper: z.number().describe('0 to 1')
          })
        )
        .describe(extra ? `${extra}` : 'empty'),
      places: z
        .array(
          z.object({
            who: z.string().describe('the handle, or the full name of somebody new'),
            zone: z.string(),
            office: z.string().describe('city of their desk, or "Remote"'),
            status: z.object({ emoji: z.string(), text: z.string() }).nullable().describe('null for most')
          })
        )
        .describe('one for each known and each new person'),
      channels: z
        .array(
          z.object({
            name: z.string(),
            purpose: z.string(),
            everyone: z.boolean(),
            private: z.boolean(),
            members: z.array(z.string()).describe('handles and full names; empty when everyone'),
            size: z.number().describe('how many of the whole company are in it')
          })
        )
        .describe(`${channels}, the most important first`)
    })
  });
  const fresh = extra ? hq.enlist(wsId, answer.people.slice(0, extra + 2)) : [];
  const now = wsOf(wsId);
  if (!now || now.stage !== 'people') return;
  const people = staffOf(now).map(({ actorId }) => userOf(now, actorId));
  const who = (named: string): Id | undefined => {
    const wanted = named.trim().replace(/^@/, '').toLowerCase();
    const at = answer.people.findIndex(({ name }) => name.toLowerCase() === wanted);
    return (
      (at >= 0 ? (fresh[at] ?? undefined) : undefined) ??
      people.find(({ handle, name }) => handle === wanted || name.toLowerCase() === wanted)?.id
    );
  };
  const at = now.at;
  const made: Record<Id, Channel> = {};
  const names = new Set<string>();
  for (const c of answer.channels.slice(0, channels + 4)) {
    const name = slug(c.name);
    if (!name || names.has(name)) continue;
    names.add(name);
    const members = [...new Set(c.members.flatMap((m) => who(m) ?? []))];
    const all = c.everyone && !c.private;
    const heads = all ? inside.headcount : Math.min(Math.round(c.size) || 0, inside.headcount);
    const id = newChannelId(now);
    made[id] = {
      id,
      ws: wsId,
      kind: 'channel',
      name,
      purpose: c.purpose.trim(),
      ...(c.private && { private: true }),
      ...(all && { all: true }),
      members: all ? people.map((p) => p.id) : members,
      more: Math.max(0, heads - (all ? people.length : members.length)),
      // The boss sees everything the company as a whole has, and is in the ones that matter most.
      joined: all || Object.keys(made).length < 9,
      by: people[hash(name) % Math.max(1, people.length)]?.id ?? ME,
      at: at - (30 + (hash(name) % 900)) * 24 * HOUR,
      pins: []
    };
  }
  if (!Object.values(made).some(({ all }) => all)) {
    const id = newChannelId(now);
    made[id] = {
      id,
      ws: wsId,
      kind: 'channel',
      name: names.has('general') ? 'everyone' : 'general',
      purpose: 'Company-wide announcements and work-based matters',
      all: true,
      members: people.map((p) => p.id),
      more: Math.max(0, inside.headcount - people.length),
      joined: true,
      by: ME,
      at,
      pins: []
    };
  }
  editWs(wsId, (w) => {
    w.stage = 'ready';
    delete w.trouble;
    Object.assign(w.channels, made);
    w.known = people.map((p) => p.id);
    for (const { who: named, zone, office, status } of answer.places) {
      const id = who(named);
      if (id)
        w.profiles[id] = {
          zone: realZone(zone),
          office: office.trim() || undefined,
          ...(status?.text.trim() && {
            status: { emoji: status.emoji.trim() || '💬', text: status.text.trim().slice(0, 60) }
          })
        };
    }
  });
  const general = Object.values(made).find(({ all }) => all);
  if (general) insert(general.id, [joinLine(general.id, ME, clock.now())]);
  const busiest = Object.values(made).filter((c) => c.all || c.members.length > 1);
  if (people.length > 1)
    schedule(
      'slack.live',
      {
        ws: wsId,
        channelIds: busiest.slice(0, 7).map(({ id }) => id),
        from: clock.now() - 28 * HOUR,
        to: clock.now() + 75 * MINUTE,
        count: 34,
        first: true
      },
      { in: 0, key: `slack:live:${wsId}` }
    );
  editWs(wsId, (w) => void (w.livedAt = clock.now() + 75 * MINUTE));
  if (!isInstalled('slack')) completeInstall('slack');
  notify({
    appId: 'slack',
    title: `${inside.name} on Slack`,
    body: `You are in the workspace of ${inside.name}. ${people.length > 1 ? 'Its people are at work there.' : 'It is empty until you hire somebody.'}`,
    path: `/client/${now.key}`,
    group: `slack:${wsId}`
  });
}

export const joinLine = (channelId: Id, by: Id, at: Ms, how = 'joined'): Message => ({
  id: newId('m'),
  channelId,
  by,
  at,
  kind: 'event',
  text: how === 'joined' ? 'joined the channel.' : how,
  provenance: 'system'
});

/** One conversation with one person, made when somebody first needs it. */
export function dmWith(ws: Workspace, userId: Id): Channel {
  const id = dmIdOf(ws, userId);
  const known = wsOf(ws.id)?.channels[id];
  if (known) return known;
  const channel: Channel = {
    id,
    ws: ws.id,
    kind: 'dm',
    name: '',
    members: userId === ME ? [] : [userId],
    more: 0,
    joined: true,
    by: ME,
    at: clock.now(),
    pins: []
  };
  editWs(ws.id, (w) => void (w.channels[id] = channel));
  return channel;
}

/** The newest company gets its Slack by itself. Others get theirs when the player opens it. */
export function sync(): void {
  const hq = tryService('hq');
  if (!hq) return;
  const spaces = slack.get().byId;
  const firms = hq.firms().filter(({ own }) => !own);
  const newest = [...firms].sort((a, b) => b.since - a.since)[0];
  for (const { id, name } of hq.firms()) {
    const ws = spaces[id];
    if (ws && ws.name !== name) editWs(id, (w) => void (w.name = name));
    if (ws ? ws.stage === 'people' : id === newest?.id) begin(id);
  }
}

/** Whether anybody there is at their desk now, for the first screen. */
export const deskCount = (ws: Workspace): number =>
  staffOf(ws).filter(({ actorId }) => atWork(ws, actorId)).length;

export const startSetup = (): Unsubscribe[] => [
  bus.on('holding.changed', () => void setTimeout(sync, 100)),
  onTask('slack.found', async ({ ws }) => {
    if (!tryService('hq')?.inside(ws)?.ready) return;
    if (!brainAvailable('react')) {
      editWs(ws, (w) => void (w.trouble = 'budget'));
      return { retryIn: 10 * MINUTE };
    }
    try {
      await found(ws);
    } catch (error) {
      if (!(error instanceof BrainError)) throw error;
      editWs(ws, (w) => void (w.trouble = error.problem));
      return { retryIn: chaos.float(1, 2) * (error.problem === 'budget' ? 15 : 1) * MINUTE };
    }
  })
];
