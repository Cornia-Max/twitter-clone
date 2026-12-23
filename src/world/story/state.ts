import { createSlice } from '@/kernel/slice';
import type { Id, Ms } from '@/contracts/common';
import type { SaidModel } from '@/contracts/race';
import type { ProofKind } from './marks';

/** Who knows it, as the player says. '' leaves it to their words. */
export type Known = 'everybody' | 'involved' | 'me' | 'picked';

/** One plain sentence of what is true. `of`: the one it is about from the inside; '' is the matter itself. */
export interface Fact {
  id: Id;
  text: string;
  of: string;
}

export interface Party {
  name: string;
  kind: 'person' | 'organisation' | 'player';
  /** Exists in reality: whatever is said in this name is marked. */
  real: boolean;
  /** Whether they know it while it is not public. The one it is used against rarely does. */
  knows: boolean;
  /** In a house: whose work it is, 'legal, public sector sales'. Only they know, and whoever leads it. */
  who: string;
  /** Set when somebody of this world was found behind the name. */
  actorId?: Id;
  handle?: string;
}

export interface Proof {
  id: Id;
  at: Ms;
  name: string;
  volume: string;
  path: string;
  /** Written here by Claude, or brought along by the player and never changed. */
  made: 'here' | 'brought';
  kind?: ProofKind;
  /** The words of one written here, with their marks: the file is made from them. */
  text?: string;
  /** The same page as a drawn picture, for places that take no files. */
  picture?: string;
}

/** What came of it that no headline tells: an answer of the accused, a reporter who gave up. */
export interface Came {
  at: Ms;
  text: string;
  open?: { app: string; path: string };
}

export interface Story {
  id: Id;
  /** When the player said so. */
  at: Ms;
  title: string;
  /** The player's own words, the additions below. */
  words: { at: Ms; text: string }[];
  since: Ms;
  /** Only the month or the year is known. */
  sinceText: string;
  known: Known;
  picked: { id: Id; name: string }[];
  facts: Fact[];
  parties: Party[];
  /** Somebody invented who saw it with their own eyes, for matters nobody outside knows. */
  witness?: { actorId: Id; name: string };
  /** Words that come up when people talk about it, small letters. */
  calls: string[];
  /** 0 a private trifle .. 1 the front page. */
  size: number;
  /** Somebody is accused of something in it. */
  accuses?: boolean;
  /** War, an attack, an outbreak: told with the mark in the headline, never in the name of a real newsroom. */
  grave: boolean;
  proof: Proof[];
  came: Came[];
  /** The memory of the world has it as well: that is how those who know can give it away. */
  entryId?: Id;
  /** Everybody could read it since then. */
  outAt?: Ms;
  /** Known to everybody, and they only heard of it on this day, however long it has been so. */
  newsAt?: Ms;
  headlineIds: Id[];
  /** What it says about AI models, for the day on which everybody knows it. */
  models?: SaidModel[];
  /** Over since then: it was so. */
  endedAt?: Ms;
  /** It never happened. */
  goneAt?: Ms;
}

/** What Claude has understood and the player has not confirmed yet. */
export interface Reading {
  title: string;
  since: Ms;
  sinceText: string;
  known: Known;
  facts: Fact[];
  parties: Party[];
  witness?: { name: string; job: string; city?: string };
  calls: string[];
  size: number;
  accuses: boolean;
  grave: boolean;
  /** People only hear of it now, also when it has been so for a year. Missing in readings from before there was this. */
  news?: boolean;
  /** What stays with those who count it, with the way there. */
  counted: Counted[];
  /** AI models of labs that are out, cost something else or are gone because of it. */
  models?: SaidModel[];
}
export type Counted = 'money' | 'machines' | 'ownership' | 'models' | 'users';

export interface Draft {
  text: string;
  /** '2026-10', '2026-10-14' or ''. */
  since: string;
  known: Known | '';
  picked: { id: Id; name: string }[];
  /** Files that go with it, as vfs addresses. */
  files: { name: string; volume: string; path: string }[];
  /** The story it is added to. */
  storyId?: Id;
  /** The one question that was asked, and what the player tapped. */
  asked?: { question: string; answer: string };
}
export const EMPTY: Draft = { text: '', since: '', known: '', picked: [], files: [] };

/** A reporter who took something the player brought them seriously. */
export interface Tip {
  id: Id;
  at: Ms;
  reporterId: Id;
  /** What is claimed. */
  claim: string;
  storyId?: Id;
  threadId?: Id;
  /** What the player showed, as it was read. */
  shown: string;
  /** What they were given is the very file that belongs to it. */
  proven?: boolean;
  /** They wanted to wait for something once. */
  waited?: boolean;
}

export const stories = createSlice(
  'story',
  () => ({
    items: [] as Story[],
    /** What is being written, so that nothing is lost when the page closes. `''` is the field for a new one. */
    drafts: {} as Record<string, Draft>,
    readings: {} as Record<string, Reading>,
    tips: [] as Tip[]
  }),
  {
    compact: (s) => ({
      ...s,
      items: s.items.slice(0, 60),
      tips: s.tips.slice(0, 30)
    })
  }
);

export const storyOf = (id: Id | undefined): Story | undefined =>
  id ? stories.get().items.find((one) => one.id === id) : undefined;

export function editStory(id: Id, change: (story: Story) => void): void {
  stories.set((s) => {
    const story = s.items.find((one) => one.id === id);
    if (story) change(story);
  });
}

/** What stands under nobody's name is the matter itself. The other lines are how it was for one side, and stay with it. */
export const matterOf = (facts: Fact[]): Fact[] => {
  const matter = facts.filter(({ of }) => !of);
  return matter.length ? matter : facts.slice(0, 1);
};

/** Still true, or was until it ended. */
export const holds = (story: Story): boolean => !story.goneAt;
/** Anybody could know it. */
export const isOut = (story: Story): boolean => story.known === 'everybody' || !!story.outAt;
