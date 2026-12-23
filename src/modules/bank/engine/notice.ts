import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { deliverEmail, greeting, notify, receiveSms } from '@/world/comms';
import { inHomeTime } from '@/world/brief';
import { bank } from './state';
import type { EmailAttachment } from '@/contracts/comms';
import type { Ms } from '@/contracts/common';

/** How the bank reaches the player. */
export const CHASE_ALERTS = { name: 'Chase', email: 'no.reply.alerts@chase.com' };
export const CHASE_SMS = '24273';
export const CHASE_FRAUD_SMS = '28107';
export const CHASE_PHONE = '1-800-935-9935';

export const longDate = (at: Ms): string =>
  inHomeTime(at, { month: 'long', day: 'numeric', year: 'numeric' });
export const midDate = (at: Ms): string =>
  inHomeTime(at, { month: 'short', day: 'numeric', year: 'numeric' });
export const slashDate = (at: Ms): string =>
  inHomeTime(at, { month: '2-digit', day: '2-digit', year: 'numeric' });

export function chaseMail(input: {
  subject: string;
  text: string;
  at?: Ms;
  important?: boolean;
  attachments?: EmailAttachment[];
}): void {
  deliverEmail({
    from: CHASE_ALERTS,
    brand: 'chase',
    subject: input.subject,
    text: `${greeting()}\n\n${input.text}\n\nChase\nThis mailbox does not take replies. Send us a secure message in the Chase Mobile app or call ${CHASE_PHONE}.`,
    category: 'updates',
    important: input.important,
    attachments: input.attachments,
    at: input.at
  });
}

export const chaseText = (body: string, at?: Ms): void =>
  void receiveSms({ thread: CHASE_SMS, threadName: 'Chase', body, at });

export const chasePush = (title: string, body: string, path: string, at?: Ms): void =>
  void notify({ appId: 'bank', title, body, path, group: 'bank', at });

/** A letter in the message center of the app; the serious ones come by mail as well. */
export function secureMessage(input: {
  subject: string;
  text: string;
  at?: Ms;
  mail?: boolean;
  important?: boolean;
}): void {
  const at = input.at ?? clock.now();
  bank.set((s) => {
    s.threads.unshift({
      id: newId('msg'),
      subject: input.subject,
      messages: [{ from: 'bank', text: input.text, at }],
      read: false
    });
  });
  if (input.mail) chaseMail({ subject: input.subject, text: input.text, at, important: input.important });
  else chasePush('Chase', input.subject, '/messages', at);
}
