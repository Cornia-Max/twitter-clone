import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { hash } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { change, insert, post } from './messages';
import { joinLine } from './setup';
import { staffOf, userOf } from './people';
import { talkSoon } from './talk';
import { editWs, messagesIn, open, slack, wsOf } from './state';
import type { SlackService } from '@/contracts/slack';
import type { Channel, Message, Workspace } from './types';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';

/* The tools of a company bring in what really happens in this world. They only repeat; people talk about it. */

const words = (text: string): string[] => text.toLowerCase().match(/[a-z]{3,}/g) ?? [];
/** Names teams give to the same thing. */
const LIKE: Record<string, string[]> = {
  incidents: [
    'incident',
    'outage',
    'status',
    'oncall',
    'ops',
    'alerts',
    'infra',
    'war',
    'broken',
    'reliability',
    'sre'
  ],
  press: ['press', 'media', 'comms', 'communications', 'news', 'marketing', 'brand', 'social', 'public'],
  support: [
    'support',
    'customer',
    'customers',
    'help',
    'complaints',
    'success',
    'service',
    'guests',
    'users'
  ],
  web: ['web', 'website', 'design', 'marketing', 'digital', 'brand'],
  money: ['finance', 'money', 'billing', 'accounting'],
  general: ['general', 'announcements', 'company', 'everyone', 'all']
};
export function channelFor(ws: Workspace, about: string): Channel | undefined {
  const wanted = new Set(words(about).flatMap((w) => [w, ...(LIKE[w] ?? [])]));
  const channels = Object.values(ws.channels).filter((c) => c.kind === 'channel' && !c.archived);
  return (
    channels
      .map((c) => ({
        c,
        score:
          words(c.name).filter((w) => wanted.has(w) || wanted.has(w.replace(/s$/, ''))).length * 3 +
          words(`${c.purpose ?? ''} ${c.topic ?? ''}`).filter((w) => wanted.has(w)).length
      }))
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score)[0]?.c ?? channels.find(({ all }) => all)
  );
}

type Input = Omit<Parameters<SlackService['post']>[0], 'companyId'> & { thread?: Id; quiet?: boolean };
function report(ws: Workspace, input: Input): Message | undefined {
  const channel = channelFor(ws, input.about);
  if (!channel) return undefined;
  const by = `app:${input.app}`;
  if (!wsOf(ws.id)?.tools[by])
    editWs(
      ws.id,
      (w) => void (w.tools[by] = { name: input.app, ...(input.brand && { brand: input.brand }) })
    );
  return post({
    channelId: channel.id,
    by,
    text: input.text,
    ...(input.card && { card: input.card }),
    ...(input.thread && { thread: input.thread }),
    ...(input.at && { at: input.at }),
    provenance: 'system'
  });
}

/** Once and never again. False when it has been told already. */
function once(ws: Workspace, what: string): boolean {
  if (wsOf(ws.id)?.reported.includes(what)) return false;
  editWs(ws.id, (w) => void w.reported.push(what));
  return true;
}

/** People do not run to every bell: a few times a day, and not twice within a quarter of an hour. */
const stirred = new Map<Id, Ms[]>();
function buzz(
  ws: Workspace,
  message: Message | undefined,
  cause: string,
  within = 4 * MINUTE,
  /** Nobody who works there lets this one pass. */
  loud = false
): void {
  const now = clock.now();
  const recent = (stirred.get(ws.id) ?? []).filter((at) => now - at < DAY);
  if (!message || recent.length >= 14 || recent.some((at) => now - at < (loud ? 2 : 15) * MINUTE)) return;
  if (now - message.at > HOUR) return;
  stirred.set(ws.id, [...recent, now]);
  talkSoon(message.channelId, cause, { within, thread: message.thread ?? message.id });
}

const COLOR = { minor: '#e8a317', major: '#e8731a', critical: '#cc2d30', fixed: '#2eb67d' };

function failures(ws: Workspace): void {
  const domain = tryService('hq')?.inside(ws.id)?.domain;
  if (!domain) return;
  const now = clock.now();
  for (const incident of tryService('status')?.incidents(domain, 1.5) ?? []) {
    // What was over before the player came is for the archive.
    if ((incident.resolvedAt ?? now) < ws.at) continue;
    const root = Object.keys(ws.channels)
      .flatMap((id) => messagesIn(id))
      .find((m) => m.card?.url === incident.url && m.card.title === incident.title && !m.thread);
    if (!root) {
      if (!once(ws, `down:${incident.id}`)) continue;
      const message = report(ws, {
        about: 'incidents',
        app: 'Status page',
        brand: 'status',
        text: `🚨 *${incident.title}*`,
        card: {
          title: incident.title,
          url: incident.url,
          color: incident.resolvedAt ? COLOR.fixed : COLOR[incident.impact],
          text: `${incident.updates[0]?.stage ?? 'Investigating'}. ${incident.updates[0]?.text ?? ''}\nAffected: ${incident.components.join(', ')}`
        },
        at: Math.max(incident.from, ws.at)
      });
      if (!incident.resolvedAt)
        buzz(
          ws,
          message,
          `The public status page just went to "${incident.title}" (${incident.impact}). It is true and not resolved yet.`,
          90 * 1000
        );
      continue;
    }
    for (const update of [...incident.updates].reverse()) {
      if (!once(ws, `down:${incident.id}:${update.at}`) || update.at <= root.at) continue;
      const over = !!incident.resolvedAt && update === incident.updates[0];
      const message = report(ws, {
        about: 'incidents',
        app: 'Status page',
        brand: 'status',
        text: `*${update.stage}*  ${update.text}`,
        thread: root.id,
        at: update.at
      });
      if (over) {
        change(root.channelId, root.id, (m) => void (m.card && (m.card.color = COLOR.fixed)));
        buzz(ws, message, `"${incident.title}" is resolved now, says the status page.`);
      }
    }
  }
}

function insideNews(ws: Workspace): void {
  const hq = tryService('hq');
  const inside = hq?.inside(ws.id);
  if (!hq || !inside) return;
  const now = clock.now();
  // What the status page says already is not told a second time.
  const known = tryService('status')?.incidents(inside.domain ?? '', 3) ?? [];
  const told = (i: { at: Ms; title: string }): boolean =>
    known.some(
      (k) =>
        Math.abs(k.from - i.at) < 12 * HOUR &&
        k.components.some((c) => i.title.toLowerCase().includes(c.toLowerCase()))
    );
  for (const i of hq.incidents(ws.id).slice(0, 6))
    if (!told(i) && now - i.at < DAY && i.at >= ws.at && once(ws, `inc:${i.id}`))
      buzz(
        ws,
        report(ws, {
          about: 'incidents security broken',
          app: inside.tool,
          brand: 'admin',
          text: `⚠️ *${i.title}*`,
          card: {
            title: `Open in ${inside.tool}`,
            url: i.url || undefined,
            text: i.detail,
            color: COLOR.major
          },
          at: i.at
        }),
        `Something went wrong inside: ${i.title}. ${i.detail}`
      );
  const list = Object.keys(ws.channels).flatMap((id) => messagesIn(id));
  for (const r of hq.requests(ws.id).slice(0, 20)) {
    const asked = list.find((m) => m.request === r.id);
    if ((r.stage === 'done' || r.stage === 'failed') && asked && once(ws, `done:${r.id}`)) {
      const channel = ws.channels[asked.channelId];
      const text = `${r.stage === 'done' ? 'Done' : 'Not done'}: ${r.title}. ${r.result ?? ''}`.trim();
      const by = `app:${inside.tool}`;
      editWs(ws.id, (w) => void (w.tools[by] ??= { name: inside.tool, brand: 'admin' }));
      const message = post({
        channelId: channel.id,
        by,
        text,
        thread: asked.thread ?? asked.id,
        broadcast: true,
        provenance: 'system'
      });
      if (channel.kind === 'channel')
        buzz(
          ws,
          message,
          `What the boss had asked for ${r.stage === 'done' ? 'is finished' : 'did not come about'}: ${text}`
        );
    }
  }
}

/** Who came and who went. */
function people(ws: Workspace): void {
  const now = staffOf(ws).map(({ actorId }) => actorId);
  const before = ws.known;
  const [came, went] = [now.filter((id) => !before.includes(id)), before.filter((id) => !now.includes(id))];
  if (!came.length && !went.length) return;
  editWs(ws.id, (w) => {
    w.known = now;
    for (const c of Object.values(w.channels)) {
      if (c.kind !== 'channel') continue;
      c.members = c.members.filter((id) => !went.includes(id));
      if (c.all) c.members.push(...came);
    }
  });
  const everyone = Object.values(ws.channels).find((c) => c.all);
  if (!everyone) return;
  for (const id of came) insert(everyone.id, [joinLine(everyone.id, id, clock.now())]);
  const names = went.map((id) => userOf(ws, id).name);
  if (names.length)
    buzz(
      ws,
      { ...joinLine(everyone.id, went[0], clock.now()), id: '' },
      `${names.join(' and ')} no longer work${names.length > 1 ? '' : 's'} here. Their account is deactivated since a moment ago.`,
      20 * MINUTE
    );
}

/** Looks at what has no event of its own. */
export function look(): void {
  for (const { id, stage } of Object.values(slack.get().byId)) {
    if (stage !== 'ready' || !open(id)) continue;
    for (const part of [failures, insideNews, people]) {
      const ws = wsOf(id);
      if (ws) part(ws);
    }
  }
}

const running = (): Workspace[] =>
  Object.values(slack.get().byId).filter((w) => w.stage === 'ready' && open(w.id));

export const startBots = (): Unsubscribe[] => [
  bus.on('x.posted', (made) => {
    for (const ws of running()) {
      const social = tryService('social');
      const account = social?.companyAccount(ws.id);
      if (!account || made.repostOfId) continue;
      const url = (handle: string): string => `https://x.com/${handle}/status/${made.id}`;
      if (made.authorId === account.id && !made.replyToId) {
        if (!once(ws, `x:${made.id}`)) continue;
        const message = report(ws, {
          about: 'press',
          app: 'X',
          brand: 'x',
          text: `@${account.handle} posted`,
          card: {
            title: `${account.name} (@${account.handle})`,
            url: url(account.handle),
            text: made.text,
            app: 'X'
          }
        });
        buzz(ws, message, `The company's own X account has just posted: "${made.text.slice(0, 400)}"`);
      } else if (
        made.replyToId &&
        social?.post(made.rootId)?.authorId === account.id &&
        made.authorId !== account.id
      ) {
        // Not every answer on X, only one now and then: the loudest are read by the team anyway.
        const slot = `reply:${Math.floor(clock.now() / (45 * MINUTE))}`;
        if (made.provenance === 'player' || hash(made.id) % 5 || !once(ws, slot)) continue;
        const author = social.account(made.authorId);
        report(ws, {
          about: 'support',
          app: 'X',
          brand: 'x',
          text: `New reply to @${account.handle}`,
          card: {
            title: author ? `${author.name} (@${author.handle})` : 'Reply',
            url: url(author?.handle ?? 'i'),
            text: made.text,
            app: 'X'
          }
        });
      }
    }
  }),
  bus.on('press.published', (article) => {
    for (const ws of running()) {
      if (!`${article.title} ${article.dek}`.toLowerCase().includes(ws.name.toLowerCase())) continue;
      if (!once(ws, `press:${article.url}`)) continue;
      const message = report(ws, {
        about: 'press',
        app: 'News alerts',
        brand: 'news',
        text: `*${article.outlet}* wrote about us`,
        card: { title: article.title, url: article.url, text: article.dek, app: article.outlet }
      });
      buzz(ws, message, `${article.outlet} has just published "${article.title}". ${article.dek}`);
    }
  }),
  bus.on('site.changed', ({ host, change: edit, page }) => {
    for (const ws of running()) {
      const domain = tryService('hq')?.inside(ws.id)?.domain;
      if (!domain || (host !== domain && !host.endsWith(`.${domain}`))) continue;
      if (!once(ws, `site:${edit?.id ?? page?.url}`)) continue;
      const url = page?.url ?? `https://${host}${edit?.path && edit.path !== '*' ? edit.path : '/'}`;
      const text = page ? `New page: ${page.title}` : (edit?.summary ?? 'The site was changed');
      const message = report(ws, {
        about: 'web',
        app: 'Website',
        brand: 'chrome',
        text: page ? 'A new page is live' : 'The website was changed',
        card: { title: text, url, app: host }
      });
      buzz(ws, message, `On the company's own website: ${text} (${url})`, 3 * MINUTE, true);
    }
  })
];

export const reportTo: SlackService['post'] = ({ companyId, ...input }) => {
  const ws = wsOf(companyId);
  if (ws?.stage !== 'ready' || !open(companyId)) return false;
  const message = report(ws, input);
  buzz(
    ws,
    message,
    `${input.app} reports: ${input.text} ${input.card?.title ?? ''} ${input.card?.text ?? ''}`
  );
  return !!message;
};
