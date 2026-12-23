import { createSlice } from '@/kernel/slice';
import { belongsToPlayer } from '@/world/lookup';
import type { Id, Ms } from '@/contracts/common';
import type { Before } from '../point';
import type { Kit, Look, SiteInfo } from './kit';

export type StepKind =
  | 'think'
  | 'file'
  | 'connect'
  | 'build'
  | 'look'
  | 'repair'
  | 'publish'
  | 'domain'
  | 'setting'
  | 'log'
  | 'pay'
  | 'mail'
  | 'code';

/** How one step is taken back. */
export type Undo = { projectId: Id } & (
  | { do: 'promote'; deploymentId: Id }
  | { do: 'domain'; names: string[] }
  | { do: 'names'; before: Before }
  | { do: 'env'; name: string; value?: string }
  | { do: 'project'; patch: { framework?: string; root?: string } }
  | { do: 'service'; service: string }
  | { do: 'connect'; service: string }
);

export interface Step {
  id: Id;
  kind: StepKind;
  label: string;
  path?: string;
  state: 'run' | 'done' | 'fail';
  undo?: Undo;
  undone?: boolean;
}

/** Something v0 would do, but does not decide alone: one tap does it. */
export interface Offer {
  id: Id;
  action: string;
  args: Record<string, string>;
  /** On the button: 'Buy tidewell.com for $11.25'. */
  label: string;
  note?: string;
  state: 'open' | 'done' | 'gone';
}

/** One thing that was tried with a real request, and what came back. */
export interface Checked {
  what: 'site' | 'domain' | 'certificate' | 'sign-up' | 'payments' | 'mail' | 'database';
  name: string;
  ok: boolean;
  text: string;
}
export interface Outcome {
  /** 'tidewell.com' */
  host: string;
  items: Checked[];
}

export type Trouble =
  | 'no_key'
  | 'budget'
  | 'network'
  | 'refused'
  | 'reload'
  | 'stopped'
  | 'broken'
  | 'credits'
  | 'idle'
  | 'other';

export interface Message {
  id: Id;
  at: Ms;
  by: 'you' | 'v0';
  text: string;
  /** Files in the volume of the chat's attachments. */
  pictures?: { name: string; path: string }[];
  steps?: Step[];
  state?: 'working' | 'done' | 'failed';
  trouble?: { kind: Trouble; text: string };
  version?: number;
  /** The card with the services belongs below this answer. */
  connect?: boolean;
  offers?: Offer[];
  /** What is there now, as tested at the end. */
  outcome?: Outcome;
  /** How long it took and what Claude cost. */
  ms?: Ms;
  usd?: number;
}

export interface Version {
  n: number;
  at: Ms;
  title: string;
  files: number;
}

export interface Chat {
  id: Id;
  /** The Vercel account it belongs to. */
  accountId: Id;
  title: string;
  createdAt: Ms;
  at: Ms;
  messages: Message[];
  versions: Version[];
  /** The version that is in the project now. */
  current?: number;
  projectId?: Id;
  /** Auto-connect as chosen before there was a project. The project keeps it from then on. */
  auto?: boolean;
  site?: SiteInfo;
  look?: Look;
  kits: Kit[];
  /** Host stays the same, so whoever is signed in there stays signed in. */
  preview?: { id: Id; host: string; volume: string; at: Ms };
  /** Why the newest code cannot be shown. */
  broken?: string[];
  starred?: boolean;
  /** Copied from here, not written by v0. */
  from?: string;
  /** The project came from somewhere else: a template, an upload, a repository. Its code keeps its own way. */
  foreign?: boolean;
  /** A repository's files that were changed here and are not pushed yet. */
  touched?: string[];
  /** The version visitors see. */
  published?: number;
  /** Stripe has been asked for live payments, or the person knows what it still wants. */
  applied?: boolean;
  /** The conversation went on in the one of a project. */
  movedTo?: Id;
  /** They began a new one instead: it is not what opens by itself any more. */
  aside?: boolean;
}

export const v0 = createSlice('v0', () => ({
  chats: {} as Record<Id, Chat>
}));

// What they are building is nobody's business out there: the names never become part of a search.
belongsToPlayer('v0', () => Object.values(v0.get().chats).map(({ title }) => title));

/** What is being written right now. Gone with the page. */
export const live = createSlice(
  'v0live',
  () => ({ byChat: {} as Record<Id, { words: string; path?: string; code?: string }> }),
  { persist: false }
);

/** The chat that is open over a page of Vercel. */
export const panel = createSlice(
  'v0panel',
  () => ({ open: false, chatId: undefined as Id | undefined, start: '' }),
  { persist: false }
);

export const chatOf = (id: Id): Chat | undefined => v0.get().chats[id];
export const patchChat = (id: Id, recipe: (chat: Chat) => void): void =>
  v0.set((s) => {
    if (s.chats[id]) recipe(s.chats[id]);
  });
export const patchMessage = (chatId: Id, id: Id, recipe: (message: Message) => void): void =>
  patchChat(chatId, (chat) => {
    const message = chat.messages.find((one) => one.id === id);
    if (message) recipe(message);
  });

export const codeOf = (chatId: Id): string => `v0_${chatId}`;
/** Where v0 works on the code of a repository until it is pushed. */
export const workingCopyOf = (chatId: Id): string => `v0w_${chatId}`;
export const historyOf = (chatId: Id): string => `v0h_${chatId}`;
