import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { companyIdOf, groupAt } from '@/world/inname';
import { heldUp } from '@/world/levers';
import { dismissNotifications, mail, mailArrives, notify } from '@/world/comms';
import { domainOf, isUnattended, sameMailbox } from './addresses';
import { change } from './actions';
import { matches, parseQuery } from './search';
import { isFull } from './storage';
import { addressesOf, currentGoogle, gmail, googleAccounts, prefsOf, workspaceOf } from './state';
import type { Email, EmailAddress } from '@/contracts/comms';
import type { SimAccount } from '@/contracts/identity';
import type { Unsubscribe } from '@/contracts/common';

export interface Incoming
  extends
    Pick<Email, 'from' | 'subject' | 'text'>,
    Partial<
      Pick<
        Email,
        | 'html'
        | 'cc'
        | 'category'
        | 'threadId'
        | 'attachments'
        | 'actorId'
        | 'brand'
        | 'important'
        | 'provenance'
        | 'at'
        | 'read'
        | 'unasked'
      >
    > {
  /** Which of the player's addresses it was sent to. */
  to: EmailAddress;
  spam?: boolean;
  /** It lies there without a sound: what was waiting before somebody got the mailbox. */
  silent?: boolean;
}

/** The player's account that receives mail for an address, if any. */
export const accountAt = (address: string): SimAccount | undefined =>
  // A mailbox of its own wins over the "send mail as" entry another account has for it.
  googleAccounts().find(({ email }) => email && sameMailbox(email, address)) ??
  googleAccounts().find((account) => addressesOf(account).some((own) => sameMailbox(own, address)));

/** Puts a message into the mailbox it is addressed to, whichever account happens to be open. */
export function receive(input: Incoming): Email | null {
  const account = accountAt(input.to.email);
  // A company that stopped paying has no mailbox to deliver to.
  if (!account || (account.restriction?.kind === 'suspended' && workspaceOf(account))) return null;
  if (!mailArrives(input.to.email)) return null;
  const { to, spam, silent, ...rest } = input;
  const id = newId('mail');
  const item: Email = {
    ...rest,
    id,
    accountId: account.id,
    threadId: input.threadId ?? id,
    to: [to],
    at: input.at ?? clock.now(),
    folder: spam ? 'spam' : 'inbox',
    category: input.category ?? 'primary',
    read: input.read ?? false,
    starred: false,
    labels: [],
    provenance: input.provenance ?? 'system'
  };
  mail.set((s) => void s.items.unshift(item));
  bus.emit('mail.received', item);
  // Rules may have moved it in the meantime.
  const now = mail.get().items.find((m) => m.id === id);
  if (!silent && now?.folder === 'inbox' && !now.read && worthNotifying(now, account)) announce(now);
  return now ?? null;
}

const announce = (item: Email): void =>
  void notify({
    appId: 'gmail',
    title: item.from.name || item.from.email,
    body: item.subject || '(no subject)',
    path: `/thread/${item.threadId}`,
    group: `mail:${item.threadId}`,
    at: item.at
  });

function worthNotifying(item: Email, account: SimAccount): boolean {
  const level = prefsOf(account.id).notify;
  if (gmail.get().muted.includes(item.threadId)) return false;
  return level === 'all'
    ? item.category !== 'promotions' && item.category !== 'social'
    : level === 'high' && !!item.important;
}

/** Written by a machine: no out-of-office answers, never important by itself. */
export const isAutomatic = (item: Email): boolean =>
  item.provenance === 'system' ||
  !!item.automatic ||
  isUnattended(item.from.email) ||
  item.category === 'promotions' ||
  item.category === 'social';

const PROMOTION =
  /\b(unsubscribe|% off|sale ends|limited[- ]time|newsletter|weekly digest|view in browser)\b/i;

/** Tabs for mail whose sender did not say what it is. */
export function categoryOf(item: Email): Email['category'] {
  if (item.category !== 'primary') return item.category;
  if (
    /(^|\.)(x|twitter|discord|linkedin|facebookmail|facebook|instagram|reddit|tiktok|youtube)\.com$/.test(
      domainOf(item.from.email)
    ) &&
    isAutomatic(item)
  )
    return 'social';
  if (isUnattended(item.from.email) && PROMOTION.test(item.text)) return 'promotions';
  return item.category;
}

/** Blocked senders, filters, muted conversations and tabs, applied to everything that arrives. */
export function sortIncoming(item: Email): void {
  const account =
    googleAccounts().find(({ id }) => id === item.accountId) ??
    accountAt(item.to[0]?.email ?? '') ??
    currentGoogle();
  if (!account) return;
  const silence = (): void =>
    queueMicrotask(() =>
      dismissNotifications((n) => n.path === `/thread/${item.threadId}` && n.at === item.at)
    );
  // The server turns away what does not fit any more.
  if (isFull(account)) {
    mail.set((s) => void (s.items = s.items.filter(({ id }) => id !== item.id)));
    return silence();
  }
  const prefs = prefsOf(account.id);
  const context = { now: clock.now(), me: addressesOf(account) };
  const hits = prefs.filters.filter(({ query }) => matches(parseQuery(query), item, context));
  const blocked = prefs.blocked.some((address) => sameMailbox(address, item.from.email));
  const muted = gmail.get().muted.includes(item.threadId);
  // Mail to press@ or legal@ of a company the player runs stands under that label.
  const group = companyIdOf(account) && groupAt(item.to[0]?.email ?? '');

  change(
    [item.threadId],
    (m) => {
      m.accountId = account.id;
      m.category = categoryOf(m);
      if (group && !m.labels.includes(group.label)) m.labels.push(group.label);
      if (m.folder === 'inbox' && (blocked || heldUp('mail', domainOf(m.from.email)))) m.folder = 'spam';
      if (m.folder === 'spam' && hits.some(({ neverSpam }) => neverSpam) && !blocked) m.folder = 'inbox';
      if (muted && m.folder === 'inbox') m.folder = 'archive';
      for (const filter of hits) {
        if (filter.skipInbox && m.folder === 'inbox') m.folder = 'archive';
        if (filter.trash) m.folder = 'trash';
        if (filter.markRead) m.read = true;
        if (filter.star) m.starred = true;
        if (filter.label && !m.labels.includes(filter.label)) m.labels.push(filter.label);
      }
    },
    ({ id }) => id === item.id
  );
  const sorted = mail.get().items.find(({ id }) => id === item.id);
  // deliverEmail() announces after this event; take the banner back when a rule put the message away.
  if (sorted && (sorted.folder !== 'inbox' || sorted.read || !worthNotifying(sorted, account))) silence();
}

export const startReceiving = (): Unsubscribe => bus.on('mail.received', sortIncoming);
