import { clock, DAY } from '@/kernel/clock';
import { onTask, schedule, cancelTask } from '@/kernel/scheduler';
import { dismissNotifications, mail, notify } from '@/world/comms';
import { gmail, prefsOf, setPrefs } from './state';
import type { Email } from '@/contracts/comms';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Label } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'gmail.unsnooze': { threadId: Id };
  }
}

/** Reverses exactly what an action changed. */
export type Undo = () => void;

/** Applies a change to whole conversations and returns how to take it back. */
export function change(
  threadIds: Id[],
  recipe: (item: Email) => void,
  only: (item: Email) => boolean = () => true
): Undo {
  const wanted = new Set(threadIds);
  const affected = mail.get().items.filter((item) => wanted.has(item.threadId) && only(item));
  const before = new Map(affected.map((item) => [item.id, item]));
  if (affected.length)
    mail.set((s) => {
      for (const item of s.items) if (before.has(item.id)) recipe(item);
    });
  return () =>
    mail.set((s) => {
      s.items = s.items.map((item) => before.get(item.id) ?? item);
    });
}

const notDraft = ({ folder }: Email): boolean => folder !== 'drafts';
const settled = (threadIds: Id[]): void =>
  dismissNotifications((n) => n.appId === 'gmail' && threadIds.some((id) => n.path === `/thread/${id}`));

export function archive(threadIds: Id[]): Undo {
  settled(threadIds);
  return change(
    threadIds,
    (item) => void (item.folder = 'archive'),
    ({ folder }) => folder === 'inbox'
  );
}
export const moveToInbox = (threadIds: Id[]): Undo =>
  change(
    threadIds,
    (item) => {
      item.folder = item.provenance === 'player' ? 'sent' : 'inbox';
      delete item.trashedAt;
      delete item.cameFrom;
      if (item.snoozedUntil) delete item.snoozedUntil;
    },
    (item) => notDraft(item) && item.folder !== 'sent' && item.folder !== 'scheduled'
  );

export function trash(threadIds: Id[]): Undo {
  settled(threadIds);
  return change(
    threadIds,
    (item) => {
      item.cameFrom = item.folder;
      item.folder = 'trash';
      item.trashedAt = clock.now();
      delete item.snoozedUntil;
    },
    (item) => item.folder !== 'trash' && item.folder !== 'scheduled'
  );
}
export const trashMessage = (mailId: Id): Undo => {
  const item = mail.get().items.find(({ id }) => id === mailId);
  if (!item) return () => undefined;
  return change(
    [item.threadId],
    (m) => {
      m.cameFrom = m.folder;
      m.folder = 'trash';
      m.trashedAt = clock.now();
    },
    ({ id }) => id === mailId
  );
};

export const reportSpam = (threadIds: Id[]): Undo => {
  settled(threadIds);
  return change(
    threadIds,
    (item) => {
      item.cameFrom = item.folder;
      item.folder = 'spam';
      item.trashedAt = clock.now();
    },
    (item) => notDraft(item) && item.folder !== 'spam' && item.provenance !== 'player'
  );
};
export const notSpam = (threadIds: Id[]): Undo =>
  change(
    threadIds,
    (item) => {
      item.folder = 'inbox';
      delete item.trashedAt;
      delete item.cameFrom;
    },
    ({ folder }) => folder === 'spam'
  );

export function deleteForever(match: (item: Email) => boolean): number {
  const before = mail.get().items.length;
  mail.set((s) => void (s.items = s.items.filter((item) => !match(item))));
  return before - mail.get().items.length;
}

export function markRead(threadIds: Id[], read: boolean): Undo {
  if (read) settled(threadIds);
  if (read)
    return change(
      threadIds,
      (item) => void (item.read = true),
      (item) => !item.read
    );
  // Like Gmail, only the newest received message turns unread again.
  const newest = new Set(
    threadIds.flatMap(
      (id) =>
        mail
          .get()
          .items.filter((item) => item.threadId === id && notDraft(item) && item.provenance !== 'player')
          .sort((a, b) => b.at - a.at)[0]?.id ?? []
    )
  );
  return change(
    threadIds,
    (item) => void (item.read = false),
    ({ id }) => newest.has(id)
  );
}

export function star(threadIds: Id[], starred: boolean, mailId?: Id): Undo {
  if (!starred)
    return change(
      threadIds,
      (item) => void (item.starred = false),
      ({ id }) => !mailId || id === mailId
    );
  const target =
    mailId ??
    new Map(
      [...mail.get().items]
        .filter((item) => threadIds.includes(item.threadId))
        .sort((a, b) => a.at - b.at)
        .map((item) => [item.threadId, item.id])
    );
  return change(
    threadIds,
    (item) => void (item.starred = true),
    (item) => (typeof target === 'string' ? item.id === target : target.get(item.threadId) === item.id)
  );
}
export const markImportant = (threadIds: Id[], important: boolean): Undo =>
  change(threadIds, (item) => void (item.important = important), notDraft);

/* ------------------------------------------------------- labels --------------------------------------------------- */

export const setLabel = (threadIds: Id[], label: string, on: boolean): Undo =>
  change(threadIds, (item) => {
    item.labels = on ? [...new Set([...item.labels, label])] : item.labels.filter((l) => l !== label);
  });

const RESERVED =
  /^(inbox|sent|drafts?|spam|trash|bin|starred|important|snoozed|scheduled|all mail|chats|unread)$/i;
/** What is wrong with a new label, in Gmail's words. */
export function labelProblem(accountId: Id, name: string): string | null {
  const clean = name.trim();
  if (!clean) return 'Please enter a label name';
  if (clean.length > 225) return 'Label names can be at most 225 characters long.';
  if (RESERVED.test(clean))
    return `Sorry, you can't create a label named "${clean}" (it's a reserved system label). Please try another name:`;
  if (prefsOf(accountId).labels.some((l) => l.name.toLowerCase() === clean.toLowerCase()))
    return 'The label name you have chosen already exists. Please try another name:';
  return null;
}
export const addLabel = (accountId: Id, label: Label): void =>
  setPrefs(accountId, {
    labels: [...prefsOf(accountId).labels, label].sort((a, b) => a.name.localeCompare(b.name))
  });
export function updateLabel(accountId: Id, name: string, next: Label | null): void {
  setPrefs(accountId, {
    labels: prefsOf(accountId)
      .labels.flatMap((l) => (l.name !== name ? l : (next ?? [])))
      .sort((a, b) => a.name.localeCompare(b.name))
  });
  if (next?.name === name) return;
  mail.set((s) => {
    for (const item of s.items)
      if (item.labels.includes(name))
        item.labels = next
          ? item.labels.map((l) => (l === name ? next.name : l))
          : item.labels.filter((l) => l !== name);
  });
}

/* --------------------------------------------------- snooze and mute ----------------------------------------------- */

export function snooze(threadIds: Id[], until: Ms): Undo {
  settled(threadIds);
  const undo = change(
    threadIds,
    (item) => {
      item.snoozedUntil = until;
      if (item.folder === 'inbox') item.folder = 'archive';
    },
    notDraft
  );
  for (const threadId of threadIds)
    schedule('gmail.unsnooze', { threadId }, { at: until, key: `snooze:${threadId}` });
  return () => {
    threadIds.forEach((id) => cancelTask(`snooze:${id}`));
    undo();
  };
}
export function unsnooze(threadIds: Id[]): Undo {
  const until = mail
    .get()
    .items.find((item) => threadIds.includes(item.threadId) && item.snoozedUntil)?.snoozedUntil;
  threadIds.forEach((id) => cancelTask(`snooze:${id}`));
  const undo = moveToInbox(threadIds);
  return () => {
    undo();
    if (until && until > clock.now())
      for (const threadId of threadIds)
        schedule('gmail.unsnooze', { threadId }, { at: until, key: `snooze:${threadId}` });
  };
}

export function mute(threadIds: Id[], muted: boolean): Undo {
  const before = gmail.get().muted;
  gmail.set((s) => {
    s.muted = muted
      ? [...new Set([...s.muted, ...threadIds])]
      : s.muted.filter((id) => !threadIds.includes(id));
  });
  const undo = muted ? archive(threadIds) : moveToInbox(threadIds);
  return () => {
    gmail.set((s) => void (s.muted = before));
    undo();
  };
}

export const setBlocked = (accountId: Id, address: string, blocked: boolean): void => {
  const others = prefsOf(accountId).blocked.filter((a) => a !== address.toLowerCase());
  setPrefs(accountId, { blocked: blocked ? [...others, address.toLowerCase()] : others });
};

/* ------------------------------------------------------- upkeep --------------------------------------------------- */

const KEEP = 30 * DAY;
/** The bin and spam empty themselves after 30 days. */
export function emptyOldMail(now: Ms): void {
  const old = (item: Email): boolean =>
    (item.folder === 'trash' || item.folder === 'spam') && now - (item.trashedAt ?? item.at) > KEEP;
  if (mail.get().items.some(old)) deleteForever(old);
}

export const startActions = (): Unsubscribe[] => [
  onTask('gmail.unsnooze', ({ threadId }, task) => {
    const items = mail.get().items.filter((item) => item.threadId === threadId && item.snoozedUntil);
    if (!items.length) return;
    change([threadId], (item) => {
      if (!item.snoozedUntil) return;
      delete item.snoozedUntil;
      if (item.folder === 'archive') item.folder = 'inbox';
      item.resurfacedAt = task.at;
    });
    const newest = [...items].sort((a, b) => b.at - a.at)[0];
    change(
      [threadId],
      (item) => void (item.read = false),
      ({ id }) => id === newest.id
    );
    notify({
      appId: 'gmail',
      title: newest.from.name || newest.from.email,
      body: newest.subject || '(no subject)',
      path: `/thread/${threadId}`,
      group: `mail:${threadId}`,
      at: task.at
    });
  })
];
