import { clock, DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { createSlice } from '@/kernel/slice';
import { currentAccount, useAccount } from '@/world/accounts';
import { PRODUCTS } from './products';
import type { Id, MediaItem, Ms } from '@/contracts/common';
import type { ProductId } from './products';

export interface ChatFile {
  id: Id;
  name: string;
  mime: string;
  sizeBytes: number;
  url: string;
  /** What is written in it, for text files. */
  text?: string;
}
export interface Source {
  title: string;
  url: string;
  site: string;
}
export type Failure = 'no_key' | 'budget' | 'overloaded' | 'refused' | 'network' | 'stopped' | 'limit';

export interface Message {
  id: Id;
  parentId: Id | null;
  role: 'user' | 'assistant';
  text: string;
  at: Ms;
  modelId?: string;
  files?: ChatFile[];
  /** Said aloud in voice mode, and the answer is read out. */
  spoken?: boolean;
  thoughtMs?: Ms;
  searched?: { query: string; sources: Source[] };
  picture?: MediaItem;
  failed?: Failure;
  rating?: 'up' | 'down';
}
export interface Chat {
  id: Id;
  title: string;
  createdAt: Ms;
  updatedAt: Ms;
  modelId?: string;
  projectId?: Id;
  pinned?: boolean;
  /** Not in the history and gone when it is left. */
  temporary?: boolean;
  messages: Record<Id, Message>;
  /** Last message of the branch on screen. */
  leaf: Id | null;
  sharedAt?: Ms;
}
export interface Project {
  id: Id;
  name: string;
  description: string;
  instructions: string;
  files: ChatFile[];
  createdAt: Ms;
}
export interface Prefs {
  theme: 'system' | 'light' | 'dark';
  /** What it should know and keep to in every chat. */
  about: string;
  nickname: string;
  style: string;
  webSearch: boolean;
  thinking: 'instant' | 'medium' | 'high';
  modelId?: string;
  artifacts: boolean;
  /** Features the lab added in this world that are switched on, by id. Missing in older worlds. */
  on?: string[];
}
export interface Desk {
  chats: Record<Id, Chat>;
  projects: Record<Id, Project>;
  prefs: Prefs;
  /** What answers cost at list prices, for the limits of the plan. */
  used: { at: Ms; usd: number }[];
}

export const emptyDesk = (): Desk => ({
  chats: {},
  projects: {},
  used: [],
  prefs: {
    theme: 'system',
    about: '',
    nickname: '',
    style: 'normal',
    webSearch: true,
    thinking: 'medium',
    artifacts: true
  }
});

/** Everything people do in the four chat apps, by login. Nobody signed in is 'guest', whose chats are not kept. */
export const chats = createSlice('ailabs_chats', () => ({ desks: {} as Record<string, Desk> }), {
  compact: (s) => ({
    desks: Object.fromEntries(
      Object.entries(s.desks)
        .filter(([key]) => !key.endsWith(':guest'))
        .map(([key, desk]) => [
          key,
          {
            ...desk,
            used: desk.used.filter(({ at }) => at > clock.now() - 8 * DAY),
            chats: Object.fromEntries(
              Object.entries(desk.chats)
                .filter(([, chat]) => !chat.temporary)
                .sort(([, a], [, b]) => b.updatedAt - a.updatedAt)
                .slice(0, 400)
            )
          }
        ])
    )
  })
});

export interface Live {
  chatId: Id;
  messageId: Id;
  /** The part of the answer that may be shown. */
  text: string;
  phase: 'thinking' | 'searching' | 'drawing' | 'writing';
  query?: string;
  since: Ms;
}
/** Answers that are being written right now. */
export const live = createSlice('ailabs_live', () => ({ byChat: {} as Record<Id, Live> }), {
  persist: false
});

export const deskKey = (product: ProductId, accountId = currentAccount(PRODUCTS[product].id)?.id): string =>
  `${product}:${accountId ?? 'guest'}`;

const BLANK = emptyDesk();
export const deskOf = (key: string): Desk => chats.get().desks[key] ?? BLANK;
export const editDesk = (key: string, change: (desk: Desk) => void): void =>
  chats.set((s) => {
    change((s.desks[key] ??= emptyDesk()));
  });

export function useDesk(product: ProductId): Desk & { key: string } {
  const account = useAccount(PRODUCTS[product].id);
  const key = `${product}:${account?.id ?? 'guest'}`;
  const { desk } = chats.use((s) => ({ desk: s.desks[key] ?? BLANK }));
  return { ...desk, key };
}

/** From the first message to the one on screen. */
export function branch(chat: Pick<Chat, 'messages' | 'leaf'>): Message[] {
  const path: Message[] = [];
  const seen = new Set<Id>();
  for (let id = chat.leaf; id && chat.messages[id] && !seen.has(id); id = chat.messages[id].parentId) {
    seen.add(id);
    path.unshift(chat.messages[id]);
  }
  return path;
}
/** Other versions of the same message: after an edit, or another try at an answer. */
export const versions = (chat: Pick<Chat, 'messages'>, { parentId, role }: Message): Message[] =>
  Object.values(chat.messages)
    .filter((message) => message.parentId === parentId && message.role === role)
    .sort((a, b) => a.at - b.at);
/** The newest end of the conversation that goes through this message. */
export function endOf(chat: Pick<Chat, 'messages'>, from: Id): Id {
  const next = Object.values(chat.messages)
    .filter(({ parentId }) => parentId === from)
    .sort((a, b) => b.at - a.at)[0];
  return next ? endOf(chat, next.id) : from;
}

export function addMessage(
  key: string,
  chatId: Id,
  message: Omit<Message, 'id' | 'at'> & { id?: Id }
): Message {
  const full: Message = { ...message, id: message.id ?? newId('msg'), at: clock.now() };
  editDesk(key, ({ chats: all }) => {
    const chat = all[chatId];
    if (!chat) return;
    chat.messages[full.id] = full;
    chat.leaf = full.id;
    chat.updatedAt = full.at;
  });
  return full;
}

export const setPrefs = (key: string, patch: Partial<Prefs>): void =>
  editDesk(key, ({ prefs }) => void Object.assign(prefs, patch));

export const listed = (desk: Desk, projectId?: Id): Chat[] =>
  Object.values(desk.chats)
    .filter((chat) => !chat.temporary && (projectId === undefined || chat.projectId === projectId))
    .sort((a, b) => Number(b.pinned ?? false) - Number(a.pinned ?? false) || b.updatedAt - a.updatedAt);

/** Chats whose title or text contains the words, with the place where they do. */
export function searchChats(desk: Desk, query: string): { chat: Chat; excerpt: string }[] {
  const wanted = query.trim().toLowerCase();
  if (!wanted) return listed(desk).map((chat) => ({ chat, excerpt: '' }));
  return listed(desk).flatMap((chat) => {
    const hit = Object.values(chat.messages).find(({ text }) => text.toLowerCase().includes(wanted));
    if (!hit) return chat.title.toLowerCase().includes(wanted) ? [{ chat, excerpt: '' }] : [];
    const at = hit.text.toLowerCase().indexOf(wanted);
    return [{ chat, excerpt: hit.text.slice(Math.max(0, at - 40), at + 100).replace(/\s+/g, ' ') }];
  });
}

/** 'Today', 'Yesterday', 'Previous 7 days'… */
export function ageGroup(at: Ms, now: Ms): string {
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  if (at >= midnight) return 'Today';
  if (at >= midnight - 24 * HOUR) return 'Yesterday';
  if (at >= midnight - 7 * DAY) return 'Previous 7 days';
  if (at >= midnight - 30 * DAY) return 'Previous 30 days';
  return new Date(at).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}
