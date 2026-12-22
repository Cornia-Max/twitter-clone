import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { deliverEmail, notify } from '@/world/comms';
import { hub, pathOf, repos, tell, threads, typeOf } from './state';
import { owns } from './me';
import type { Ms } from '@/contracts/common';
import type { HubDiscussion } from '@/contracts/hub';
import type { Person, RepoKey, Thread, ThreadEvent } from './types';

/** Address of the repo behind a key, whether it is ours or a real one. */
export const repoIdOf = (key: RepoKey): string =>
  repos.get().byKey[key]?.id ?? key.slice(key.indexOf(':') + 1);
export const threadPath = (thread: Pick<Thread, 'key' | 'num'> & { repoId?: string }): string =>
  `${pathOf(typeOf(thread.key), thread.repoId ?? repoIdOf(thread.key))}/discussions/${thread.num}`;

const nextNum = (key: RepoKey, atLeast = 1): number =>
  Math.max(
    atLeast,
    1 +
      Math.max(
        0,
        ...Object.values(threads.get().byId)
          .filter((t) => t.key === key)
          .map(({ num }) => num)
      )
  );

export function openThread(input: {
  key: RepoKey;
  title: string;
  text: string;
  author: Person;
  patch?: Thread['patch'];
  at?: Ms;
  /** Numbers already taken on the real repo. */
  after?: number;
}): Thread {
  const at = input.at ?? clock.now();
  const thread: Thread = {
    id: newId('hfd'),
    key: input.key,
    num: nextNum(input.key, (input.after ?? 0) + 1),
    title: input.title.trim().slice(0, 200),
    author: input.author,
    pull: !!input.patch,
    status: 'open',
    createdAt: at,
    patch: input.patch,
    events: input.text.trim()
      ? [{ id: newId('hfe'), at, author: input.author, kind: 'comment', text: input.text.trim() }]
      : []
  };
  threads.set((s) => void (s.byId[thread.id] = thread));
  if (input.author.provenance !== 'player' && owns(repoIdOf(input.key).split('/')[0]))
    alert(thread, input.text, input.author, at);
  return thread;
}

export function addEvent(threadId: string, event: Omit<ThreadEvent, 'id' | 'at'> & { at?: Ms }): void {
  const at = event.at ?? clock.now();
  threads.set((s) => void s.byId[threadId]?.events.push({ ...event, id: newId('hfe'), at }));
  const thread = threads.get().byId[threadId];
  if (thread && event.kind === 'comment' && event.author.provenance !== 'player' && concernsPlayer(thread))
    alert(thread, event.text, event.author, at);
}

const concernsPlayer = (thread: Thread): boolean =>
  owns(repoIdOf(thread.key).split('/')[0]) ||
  thread.events.some(({ author }) => author.provenance === 'player');

export function setStatus(
  threadId: string,
  status: Thread['status'],
  author: Person,
  at = clock.now()
): void {
  threads.set((s) => {
    const thread = s.byId[threadId];
    if (thread) thread.status = status;
  });
  addEvent(threadId, { kind: 'status', author, text: status, at });
}

export function retitle(threadId: string, title: string, author: Person): void {
  const old = threads.get().byId[threadId]?.title;
  if (!old || !title.trim() || old === title.trim()) return;
  threads.set((s) => void (s.byId[threadId].title = title.trim().slice(0, 200)));
  addEvent(threadId, { kind: 'title', author, text: `${old}\n${title.trim()}` });
}

export function setPinned(threadId: string, pinned: boolean, author: Person): void {
  threads.set((s) => {
    const thread = s.byId[threadId];
    if (pinned) for (const other of Object.values(s.byId)) if (other.key === thread.key) other.pinned = false;
    thread.pinned = pinned;
  });
  addEvent(threadId, { kind: 'pin', author, text: pinned ? 'pinned' : 'unpinned' });
}

export function setLocked(threadId: string, locked: boolean, author: Person): void {
  threads.set((s) => void (s.byId[threadId].locked = locked));
  addEvent(threadId, { kind: 'lock', author, text: locked ? 'locked' : 'unlocked' });
}

export const editEvent = (threadId: string, eventId: string, text: string | null): void =>
  threads.set((s) => {
    const event = s.byId[threadId]?.events.find(({ id }) => id === eventId);
    if (!event) return;
    if (text === null) event.hidden = !event.hidden;
    else {
      event.text = text;
      event.editedAt = clock.now();
    }
  });

export const react = (threadId: string, eventId: string, emoji: string, who: string): void =>
  threads.set((s) => {
    const event = s.byId[threadId]?.events.find(({ id }) => id === eventId);
    if (!event) return;
    const list = ((event.reactions ??= {})[emoji] ??= []);
    if (list.includes(who)) {
      event.reactions[emoji] = list.filter((name) => name !== who);
      if (!event.reactions[emoji].length) delete event.reactions[emoji];
    } else list.push(who);
  });

/** The words of a comment without its Markdown, for the one or two lines of a notification. */
const plain = (text: string): string =>
  text
    .replace(/^\s*(```|~~~).*$/gm, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s*(#{1,6}|>)\s+/gm, '')
    .replace(/\*\*|`/g, '')
    .replace(/\s+/g, ' ')
    .trim();

function alert(thread: Thread, text: string, author: Person, at: Ms): void {
  const path = threadPath(thread);
  const id = repoIdOf(thread.key);
  const title = `[${id}] ${thread.title}`;
  tell({ title, text: `${author.name}: ${plain(text).slice(0, 200)}`, path, at });
  notify({
    appId: 'huggingface',
    title: `${author.name} · ${id}`,
    body: plain(text).slice(0, 160) || thread.title,
    path,
    avatarUrl: author.avatarUrl,
    group: `hf:${thread.id}`,
    at
  });
  if (hub.get().watchMails)
    deliverEmail({
      from: { name: author.name, email: 'notifications@huggingface.co' },
      brand: 'huggingface',
      subject: `[${id}] ${thread.title} (${thread.pull ? 'PR' : 'Discussion'} #${thread.num})`,
      text: `${text}\n\n--\nReply on Hugging Face: https://huggingface.co${path}\nYou received this because you are watching ${id}. Change it at https://huggingface.co/settings/notifications`,
      category: 'updates',
      provenance: author.provenance === 'simulated' ? 'simulated' : 'fictional',
      at
    });
}

export const asDiscussion = (thread: Thread): HubDiscussion => ({
  repoId: repoIdOf(thread.key),
  type: typeOf(thread.key),
  num: thread.num,
  title: thread.title,
  author: thread.author.name,
  provenance: thread.author.provenance,
  isPullRequest: thread.pull,
  status: thread.status,
  createdAt: thread.createdAt,
  path: threadPath(thread),
  comments: thread.events
    .filter(({ kind, hidden }) => kind === 'comment' && !hidden)
    .map(({ author, text, at }) => ({ author: author.name, provenance: author.provenance, text, at }))
});
