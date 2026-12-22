import { SECOND } from '@/kernel/clock';
import { clamp, rng } from '@/kernel/rng';
import type { Message, UserId } from './types';
import type { Id, Ms } from '@/contracts/common';

/** Things decided in one go and carried out over the next seconds and minutes. */
export type Planned =
  | { type: 'say'; at: Ms; typingFrom: Ms; message: Message }
  | { type: 'react'; at: Ms; messageId: Id; emoji: string; byId: UserId }
  /** They do what they agreed to, once they have said so. */
  | { type: 'act'; at: Ms; actorId: UserId; act: string; args: Record<string, string | number | undefined> }
  | { type: 'moderate'; at: Ms; messageId: Id; byId: UserId; action: ModAction; reason: string };
export type ModAction = 'delete' | 'timeout' | 'kick' | 'ban';

export interface DraftLine {
  message: Message;
  /** Seconds of silence before they start typing. */
  waitSec: number;
}
export interface DraftReaction {
  /** An existing message or one of the drafts. */
  messageId: Id;
  byId: UserId;
  emoji: string;
}

/** How long someone takes to type this on a keyboard or phone, stable per person. */
export function typingMs(text: string, authorId: UserId): Ms {
  const speed = rng(`typing:${authorId}`).float(5, 11);
  return clamp((text.length / speed) * SECOND + 600, 1.2 * SECOND, 24 * SECOND);
}

/**
 * Turns decided lines into a timetable. People pause, type at their own speed and overlap: someone else can be typing
 * while a message lands, the same person cannot.
 */
export function planBurst(input: {
  lines: DraftLine[];
  reactions: DraftReaction[];
  start: Ms;
  /** Set for conversations that already happened: they are laid out between `start` and `until`. */
  until?: Ms;
  /** When messages that already exist were sent. */
  sentAt?: (messageId: Id) => Ms | undefined;
}): Planned[] {
  const { lines, reactions, start, until, sentAt } = input;
  const plan: Planned[] = [];
  let last = start;
  let lastAuthor: UserId | undefined;
  for (const { message, waitSec } of lines) {
    const wait = clamp(Number.isFinite(waitSec) ? waitSec : 5, 0, 900) * SECOND;
    const typing = typingMs(message.text, message.authorId);
    const overlap = !lastAuthor || message.authorId === lastAuthor ? 0 : Math.min(typing * 0.5, 5 * SECOND);
    const at = Math.max(last + SECOND, last + wait + typing - overlap);
    plan.push({ type: 'say', at, typingFrom: Math.max(at - typing, start), message: { ...message, at } });
    last = at;
    lastAuthor = message.authorId;
  }

  if (until !== undefined && last > start) {
    // Real chats fill the time there was: stretch or squeeze the pauses, keep the order.
    const scale = Math.max(1, until - start) / (last - start);
    for (const item of plan) {
      item.at = Math.round(start + (item.at - start) * scale);
      if (item.type === 'say') {
        item.typingFrom = item.at;
        item.message = { ...item.message, at: item.at };
      }
    }
  }

  const spoken = new Map(
    plan.flatMap((item) => (item.type === 'say' ? [[item.message.id, item.at] as const] : []))
  );
  reactions.forEach(({ messageId, byId, emoji }, i) => {
    const seen = spoken.get(messageId) ?? sentAt?.(messageId);
    if (seen === undefined) return;
    const r = rng(`react:${messageId}:${byId}:${i}`);
    const at = Math.max(seen, start) + r.float(3, 45) * SECOND;
    plan.push({ type: 'react', at: until === undefined ? at : Math.min(at, until), messageId, byId, emoji });
  });
  return plan.sort((a, b) => a.at - b.at);
}

/** What is due, and what is still to come. */
export function takeDue(plan: Planned[], now: Ms): { due: Planned[]; rest: Planned[] } {
  return { due: plan.filter(({ at }) => at <= now), rest: plan.filter(({ at }) => at > now) };
}

/** Who is shown typing at this moment. */
export function typingAt(plan: readonly Planned[], now: Ms): UserId[] {
  return [
    ...new Set(
      plan.flatMap((item) =>
        item.type === 'say' && item.message.kind === 'text' && item.typingFrom <= now && now < item.at
          ? [item.message.authorId]
          : []
      )
    )
  ];
}
