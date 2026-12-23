import { BrainError } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY, MINUTE, SECOND } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { cancelTask, onTask, pendingTasks, schedule, waitedFor } from '@/kernel/scheduler';
import { hasMobile, os, toast } from '@/os/api';
import { copyText } from '@/os/share-sheet';
import { converse, getActor } from '@/world/actors';
import { dismissNotifications, notifications, receiveSms, sendSms, sms, smsHandlerFor } from '@/world/comms';
import { askDesk, carryOut } from '@/world/desks';
import { noticeWallets, openPayRoom } from '@/world/pay';
import { look, shown as inPicture } from '@/world/pictures';
import { playerName } from '@/world/player';
import { codeIn } from './codes';
import { coldReason } from './cold';
import { isBlocked } from './contacts';
import { inService, isOwnNumber, partyAt, strangerAt } from './directory';
import { isNumber, kindOfNumber, storedNumber, threadKey } from './numbers';
import { threadsState } from './threads-state';
import { changeThread, folderOf, markRead, threadOf } from './threads';
import { whoIsThere } from '@/world/newcomer';
import type { Actor, TranscriptLine } from '@/contracts/actors';
import type { WorldEvents } from '@/kernel/bus';
import type { Id, MediaItem, Unsubscribe } from '@/contracts/common';
import type { SmsMessage } from '@/contracts/comms';
import type { DeskAction } from '@/world/desks';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'basics.text.think': { thread: string };
    'basics.text.say': {
      thread: string;
      actorId: Id;
      body: string;
      media?: MediaItem;
      actions?: DeskAction[];
    };
    'basics.text.react': { messageId: Id; emoji: string };
    'basics.text.send': { pendingId: Id };
  }
}

/** Everything a text goes through before it leaves the phone. */
export function sendText(address: string, body: string, media?: MediaItem): void {
  const known = threadOf(address);
  const thread = known.last?.thread ?? (isNumber(address) ? storedNumber(address) : address);
  if (!hasMobile(os.get())) {
    threadsState.set(
      (s) => void s.pending.push({ id: newId('sms'), thread, body, media, at: clock.now(), state: 'failed' })
    );
    return;
  }
  deliver(thread, body, media);
}

function deliver(thread: string, body: string, media?: MediaItem): void {
  const { shown, key } = threadOf(thread);
  changeThread(key, (meta) => {
    delete meta.draft;
    delete meta.archived;
  });
  // The picture has to be known before anybody hears of the message.
  enclosed = media;
  sendSms(thread, body, shown.name);
  enclosed = undefined;
}
let enclosed: MediaItem | undefined;

export function retry(pendingId: Id): void {
  const item = threadsState.get().pending.find(({ id }) => id === pendingId);
  if (!item) return;
  if (!hasMobile(os.get())) {
    if (item.state === 'failed')
      return toast(os.get().quick.airplane ? 'Turn off airplane mode to send texts' : 'No mobile service');
    return threadsState.set((s) => {
      for (const waiting of s.pending) if (waiting.id === pendingId) waiting.state = 'failed';
    });
  }
  threadsState.set((s) => void (s.pending = s.pending.filter(({ id }) => id !== pendingId)));
  deliver(item.thread, item.body, item.media);
}

export function sendLater(address: string, body: string, at: number, media?: MediaItem): void {
  const id = newId('sms');
  const thread = threadOf(address).last?.thread ?? (isNumber(address) ? storedNumber(address) : address);
  threadsState.set((s) => void s.pending.push({ id, thread, body, media, at, state: 'scheduled' }));
  changeThread(threadKey(thread), (meta) => delete meta.draft);
  schedule('basics.text.send', { pendingId: id }, { at, key: `text:${id}` });
}

export function cancelLater(pendingId: Id): void {
  cancelTask(`text:${pendingId}`);
  threadsState.set((s) => void (s.pending = s.pending.filter(({ id }) => id !== pendingId)));
}

/* --------------------------------------------------- the other side ----------------------------------------------- */

/** What the player reacted with, or sent as a picture, in the words of the transcript. */
export function lineOf(message: SmsMessage): TranscriptLine {
  const { media, reactions } = threadsState.get();
  const picture = media[message.id];
  const mine = reactions[message.id]?.mine;
  const text = [
    picture &&
      `[sent a ${picture.kind === 'image' ? 'picture' : picture.kind}${inPicture(picture) ? `: ${inPicture(picture)}` : ''}]`,
    message.body,
    mine && message.direction === 'in' && `[${playerName()} reacted to this with ${mine}]`
  ]
    .filter(Boolean)
    .join(' ');
  return { from: message.direction === 'out' ? 'player' : 'actor', text, at: message.at };
}

export const transcriptOf = (key: string, limit = 24): TranscriptLine[] =>
  sms
    .get()
    .messages.filter((m) => threadKey(m.thread) === key)
    .slice(-limit)
    .map(lineOf);

const STOP = /^\s*(stop|stopall|unsubscribe|cancel|end|quit)\s*[.!]?\s*$/i;
const START = /^\s*(start|unstop|yes)\s*[.!]?\s*$/i;
const HELP = /^\s*(help|info)\s*[.!?]?\s*$/i;

/** Automatic senders understand three words; carriers require them to. Everything else goes nowhere. */
function answerAutomatically(message: SmsMessage): void {
  const key = threadKey(message.thread);
  const name = threadOf(message.thread).shown.name;
  const { stopped } = threadsState.get().meta[key] ?? {};
  const say = (body: string): void => {
    schedule(
      'basics.text.say',
      { thread: message.thread, actorId: '', body },
      { in: 2 * SECOND, key: `auto:${key}` }
    );
  };
  if (STOP.test(message.body)) {
    changeThread(key, (meta) => void (meta.stopped = true));
    say(
      `${name}: You have been unsubscribed and will receive no further messages. Reply START to resubscribe.`
    );
  } else if (stopped && START.test(message.body)) {
    changeThread(key, (meta) => void delete meta.stopped);
    say(
      `${name}: You are subscribed again. Msg & data rates may apply. Reply HELP for help, STOP to cancel.`
    );
  } else if (HELP.test(message.body))
    say(`${name}: Automated messages from this number. Msg frequency varies. Reply STOP to cancel.`);
}

function onSent(message: SmsMessage): void {
  const picture = enclosed;
  if (picture) {
    threadsState.set((s) => void (s.media[message.id] = picture));
  }
  const other = partyAt(message.thread);
  noticeWallets(message.body, {
    where: `Messages with ${threadOf(message.thread).shown.name}`,
    public: false,
    actorIds: other.kind !== 'nobody' && 'actorId' in other && other.actorId ? [other.actorId] : [],
    place: { app: 'sms', ref: message.thread }
  });
  const handler = smsHandlerFor(message.thread);
  if (handler) return handler(message);
  if (isOwnNumber(message.thread)) return;
  if (!isNumber(message.thread) || kindOfNumber(message.thread) === 'short')
    return answerAutomatically(message);
  if (kindOfNumber(message.thread) !== 'line') return;
  if (!inService(message.thread)) {
    threadsState.set((s) => void s.undelivered.push(message.id));
    return;
  }
  // People read when they get to it, and whoever writes three messages in a row gets one answer.
  schedule(
    'basics.text.think',
    { thread: message.thread },
    { in: 6 * SECOND, key: `text:think:${threadKey(message.thread)}` }
  );
}

/** What a text from an unknown number does to this one person, who is the same tomorrow. */
function mood(actor: Actor | undefined): string {
  const { warmth = 0.5, temper = 0.5, skepticism = 0.5 } = actor?.traits ?? {};
  if (warmth > 0.6 || (skepticism < 0.4 && temper < 0.6))
    return 'They are the kind who writes back: they ask who this is, or answer what was asked if it is harmless.';
  if (temper > 0.6) return 'They dislike that and usually say so in a few words, once.';
  return 'They mostly leave such texts unread; a reason that concerns them, or a second try that sounds human, makes them ask who it is.';
}

async function think(thread: string, waited: number, happened?: string): Promise<void | { retryIn: number }> {
  const key = threadKey(thread);
  const { media } = threadsState.get();
  const messages = sms.get().messages.filter((m) => threadKey(m.thread) === key);
  const newest = messages.at(-1);
  if (!newest || (newest.direction !== 'out' && !happened)) return;
  const party = partyAt(thread);
  if (party.kind === 'nobody') return;
  const stranger = party.kind === 'stranger';
  const actor = stranger ? strangerAt(thread) : party.actorId ? getActor(party.actorId) : undefined;
  const pictures = messages.slice(-3).flatMap(({ id }) => media[id] ?? []);
  try {
    if (pictures.length) await look(pictures);
    const transcript = transcriptOf(key);
    const reason = coldReason(key);
    const situation = reason
      ? `They themselves wrote to this number first, out of nowhere; the owner of the number only answers. ${reason} They go on being exactly that person: whoever is after something keeps at it, adapts, and drops people who waste their time; whoever got the wrong number notices, may be embarrassed or short, and is done.`
      : stranger
        ? `A text from a number they do not have saved. They see only the number, not who it is. ${mood(actor)}`
        : actor?.relation.familiarity && actor.relation.familiarity >= 12
          ? undefined
          : `They see ${playerName()}'s number on their phone.`;
    const unmet = stranger && !reason ? whoIsThere(actor, transcript, thread) : null;
    const now = [situation, unmet?.situation, happened].filter(Boolean).join(' ') || undefined;
    const result = party.desk
      ? await askDesk(party.desk, { channel: 'sms', transcript, situation: now })
      : actor &&
        (await converse({
          actorId: actor.id,
          channel: 'sms',
          transcript,
          situation: now,
          abilities: unmet?.abilities,
          place: { app: 'sms', ref: thread }
        }).catch((error: unknown) => {
          unmet?.settle();
          throw error;
        }));
    if (!result) return;
    if ('actions' in result) unmet?.settle(result.actions);
    const { decision, delayMs, reaction } = result;
    if (decision !== 'later')
      threadsState.set((s) => {
        for (const m of messages.slice(-8)) if (m.direction === 'out') s.seen[m.id] ??= clock.now() + delayMs;
      });
    if (reaction && !party.desk)
      schedule('basics.text.react', { messageId: newest.id, emoji: reaction }, { in: delayMs });
    let at = delayMs;
    result.messages.forEach((body, i) => {
      at += typingTime(body);
      const last = i === result.messages.length - 1;
      const actions = last && 'actions' in result ? (result.actions as DeskAction[] | undefined) : undefined;
      schedule(
        'basics.text.say',
        {
          thread,
          actorId: actor?.id ?? ('actorId' in result ? String(result.actorId) : ''),
          body,
          ...(actions?.length && party.desk && { actions })
        },
        { in: at }
      );
    });
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
    if (error.problem !== 'refused' && waited < DAY) return { retryIn: MINUTE };
  }
}

/** Two thumbs, about 40 words a minute, and never a full minute for one message. */
export const typingTime = (body: string): number => Math.min(45, 1.5 + body.length * 0.09) * SECOND;

/** Somebody is typing right now: their next message is due within the time it takes to type it. */
export function isTyping(key: string, now: number): boolean {
  if (!threadsState.get().settings.typing) return false;
  return pendingTasks('basics.text.say').some(
    ({ payload, at }) =>
      payload.actorId && threadKey(payload.thread) === key && at > now && at - now <= typingTime(payload.body)
  );
}

/** A message came in: spam and blocked numbers stay quiet, unsubscribed senders do not get through at all. */
function onReceived(message: SmsMessage): void {
  const key = threadKey(message.thread);
  const thread = threadOf(message.thread);
  const hush = (): void =>
    dismissNotifications((n) => n.appId === 'messages' && n.at === message.at && n.body === message.body);
  if (thread.meta.stopped && !message.body.startsWith(`${thread.shown.name}: You have been unsubscribed`)) {
    sms.set((s) => void (s.messages = s.messages.filter(({ id }) => id !== message.id)));
    return hush();
  }
  if (folderOf(thread) === 'spam' || isBlocked(message.thread)) return hush();
  if (thread.meta.archived) changeThread(key, (meta) => void delete meta.archived);
}

/** Names on notifications are the ones from the contacts, and the buttons are what the message calls for. */
function finishNotification(message: SmsMessage): void {
  const { shown, meta } = threadOf(message.thread);
  const kind = isNumber(message.thread) ? kindOfNumber(message.thread) : 'short';
  const code = codeIn(message.body);
  const actions = [
    ...(code ? [{ id: `copy:${code}`, label: `Copy "${code}"` }] : []),
    { id: 'read', label: 'Mark as read' },
    ...(kind === 'line' || !!smsHandlerFor(message.thread)
      ? [{ id: 'reply', label: 'Reply', input: true }]
      : [])
  ];
  notifications.set((s) => {
    const item = s.items.find(
      (n) => n.appId === 'messages' && n.at === message.at && n.body === message.body
    );
    if (!item) return;
    item.title = shown.name;
    // A picture without words.
    if (!item.body) item.body = 'Picture';
    if (shown.avatarUrl) item.avatarUrl ??= shown.avatarUrl;
    if (meta.muted) item.silent = true;
    item.actions = actions;
  });
}

async function press({ item, action, text }: WorldEvents['notification.action']): Promise<void> {
  const thread = item.group?.slice('sms:'.length);
  if (item.appId !== 'messages' || !thread) return;
  if (action.startsWith('copy:'))
    toast((await copyText(action.slice(5))) ? 'Code copied' : 'Your browser did not allow copying');
  markRead(threadKey(thread));
  if (action === 'reply' && text) sendText(thread, text);
}

export function startTexting(): Unsubscribe[] {
  return [
    bus.on('sms.sent', onSent),
    bus.on('notification.action', (pressed) => void press(pressed)),
    bus.on('sms.received', (message) => {
      // The notification follows the event, in the same step.
      queueMicrotask(() => {
        onReceived(message);
        finishNotification(message);
      });
    }),
    openPayRoom('sms', ({ ref, happened, waited }) => think(ref, waited, happened)),
    onTask('basics.text.think', ({ thread }, task) => think(thread, waitedFor(task))),
    onTask('basics.text.say', async ({ thread, actorId, body, media, actions }, task) => {
      // Whoever answers has read what was there, also when the answer was sped up.
      const read = sms.get().messages.filter((m) => threadKey(m.thread) === threadKey(thread));
      threadsState.set((s) => {
        for (const { id } of read) if (s.seen[id] > task.at) s.seen[id] = task.at;
      });
      const { id } = receiveSms({
        thread,
        threadName: threadOf(thread).shown.name,
        body,
        at: task.at,
        ...(actorId && { actorId })
      });
      if (media) threadsState.set((s) => void (s.media[id] = media));
      if (actions?.length) await carryOut(actions);
    }),
    onTask('basics.text.react', ({ messageId, emoji }) => {
      threadsState.set((s) => {
        s.reactions[messageId] = { ...s.reactions[messageId], theirs: emoji };
      });
    }),
    onTask('basics.text.send', ({ pendingId }) => retry(pendingId))
  ];
}
