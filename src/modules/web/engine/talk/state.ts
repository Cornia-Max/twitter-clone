import { createSlice } from '@/kernel/slice';
import type { Id, Ms } from '@/contracts/common';

/** One comment on a site of the player. Names of invented people, or the owner. */
export interface SiteComment {
  id: Id;
  /** Absent for the owner. */
  actorId?: Id;
  name: string;
  text: string;
  at: Ms;
  /** The comment it answers. */
  to?: Id;
  owner?: boolean;
  pinned?: boolean;
  /** Only the owner still sees it. */
  hidden?: boolean;
  smiles: Smiles;
}

/** Who tapped what: every number can be opened. */
export type Smiles = Record<string, { id: Id; name: string }[]>;

/** The comments that belong to one update, or to one page. */
export interface SiteThread {
  key: string;
  projectId: Id;
  path: string;
  /** The name the code gives it: one page can carry several updates, each with comments of its own. */
  name: string;
  title: string;
  /** What stands around the box: that is what people talk about. */
  about: string;
  /** What was added to it since people last looked. */
  news?: string;
  at: Ms;
  comments: SiteComment[];
  smiles: Smiles;
  /** Counts every change, so that an open page knows when to draw again. */
  rev: number;
}

export const siteTalk = createSlice(
  'web_talk',
  () => ({
    threads: {} as Record<string, SiteThread>,
    /** Sites whose owner has switched comments off. */
    off: {} as Record<Id, true>,
    banned: {} as Record<Id, { id: Id; name: string; at: Ms }[]>,
    /** Pages with a comment form of the site's own, by project: what visitors use there. */
    forms: {} as Record<Id, { path: string; at: Ms; text: string; broken?: string }[]>
  }),
  {
    compact: (s) => ({
      ...s,
      threads: Object.fromEntries(
        Object.entries(s.threads)
          .sort(([, a], [, b]) => latest(b) - latest(a))
          .slice(0, 80)
          .map(([key, thread]) => [
            key,
            { ...thread, about: thread.about.slice(0, 3000), comments: thread.comments.slice(-200) }
          ])
      )
    })
  }
);

const latest = ({ at, comments }: SiteThread): Ms => Math.max(at, comments.at(-1)?.at ?? 0);

export const threadKey = (projectId: Id, path: string, name: string): string =>
  `${projectId}|${path}|${name}`;
export const threadAt = (key: string): SiteThread | undefined => siteTalk.get().threads[key];

export function editThread(key: string, edit: (thread: SiteThread) => void): void {
  siteTalk.set((s) => {
    const thread = s.threads[key];
    if (!thread) return;
    edit(thread);
    thread.rev++;
  });
}

/** What visitors can see of it. */
export const visible = ({ comments }: SiteThread): SiteComment[] => {
  const gone = new Set(comments.filter(({ hidden }) => hidden).map(({ id }) => id));
  return comments.filter(({ hidden, to }) => !hidden && !(to && gone.has(to)));
};
