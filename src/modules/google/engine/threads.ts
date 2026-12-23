import { mail } from '@/world/comms';
import { clock } from '@/kernel/clock';
import { asPdf } from '@/ui/sheet-pdf';
import { gmail } from './state';
import { looksInBin, matches, parseQuery } from './search';
import type { Email, EmailAddress, EmailAttachment, EmailCategory } from '@/contracts/comms';
import type { Id, Ms } from '@/contracts/common';

export interface Thread {
  id: Id;
  /** Oldest first, without drafts. */
  messages: Email[];
  drafts: Email[];
  /** The message the list shows. */
  last: Email;
  subject: string;
  at: Ms;
  unread: boolean;
  starred: boolean;
  important: boolean;
  muted: boolean;
  category: EmailCategory;
  labels: string[];
  attachments: EmailAttachment[];
  snoozedUntil?: Ms;
  sendAt?: Ms;
}

export type View =
  | { kind: 'inbox'; category?: EmailCategory }
  | { kind: 'all-inboxes' }
  | { kind: 'starred' | 'snoozed' | 'important' | 'sent' | 'scheduled' | 'drafts' | 'all' | 'spam' | 'trash' }
  | { kind: 'label'; label: string }
  | { kind: 'search'; query: string };

const CATEGORY_ORDER: EmailCategory[] = ['primary', 'updates', 'forums', 'social', 'promotions'];

/** Whose mailbox a message is in. */
export function belongsTo(item: Email, account: { id: Id; addresses: string[] }): boolean {
  if (item.accountId) return item.accountId === account.id;
  const outgoing =
    item.folder === 'sent' ||
    item.folder === 'drafts' ||
    item.folder === 'scheduled' ||
    item.provenance === 'player';
  const mine = ({ email }: EmailAddress): boolean => account.addresses.includes(email.toLowerCase());
  return outgoing ? mine(item.from) : [...item.to, ...(item.cc ?? [])].some(mine);
}

function toThread(id: Id, items: Email[], muted: ReadonlySet<Id>): Thread {
  const sorted = [...items].sort((a, b) => a.at - b.at);
  const drafts = sorted.filter(({ folder }) => folder === 'drafts');
  const messages = sorted.filter(({ folder }) => folder !== 'drafts');
  const last = messages.at(-1) ?? drafts.at(-1)!;
  const received = messages.filter(({ provenance }) => provenance !== 'player');
  return {
    id,
    messages,
    drafts,
    last,
    subject: (messages[0] ?? last).subject,
    at: Math.max(...sorted.map((m) => m.resurfacedAt ?? m.at)),
    unread: messages.some(({ read }) => !read),
    starred: sorted.some(({ starred }) => starred),
    important: messages.some(({ important }) => important),
    muted: muted.has(id),
    category: CATEGORY_ORDER.find((c) => received.some(({ category }) => category === c)) ?? 'primary',
    labels: [...new Set(sorted.flatMap(({ labels }) => labels))],
    attachments: messages.flatMap(({ attachments }) => attachments ?? []).map(asPdf),
    snoozedUntil: sorted.find(({ snoozedUntil }) => snoozedUntil)?.snoozedUntil,
    sendAt: sorted.find(({ sendAt }) => sendAt)?.sendAt
  };
}

/** Keeps the parts of a mailbox a view shows. Threads mix folders; the bin and spam stay out unless asked for. */
export function threadsIn(
  view: View,
  account: { id: Id; addresses: string[] } | { id: Id; addresses: string[] }[],
  source: { items: Email[]; muted: Id[] } = { items: mail.get().items, muted: gmail.get().muted },
  now: Ms = clock.now()
): Thread[] {
  const owners = [account].flat();
  const muted = new Set(source.muted);
  const mine = source.items.filter((item) => owners.some((owner) => belongsTo(item, owner)));

  let hit: (item: Email) => boolean;
  let hidden: (item: Email) => boolean = ({ folder }) => folder === 'trash' || folder === 'spam';
  switch (view.kind) {
    case 'inbox':
    case 'all-inboxes':
      hit = ({ folder }) => folder === 'inbox';
      break;
    case 'starred':
      hit = ({ starred }) => starred;
      break;
    case 'snoozed':
      hit = ({ snoozedUntil }) => !!snoozedUntil && snoozedUntil > now;
      break;
    case 'important':
      hit = ({ important, folder }) => !!important && folder !== 'drafts';
      break;
    case 'sent':
      // Mail to yourself is in the inbox and in Sent at the same time.
      hit = ({ folder, provenance }) =>
        provenance === 'player' && folder !== 'drafts' && folder !== 'scheduled';
      break;
    case 'scheduled':
      hit = ({ folder }) => folder === 'scheduled';
      break;
    case 'drafts':
      hit = ({ folder }) => folder === 'drafts';
      break;
    case 'all':
      hit = () => true;
      break;
    case 'spam':
      hit = ({ folder }) => folder === 'spam';
      hidden = ({ folder }) => folder !== 'spam';
      break;
    case 'trash':
      hit = ({ folder }) => folder === 'trash';
      hidden = ({ folder }) => folder !== 'trash';
      break;
    case 'label':
      hit = ({ labels }) => labels.includes(view.label);
      break;
    case 'search': {
      const query = parseQuery(view.query);
      const context = { now, me: owners.flatMap(({ addresses }) => addresses), muted };
      hit = (item) => matches(query, item, context);
      if (looksInBin(query)) hidden = () => false;
      break;
    }
  }

  const groups = new Map<Id, Email[]>();
  const shown = new Set<Id>();
  for (const item of mine) {
    if (hidden(item)) continue;
    const group = groups.get(item.threadId);
    if (group) group.push(item);
    else groups.set(item.threadId, [item]);
    if (hit(item)) shown.add(item.threadId);
  }
  const list = [...shown].map((id) => toThread(id, groups.get(id)!, muted));
  const wanted = view.kind === 'inbox' ? view.category : undefined;
  return (wanted ? list.filter(({ category }) => category === wanted) : list).sort((a, b) =>
    view.kind === 'snoozed'
      ? (a.snoozedUntil ?? 0) - (b.snoozedUntil ?? 0)
      : view.kind === 'scheduled'
        ? (a.sendAt ?? 0) - (b.sendAt ?? 0)
        : b.at - a.at
  );
}

/** One conversation, wherever its messages are. From the bin or spam you see only what is there. */
export function threadOf(id: Id, items: Email[], muted: Id[] = gmail.get().muted): Thread | null {
  const all = items.filter(({ threadId }) => threadId === id);
  if (!all.length) return null;
  const outside = all.filter(({ folder }) => folder !== 'trash' && folder !== 'spam');
  // An answer begun to a message in the bin does not hide that message.
  const kept = outside.some(({ folder }) => folder !== 'drafts') || outside.length === all.length;
  return toThread(id, kept ? outside : all, new Set(muted));
}

/** 'me, Ann, Bob (4)': who took part, as the list shows it. Unread names are bold. */
export function participants(
  thread: Thread,
  me: string[],
  outgoing = false
): { name: string; unread: boolean; email: string }[] {
  const seen = new Map<string, { name: string; unread: boolean; email: string }>();
  const add = ({ name, email }: EmailAddress, unread: boolean): void => {
    const mine = me.includes(email.toLowerCase());
    const key = email.toLowerCase();
    const known = seen.get(key);
    if (known) known.unread ||= unread;
    else seen.set(key, { name: mine ? 'me' : name || email.split('@')[0], unread, email });
  };
  if (outgoing)
    for (const message of thread.messages.filter((m) => m.provenance === 'player'))
      message.to.forEach((a) => add(a, false));
  else for (const message of thread.messages) add(message.from, !message.read);
  return [...seen.values()];
}
