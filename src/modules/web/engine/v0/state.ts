import { createSlice } from '@/kernel/slice';
import type { Id, Ms } from '@/contracts/common';
import type { Kit, Look, SiteInfo } from './kit';

export interface Step {
  id: Id;
  kind: 'think' | 'file' | 'connect' | 'build' | 'look' | 'repair';
  label: string;
  path?: string;
  state: 'run' | 'done' | 'fail';
}

export type Trouble =
  'no_key' | 'budget' | 'network' | 'refused' | 'reload' | 'stopped' | 'broken' | 'credits' | 'other';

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
}

export const v0 = createSlice('v0', () => ({
  chats: {} as Record<Id, Chat>
}));

/** What is being written right now. Gone with the page. */
export const live = createSlice(
  'v0live',
  () => ({ byChat: {} as Record<Id, { words: string; path?: string; code?: string }> }),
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
export const historyOf = (chatId: Id): string => `v0h_${chatId}`;
