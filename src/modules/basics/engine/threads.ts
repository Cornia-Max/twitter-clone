import { dismissNotifications, notifications, sms } from '@/world/comms';
import { getActor } from '@/world/actors';
import { contactsState } from './contacts-state';
import { looksLikeSpam } from './codes';
import { shownAt } from './directory';
import { isNumber, kindOfNumber, numberKey, threadKey } from './numbers';
import { threadsState } from './threads-state';
import type { SmsMessage } from '@/contracts/comms';
import type { Shown } from './directory';
import type { Pending, ThreadMeta } from './threads-state';

export interface Thread {
  key: string;
  /** What to send to: the spelling used last. */
  address: string;
  shown: Shown;
  messages: SmsMessage[];
  last?: SmsMessage;
  /** The newest thing that waits to be sent. */
  waiting?: Pending;
  at: number;
  unread: number;
  meta: ThreadMeta;
  blocked: boolean;
  /** A person with whom the chat has receipts, reactions and typing. Services only take plain texts. */
  rcs: boolean;
}

/** The name a sender gave itself; people's names come from the contacts. */
const saidName = (messages: SmsMessage[]): string | undefined =>
  messages.findLast((m) => m.direction === 'in' && m.threadName !== m.thread)?.threadName;

export function threadFrom(key: string, messages: SmsMessage[]): Thread {
  const { meta, pending } = threadsState.get();
  const last = messages.at(-1);
  const waiting = pending.findLast((p) => threadKey(p.thread) === key);
  const address = last?.thread ?? waiting?.thread ?? key;
  const shown = shownAt(address, saidName(messages));
  const kind = isNumber(address) ? kindOfNumber(address) : 'short';
  const actor = shown.actorId ? getActor(shown.actorId) : undefined;
  return {
    key,
    address,
    shown,
    messages,
    last,
    waiting,
    at: Math.max(last?.at ?? 0, waiting?.state === 'failed' ? waiting.at : 0),
    unread: messages.filter((m) => m.direction === 'in' && !m.read).length,
    meta: meta[key] ?? {},
    blocked: isNumber(address) && contactsState.get().blocked.includes(numberKey(address)),
    rcs: kind === 'line' && !!actor && !shown.business
  };
}

export function allThreads(): Thread[] {
  const groups = new Map<string, SmsMessage[]>();
  for (const message of sms.get().messages) {
    const key = threadKey(message.thread);
    const group = groups.get(key);
    if (group) group.push(message);
    else groups.set(key, [message]);
  }
  for (const { thread } of threadsState.get().pending)
    if (!groups.has(threadKey(thread))) groups.set(threadKey(thread), []);
  return [...groups]
    .map(([key, messages]) => threadFrom(key, messages))
    .sort((a, b) => Number(b.meta.pinned ?? false) - Number(a.meta.pinned ?? false) || b.at - a.at);
}

export function threadOf(key: string): Thread {
  const wanted = threadKey(key);
  const thread = threadFrom(
    wanted,
    sms.get().messages.filter((m) => threadKey(m.thread) === wanted)
  );
  return thread.messages.length || thread.waiting ? thread : { ...thread, address: key, shown: shownAt(key) };
}

export type Folder = 'inbox' | 'archived' | 'spam';
export const folderOf = (thread: Thread): Folder =>
  thread.meta.spam || thread.blocked ? 'spam' : thread.meta.archived ? 'archived' : 'inbox';

/** The phone's own warning, before the player has said anything about it. */
export const isSuspect = (thread: Thread): boolean =>
  threadsState.get().settings.spamProtection &&
  !thread.meta.trusted &&
  !thread.meta.spam &&
  !thread.messages.some((m) => m.direction === 'out') &&
  thread.messages.some((m) =>
    looksLikeSpam({
      body: m.body,
      fromShortCode: kindOfNumber(m.thread) === 'short',
      known: thread.shown.known
    })
  );

/* ----------------------------------------------------- changes ---------------------------------------------------- */

export function changeThread(key: string, change: (meta: ThreadMeta) => void): void {
  threadsState.set((s) => change((s.meta[key] ??= {})));
}

export function markRead(key: string, read = true): void {
  const mine = sms.get().messages.filter((m) => m.direction === 'in' && threadKey(m.thread) === key);
  const target = read ? mine.filter((m) => !m.read) : mine.slice(-1).filter((m) => m.read);
  if (target.length) {
    const ids = new Set(target.map(({ id }) => id));
    sms.set((s) => {
      for (const m of s.messages) if (ids.has(m.id)) m.read = read;
    });
  }
  if (read && notifications.get().items.some((n) => isOf(n.group, key)))
    dismissNotifications((n) => isOf(n.group, key));
}

const isOf = (group: string | undefined, key: string): boolean =>
  !!group?.startsWith('sms:') && threadKey(group.slice(4)) === key;

export function deleteThread(key: string): void {
  deleteMessages(
    sms
      .get()
      .messages.filter((m) => threadKey(m.thread) === key)
      .map(({ id }) => id)
  );
  threadsState.set((s) => {
    const { spam, stopped } = s.meta[key] ?? {};
    s.meta[key] = { ...(spam && { spam }), ...(stopped && { stopped }) };
    s.pending = s.pending.filter((p) => threadKey(p.thread) !== key);
  });
  dismissNotifications((n) => isOf(n.group, key));
}

export function deleteMessages(ids: string[]): void {
  const gone = new Set(ids);
  sms.set((s) => void (s.messages = s.messages.filter((m) => !gone.has(m.id))));
  threadsState.set((s) => {
    for (const id of ids) {
      delete s.media[id];
      delete s.reactions[id];
      delete s.seen[id];
    }
    s.starred = s.starred.filter((id) => !gone.has(id));
    s.pending = s.pending.filter((p) => !gone.has(p.id));
  });
}
