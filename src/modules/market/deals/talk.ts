import { BrainError } from '@/brain';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { cancelTask, onTask, pendingTasks, schedule, waitedFor } from '@/kernel/scheduler';
import { converse, getActor } from '@/world/actors';
import { deliverEmail, handleMailTo, playerEmail, sendEmail } from '@/world/comms';
import { readFiles } from '@/world/papers';
import { playerName } from '@/world/player';
import { buyerMail, buyerSends } from './buyer';
import { change, DEAL_ROOM, deals, getPursuit, isRunning, onMarket, percent, urlOf } from './state';
import { listedActor } from '../engine/register';
import { deskOf, onFile, situationOf } from './situation';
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
    /** The day has come by which they wanted to bring something. */
    'market.owed': { id: Id };
  }
}

export const officeOf = (p: Pursuit): { name: string; email: string } => {
  const person = getActor(p.companyId);
  if (onMarket(p)) return { name: person?.name ?? p.name, email: `messages+${p.id.slice(-6)}@acquire.com` };
  if (p.direct && person?.handles.email?.includes('@'))
    return { name: person.name, email: person.handles.email };
  return p.domain
    ? { name: `${p.name} Corporate Development`, email: `corpdev@${p.domain}` }
    : // Of some listed companies only the ticker is known. The adviser's desk carries their letters then.
      { name: `${p.name} Corporate Development`, email: `desk+${p.id.slice(-6)}@${DEAL_ROOM}` };
};

export function addLine(id: Id, line: Omit<Line, 'id' | 'at'> & { at?: Ms }): void {
  change(id, (p) => {
    p.messages.push({ ...line, id: newId('msg'), at: line.at ?? clock.now() });
    if (line.from === 'player') p.silence = 0;
    if (p.messages.length > 200) p.messages.splice(0, p.messages.length - 200);
  });
}

/** The player writes. They answer in their own time, or not at all. */
export function say(id: Id, text: string, how: Pick<Line, 'mail' | 'files'> = {}): void {
  addLine(id, { from: 'player', text, ...how });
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
    text: line.files ? `${line.text}\n${line.files.read}` : line.text,
    at: line.at
  }));

/* ------------------------------------------------- what they still owe -------------------------------------------- */

/** "We'll take it to the board and come back to you": from then on it is their turn, not the buyer's. */
const PROMISES =
  /\b(?:(?:get|come|be|circle|report) back (?:to you|with)|(?:be )?in touch|let you know|(?:hear|expect to hear|have (?:an answer|a decision|our answer)) (?:from us|by|within)|revert|take (?:this|it|that|your \w+) to (?:the|our|my) \w+|(?:discuss|review|raise|consider) (?:this|it|that|your \w+) (?:internally|with (?:the|our|my) \w+)|give us (?:a|some|until|\w+ days?))\b/i;
/** Whether the last thing they wrote leaves them with something to bring, and nothing for the buyer to answer. */
export const promises = (text: string): boolean => PROMISES.test(text) && !text.includes('?');
/** Until when, by their own words; without a day three of them. */
const dayOf = (text: string): number => {
  const [, count, what] =
    /\b(\d{1,2}|two|three|four|five|a) (?:business |working )?(day|week)s?\b/i.exec(text) ?? [];
  if (!what) return 3;
  const n = { a: 1, two: 2, three: 3, four: 4, five: 5 }[count.toLowerCase()] ?? Number(count);
  return Math.min(14, Math.max(1, n * (what.toLowerCase() === 'week' ? 7 : 1)));
};

export function promise(id: Id, text: string, days: number): void {
  const by = clock.now() + Math.min(14, Math.max(0.5, days)) * DAY;
  change(id, (d) => void (d.owes = { text, by }));
  schedule('market.owed', { id }, { at: by, key: `owed:${id}` });
}

function bring(id: Id): void {
  const p = getPursuit(id);
  if (!p?.owes || !isRunning(p)) return;
  nudge(
    id,
    `Today is the day by which you promised the buyer this: "${p.owes.text}" Everybody who had to be asked has been asked. Bring it now and whole: what was decided, the numbers, the reason. Announcing it once more is no answer. The buyer owes you nothing at this point.`,
    { in: MINUTE }
  );
}

/* ---------------------------------------------------- one voice --------------------------------------------------- */

/** Now and then a small model writes the buyer's next letter instead of the seller's. */
export function wrongVoice(text: string, seller: string, player = playerName()): boolean {
  const lines = text
    .trim()
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const first = player.split(' ')[0].toLowerCase();
  const greeting = /^(?:dear|hi|hello|hey|good (?:morning|afternoon|evening))\b[ ,]*([^,.!:]{0,60})/i.exec(
    lines[0] ?? ''
  );
  const greeted = greeting?.[1].toLowerCase() ?? '';
  const toThemselves =
    !!greeted && !greeted.includes(first) && greeted.includes(seller.toLowerCase().split(' ')[0]);
  const signed =
    lines.length > 2 && lines.slice(-3).some((line) => line.toLowerCase() === player.toLowerCase());
  return toThemselves || signed;
}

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
  const office = officeOf(p);
  const standing = onFile(p);
  const ask = (again?: string): ReturnType<typeof converse> =>
    converse({
      actorId: p.companyId,
      channel: onMarket(p) ? 'support_chat' : 'email',
      // What the owners say about their company stands in no customer's record.
      owners: true,
      transcript: transcript.length
        ? [
            ...transcript,
            ...(standing ? [{ from: 'other' as const, name: 'Event', text: standing, at: clock.now() }] : [])
          ]
        : [{ from: 'other', name: 'Event', text: about ?? '', at: clock.now() }],
      situation: [
        situationOf(p),
        deskOf(p),
        `The next message goes from ${office.name}, the side of ${p.name}, to ${playerName()}, who buys. A greeting names ${playerName()}; a sign-off names ${office.name} or somebody there, never ${playerName()}.`,
        again,
        about && `What happened just now, and what the next message is about: ${about}`,
        draft &&
          `You had this written and not sent when the buyer's last message came: "${draft}" It is thrown away. You answer where things stand now.`
      ]
        .filter(Boolean)
        .join('\n'),
      mustReply: sure || !!draft
    });
  let result = await ask();
  if (wrongVoice(result.messages.join('\n\n'), p.name))
    result = await ask(
      `A first try came out as if ${playerName()} had written it and was thrown away. You are ${office.name}: you answer the offer, you do not make it.`
    );
  // The day they named has come: whoever only promises it once more would keep the buyer waiting for ever.
  if (p.owes && clock.now() >= p.owes.by - HOUR && promises(result.messages.join('\n\n')))
    result = await ask(
      `A first try only announced the answer once more, or asked for something that is here already, and was thrown away. The owners have met. Write what they said to the price: yes, no, or the price they want instead, with their reason.`
    );
  drafts.delete(id);
  if (!result.messages.length) return;
  // The buyer wrote or sent something while this was being written, and the answer to that is already due:
  // a letter that still asks for what has just come would only cross theirs.
  if (
    lastWord(getPursuit(id)) > heard &&
    pendingTasks('market.answer').some(
      ({ payload, at }) => payload.id === id && !payload.about && at < clock.now() + 2 * MINUTE
    )
  )
    return void drafts.set(id, result.messages.join('\n\n'));
  schedule(
    'market.deliver',
    { id, messages: result.messages },
    { in: onMarket(p) ? Math.min(result.delayMs, 6 * HOUR) : result.delayMs }
  );
}

function deliver(id: Id, messages: string[], at: Ms): void {
  const p = getPursuit(id);
  if (!p) return;
  const text = messages.join('\n\n');
  const from = officeOf(p);
  const market = onMarket(p);
  const due = !!p.owes && at >= p.owes.by - HOUR;
  addLine(id, { from: 'them', name: from.name, text, at, mail: !market });
  if (due) change(id, (d) => void delete d.owes);
  // Whoever puts it off once more has a new day, and the buyer still nothing to answer.
  if ((due || !p.owes) && isRunning(p) && promises(text)) promise(id, text.slice(0, 600), dayOf(text));
  deliverEmail({
    to: buyerMail(p),
    from: market ? { name: `${from.name} via Acquire.com`, email: from.email } : from,
    actorId: p.companyId,
    subject: market ? `New message about ${p.name}` : `Re: ${p.thread?.subject ?? subjectOf(p)}`,
    text: market ? `${text}\n\nReply on Acquire.com: ${urlOf(p)}` : text,
    threadId: threadOf(p),
    brand: market ? 'acquire' : undefined,
    category: 'primary',
    important: true,
    provenance: 'simulated',
    at
  });
}

const threadOf = (p: Pursuit): Id => p.thread?.id ?? `deal:${p.id}`;

export const subjectOf = (p: Pick<Pursuit, 'name' | 'share'>): string =>
  p.share >= 0.999
    ? `Proposal to acquire ${p.name}`
    : `Proposal for a ${percent(p.share)} stake in ${p.name}`;

/** First contact: a letter to the company's office, in the thread that the answers come back to. */
export function writeFirst(p: Pursuit, message: string): void {
  const to = officeOf(p);
  const mail = !onMarket(p) && !!playerEmail();
  say(p.id, message, { mail });
  if (mail)
    sendEmail({ ...buyerSends(p), to: [to], subject: subjectOf(p), text: message, threadId: threadOf(p) });
}

/** Mail the player writes to the company's office belongs to the deal, also when it was written in Gmail. */
const listening = new Map<string, Unsubscribe>();
export function listen(p: Pursuit): void {
  const office = officeOf(p);
  if (listening.has(office.email)) return;
  listening.set(
    office.email,
    handleMailTo(office.email, (email: Email) => {
      const target =
        Object.values(deals.get().items).find((d) => isRunning(d) && officeOf(d).email === office.email) ??
        getPursuit(p.id);
      // The first letter is in the conversation already.
      if (target && target.messages.findLast(({ from }) => from === 'player')?.text !== email.text)
        void hear(target.id, email);
    })
  );
}

/** What a mail brings: the words, and the papers that came with it. */
export async function hear(
  id: Id,
  { text, attachments = [] }: Pick<Email, 'text' | 'attachments'>
): Promise<void> {
  const read = attachments.length ? await readFiles(attachments).catch(() => '') : '';
  say(id, text, {
    mail: true,
    ...(attachments.length && { files: { names: attachments.map(({ name }) => name), read } })
  });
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
    onTask('market.owed', ({ id }) => bring(id)),
    onTask('market.deliver', ({ id, messages }, task) => deliver(id, messages, task.at)),
    () => {
      listening.forEach((stop) => stop());
      listening.clear();
    }
  ];
};
