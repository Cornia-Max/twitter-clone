import { BrainError } from '@/brain';
import { clock, MINUTE, SECOND, useNow } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { onTask, schedule } from '@/kernel/scheduler';
import { createSlice } from '@/kernel/slice';
import { notify } from '@/world/comms';
import { askDesk, carryOut, openDesk } from '@/world/desks';
import type { Desk, DeskAction } from '@/world/desks';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'web.support.ask': { desk: string };
    'web.support.answer': { desk: string; messages: string[]; actions: DeskAction[] };
  }
}

export interface SupportMessage {
  id: Id;
  from: 'player' | 'agent';
  text: string;
  at: Ms;
}
interface Thread {
  messages: SupportMessage[];
  readAt: Ms;
  dueAt: Ms | null;
  /** Claude could not be asked; it is tried again by itself. */
  waiting?: boolean;
}
const EMPTY: Thread = { messages: [], readAt: 0, dueAt: null };

/** Written conversations with the help desks of all products of this module. */
const support = createSlice('web_support', () => ({ threads: {} as Record<string, Thread> }), {
  compact: (s) => ({
    threads: Object.fromEntries(
      Object.entries(s.threads).map(([id, t]) => [id, { ...t, messages: t.messages.slice(-150) }])
    )
  })
});

export interface HelpDesk {
  desk: Desk;
  /** How the chat describes itself, how fast people are, and when they are there. */
  situation: (now: Ms) => string;
  delay: (now: Ms) => [least: Ms, most: Ms];
  /** Where the answer is read: an app when there is one. */
  open?: { appId: string; path: string };
}
const desks = new Map<string, HelpDesk>();

const change = (desk: string, edit: (thread: Thread) => void): void =>
  support.set((s) => edit((s.threads[desk] ??= { ...EMPTY, messages: [] })));

export function writeToSupport(desk: string, text: string): void {
  const clean = text.trim().slice(0, 4000);
  if (!clean) return;
  change(
    desk,
    (t) => void t.messages.push({ id: newId('msg'), from: 'player', text: clean, at: clock.now() })
  );
  // Several messages in a row are one question.
  schedule('web.support.ask', { desk }, { in: 7 * SECOND, key: `web.support.ask:${desk}` });
}

export const readSupport = (desk: string): void => change(desk, (t) => void (t.readAt = clock.now()));

export function useSupport(desk: string): Thread & { typing: boolean; unread: number } {
  const { thread = EMPTY } = support.use((s) => ({ thread: s.threads[desk] }));
  const now = useNow(SECOND);
  return {
    ...thread,
    typing: thread.dueAt !== null && now > thread.dueAt - 25 * SECOND,
    unread: thread.messages.filter((m) => m.from === 'agent' && m.at > thread.readAt).length
  };
}

async function ask(id: string): Promise<{ retryIn: number } | void> {
  const help = desks.get(id);
  const thread = support.get().threads[id];
  if (!help || thread?.messages.at(-1)?.from !== 'player') return;
  const now = clock.now();
  try {
    const answer = await askDesk(help.desk, {
      channel: 'support_chat',
      transcript: thread.messages
        .slice(-30)
        .map((m) => ({ from: m.from === 'player' ? 'player' : 'actor', text: m.text, at: m.at })),
      situation: help.situation(now),
      mustReply: true
    });
    if (!answer.messages.length) {
      // Nobody has looked at it yet. A question is never left without an answer.
      change(id, (t) => void (t.waiting = true));
      return { retryIn: 20 * MINUTE };
    }
    const [least, most] = help.delay(now);
    const delay = Math.min(Math.max(answer.delayMs, least), most);
    change(id, (t) => {
      t.dueAt = now + delay;
      t.waiting = false;
    });
    schedule(
      'web.support.answer',
      { desk: id, messages: answer.messages, actions: answer.actions },
      { in: delay, key: `web.support.answer:${id}` }
    );
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
    change(id, (t) => void (t.waiting = true));
    return { retryIn: 5 * MINUTE };
  }
}

export const startHelp = (help: HelpDesk): Unsubscribe => {
  desks.set(help.desk.id, help);
  return openDesk(help.desk);
};

export const startSupport = (): Unsubscribe[] => [
  onTask('web.support.ask', ({ desk }) => ask(desk)),
  onTask('web.support.answer', async ({ desk, messages: [first, ...rest], actions }, { at }) => {
    await carryOut(actions);
    change(desk, (t) => {
      t.messages.push({ id: newId('msg'), from: 'agent', text: first, at });
      t.dueAt = rest.length ? at + 6 * SECOND : null;
    });
    const help = desks.get(desk);
    if (help?.open)
      notify({
        appId: help.open.appId,
        title: help.desk.org,
        body: first,
        path: help.open.path,
        group: desk,
        at
      });
    if (rest.length)
      schedule(
        'web.support.answer',
        { desk, messages: rest, actions: [] },
        { at: at + 6 * SECOND, key: `web.support.answer:${desk}` }
      );
  })
];
