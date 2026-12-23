import type { Cents, Id, Ms } from '@/contracts/common';
import type { EmailAddress } from '@/contracts/comms';

export type ReplyKind = 'reply' | 'replyAll' | 'forward';

declare module '@/contracts/comms' {
  /** What Gmail keeps about a message on top of the shared contract. */
  interface Email {
    bcc?: EmailAddress[];
    /** Google account whose mailbox this is in. Mail delivered by other modules is matched by address instead. */
    accountId?: Id;
    snoozedUntil?: Ms;
    /** Back from snoozing: sorts by this instead of `at`. */
    resurfacedAt?: Ms;
    /** Has not left yet: the undo window after pressing Send, or a scheduled send. */
    sendAt?: Ms;
    /** Drafts: what they answer. The quoted original is added when the message is sent. */
    draftOf?: { mailId: Id; kind: ReplyKind };
    /** Folder before it went to the bin or to spam. */
    cameFrom?: 'inbox' | 'archive' | 'sent' | 'drafts' | 'spam' | 'trash' | 'scheduled';
    trashedAt?: Ms;
    /** Whether it wants papers is only looked at when somebody opens it. */
    unasked?: boolean;
  }
}

export type SwipeAction = 'archive' | 'delete' | 'read' | 'snooze' | 'none';

export interface Label {
  name: string;
  color?: string;
}

export interface MailFilter {
  id: Id;
  /** Gmail search syntax. */
  query: string;
  skipInbox?: boolean;
  markRead?: boolean;
  star?: boolean;
  trash?: boolean;
  neverSpam?: boolean;
  label?: string;
}

export interface MailPrefs {
  labels: Label[];
  signature: string;
  signatureOn: boolean;
  vacation: { on: boolean; from: Ms; until: Ms | null; subject: string; body: string; contactsOnly: boolean };
  undoSeconds: 5 | 10 | 20 | 30;
  swipeLeft: SwipeAction;
  swipeRight: SwipeAction;
  replyAll: boolean;
  notify: 'all' | 'high' | 'none';
  /** Papers a mail asks for are filled out and attached to a draft without being told to. */
  autofill: boolean;
  tabs: { promotions: boolean; social: boolean; updates: boolean; forums: boolean };
  density: 'default' | 'comfortable' | 'compact';
  /** "Send mail as": other verified addresses. */
  sendAs: EmailAddress[];
  defaultFrom?: string;
  blocked: string[];
  filters: MailFilter[];
}

export interface WorkspacePlan {
  id: 'starter' | 'standard' | 'plus';
  name: string;
  monthlyCents: Cents;
  storageGb: number;
  perks: string[];
}

export interface Workspace {
  id: Id;
  domain: string;
  organisation: string;
  plan: WorkspacePlan['id'];
  adminEmail: string;
  accountId: Id;
  subscriptionId: Id;
  createdAt: Ms;
  /** Set once Google saw the MX record on the domain. */
  gmailActiveAt?: Ms;
  /** More addresses that reach the administrator's mailbox: hello@, jobs@. */
  aliases?: string[];
  /** Employees with a mailbox of their own. Every one of them is a paid user. */
  staff?: Id[];
}
