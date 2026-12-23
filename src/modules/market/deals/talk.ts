import { BrainError } from '@/brain';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { cancelTask, onTask, pendingTasks, schedule, waitedFor } from '@/kernel/scheduler';
import { converse, getActor } from '@/world/actors';
import { deliverEmail, handleMailTo, playerEmail, sendEmail } from '@/world/comms';
import { buyerMail, buyerSends } from './buyer';
import { change, deals, getPursuit, isRunning, percent, urlOf } from './state';
import { listedActor } from '../engine/register';
import { deskOf, situationOf } from './situation';
import type { Line, Pursuit } from './state';
import type { Email } from '@/contracts/comms';
import type { TranscriptLine } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';

/** One conversation per deal, whether it runs by mail, in the deal room or inside the marketplace. */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'market.answer': { id: Id; about?: string; sure?: boolean };
    'market.deliver': { id: Id; messages: string[] };
    'market.check': { id: Id };
  }
}

export const officeOf = (p: Pursuit): { name: string; email: string } | null =>
  p.listingId
    ? { name: getActor(p.companyId)?.name ?? p.name, email: `messages+${p.id.slice(-6)}@acquire.com` }
    : p.domain
      ? { name: `${p.name} Corporate Development`, email: `corpdev@${p.domain}` }
      : null;

export function addLine(id: Id, line: Omit<Line, 'id' | 'at'> & { at?: Ms }): void {
  change(id, (p) => {
    p.messages.push({ ...line, id: newId('msg'), at: line.at ?? clock.now() });
    if (line.from === 'player') p.silence = 0;
    if (p.messages.length > 200) p.messages.splice(0, p.messages.length - 200);
  });
}

/** The player writes. They answer in their own time, or not at all. */
export function say(id: Id, text: string, how: { mail?: boolean } = {}): void {
  addLine(id, { from: 'player', text, mail: how.mail });
  schedule('market.answer', { id }, { in: 2000, key: `answer:${id}` });
}

/** Something happened that they have to write about now, in their own words. */
export const nudge = (id: Id, about: string, options: { in?: Ms; sure?: boolean } = {}): void =>
  void schedule(
    'market.answer',
    { id, about, sure: options.sure ?? true },
    { in: options.in ?? 20 * MINUTE, key: `nudge:${id}:${about.slice(0, 24)}` }
  );

const transcriptOf = (p: Pursuit): TranscriptLine[] =>
  p.messages.map((line) => ({
    from: line.from === 'them' ? 'actor' : line.from === 'player' ? 'player' : 'other',
    name: line.from === 'note' ? 'Event' : line.name,
    text: line.text,
    at: line.at
  }));

const thinking = new Set<Id>();
/** What they had written and not sent yet when the player wrote again. */
const drafts = new Map<Id, string>();
const lastWord = (p?: Pursuit): Ms => p?.messages.findLast(({ from }) => from === 'player')?.at ?? 0;

async function answer(id: Id, about?: string, sure?: boolean): Promise<void> {
  const p = getPursuit(id);
  if (!p || (!isRunning(p) && !about)) return;
  const transcript = transcriptOf(p);
  const heard = lastWord(p);
  const draft = drafts.get(id);
  const result = await converse({
    actorId: p.companyId,
    channel: p.listingId ? 'support_chat' : 'email',
    transcript: transcript.length
      ? transcript
      : [{ from: 'other', name: 'Event', text: about ?? '', at: clock.now() }],
    situation: [
      situationOf(p),
      deskOf(p),
      about && `What happened just now, and what the next message is about: ${about}`,
      draft &&
        `You had this written and not sent when the buyer's last message came: "${draft}" It is thrown away. You answer where things stand now.`
    ]
      .filter(Boolean)
      .join('\n'),
    mustReply: sure || !!draft
  });
  drafts.delete(id);
  const overtaken = lastWord(getPursuit(id)) > heard;
  if (result.messages.length)
    schedule(
      'market.deliver',
      { id, messages: result.messages },
      {
        in: Math.max(
          p.listingId ? Math.min(result.delayMs, 6 * HOUR) : result.delayMs,
          overtaken ? 3 * MINUTE : 0
        )
      }
    );
}

function deliver(id: Id, messages: string[], at: Ms): void {
  const p = getPursuit(id);
  if (!p) return;
  const text = messages.join('\n\n');
  const from = officeOf(p);
  const thread = `deal:${id}`;
  addLine(id, { from: 'them', name: from?.name ?? p.name, text, at, mail: !p.listingId });
  if (!from) return;
  deliverEmail({
    to: buyerMail(p),
    from: p.listingId ? { name: `${from.name} via Acquire.com`, email: from.email } : from,
    actorId: p.companyId,
    subject: p.listingId ? `New message about ${p.name}` : `Re: ${subjectOf(p)}`,
    text: p.listingId ? `${text}\n\nReply on Acquire.com: ${urlOf(p)}` : text,
    threadId: thread,
    brand: p.listingId ? 'acquire' : undefined,
    category: 'primary',
    important: true,
    provenance: 'simulated',
    at
  });
}

export const subjectOf = (p: Pick<Pursuit, 'name' | 'share'>): string =>
  p.share >= 0.999
    ? `Proposal to acquire ${p.name}`
    : `Proposal for a ${percent(p.share)} stake in ${p.name}`;

/** First contact: a letter to the company's office, in the thread that the answers come back to. */
export function writeFirst(p: Pursuit, message: string): void {
  const to = officeOf(p);
  const mail = !p.listingId && !!to && !!playerEmail();
  say(p.id, message, { mail });
  if (mail)
    sendEmail({ ...buyerSends(p), to: [to], subject: subjectOf(p), text: message, threadId: `deal:${p.id}` });
}

/** Mail the player writes to the company's office belongs to the deal, also when it was written in Gmail. */
const listening = new Map<string, Unsubscribe>();
export function listen(p: Pursuit): void {
  const office = officeOf(p);
  if (!office || listening.has(office.email)) return;
  listening.set(
    office.email,
    handleMailTo(office.email, (email: Email) => {
      const target =
        Object.values(deals.get().items).find((d) => isRunning(d) && officeOf(d)?.email === office.email) ??
        getPursuit(p.id);
      // The first letter is in the conversation already.
      if (target && target.messages.findLast(({ from }) => from === 'player')?.text !== email.text)
        say(target.id, email.text, { mail: true });
    })
  );
}

const PATIENCE = 4 * DAY;
/** Looks after a deal that waits for the player: they ask once or twice, then they move on. */
export const checkLater = (id: Id, wait: Ms = PATIENCE): void =>
  void schedule('market.check', { id }, { in: wait, key: `check:${id}` });

export const startTalk = (): Unsubscribe[] => {
  for (const p of Object.values(deals.get().items))
    if (isRunning(p)) {
      listedActor(p.companyId);
      listen(p);
    }
  return [
    onTask('market.answer', async ({ id, about, sure }, task) => {
      // One mind: they think about one thing at a time. What they have written already goes out first,
      // unless the buyer has said something new since.
      if (thinking.has(id)) return { retryIn: MINUTE };
      const written = pendingTasks('market.deliver').find(({ payload }) => payload.id === id);
      if (written && about) return { retryIn: Math.max(MINUTE, written.at - clock.now() + MINUTE) };
      if (written) {
        drafts.set(id, written.payload.messages.join('\n\n'));
        cancelTask(written.id);
      }
      thinking.add(id);
      try {
        await answer(id, about, sure);
      } catch (error) {
        if (error instanceof BrainError)
          return waitedFor(task) > 5 * DAY ? undefined : { retryIn: 15 * MINUTE };
        throw error;
      } finally {
        thinking.delete(id);
      }
    }),
    onTask('market.deliver', ({ id, messages }, task) => deliver(id, messages, task.at)),
    () => {
      listening.forEach((stop) => stop());
      listening.clear();
    }
  ];
};
