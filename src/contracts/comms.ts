import type { Id, Ms, Provenance } from './common';

export interface OsNotification {
  id: Id;
  appId: string;
  title: string;
  body: string;
  at: Ms;
  /** Route opened in the app when tapped. */
  path?: string;
  /** Or a URL opened in Chrome. */
  url?: string;
  avatarUrl?: string;
  imageUrl?: string;
  /** Notifications with the same group collapse together. */
  group?: string;
  silent?: boolean;
  /** Something that is still going on (a call, a program): it cannot be swiped away. */
  ongoing?: boolean;
  /**
   * Buttons under it. `input` opens a line to write in, `locked` works on the lock screen without unlocking (stopping
   * something, never opening it). The sender listens to the bus event 'notification.action'.
   */
  actions?: { id: string; label: string; input?: boolean; locked?: boolean }[];
  read: boolean;
}

export interface SmsMessage {
  id: Id;
  /** Conversation key: short code ('22395'), phone number or service name. */
  thread: string;
  threadName: string;
  direction: 'in' | 'out';
  body: string;
  at: Ms;
  read: boolean;
  actorId?: Id;
}

export type EmailFolder = 'inbox' | 'sent' | 'drafts' | 'spam' | 'trash' | 'archive' | 'scheduled';
export type EmailCategory = 'primary' | 'promotions' | 'social' | 'updates' | 'forums';

export interface EmailAddress {
  name: string;
  email: string;
}

export interface EmailAttachment {
  id: Id;
  name: string;
  mime: string;
  sizeBytes: number;
  /** data: URL or vfs:<volume>:<path> */
  url: string;
}

export interface Email {
  id: Id;
  threadId: Id;
  from: EmailAddress;
  to: EmailAddress[];
  cc?: EmailAddress[];
  subject: string;
  /** Plain text is mandatory; html is optional, sanitised on render and shown in a sandbox. */
  text: string;
  html?: string;
  at: Ms;
  folder: EmailFolder;
  category: EmailCategory;
  read: boolean;
  starred: boolean;
  important?: boolean;
  labels: string[];
  attachments?: EmailAttachment[];
  actorId?: Id;
  /** Sent by a system of the sender: a bill, a confirmation. Nobody waits for a word back. */
  automatic?: true;
  /** Gmail-style brand avatar, key into the brand registry. */
  brand?: string;
  provenance: Provenance;
}
