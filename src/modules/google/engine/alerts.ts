import { clock, DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { cancelTask, onTask, schedule } from '@/kernel/scheduler';
import { createSlice } from '@/kernel/slice';
import { provide } from '@/kernel/services';
import { mirror } from '@/mirror';
import { escapeHtml } from './quote';
import { accountAt, receive } from './receive';
import { currentGoogle } from './state';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';

/** A mailing the player signed up for: a Google Alert, or a site's newsletter. Contents are real, mirrored headlines. */
export interface Subscription {
  id: Id;
  kind: 'alert' | 'newsletter';
  /** Search query of an alert, or the topic a newsletter covers. */
  query: string;
  name: string;
  /** Sender. */
  from: { name: string; email: string };
  every: 'day' | 'week';
  to: string;
  since: Ms;
  lastAt?: Ms;
}

export interface NewslettersService {
  list(): Subscription[];
  /** Null without a Google account: there is no address to send it to. */
  subscribe(input: {
    name: string;
    query: string;
    from: { name: string; email: string };
    every?: 'day' | 'week';
  }): Subscription | null;
  unsubscribe(id: Id): void;
}

declare module '@/kernel/services' {
  interface Services {
    newsletters: NewslettersService;
  }
}
declare module '@/kernel/scheduler' {
  interface TaskMap {
    'gmail.mailing': { id: Id };
  }
}

export const mailings = createSlice('gmail_mailings', () => ({ byId: {} as Record<Id, Subscription> }));

/** Digests go out in the morning. */
const nextIssue = (from: Ms, every: Subscription['every'], id: Id): Ms => {
  const date = new Date(from + (every === 'day' ? DAY : 7 * DAY));
  date.setHours(7, id.charCodeAt(id.length - 1) % 55, 0, 0);
  return date.getTime();
};

export function subscribeTo(input: Omit<Subscription, 'id' | 'since' | 'to'>): Subscription | null {
  const account = currentGoogle();
  if (!account?.email) return null;
  const existing = Object.values(mailings.get().byId).find(
    (s) =>
      s.kind === input.kind &&
      s.query.toLowerCase() === input.query.toLowerCase() &&
      s.from.email === input.from.email &&
      s.to === account.email
  );
  if (existing) return existing;
  const entry: Subscription = { ...input, id: newId('sub'), to: account.email, since: clock.now() };
  mailings.set((s) => void (s.byId[entry.id] = entry));
  schedule(
    'gmail.mailing',
    { id: entry.id },
    { at: nextIssue(clock.now() - DAY + 12 * HOUR, 'day', entry.id), key: `mailing:${entry.id}` }
  );
  return entry;
}
export const createAlert = (query: string, every: Subscription['every']): Subscription | null =>
  subscribeTo({
    kind: 'alert',
    query,
    name: query,
    every,
    from: { name: 'Google Alerts', email: 'googlealerts-noreply@google.com' }
  });
export function unsubscribeFrom(id: Id): void {
  cancelTask(`mailing:${id}`);
  mailings.set((s) => void delete s.byId[id]);
}

async function sendIssue(entry: Subscription, at: Ms): Promise<boolean> {
  const since = entry.lastAt ?? at - (entry.every === 'day' ? 2 * DAY : 8 * DAY);
  const items = (await mirror.news({ query: entry.query, limit: 12 }))
    .filter(({ publishedAt }) => publishedAt > since)
    .slice(0, entry.kind === 'alert' ? 8 : 6);
  // As with the real ones: nothing new, no mail.
  if (!items.length) return false;
  const account = accountAt(entry.to);
  if (!account) return false;
  const day = new Date(at).toLocaleDateString('en-US', { dateStyle: 'long' });
  const alert = entry.kind === 'alert';
  const manage = 'https://myaccount.google.com/alerts';
  const heading = alert
    ? `<div style="background:#f5f5f5;border-bottom:1px solid #e4e4e4;padding:18px 24px;font-size:22px"><span style="color:#4285f4">G</span><span style="color:#ea4335">o</span><span style="color:#fbbc05">o</span><span style="color:#4285f4">g</span><span style="color:#34a853">l</span><span style="color:#ea4335">e</span> <span style="color:#777">Alerts</span></div><div style="padding:18px 24px 4px"><div style="font-size:18px;color:#262626">${escapeHtml(entry.query)}</div><div style="font-size:12px;color:#8b8b8b;margin-top:4px">${entry.every === 'day' ? 'Daily' : 'Weekly'} update &sdot; ${day}</div></div><div style="padding:10px 24px;font-size:11px;letter-spacing:.8px;color:#a0a0a0;border-top:1px solid #e4e4e4">NEWS</div>`
    : `<div style="padding:24px 24px 8px"><div style="font-size:22px;font-weight:bold;color:#202124">${escapeHtml(entry.name)}</div><div style="font-size:13px;color:#777;margin-top:4px">${day}</div></div>`;
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;max-width:600px;margin:0 auto;border:1px solid #e4e4e4;background:#ffffff">${heading}${items
    .map(
      ({ title, url, source, snippet }) =>
        `<div style="padding:12px 24px;border-top:1px solid #f0f0f0"><a href="${escapeHtml(url)}" style="font-size:16px;color:#427fed;text-decoration:none">${escapeHtml(title)}</a><div style="font-size:12px;color:#737373;margin:3px 0">${escapeHtml(source)}</div>${snippet ? `<div style="font-size:13px;color:#252525;line-height:18px">${escapeHtml(snippet)}</div>` : ''}</div>`
    )
    .join(
      ''
    )}<div style="padding:16px 24px;font-size:11px;color:#777;border-top:1px solid #e4e4e4">You have received this email because you have subscribed to ${alert ? 'Google Alerts' : escapeHtml(entry.name)}.<br><a href="${manage}" style="color:#777">Unsubscribe</a></div></div>`;
  receive({
    from: entry.from,
    to: { name: account.displayName, email: entry.to },
    brand: alert ? 'google' : undefined,
    subject: alert ? `Google Alert - ${entry.query}` : `${entry.name}: ${items[0].title}`,
    text: `${items.map(({ title, source, url }) => `${title}\n${source}\n${url}`).join('\n\n')}\n\nUnsubscribe: ${manage}`,
    html,
    category: alert ? 'updates' : 'promotions',
    // The headlines are real; the mailing around them is ours.
    provenance: alert ? 'system' : 'simulated',
    at
  });
  return true;
}

export function startMailings(): Unsubscribe[] {
  provide('newsletters', {
    list: () => Object.values(mailings.get().byId),
    subscribe: ({ every = 'day', ...input }) => subscribeTo({ ...input, every, kind: 'newsletter' }),
    unsubscribe: unsubscribeFrom
  });
  return [
    onTask('gmail.mailing', async ({ id }, task) => {
      const entry = mailings.get().byId[id];
      if (!entry) return;
      if (await sendIssue(entry, task.at))
        mailings.set((s) => void (s.byId[id] && (s.byId[id].lastAt = task.at)));
      // Issues missed while the world was closed are not sent in arrears.
      let at = nextIssue(task.at, entry.every, id);
      while (at < clock.now()) at = nextIssue(at, entry.every, id);
      schedule('gmail.mailing', { id }, { at, key: `mailing:${id}` });
    })
  ];
}
