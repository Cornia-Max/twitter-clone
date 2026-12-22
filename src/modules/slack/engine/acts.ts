import { clock, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos, hash } from '@/kernel/rng';
import { schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { startJob } from '@/world/hands';
import { record } from '@/world/journal';
import { persona } from '@/world/personas';
import { rememberActor } from '@/world/actors';
import { flat, fromMarkdown, plain, resolve } from './markup';
import { post } from './messages';
import { userOf } from './people';
import { whoActs } from './plan';
import { placeRef, talkSoon } from './talk';
import { channelOf, messageOf, wsOf } from './state';
import { ME } from './types';
import type { Id, MediaItem } from '@/contracts/common';
import type { Message, Planned, UserId, Workspace } from './types';

type Act = Extract<Planned, { type: 'act' }>;

/** Puts a plan on its page in the console and a message with two buttons into the conversation. */
function plan(
  ws: Workspace,
  channelId: Id,
  by: UserId,
  p: { wanted: string; what: string; cost: number; days: number; thread?: Id }
): void {
  const request = tryService('hq')?.propose({
    companyId: ws.id,
    actorId: by,
    wanted: p.wanted,
    plan: { text: p.what, cents: Math.max(0, p.cost || 0) * 100, days: p.days || 1 }
  });
  if (!request) return;
  post({ channelId, by, text: '', request, ...(p.thread && { thread: p.thread }), provenance: 'fictional' });
}

const escape = (text: string): string =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);

/** What somebody's phone keeps when they photograph a message: the message, nothing around it. */
export function screenshotOf(ws: Workspace, message: Message): MediaItem {
  const { name } = userOf(ws, message.by);
  const words = flat(message.text, ws).split(' ');
  const lines: string[] = [''];
  for (const word of words)
    if (lines[lines.length - 1].length + word.length > 46) lines.push(word);
    else lines[lines.length - 1] += `${lines.at(-1) ? ' ' : ''}${word}`;
  const kept = lines.slice(0, 14);
  const height = 96 + kept.length * 27;
  const channel = channelOf(message.channelId);
  const time = new Date(message.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 ${height}" width="1200" height="${height * 2}" font-family="Lato,Helvetica,Arial,sans-serif"><rect width="600" height="${height}" fill="#fff"/><text x="24" y="34" font-size="17" font-weight="700" fill="#1d1c1d"># ${escape(channel?.name ?? 'general')}</text><rect y="50" width="600" height="1" fill="#ddd"/><rect x="24" y="66" width="44" height="44" rx="9" fill="hsl(${hash(name) % 360} 45% 42%)"/><text x="46" y="95" font-size="20" font-weight="700" fill="#fff" text-anchor="middle">${escape(name.slice(0, 1))}</text><text x="82" y="82" font-size="18" font-weight="800" fill="#1d1c1d">${escape(name)}<tspan dx="9" font-size="14" font-weight="400" fill="#616061">${escape(time)}</tspan></text>${kept.map((line, i) => `<text x="82" y="${108 + i * 27}" font-size="18" fill="#1d1c1d">${escape(line)}</text>`).join('')}</svg>`;
  return {
    id: newId('shot'),
    kind: 'image',
    url: `data:image/svg+xml,${encodeURIComponent(svg)}`,
    width: 1200,
    height: height * 2,
    alt: `Screenshot of a Slack message in #${channel?.name}. ${name}: ${plain(message.text, ws)}`.slice(
      0,
      900
    ),
    provenance: 'fictional'
  };
}

/** What the boss wrote is told from desk to desk, and sometimes further. */
function round(ws: Workspace, channelId: Id, args: Act['args']): void {
  const message = messageOf(channelId, String(args.message));
  if (!message) return;
  const mood = Number(args.mood) || 0;
  const words = String(args.words ?? '').trim();
  const hq = tryService('hq');
  if (mood)
    hq?.affect(ws.id, {
      on: 'mood',
      by: mood * 0.009,
      rampDays: 0.5,
      fadeDays: 24,
      why: words.slice(0, 140) || 'Something you wrote on Slack'
    });
  const quote = flat(message.text, ws).slice(0, 240);
  const staff = hq?.staff(ws.id).map(({ actorId }) => actorId) ?? [];
  for (const id of staff) hq?.moveMood(id, mood * 0.006);
  record({
    text: `${userOf(ws, ME).name} wrote to the staff of ${ws.name} on Slack: "${quote}". ${words}`,
    who: [ws.id, ...staff],
    weight: 0.3 + Math.abs(mood) * 0.03,
    mine: true
  });
  if (args.leaks === 'x') {
    // An account nobody can tie to a name, which is the point of it.
    const teller = persona(`leak:${ws.id}:${message.id}`);
    rememberActor(teller);
    tryService('social')?.postAs({
      actorId: teller.id,
      text: String(args.post ?? '').trim() || `from the ${ws.name} slack today`,
      media: [screenshotOf(ws, message)],
      importance: 0.75,
      at: clock.now() + chaos.float(4, 50) * MINUTE
    });
  } else if (args.leaks === 'press') {
    const [teller] = [...staff].sort(() => chaos.float(-1, 1));
    if (teller)
      schedule(
        'actor.act',
        {
          actorId: teller,
          powerId: 'own_idea',
          args: {
            text: `sends a journalist who covers ${ws.name} a screenshot of what the boss wrote to all staff on Slack: "${quote}"`
          }
        },
        { in: chaos.float(0.3, 5) * HOUR }
      );
  }
  const other = Object.values(ws.channels).find(
    (c) =>
      c.id !== channelId &&
      c.kind === 'channel' &&
      !c.private &&
      /random|social|water|off-?topic|banter|lounge/.test(c.name)
  );
  if (other && Math.abs(mood) >= 5)
    talkSoon(
      other.id,
      `People tell each other what the boss wrote in #${channelOf(channelId)?.name}: "${quote}". ${words}`,
      { within: 25 * MINUTE }
    );
}

function run(channelId: Id, { by, act, args }: Act): void {
  const channel = channelOf(channelId);
  const ws = wsOf(channel?.ws);
  if (!channel || !ws) return;
  const thread = args.thread ? String(args.thread) : undefined;
  if (by !== ME && !userOf(ws, by).active) return;
  switch (act) {
    case 'hands':
      startJob({
        actorId: by,
        goal: String(args.goal),
        place: { app: 'slack', ref: placeRef(channelId, thread) },
        at: clock.now() + 2 * SECOND + (Number(args.minutes) || 0) * MINUTE
      });
      return;
    case 'plan':
      return plan(ws, channelId, by, {
        wanted: String(args.wanted ?? ''),
        what: String(args.what ?? ''),
        cost: Number(args.cost) || 0,
        days: Number(args.days) || 1,
        thread
      });
    case 'propose_plan': {
      const [wanted = '', what = '', days = ''] = String(args.text ?? '')
        .split('|')
        .map((part) => part.trim());
      return plan(ws, channelId, by, {
        wanted,
        what,
        cost: Number(args.amount) || 0,
        days: Number.parseFloat(days) || 3,
        thread
      });
    }
    case 'post_in_channel': {
      const [name = '', ...rest] = String(args.text ?? '').split('|');
      const target = Object.values(ws.channels).find(
        (c) => c.kind === 'channel' && c.name === name.trim().replace(/^#/, '')
      );
      const text = rest.join('|').trim();
      if (!target || !text) return;
      post({ channelId: target.id, by, text: resolve(fromMarkdown(text), ws), provenance: 'fictional' });
      talkSoon(target.id, `${userOf(ws, by).handle} just wrote the last message.`, { within: 3 * MINUTE });
      return;
    }
    case 'deed':
      schedule(
        'actor.act',
        { actorId: by, powerId: 'own_idea', args: { text: String(args.text) } },
        { in: 0 }
      );
      return;
    case 'round':
      return round(ws, channelId, args);
    default:
  }
}

/** The player taps Approve or Decline. */
export function decide(ws: Workspace, message: Message, yes: boolean): string | null {
  if (!message.request) return null;
  const done = tryService('hq')?.decide(message.request, yes);
  if (!done) return 'The console does not answer.';
  if (!done.ok) return done.message;
  const about = tryService('hq')
    ?.requests(ws.id)
    .find(({ id }) => id === message.request);
  const cause = `The boss just ${yes ? 'approved' : 'declined'} the plan of ${userOf(ws, message.by).handle} with the button: "${about?.plan?.text ?? about?.title ?? ''}".`;
  const channel = channelOf(message.channelId);
  if (channel?.kind === 'dm')
    schedule(
      'slack.dm',
      { channelId: channel.id, thread: message.thread, happened: cause },
      { in: 3 * SECOND, key: `slack:dm:${channel.id}` }
    );
  else if (channel)
    talkSoon(channel.id, cause, {
      about: [message.by],
      within: 40 * SECOND,
      thread: message.thread ?? message.id
    });
  return null;
}

export const startActs = (): void => whoActs(run);
