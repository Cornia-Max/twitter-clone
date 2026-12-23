import { oneLine, quoted } from '@/brain/quote';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { getActor } from '@/world/actors';
import { inHomeTime, worldBrief } from '@/world/brief';
import { didLately, jobNow } from '@/world/hands';
import { waysAt } from '@/world/house-ways';
import { recall } from '@/world/journal';
import { shown } from '@/world/pictures';
import { usd } from '@/world/money';
import { insideMark } from '@/world/story/door';
import { isActive, atWork, awake, userOf, zoneName, zoneOf } from './people';
import { plain } from './markup';
import { nameOf } from './notify';
import { messagesIn } from './state';
import { ME } from './types';
import type { Channel, Message, UserId, Workspace } from './types';
import type { Id, Ms } from '@/contracts/common';

/** How people write there. The same for everything that is said in a workspace. */
export const STYLE = `The place is the Slack of one company, and the people in it work there.
How they write
- Like colleagues who type while they work: one line, often half a sentence, now and then a longer message when somebody has to explain something. Lowercase, typos and shorthand if that is their voice. No greetings in the middle of a day, no sign-offs, no headings, no speeches, no summaries of what was just said. Their name stands above every message, so nobody says who they are ("Sam here"). An emoji where a person would put one.
- Each keeps to their own voice, job, mood and history. People know each other: there are friendships, old quarrels, somebody who is always late, somebody who answers everything with a question.
- Mention people as @first.last and channels as #name when they would really ping. Slack markup only: *bold*, _italic_, \`code\`, > quote, triple backticks for logs. Links only when an address is given to you.
What they talk about
- The work of this very company, from their own job: something that is late, a customer, a draft that needs eyes, a meeting that should have been a message, a decision that nobody wants to make, a broken build, a contract clause, a complaint, the lift, lunch. Concrete and small. It is about this trade: a football club talks about other things than a chip maker.
- They disagree. When two want different things they say so in the open, stay on it, and somebody gives in, is overruled, or calls the boss. Nobody is polite for the sake of it, and nobody flatters the boss. The boss is called by name or role, never he or she.
- They decide themselves what is theirs to decide. They ask the boss when money, people, the law or the name of the company is at stake.
What is true
- What is given as a fact is true, and nothing they say may contradict it. Never invent an outage, a launch, a sum, a customer number, a law suit, a news story or something the boss did. Things only colleagues would know (who is on holiday, a draft, a meeting, a small bug, an argument about wording) they may make up as people who live there would, and stay with it afterwards.
- Never a word about how the training of a model is going, about scores of models in tests, or about how many people use a model or call an API. When it would come up they talk about something else.
- Real people are named only when they are given to you or known by the whole world, and nobody claims to quote them.`;

/** Friction is one thing, a company that does nothing its head says another. */
export const WHO_DECIDES = `The boss decides, and their word is the approval. What is clear, lawful and can be undone tomorrow (a text, a page, a banner, a price, a post, a notice, a channel) gets done, in the boss's words or in good ones of your own when they left them to you, with the doubt said once in the same breath. It never waits for a nod from a colleague, legal, finance or the board. The boss says things once, in a chat, and that is enough: nobody asks for it in writing, for a ticket, a signature or a review first. People hold out where something is illegal or dangerous, and say so outright. What cannot be undone but is the company's own (its posts, files, repositories, pages, the weights of its models) is the boss's to give away or to take down: they warn once, and when the boss says it again, or has said that it is final, they do it with that very answer. Otherwise, when the boss says it again after hearing them, they do it or refuse for good; putting it off is neither.`;

export const placeOf = (ws: Workspace, channel: Channel): string => {
  if (channel.kind !== 'channel')
    return channel.kind === 'dm'
      ? `Direct messages between the boss and ${nameOf(ws, channel)}`
      : `A private group message of the boss with ${nameOf(ws, channel)}`;
  return `#${channel.name}${channel.private ? ' (private)' : ''}: ${(channel.purpose ?? channel.topic ?? 'no description').replace(/\.$/, '')}${channel.topic && channel.topic !== channel.purpose ? `. Topic: ${channel.topic}` : ''}. ${channel.members.length + channel.more + (channel.joined ? 1 : 0)} members.`;
};

export function personLine(ws: Workspace, id: UserId, now: Ms): string {
  const user = userOf(ws, id);
  const actor = getActor(id);
  const zone = zoneOf(ws, id);
  const busy = jobNow(id);
  const did = didLately(id);
  return oneLine(
    [
      `${user.handle}: ${tryService('hq')?.insider(id) || `${user.name}, ${user.title ?? ''}`}`,
      `${zoneName(zone, now)} there, ${atWork(ws, id, now) ? 'at work' : awake(ws, id, now) ? 'off work' : 'asleep'}`,
      user.profile.status && `status "${user.profile.status.text}"`,
      busy && `at their computer with: ${busy.goal.split('\n')[0].slice(0, 120)}`,
      did && `really did at their computer, and nothing else there: ${did}`,
      actor && `writes: ${actor.voice}`,
      !tryService('hq')?.insider(id) && insideMark(actor),
      actor?.relation.notes.length &&
        `remembers about the boss: ${actor.relation.notes
          .slice(-2)
          .map(({ text }) => text)
          .join(' ')}`
    ]
      .filter(Boolean)
      .join('; ')
  );
}

export function textOf(message: Message, ws: Workspace): string {
  const extras = [
    ...(message.files ?? []).map(
      (f) => `[${f.kind}: ${f.name ?? 'file'}${shown(f) ? `, ${shown(f)?.slice(0, 700)}` : ''}]`
    ),
    message.card && `[link: ${message.card.title}${message.card.url ? ` ${message.card.url}` : ''}]`
  ];
  const text = plain(message.text, ws, true);
  return [text.length > 1500 ? `${text.slice(0, 1500)} […]` : text, ...extras].filter(Boolean).join(' ');
}

export const whoOf = (ws: Workspace, id: UserId): string =>
  id === ME ? `${userOf(ws, ME).handle} (the boss)` : userOf(ws, id).handle;

/** Counts on over several channels, so that one number is one message. */
export interface Numbers {
  byNumber: Map<number, Message>;
  next: number;
}
export function transcript(
  ws: Workspace,
  channel: Channel,
  numbers: Numbers,
  options: { count?: number; thread?: Id; before?: Ms } = {}
): string {
  const { count = 14, thread, before = Infinity } = options;
  const all = messagesIn(channel.id).filter(
    (m) => (m.kind !== 'huddle' || m.text) && !m.onlyMe && m.at < before
  );
  const shownOnes = thread
    ? [
        ...all.filter((m) => m.at < (all.find(({ id }) => id === thread)?.at ?? 0)).slice(-4),
        ...all.filter((m) => m.id === thread || m.thread === thread).slice(-24)
      ]
    : all.slice(-count);
  const numberOf = new Map<Id, number>();
  let day = '';
  return shownOnes
    .map((m) => {
      const n = numbers.next++;
      numbers.byNumber.set(n, m);
      numberOf.set(m.id, n);
      const today = inHomeTime(m.at, { weekday: 'long', month: 'short', day: 'numeric' });
      const head = today === day ? '' : `-- ${today} --\n`;
      day = today;
      const root = m.thread ? (numberOf.get(m.thread) ?? '?') : 0;
      const reactions = m.reactions?.length
        ? ` {${m.reactions.map((r) => `${r.emoji}${r.by.length}`).join(' ')}}`
        : '';
      return `${head}[${n}] ${inHomeTime(m.at, { hour: 'numeric', minute: '2-digit' })} ${root ? `(in the thread of ${root}) ` : ''}${m.kind === 'event' ? '* ' : m.kind === 'huddle' ? '(huddle, spoken) ' : ''}${whoOf(ws, m.by)}: ${quoted(textOf(m, ws))}${reactions}`;
    })
    .join('\n');
}

/** Something true that can be linked to. */
export interface Fact {
  id: string;
  text: string;
  url?: string;
  title?: string;
  app?: string;
}

/** What really went on lately, as everybody there could know it, each with its address where there is one. */
export function factsOf(ws: Workspace, now: Ms): Fact[] {
  const hq = tryService('hq');
  const inside = hq?.inside(ws.id);
  const facts: Omit<Fact, 'id'>[] = [];
  for (const r of hq?.requests(ws.id).slice(0, 8) ?? [])
    if (now - r.movedAt < 10 * DAY)
      facts.push({
        text: `Request in ${inside?.tool ?? 'the console'}: "${r.title}"${r.withId ? `, ${userOf(ws, r.withId).handle} answers for it` : ''}. ${
          r.stage === 'proposed'
            ? `Plan waits for the boss: ${r.plan?.text} (${usd(r.plan?.cents ?? 0)}, ${r.plan?.days} days)`
            : r.stage === 'running'
              ? 'Approved, being worked on'
              : r.stage === 'done'
                ? `Finished: ${r.result ?? ''}`
                : r.stage === 'failed'
                  ? `Not done: ${r.result ?? ''}`
                  : r.stage
        }`
      });
  for (const i of inside?.domain ? (tryService('status')?.incidents(inside.domain, 2) ?? []).slice(0, 3) : [])
    facts.push({
      text: `Status page: "${i.title}" (${i.impact}, ${i.components.join(', ')}), ${
        i.resolvedAt
          ? `resolved ${inHomeTime(i.resolvedAt, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`
          : `since ${inHomeTime(i.from, { hour: 'numeric', minute: '2-digit' })}, NOT resolved, last update: ${i.updates[0]?.text ?? 'none yet'}`
      }`,
      url: i.url,
      title: i.title,
      app: 'Status'
    });
  for (const i of hq?.incidents(ws.id).slice(0, 3) ?? [])
    if (now - i.at < 6 * DAY)
      facts.push({ text: `Incident inside (${i.open ? 'open' : 'resolved'}): ${i.title}. ${i.detail}` });
  const name = ws.name.toLowerCase();
  for (const a of tryService('press')?.articles() ?? [])
    if (
      now - a.publishedAt < 5 * DAY &&
      `${a.title} ${a.dek}`.toLowerCase().includes(name) &&
      facts.length < 16
    )
      facts.push({
        text: `${a.outlet} writes: "${a.title}". ${a.dek}`,
        url: a.url,
        title: a.title,
        app: a.outlet
      });
  return facts.map((f, i) => ({ ...f, id: `f${i + 1}`, text: oneLine(f.text).slice(0, 420) }));
}

export function companyBlock(ws: Workspace, now: Ms, about?: string): string {
  const hq = tryService('hq');
  const inside = hq?.inside(ws.id);
  const known = recall({ actorId: ws.id, about: about ?? ws.name, limit: 9, at: now, since: now - 45 * DAY });
  return [
    worldBrief({ news: 4, at: now, insider: inside?.own }),
    `<company>\n${hq?.facts(ws.id) ?? ws.name}\nSector: ${inside?.sector ?? ''}. Offices: ${inside?.offices.join('; ') || 'one'}. Products: ${
      inside?.products
        .map((p) => p.name)
        .slice(0, 8)
        .join(', ') || 'see above'
    }\nThe boss is ${userOf(ws, ME).name}, @${userOf(ws, ME).handle} on Slack.${waysAt(ws.id) && `\n${waysAt(ws.id)}`}\n</company>`,
    known.length ? `<what_happened>\n${known.map(oneLine).join('\n')}\n</what_happened>` : ''
  ]
    .filter(Boolean)
    .join('\n');
}

export const factBlock = (facts: Fact[]): string =>
  facts.length
    ? `<facts>\n${facts.map((f) => `${f.id}${f.url ? ' (can be linked)' : ''}: ${f.text}`).join('\n')}\n</facts>`
    : '';

/** Who could say something there, those it concerns first. */
export function speakersIn(
  ws: Workspace,
  channel: Channel,
  options: { about?: UserId[]; limit?: number; now: Ms; anyTime?: boolean }
): UserId[] {
  const { about = [], limit = 13, now, anyTime } = options;
  const recent = messagesIn(channel.id).slice(-24);
  const last = recent.findLast((m) => m.by === ME) ?? recent.at(-1);
  const staff = tryService('hq')?.staff(ws.id) ?? [];
  return staff
    .filter(({ actorId }) => {
      const actor = getActor(actorId);
      if (!actor?.simulatable || ws.removed.includes(actorId)) return false;
      const wanted = about.includes(actorId);
      if (!wanted && !channel.all && !channel.members.includes(actorId)) return false;
      return wanted || anyTime || atWork(ws, actorId, now) || isActive(ws, actorId, now);
    })
    .map(({ actorId, lead }) => {
      const spoke = recent.findLastIndex((m) => m.by === actorId);
      const score =
        (about.includes(actorId) ? 100 : 0) +
        (last?.text.includes(`<@${actorId}>`) ? 80 : 0) +
        (spoke >= 0 ? 14 + spoke : 0) +
        (lead ? 8 : 0) +
        (channel.members.includes(actorId) ? 6 : 0) +
        // Not always the same few.
        ((Math.floor(now / HOUR) * 31 + actorId.length * 17 + actorId.charCodeAt(actorId.length - 1) * 7) %
          12);
      return { actorId, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ actorId }) => actorId);
}

export const nowText = (at: Ms = clock.now()): string =>
  inHomeTime(at, { weekday: 'long', hour: 'numeric', minute: '2-digit' });
