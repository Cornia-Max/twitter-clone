import { BrainError } from '@/brain';
import type { Id } from '@/contracts/common';
import type { HostingProject } from '@/contracts/web';
import type { StepKind, Undo } from '../state';

export interface Context {
  chatId: Id;
  /** The project this conversation is about, if there is one. */
  project?: HostingProject;
  /** What the person wrote for this request, word by word. What costs money has to be in here. */
  asked: string;
  /** They tapped the button for exactly this. */
  confirmed?: boolean;
  signal: AbortSignal;
  /** New words for the step that is running. */
  tell(label: string): void;
}

export interface Done {
  ok: boolean;
  /** What came out of it, for the model: facts, no advice. */
  say: string;
  /** What the step is called from now on. */
  label?: string;
  undo?: Undo;
  /** Visitors may notice: everything is tested again afterwards. */
  changed?: boolean;
  /** The tests that follow are the step, this one is not shown. */
  quiet?: boolean;
  /** Only the person can say yes to this. */
  offer?: { label: string; note?: string; args?: Record<string, string> };
  /** A page of this world where the person adds what only they know. */
  open?: { url: string; label: string };
  /** The conversation goes on in that of a project. */
  movedTo?: Id;
}

export interface Action {
  name: string;
  /** How it is written: 'domain="tidewell.com"'. */
  args: string;
  about: string;
  /** Looking is always allowed, doing only with the switch on, paying only when it was asked for. */
  kind: 'look' | 'do' | 'pay';
  icon: StepKind;
  /** Works before there is a project. */
  free?: boolean;
  /** What the person sees while it runs. */
  begin(args: Record<string, string>, context: Context): string;
  /** On the button when the switch is off. */
  button?(args: Record<string, string>, context: Context): string;
  run(args: Record<string, string>, context: Context): Promise<Done>;
}

export function stopped(signal: AbortSignal): void {
  if (signal.aborted) throw new BrainError('aborted', 'Canceled');
}
export const rest = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((done, fail) => {
    const off = (): void => {
      clearTimeout(timer);
      fail(new BrainError('aborted', 'Canceled'));
    };
    if (signal.aborted) return off();
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', off);
      done();
    }, ms);
    signal.addEventListener('abort', off, { once: true });
  });
/** Stop does not wait for something slow to finish. What was begun outside goes on. */
export const orStop = <T>(work: Promise<T>, signal: AbortSignal): Promise<T> =>
  Promise.race([
    work,
    new Promise<never>((_, fail) => {
      const off = (): void => fail(new BrainError('aborted', 'Canceled'));
      if (signal.aborted) off();
      signal.addEventListener('abort', off, { once: true });
    })
  ]);

/** The button that leads to what Stripe still wants to know before it pays out real money. */
export const FINISH = 'Finish at Stripe';
