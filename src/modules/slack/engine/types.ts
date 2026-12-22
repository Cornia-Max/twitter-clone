import type { Id, MediaItem, Ms, Provenance } from '@/contracts/common';

/** Whoever writes: an actor id, `ME`, or `app:<name>` for a tool that reports something. */
export type UserId = Id;
export const ME = 'me';

export interface Channel {
  id: Id;
  ws: Id;
  /** `dm`: one other person, or a tool. `group`: several people without a name for it. */
  kind: 'channel' | 'dm' | 'group';
  name: string;
  topic?: string;
  purpose?: string;
  private?: boolean;
  /** Everybody in the company is in it. */
  all?: boolean;
  /** Those with a life. The player is not on this list, see `joined`. */
  members: UserId[];
  /** How many more are in it whom nobody has met. */
  more: number;
  joined: boolean;
  /** Actor id or `ME`. */
  by: UserId;
  at: Ms;
  pins: Id[];
  archived?: boolean;
}

/** What a link leads to, unfolded under a message. */
export interface Card {
  app?: string;
  title: string;
  text?: string;
  url?: string;
  color?: string;
}

export interface Reaction {
  emoji: string;
  by: UserId[];
}

export interface Message {
  id: Id;
  channelId: Id;
  by: UserId;
  at: Ms;
  /** Slack's own markup: *bold*, _italic_, ~gone~, `code`, <@id>, <#id>, <url|text>. */
  text: string;
  /** `join`, `leave`, `topic`...: a grey line. */
  kind: 'text' | 'event' | 'huddle';
  /** The message whose thread this belongs to. */
  thread?: Id;
  /** Also sent to the channel. */
  broadcast?: boolean;
  files?: MediaItem[];
  card?: Card;
  /** A plan in the console that waits for the player's yes or no. */
  request?: Id;
  reactions?: Reaction[];
  editedAt?: Ms;
  /** Only the player sees it. */
  onlyMe?: boolean;
  /** Huddles: when it ended and who was there. */
  huddle?: { endedAt?: Ms; people: UserId[] };
  provenance: Provenance;
}

export interface Tool {
  name: string;
  brand?: string;
}

/** What somebody who works there looks like in Slack, beyond who they are. */
export interface Profile {
  zone?: string;
  office?: string;
  status?: { emoji: string; text: string; until?: Ms };
}

export interface SavedItem {
  messageId: Id;
  channelId: Id;
  at: Ms;
  /** Reminder. */
  due?: Ms;
  reminded?: boolean;
  done?: boolean;
}

export interface Workspace {
  /** Id of the company. */
  id: Id;
  /** In addresses: T0ABC. */
  key: string;
  name: string;
  at: Ms;
  /** `people`: waiting for the console to know its staff. */
  stage: 'people' | 'channels' | 'ready';
  /** Why it does not go on. */
  trouble?: string;
  channels: Record<Id, Channel>;
  profiles: Record<UserId, Profile>;
  /** Cannot get in any more, although they may still work there. */
  removed: UserId[];
  tools: Record<UserId, Tool>;
  /** The player has seen what this place is. */
  entered?: boolean;

  /* -- the player's own side -- */
  read: Record<Id, Ms>;
  starred: Id[];
  muted: Id[];
  saved: SavedItem[];
  drafts: Record<Id, string>;
  me: Profile & { away?: boolean; pausedUntil?: Ms };
  /** The last look at Activity. */
  activityAt: Ms;
  /** Newest first. */
  searches: string[];
  /** Notifications: everything, or only when the player is meant. */
  notify: 'all' | 'mentions' | 'nothing';
  /** A thread the player follows or left although they wrote in it. */
  follows: Record<Id, boolean>;

  /* -- life -- */
  /** Who worked there when we last looked. */
  known: UserId[];
  /** Things already reported, so that they are reported once. */
  reported: string[];
  /** Until when what people say here has been written. */
  writtenUntil: Record<Id, Ms>;
  /** Last time the place as a whole went on. */
  livedAt: Ms;
}

/** Decided in one go and carried out over the next seconds, minutes and hours. */
export type Planned = { at: Ms; typingFrom?: Ms; ambient?: boolean } & (
  | { type: 'say'; message: Message }
  | { type: 'react'; messageId: Id; by: UserId; emoji: string }
  | { type: 'act'; by: UserId; act: string; args: Record<string, string | number | undefined> }
);
