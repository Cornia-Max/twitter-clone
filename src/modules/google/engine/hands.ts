import { bus } from '@/kernel/bus';
import { clock, MINUTE, SECOND } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { onTask, schedule } from '@/kernel/scheduler';
import { getActor } from '@/world/actors';
import { mail } from '@/world/comms';
import { openRoom, parcel, warnOfKeys } from '@/world/hands';
import { nameOf, sameMailbox, showAddress } from './addresses';
import { getMail } from './compose';
import { quoteText, replySubject, splitText } from './quote';
import { receive } from './receive';
import type { Email, EmailAddress, EmailAttachment } from '@/contracts/comms';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Room } from '@/contracts/hands';

/* Mail as a place where people come back with what they did: in the same thread, from their own address. */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Written and on its way, with what is attached. */
    'gmail.handsMail': {
      threadId: Id;
      inReplyTo: Id;
      from: EmailAddress;
      text: string;
      actorId: Id;
      attachments?: EmailAttachment[];
    };
  }
}

const UPLOADS = 'mail_uploads';
const MOST_BYTES = 25 * 1024 * 1024;

const inThread = (threadId: Id): Email[] =>
  mail
    .get()
    .items.filter(
      (m) => m.threadId === threadId && !m.sendAt && m.folder !== 'drafts' && m.folder !== 'scheduled'
    )
    .sort((a, b) => a.at - b.at);

/** The address they have written from here, or the one the player has written to. */
function addressOf(actorId: Id, thread: Email[]): EmailAddress | null {
  const written = thread.findLast((m) => m.actorId === actorId && m.provenance !== 'player');
  if (written) return written.from;
  const actor = getActor(actorId);
  if (!actor) return null;
  const sent = thread
    .filter(({ provenance }) => provenance === 'player')
    .flatMap(({ to, cc = [] }) => [...to, ...cc]);
  const own = actor.handles.email;
  const address = own && sent.some(({ email }) => sameMailbox(email, own)) ? own : (sent[0]?.email ?? own);
  return address ? { name: actor.name, email: address } : null;
}

const room: Room = {
  app: 'email',
  where: ({ actorId, ref }) => {
    const thread = inThread(ref);
    const from = addressOf(actorId, thread);
    const others = [
      ...new Set(
        thread
          .flatMap(({ to, cc = [] }) => [...to, ...cc])
          .filter(({ email }) => email !== from?.email)
          .map(showAddress)
      )
    ];
    return `email, the thread "${thread[0]?.subject || '(no subject)'}", from their address ${from?.email ?? 'there'}${others.length > 1 ? `; it also goes to ${others.slice(0, 5).join(', ')}` : ''}. What they say is one mail with the greeting and the ending they use, no subject line. Files go along as attachments, 25 MB in all. People do not send a mail for every step: usually one when it is done, or one with the question without which it does not go on`;
  },
  refuses: ({ sizeBytes }) =>
    sizeBytes > MOST_BYTES ? 'it is larger than 25 MB, no mail server takes it' : null,
  say: async ({ actorId, ref, text, files, at }) => {
    const thread = inThread(ref);
    const from = addressOf(actorId, thread);
    const last = thread.findLast(({ provenance }) => provenance === 'player') ?? thread.at(-1);
    if (!from || !last || getActor(actorId)?.relation.blockedPlayer) return false;
    if (files.reduce((sum, { sizeBytes }) => sum + sizeBytes, 0) > MOST_BYTES) return false;
    const attachments = await Promise.all(
      files.map(async (file): Promise<EmailAttachment> => {
        const { url, name = file.name } = await parcel(file, UPLOADS);
        return { id: newId('att'), name, mime: file.mime, sizeBytes: file.sizeBytes, url };
      })
    );
    const late = clock.now() - at > MINUTE;
    schedule(
      'gmail.handsMail',
      {
        threadId: ref,
        inReplyTo: last.id,
        from,
        text: text.replace(/^subject:.*\n+/i, '').trim(),
        actorId,
        ...(attachments.length && { attachments })
      },
      { at: late ? at : clock.now() + 12 * SECOND }
    );
    return true;
  },
  heard: ({ actorId, ref, after }) =>
    inThread(ref)
      .filter(({ at }) => at > after)
      .map((m) => ({
        from: m.provenance === 'player' ? 'player' : m.actorId === actorId ? 'actor' : 'other',
        name: nameOf(m.from),
        text: [
          splitText(m.text).body.slice(0, 4000),
          m.attachments?.length && `[attached: ${m.attachments.map(({ name }) => name).join(', ')}]`
        ]
          .filter(Boolean)
          .join('\n'),
        at: m.at
      })),
  files: ({ ref, after }) =>
    inThread(ref)
      .filter(({ at, provenance }) => at > after && provenance === 'player')
      .flatMap(({ attachments = [] }) => attachments.map(({ name, url }) => ({ name, url })))
};

export const startMailHands = (): Unsubscribe[] => [
  openRoom(room),
  bus.on('mail.sent', ({ subject, text }) => warnOfKeys(`${subject}\n${splitText(text).body}`)),
  onTask('gmail.handsMail', ({ threadId, inReplyTo, from, text, actorId, attachments }, task) => {
    const original = getMail(inReplyTo);
    if (!original) return;
    const mine = original.provenance === 'player';
    const at: Ms = Math.max(task.at, original.at + SECOND);
    receive({
      from,
      to: mine ? original.from : original.to[0],
      subject: replySubject(original.subject || '(no subject)'),
      text: `${text}\n\n${quoteText(original)}`,
      threadId,
      actorId,
      ...(attachments && { attachments }),
      provenance: getActor(actorId)?.real ? 'simulated' : 'fictional',
      important: true,
      at
    });
  })
];
