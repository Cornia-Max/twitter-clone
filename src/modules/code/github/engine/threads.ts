import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { fullNameOf, github, patchRepo, patchThread, tell, threads } from './state';
import type { CloseReason, Person, PullInfo, RepoKey, Thread, ThreadEvent } from './types';
import type { Ms } from '@/contracts/common';

export const threadId = (key: RepoKey, num: number): string => `${key}#${num}`;
export const pathOf = ({ repo, num, kind }: Thread): string => {
  const known = github.get().repos[repo];
  return `/${known ? fullNameOf(known) : repo}/${kind === 'pull' ? 'pull' : 'issues'}/${num}`;
};
const isPlayer = (person: Person): boolean => person.provenance === 'player';

/** Tells the player about what somebody else did in a thread of theirs. */
function announce(thread: Thread, author: Person, title: string, reason: string, at: Ms): void {
  const repo = github.get().repos[thread.repo];
  if (isPlayer(author) || (repo && !repo.accountId)) return;
  tell({
    title: thread.title,
    body: title,
    repo: repo ? fullNameOf(repo) : thread.repo,
    num: thread.num,
    path: pathOf(thread),
    kind: thread.kind,
    reason,
    at
  });
}

export function openThread(input: {
  repo: RepoKey;
  /** For threads on repositories that are only mirrored here. */
  num?: number;
  title: string;
  text: string;
  author: Person;
  labels?: string[];
  pull?: PullInfo;
  at?: Ms;
}): Thread {
  const { repo, title, text, author, labels = [], pull, at = clock.now() } = input;
  const num = input.num ?? github.get().repos[repo].nextNumber;
  const thread: Thread = {
    id: threadId(repo, num),
    repo,
    num,
    kind: pull ? 'pull' : 'issue',
    title: title.trim().slice(0, 256),
    author,
    at,
    updatedAt: at,
    state: 'open',
    labels,
    assigned: false,
    events: [{ id: newId('ghe'), kind: 'comment', author, text: text.trim(), at }],
    pull
  };
  patchRepo(repo, (r) => void (r.nextNumber = num + 1));
  threads.set((s) => void (s.byId[thread.id] = thread));
  announce(
    thread,
    author,
    `${author.login} opened ${pull ? 'a pull request' : 'an issue'}: ${thread.title}`,
    'subscribed',
    at
  );
  return thread;
}

export function addEvent(
  id: string,
  event: Omit<ThreadEvent, 'id' | 'at'> & { at?: Ms }
): ThreadEvent | null {
  const thread = threads.get().byId[id];
  if (!thread) return null;
  const full: ThreadEvent = { ...event, id: newId('ghe'), at: event.at ?? clock.now() };
  patchThread(id, (t) => {
    // Something said while the world was closed belongs before what came later.
    const later = t.events.findIndex((e, i) => i > 0 && e.at > full.at);
    if (later < 0) t.events.push(full);
    else t.events.splice(later, 0, full);
    t.updatedAt = Math.max(t.updatedAt, full.at);
  });
  const { author, text = '' } = full;
  if (full.kind === 'comment' || full.kind === 'reviewed')
    announce(thread, author, `${author.login}: ${text.slice(0, 160)}`, 'comment', full.at);
  if (full.kind === 'approved' || full.kind === 'changes_requested')
    announce(thread, author, `${author.login} reviewed the changes`, 'review', full.at);
  return full;
}

export function setState(
  id: string,
  state: 'open' | 'closed',
  by: Person,
  options: { reason?: CloseReason; at?: Ms } = {}
): void {
  const thread = threads.get().byId[id];
  if (!thread || thread.state === state || thread.state === 'merged') return;
  const at = options.at ?? clock.now();
  const reason = state === 'closed' && thread.kind === 'issue' ? (options.reason ?? 'completed') : undefined;
  addEvent(id, { kind: state === 'closed' ? 'closed' : 'reopened', author: by, reason, at });
  patchThread(id, (t) => {
    t.state = state;
    t.reason = reason;
    t.closedAt = state === 'closed' ? at : undefined;
  });
  announce(thread, by, `${by.login} ${state === 'closed' ? 'closed' : 'reopened'} this`, 'state_change', at);
}

export function setLabels(id: string, labels: string[], by: Person): void {
  const thread = threads.get().byId[id];
  if (!thread) return;
  for (const name of labels)
    if (!thread.labels.includes(name)) addEvent(id, { kind: 'labeled', author: by, text: name });
  for (const name of thread.labels)
    if (!labels.includes(name)) addEvent(id, { kind: 'unlabeled', author: by, text: name });
  patchThread(id, (t) => void (t.labels = labels));
}

export function renameThread(id: string, title: string, by: Person): void {
  const thread = threads.get().byId[id];
  const next = title.trim();
  if (!thread || !next || thread.title === next) return;
  addEvent(id, { kind: 'renamed', author: by, text: thread.title, to: next });
  patchThread(id, (t) => void (t.title = next));
}

export function react(id: string, eventId: string, emoji: string, login: string): void {
  patchThread(id, (t) => {
    const event = t.events.find((e) => e.id === eventId);
    if (!event) return;
    const all = (event.reactions ??= {});
    const who = all[emoji] ?? [];
    const next = who.includes(login) ? who.filter((name) => name !== login) : [...who, login];
    if (next.length) all[emoji] = next;
    else delete all[emoji];
  });
}

export const commentCount = ({ events }: Thread): number =>
  events.filter(({ kind }) => kind === 'comment' || kind === 'reviewed').length - 1;

const CLOSES = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s*:?\s+#(\d+)\b/gi;
export const closedBy = (text: string): number[] => [
  ...new Set([...text.matchAll(CLOSES)].map(([, num]) => Number(num)))
];
/** "Fixes #12" in what reached the default branch. */
export function closeMentioned(key: RepoKey, text: string, by: Person, sha: string, at = clock.now()): void {
  for (const num of closedBy(text)) {
    const thread = threads.get().byId[threadId(key, num)];
    if (thread?.kind !== 'issue' || thread.state !== 'open') continue;
    addEvent(thread.id, { kind: 'closed', author: by, reason: 'completed', sha, at });
    patchThread(thread.id, (t) => {
      t.state = 'closed';
      t.reason = 'completed';
      t.closedAt = at;
    });
  }
}
