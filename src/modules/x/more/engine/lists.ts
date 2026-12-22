import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { createSlice } from '@/kernel/slice';
import { accountById, isSubscriber, myId, openProfile, useMyId } from '../../engine';
import { isOut, posts } from '../../engine/state';
import type { ActResult } from '../../engine';
import type { Id, Ms } from '@/contracts/common';

export interface XList {
  id: Id;
  ownerId: Id;
  name: string;
  description: string;
  private: boolean;
  bannerUrl?: string;
  memberIds: Id[];
  /** On the home screen as a tab. */
  pinned: boolean;
  createdAt: Ms;
}
export const lists = createSlice('x.lists', () => ({ items: {} as Record<Id, XList> }));
export const useLists = (ownerId?: Id): XList[] => {
  const mine = useMyId();
  const owner = ownerId ?? mine;
  return lists
    .use((s) => Object.values(s.items).filter((l) => l.ownerId === owner && (!l.private || owner === mine)))
    .toSorted((a, b) => b.createdAt - a.createdAt);
};
export const listOf = (id: Id): XList | undefined => lists.get().items[id];

export function saveList(
  form: Pick<XList, 'name' | 'description' | 'private' | 'bannerUrl'>,
  id?: Id
): Id | null {
  const ownerId = myId();
  if (!ownerId || !form.name.trim()) return null;
  const known = id ? listOf(id) : undefined;
  const list: XList = {
    ...(known ?? { id: newId('list'), ownerId, memberIds: [], pinned: false, createdAt: clock.now() }),
    ...form,
    name: form.name.trim().slice(0, 25),
    description: form.description.trim().slice(0, 100)
  };
  lists.set((s) => void (s.items[list.id] = list));
  return list.id;
}
export const deleteList = (id: Id): void => lists.set((s) => void delete s.items[id]);
export const pinList = (id: Id, pinned: boolean): void =>
  lists.set((s) => void (s.items[id] && (s.items[id].pinned = pinned)));
export function toggleMember(id: Id, accountId: Id): void {
  lists.set((s) => {
    const list = s.items[id];
    if (!list) return;
    list.memberIds = list.memberIds.includes(accountId)
      ? list.memberIds.filter((m) => m !== accountId)
      : [accountId, ...list.memberIds];
  });
}

/** Newest posts of the members, without their answers to others. */
export function listPosts(memberIds: Id[], now = clock.now()): Id[] {
  const wanted = new Set(memberIds);
  return Object.values(posts.get().byId)
    .filter((p) => wanted.has(p.authorId) && !p.communityId && isOut(p, now) && p.status === 'live')
    .filter((p) => !p.replyToId || posts.get().byId[p.replyToId]?.authorId === p.authorId)
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 300)
    .map(({ id }) => id);
}
/** Brings the timelines of the members up to date, one after the other. */
export async function refreshList(memberIds: Id[]): Promise<void> {
  for (const id of memberIds.slice(0, 25)) {
    const account = accountById(id);
    if (account && !account.isPlayer) await openProfile(account.handle).catch(() => null);
  }
}

/* -------------------------------------------------- bookmark folders ---------------------------------------------- */

export interface Folder {
  id: Id;
  accountId: Id;
  name: string;
  postIds: Id[];
  createdAt: Ms;
}
export const folders = createSlice('x.bookmarkFolders', () => ({ items: {} as Record<Id, Folder> }));
export const useFolders = (): Folder[] => {
  const id = useMyId();
  return folders
    .use((s) => Object.values(s.items).filter((f) => f.accountId === id))
    .toSorted((a, b) => a.name.localeCompare(b.name));
};
export function createFolder(name: string): ActResult & { id?: Id } {
  const accountId = myId();
  if (!accountId || !name.trim()) return { ok: false, message: 'Give the folder a name.' };
  if (!isSubscriber(accountId)) return { ok: false, message: 'Bookmark folders are part of Premium.' };
  const id = newId('folder');
  folders.set(
    (s) =>
      void (s.items[id] = {
        id,
        accountId,
        name: name.trim().slice(0, 25),
        postIds: [],
        createdAt: clock.now()
      })
  );
  return { ok: true, id };
}
export const renameFolder = (id: Id, name: string): void =>
  folders.set((s) => void (s.items[id] && name.trim() && (s.items[id].name = name.trim().slice(0, 25))));
export const deleteFolder = (id: Id): void => folders.set((s) => void delete s.items[id]);
/** A post lives in one folder at a time. */
export const moveToFolder = (postId: Id, folderId: Id | null): void =>
  folders.set((s) => {
    for (const folder of Object.values(s.items).filter(({ accountId }) => accountId === myId()))
      folder.postIds = folder.postIds.filter((id) => id !== postId);
    if (folderId) s.items[folderId]?.postIds.unshift(postId);
  });
/** Changes whenever one of the lists would show something else. */
export const membersKey = (all: XList[]): string =>
  all.map(({ id, name, memberIds }) => `${id}:${name}:${memberIds.join()}`).join('|');
