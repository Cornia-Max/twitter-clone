import { newId } from '@/kernel/ids';
import { getHub, getHubText } from '../data/client';
import { apiOf, time } from '../data/api';
import { parsePatch } from './patch';
import { realName, textNow } from './real';
import { pathOf, threads, typeOf } from './state';
import type { ApiThread } from '../data/api';
import type { FileDiff } from './patch';
import type { Person, RepoKey, Thread, ThreadEvent } from './types';

const LINES: Record<string, ThreadEvent['kind']> = {
  comment: 'comment',
  'status-change': 'status',
  'title-change': 'title',
  'pinning-change': 'pin',
  'locking-change': 'lock',
  commit: 'commit'
};

/** The file as the pull request wants it, or null when it does not fit on the text of today. */
function applied(text: string, { hunks, kind }: FileDiff): string | null {
  const lines = text.split('\n');
  if (kind === 'added') lines.length = 0;
  let moved = 0;
  for (const { lines: change } of hunks) {
    const old = change.filter((line) => line.kind !== 'added');
    const start = Math.max(0, (old[0]?.before ?? change[0]?.after ?? 1) - 1 + moved);
    if (old.some((line, i) => (lines[start + i] ?? '').trimEnd() !== line.text.trimEnd())) return null;
    const next = change.filter((line) => line.kind !== 'removed').map((line) => line.text);
    lines.splice(start, old.length, ...next);
    moved += next.length - old.length;
  }
  return lines.join('\n') + (kind === 'added' ? '\n' : '');
}

/** What a real pull request would change. A text when it cannot be done here. */
export async function patchOf(key: RepoKey, num: number): Promise<NonNullable<Thread['patch']> | string> {
  const { text } = await getHubText(`${pathOf(typeOf(key), realName(key))}/discussions/${num}/files.diff`);
  if (text === null) return 'the Hub does not serve the changes of this pull request any more';
  const files = parsePatch(text);
  if (!files.length) return 'there is nothing left to change: the files are like this already';
  const patch: NonNullable<Thread['patch']> = [];
  for (const file of files) {
    if (file.binary || file.kind === 'deleted' || file.kind === 'renamed')
      return `it touches ${file.path} in a way that is not text`;
    const before = file.kind === 'added' ? '' : await textNow(key, file.path);
    const after = before === null ? null : applied(before, file);
    if (after === null) return `it has merge conflicts in ${file.path}`;
    patch.push({ path: file.path, before: before ?? '', after });
  }
  return patch;
}

/**
 * A conversation of the real Hub goes on here once somebody of the house touches it. What real people wrote in it stays
 * theirs, word for word; nobody writes for them afterwards.
 */
export async function adopt(key: RepoKey, num: number): Promise<Thread | null> {
  const known = (): Thread | undefined =>
    Object.values(threads.get().byId).find((thread) => thread.key === key && thread.num === num);
  const here = known();
  if (here) return here;
  const { data } = await getHub<ApiThread>(`${apiOf(typeOf(key), realName(key))}/discussions/${num}`);
  if (!data) return null;
  const person = (author?: { name?: string; avatarUrl?: string }): Person => ({
    name: author?.name ?? 'deleted',
    avatarUrl: author?.avatarUrl,
    provenance: 'mirrored'
  });
  const thread: Thread = {
    id: newId('hfd'),
    key,
    num,
    title: data.title,
    author: person(data.author),
    pull: !!data.isPullRequest,
    real: true,
    status: data.status === 'merged' || data.status === 'closed' ? data.status : 'open',
    ...(data.pinned && { pinned: true }),
    ...(data.locked && { locked: true }),
    createdAt: time(data.createdAt),
    events: (data.events ?? []).flatMap((event) => {
      const kind = LINES[event.type];
      const { data: said } = event;
      if (!kind) return [];
      return [
        {
          id: newId('hfe'),
          at: time(event.createdAt),
          author: person(event.author),
          kind,
          text:
            kind === 'comment'
              ? (said?.latest?.raw ?? '')
              : kind === 'status'
                ? (said?.status ?? 'open')
                : kind === 'title'
                  ? `${said?.from ?? ''}\n${said?.to ?? ''}`
                  : kind === 'pin'
                    ? 'pinned'
                    : kind === 'commit'
                      ? (said?.oid ?? '')
                      : 'locked',
          ...(said?.hidden && { hidden: true }),
          ...(said?.reactions?.length && {
            reactions: Object.fromEntries(said.reactions.map(({ reaction, users }) => [reaction, users]))
          })
        }
      ];
    })
  };
  if (thread.pull && thread.status === 'open') {
    const patch = await patchOf(key, num);
    if (typeof patch !== 'string') thread.patch = patch;
  }
  const meanwhile = known();
  if (meanwhile) return meanwhile;
  threads.set((s) => void (s.byId[thread.id] = thread));
  return thread;
}
