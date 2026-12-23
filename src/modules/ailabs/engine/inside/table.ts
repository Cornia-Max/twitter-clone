import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { createSlice } from '@/kernel/slice';
import type { Id, Ms } from '@/contracts/common';
import type { Colleague } from './state';

/** What was said at the table about what comes when, newest last. */
export interface LineupTalk {
  id: Id;
  labId: Id;
  at: Ms;
  who: Colleague | null;
  text: string;
}
export const table = createSlice('ailabs_lineup', () => ({ said: [] as LineupTalk[] }), {
  compact: (s) => ({ said: s.said.slice(-60) })
});
export const lineupKey = (labId: Id): string => `lineup:${labId}`;
export const talkOf = (labId: Id, said: LineupTalk[]): LineupTalk[] =>
  said.filter((one) => one.labId === labId).slice(-12);
export const say = (labId: Id, who: Colleague | null, text: string): void =>
  table.set((s) => void s.said.push({ id: newId('said'), labId, at: clock.now(), who, text }));

/** What cannot be decided at this table. Said by a person of the company, once, and nothing of it is written down. */
export const STAY = `What is decided here is the name, what it is for, how it behaves, the price, who gets it and the day. If the head asks for something else, a result on a test, another architecture, more data or computers, more users or more money from it, one of the people says in one plain sentence that this is not settled at this table, in their own words, and turns to what is. Nobody promises, guesses or names a result, a percentage or how a model is made or measured, nor how many people use it.`;
