import { newId } from '@/kernel/ids';
import { patchMessage } from './state';
import type { Id } from '@/contracts/common';
import type { Step, Undo } from './state';

/** One answer of v0 while it is being worked on. The conversation can move into that of a project on the way. */
export interface Run {
  chatId: Id;
  readonly messageId: Id;
  readonly signal: AbortSignal;
  /** What the person wrote for this, word by word. */
  readonly asked: string;
}

export interface Tick {
  tell(label: string): void;
  done(label?: string, undo?: Undo): void;
  fail(label?: string): void;
  /** Not worth a line afterwards. */
  drop(): void;
}

/** A line in the answer that appears when something begins and says at the end how it went. */
export function step(run: Run, kind: Step['kind'], label: string, path?: string): Tick {
  const id = newId('step');
  patchMessage(
    run.chatId,
    run.messageId,
    (m) => void (m.steps ??= []).push({ id, kind, label, state: 'run', ...(path && { path }) })
  );
  const change = (recipe: (mine: Step) => void): void =>
    patchMessage(run.chatId, run.messageId, (m) => {
      const mine = m.steps?.find((one) => one.id === id);
      if (mine) recipe(mine);
    });
  const end =
    (state: Step['state']) =>
    (words?: string, undo?: Undo): void =>
      change((mine) => {
        mine.state = state;
        if (words) mine.label = words;
        if (undo) mine.undo = undo;
      });
  return {
    tell: (words) => change((mine) => void (mine.label = words)),
    done: end('done'),
    fail: end('fail'),
    drop: () =>
      patchMessage(run.chatId, run.messageId, (m) => {
        m.steps = m.steps?.filter((one) => one.id !== id);
      })
  };
}
