import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { createSlice } from '@/kernel/slice';
import type { Id, Ms } from '@/contracts/common';
import type { Angle } from './number';

export interface Calculation {
  id: Id;
  text: string;
  result: string;
  angle: Angle;
  at: Ms;
}

export const calculator = createSlice(
  'basics_calculator',
  () => ({
    text: '',
    at: 0,
    angle: 'deg' as Angle,
    /** Newest first. */
    history: [] as Calculation[],
    expanded: false,
    /** What the number at the start of the text really is, so that 1÷3 stays a third after "=". */
    carry: null as { shown: string; exact: string } | null,
    memory: null as string | null,
    theme: 'system' as 'system' | 'light' | 'dark'
  }),
  { compact: (s) => ({ ...s, history: s.history.slice(0, 200) }) }
);

/** The text with the exact value in place of the rounded one it starts with. */
export function exactly(text: string): string {
  const { carry } = calculator.get();
  if (!carry || !text.startsWith(carry.shown) || /^[\d.E]/.test(text.slice(carry.shown.length))) return text;
  return `(${carry.exact})${text.slice(carry.shown.length)}`;
}

export function remember(text: string, result: string): void {
  calculator.set((s) => {
    if (s.history[0]?.text !== text || s.history[0].result !== result)
      s.history.unshift({ id: newId('calc'), text, result, angle: s.angle, at: clock.now() });
  });
}
