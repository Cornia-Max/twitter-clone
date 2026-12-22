import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { createSlice } from '@/kernel/slice';
import { createPost, myId, useMyId, XError } from '../../engine';
import { isCreatorPlan, planOf } from './premium';
import type { XPost } from '../../engine';
import type { Id, Ms } from '@/contracts/common';

export interface ArticleDraft {
  id: Id;
  accountId: Id;
  title: string;
  /** Markdown. */
  body: string;
  coverUrl?: string;
  savedAt: Ms;
}
export const articleDrafts = createSlice('x.articles', () => ({ items: {} as Record<Id, ArticleDraft> }));
export const useArticleDrafts = (): ArticleDraft[] => {
  const id = useMyId();
  return articleDrafts
    .use((s) => Object.values(s.items).filter((d) => d.accountId === id))
    .toSorted((a, b) => b.savedAt - a.savedAt);
};
export function newArticle(): Id | null {
  const accountId = myId();
  if (!accountId) return null;
  const id = newId('article');
  articleDrafts.set((s) => void (s.items[id] = { id, accountId, title: '', body: '', savedAt: clock.now() }));
  return id;
}
export const writeArticle = (
  id: Id,
  patch: Partial<Pick<ArticleDraft, 'title' | 'body' | 'coverUrl'>>
): void =>
  articleDrafts.set((s) => {
    if (s.items[id]) Object.assign(s.items[id], patch, { savedAt: clock.now() });
  });
export const discardArticle = (id: Id): void => articleDrafts.set((s) => void delete s.items[id]);

export const wordsIn = (text: string): number => text.match(/[\p{L}\p{N}’']+/gu)?.length ?? 0;
export const readingMinutes = (text: string): number => Math.max(1, Math.round(wordsIn(text) / 230));

export function publishArticle(id: Id, text = ''): XPost {
  const draft = articleDrafts.get().items[id];
  if (!draft) throw new XError('This draft no longer exists.');
  if (!isCreatorPlan(planOf(draft.accountId))) throw new XError('Articles are part of Premium.');
  if (!draft.title.trim()) throw new XError('Give your article a title.');
  if (wordsIn(draft.body) < 20) throw new XError('Your article is too short to publish.');
  const { title, body, coverUrl } = draft;
  const post = createPost(
    { text, article: { title: title.trim(), body: body.trim(), coverUrl } },
    draft.accountId
  );
  discardArticle(id);
  return post;
}
