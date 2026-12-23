import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { createSlice } from '@/kernel/slice';
import { companyIdOf } from './inname/mailbox';
import { heldUp } from './levers/state';
import { getPlayer, playerName } from './player';
import { accountsState } from './accounts-state';
import type { Email, EmailAddress, OsNotification, SmsMessage } from '@/contracts/comms';
import type { SimAccount } from '@/contracts/identity';
import type { Id, Ms } from '@/contracts/common';

declare module '@/kernel/bus' {
  interface WorldEvents {
    notification: OsNotification;
    /** A button on a notification was pressed; `text` is what was written in its line. */
    'notification.action': { item: OsNotification; action: string; text?: string };
    'sms.received': SmsMessage;
    'sms.sent': SmsMessage;
    'mail.received': Email;
    /** The player pressed send. The mail module decides who answers, bounces or files it. */
    'mail.sent': Email;
  }
}

/* -------------------------------------------------- notifications ------------------------------------------------- */

export const notifications = createSlice(
  'notifications',
  () => ({
    items: [] as OsNotification[],
    /** Sent while the phone had no connection. They come when it has one again. */
    held: [] as OsNotification[]
  }),
  { compact: (s) => ({ items: s.items.slice(0, 200), held: s.held.slice(0, 100) }) }
);

/** Whether something for this app can reach the phone right now; the phone answers that (src/os/connection.ts). */
let reaches: (appId: string) => boolean = () => true;
export const setReach = (ask: typeof reaches): void => void (reaches = ask);

/** Android notification: heads-up banner, shade, lock screen and launcher badge. */
export function notify(input: Omit<OsNotification, 'id' | 'at' | 'read'> & { at?: Ms }): Id {
  const item: OsNotification = { ...input, id: newId('ntf'), at: input.at ?? clock.now(), read: false };
  if (!reaches(item.appId)) {
    notifications.set((s) => void s.held.unshift(item));
    return item.id;
  }
  notifications.set((s) => void s.items.unshift(item));
  bus.emit('notification', item);
  return item.id;
}

export function dismissNotifications(match: (n: OsNotification) => boolean): void {
  notifications.set((s) => {
    s.items = s.items.filter((n) => !match(n));
    if (s.held.length) s.held = s.held.filter((n) => !match(n));
  });
}

/* ------------------------------------------------------- SMS ------------------------------------------------------ */

export const sms = createSlice(
  'sms',
  () => ({
    messages: [] as SmsMessage[],
    /** Sent while the phone had no service. The carrier keeps them until it has. */
    held: [] as SmsMessage[]
  }),
  { compact: (s) => ({ messages: s.messages.slice(-3000), held: s.held.slice(-200) }) }
);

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
  if (reaches('messages')) arrive(message);
  else sms.set((s) => void s.held.push(message));
  return message;
}

function arrive(message: SmsMessage): void {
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
}

/** The connection is back: what was sent in the meantime arrives now. */
export function deliverHeld(): void {
  for (const message of sms.get().held.filter(() => reaches('messages'))) {
    sms.set((s) => void (s.held = s.held.filter(({ id }) => id !== message.id)));
    arrive({ ...message, at: clock.now() });
  }
  for (const item of notifications
    .get()
    .held.filter(({ appId }) => reaches(appId))
    .reverse()) {
    notifications.set((s) => {
      s.held = s.held.filter(({ id }) => id !== item.id);
      s.items.unshift(item);
    });
    bus.emit('notification', item);
  }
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

/** Whether mail for an address arrives at all: a mailbox on an own domain can be out of order. Its provider answers. */
let arrives: (address: string) => boolean = () => true;
export const setMailGate = (ask: typeof arrives): void => void (arrives = ask);
export const mailArrives = (address: string): boolean => arrives(address);

const mailboxes = (): SimAccount[] =>
  Object.values(accountsState.get().accounts)
    .filter((a) => a.service === 'google' && a.email && arrives(a.email))
    .sort((a, b) => a.createdAt - b.createdAt);
const addressOf = (google: SimAccount): EmailAddress => ({
  name: google.displayName,
  email: google.email ?? ''
});

/**
 * The player's Gmail address, once they have signed up for a Google account: the one in use, or their first one while
 * they are signed out. A mailbox keeps receiving either way. The mailbox of a company they run is not theirs: whoever
 * means that one asks `companyAddress` in src/world/inname.
 */
export function playerEmail(): EmailAddress | null {
  const { accounts, current } = accountsState.get();
  const signedIn = accounts[current.google ?? ''];
  const google =
    signedIn?.email && !companyIdOf(signedIn) && arrives(signedIn.email)
      ? signedIn
      : mailboxes().find((account) => !companyIdOf(account));
  return google ? addressOf(google) : null;
}

/** The same, for whoever knows which address the player gave them: that one, if it is a mailbox of the player. */
export function mailboxAt(address: string | undefined): EmailAddress | null {
  const wanted = address?.toLowerCase();
  const google = mailboxes().find(({ email }) => email?.toLowerCase() === wanted);
  return google ? addressOf(google) : playerEmail();
}

/** Delivers mail to the player. Without a Google account there is nowhere to deliver it, like in real life: returns null. */
const ENVELOPE = /^(?:from|to|cc|date|sent|subject)\s*:[^\n]*(?:\n|$)/i;
/**
 * Whoever writes a mail sometimes writes the envelope along with it. That stands above the letter already. Only at the
 * very beginning, and only when a subject or a sender is among it: 'To: whoever finds this' is how a letter may begin.
 */
export function withoutEnvelope(text: string): string {
  let rest = text.trimStart();
  const lines: string[] = [];
  for (let line = ENVELOPE.exec(rest)?.[0]; line; line = ENVELOPE.exec(rest)?.[0]) {
    lines.push(line);
    rest = rest.slice(line.length);
  }
  const isOne = lines.some((line) => /^subject/i.test(line)) || lines.length > 1;
  return isOne && rest.trim() ? rest.trimStart() : text;
}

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
  automatic?: true;
  spam?: boolean;
  provenance?: Email['provenance'];
  at?: Ms;
}): Email | null {
  const inbox = playerEmail();
  if (!inbox) return null;
  const { spam, to = inbox, ...rest } = input;
  if (!arrives(to.email)) return null;
  // Google sends it back before anybody here sees it.
  if (heldUp('mail', input.from.email.split('@').pop() ?? '')?.mode === 'bounce') return null;
  const id = newId('mail');
  const email: Email = {
    ...rest,
    // Asked for a subject, Claude now and then writes the word in front of it as well.
    subject: rest.subject.replace(/^\s*subject:\s*/i, ''),
    text: withoutEnvelope(rest.text),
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
  /** Another mailbox of the player than the one in use, with its account. */
  from?: EmailAddress;
  accountId?: Id;
  to: EmailAddress[];
  cc?: EmailAddress[];
  subject: string;
  text: string;
  html?: string;
  threadId?: Id;
  attachments?: Email['attachments'];
}): Email | null {
  const from = input.from ?? playerEmail();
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
