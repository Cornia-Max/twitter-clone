import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { createSlice } from '@/kernel/slice';
import { getPlayer, playerName } from './player';
import { accountsState } from './accounts-state';
import type { Email, EmailAddress, OsNotification, SmsMessage } from '@/contracts/comms';
import type { SimAccount } from '@/contracts/identity';
import type { Id, Ms } from '@/contracts/common';

declare module '@/kernel/bus' {
  interface WorldEvents {
    notification: OsNotification;
    'sms.received': SmsMessage;
    'sms.sent': SmsMessage;
    'mail.received': Email;
    /** The player pressed send. The mail module decides who answers, bounces or files it. */
    'mail.sent': Email;
  }
}

/* -------------------------------------------------- notifications ------------------------------------------------- */

export const notifications = createSlice('notifications', () => ({ items: [] as OsNotification[] }), {
  compact: (s) => ({ items: s.items.slice(0, 200) })
});

/** Android notification: heads-up banner, shade, lock screen and launcher badge. */
export function notify(input: Omit<OsNotification, 'id' | 'at' | 'read'> & { at?: Ms }): Id {
  const item: OsNotification = { ...input, id: newId('ntf'), at: input.at ?? clock.now(), read: false };
  notifications.set((s) => void s.items.unshift(item));
  bus.emit('notification', item);
  return item.id;
}

export function dismissNotifications(match: (n: OsNotification) => boolean): void {
  notifications.set((s) => void (s.items = s.items.filter((n) => !match(n))));
}

/* ------------------------------------------------------- SMS ------------------------------------------------------ */

export const sms = createSlice('sms', () => ({ messages: [] as SmsMessage[] }), {
  compact: (s) => ({ messages: s.messages.slice(-3000) })
});

export function receiveSms(input: {
  thread: string;
  threadName?: string;
  body: string;
  at?: Ms;
  actorId?: Id;
}): SmsMessage {
  const message: SmsMessage = {
    id: newId('sms'),
    thread: input.thread,
    threadName: input.threadName ?? input.thread,
    direction: 'in',
    body: input.body,
    at: input.at ?? clock.now(),
    read: false,
    actorId: input.actorId
  };
  sms.set((s) => void s.messages.push(message));
  bus.emit('sms.received', message);
  notify({
    appId: 'messages',
    title: message.threadName,
    body: message.body,
    path: `/thread/${encodeURIComponent(message.thread)}`,
    group: `sms:${message.thread}`,
    at: message.at
  });
  return message;
}

export function sendSms(thread: string, body: string, threadName = thread): SmsMessage {
  const message: SmsMessage = {
    id: newId('sms'),
    thread,
    threadName,
    direction: 'out',
    body,
    at: clock.now(),
    read: true
  };
  sms.set((s) => void s.messages.push(message));
  bus.emit('sms.sent', message);
  return message;
}

/* ------------------------------------------------------- mail ----------------------------------------------------- */

export const mail = createSlice('mail', () => ({ items: [] as Email[] }), {
  compact: (s) => ({ items: s.items.slice(0, 4000) })
});

const mailboxes = (): SimAccount[] =>
  Object.values(accountsState.get().accounts)
    .filter((a) => a.service === 'google' && a.email)
    .sort((a, b) => a.createdAt - b.createdAt);
const addressOf = (google: SimAccount): EmailAddress => ({
  name: google.displayName,
  email: google.email ?? ''
});

/**
 * The player's Gmail address, once they have signed up for a Google account: the one in use, or their first one while
 * they are signed out. A mailbox keeps receiving either way.
 */
export function playerEmail(): EmailAddress | null {
  const { accounts, current } = accountsState.get();
  const signedIn = accounts[current.google ?? ''];
  const google = signedIn?.email ? signedIn : mailboxes()[0];
  return google ? addressOf(google) : null;
}

/** The same, for whoever knows which address the player gave them: that one, if it is a mailbox of the player. */
export function mailboxAt(address: string | undefined): EmailAddress | null {
  const wanted = address?.toLowerCase();
  const google = mailboxes().find(({ email }) => email?.toLowerCase() === wanted);
  return google ? addressOf(google) : playerEmail();
}

/** Delivers mail to the player. Without a Google account there is nowhere to deliver it, like in real life: returns null. */
export function deliverEmail(input: {
  from: EmailAddress;
  /** The address it was written to, when that is not the Gmail one: hello@ the player's own domain. */
  to?: EmailAddress;
  subject: string;
  text: string;
  html?: string;
  category?: Email['category'];
  threadId?: Id;
  attachments?: Email['attachments'];
  actorId?: Id;
  brand?: string;
  important?: boolean;
  spam?: boolean;
  provenance?: Email['provenance'];
  at?: Ms;
}): Email | null {
  const inbox = playerEmail();
  if (!inbox) return null;
  const { spam, to = inbox, ...rest } = input;
  const id = newId('mail');
  const email: Email = {
    ...rest,
    id,
    threadId: input.threadId ?? id,
    to: [to],
    at: input.at ?? clock.now(),
    folder: spam ? 'spam' : 'inbox',
    category: input.category ?? 'primary',
    read: false,
    starred: false,
    labels: [],
    provenance: input.provenance ?? 'system'
  };
  mail.set((s) => void s.items.unshift(email));
  bus.emit('mail.received', email);
  if (!spam && email.category !== 'promotions')
    notify({
      appId: 'gmail',
      title: email.from.name,
      body: email.subject,
      path: `/thread/${email.threadId}`,
      group: `mail:${email.threadId}`,
      at: email.at
    });
  return email;
}

export function sendEmail(input: {
  to: EmailAddress[];
  cc?: EmailAddress[];
  subject: string;
  text: string;
  html?: string;
  threadId?: Id;
  attachments?: Email['attachments'];
}): Email | null {
  const from = playerEmail();
  if (!from) return null;
  const id = newId('mail');
  const email: Email = {
    ...input,
    id,
    threadId: input.threadId ?? id,
    from,
    at: clock.now(),
    folder: 'sent',
    category: 'primary',
    read: true,
    starred: false,
    labels: [],
    provenance: 'player'
  };
  mail.set((s) => void s.items.unshift(email));
  bus.emit('mail.sent', email);
  return email;
}

/* ------------------------------------------------- who is on the other end ------------------------------------------- */

const mailHandlers = new Map<string, (email: Email) => void>();
const numbers = new Map<string, (message: SmsMessage) => void>();

/**
 * Take over mail the player sends to an address ('support@runpod.io') or a whole domain ('stripe.com'). Everything
 * nobody claims is answered (or bounced) by the mail module through `converse`.
 */
export function handleMailTo(addressOrDomain: string, handler: (email: Email) => void): () => void {
  mailHandlers.set(addressOrDomain.toLowerCase(), handler);
  return () => void mailHandlers.delete(addressOrDomain.toLowerCase());
}
export function mailHandlerFor(address: string): ((email: Email) => void) | undefined {
  const wanted = address.toLowerCase();
  return mailHandlers.get(wanted) ?? mailHandlers.get(wanted.split('@')[1] ?? '');
}

/** Same for texts: take over a thread key (short code, number or contact id). */
export function handleSmsTo(thread: string, handler: (message: SmsMessage) => void): () => void {
  numbers.set(thread, handler);
  return () => void numbers.delete(thread);
}
export const smsHandlerFor = (thread: string): ((message: SmsMessage) => void) | undefined =>
  numbers.get(thread);

/** Salutation helper for institutional mail. */
export const greeting = (): string => `Hi ${getPlayer()?.firstName ?? playerName()},`;
