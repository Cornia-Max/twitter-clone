import { chaos } from '@/kernel/rng';
import { createSlice } from '@/kernel/slice';
import type { Id, Ms } from '@/contracts/common';
import type { SimArticle } from '@/contracts/press';

export interface Comment {
  id: Id;
  /** A seed of an invented reader; absent for the player. */
  seed?: string;
  name: string;
  text: string;
  at: Ms;
  likes: number;
  replyTo?: Id;
}

export interface Article extends SimArticle {
  kind: 'article' | 'brief';
  comments: Comment[];
  /** Has had its round of readers' comments. */
  discussed?: boolean;
}

/** A story a newsroom is working on. */
export interface Story {
  id: Id;
  /** An id of an outlet of this world, or the domain of a real news organisation. */
  outlet: string;
  headlineId?: Id;
  authorId?: Id;
  title: string;
  facts: string;
  angle: string;
  kind: 'article' | 'brief';
  importance: number;
  stage: 'asked' | 'writing' | 'published' | 'spiked';
  startedAt: Ms;
  /** What the player was asked, by when, and what came back. */
  question?: string;
  deadline?: Ms;
  threadId?: Id;
  answers: { at: Ms; text: string }[];
  articleId?: Id;
  /** What the reporter misread in a hurry; `facts` are their notes. Nobody there knows until somebody points it out. */
  slip?: string;
}

export const press = createSlice(
  'chrome_press',
  () => ({
    /** Makes the staff of the newsrooms the people of this world. */
    seed: Math.floor(chaos.next() * 1e9).toString(36),
    /** Headlines no editor has looked at yet. */
    inbox: [] as Id[],
    /** Newest first. */
    stories: [] as Story[],
    articles: [] as Article[]
  }),
  {
    compact: (s) => ({
      ...s,
      inbox: s.inbox.slice(-60),
      stories: s.stories.slice(0, 150),
      articles: s.articles.slice(0, 400)
    })
  }
);

export const storyById = (id: Id): Story | undefined => press.get().stories.find((story) => story.id === id);
export const articleById = (id: Id): Article | undefined => press.get().articles.find((a) => a.id === id);

export function changeStory(id: Id, edit: (story: Story) => void): void {
  press.set((s) => {
    const story = s.stories.find((one) => one.id === id);
    if (story) edit(story);
  });
}
export function changeArticle(id: Id, edit: (article: Article) => void): void {
  press.set((s) => {
    const article = s.articles.find((one) => one.id === id);
    if (article) edit(article);
  });
}
