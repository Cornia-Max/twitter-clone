import { clock, DAY } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import type { Id, Unsubscribe } from '@/contracts/common';
import type { Advice, Deputy, HelperApp, Place, Sent, Standing, Suggested, Talk } from './types';

const newest = <T extends { at: number }>(all: Record<string, T>, keep: number): Record<string, T> =>
  Object.fromEntries(
    Object.entries(all)
      .sort(([, a], [, b]) => b.at - a.at)
      .slice(0, keep)
  );

export const helper = createSlice(
  'helper',
  () => ({
    /** The buttons and suggestions in the apps. */
    on: true,
    /** Leave the player's spelling as it is. */
    raw: false,
    suggested: {} as Record<string, Suggested>,
    advice: {} as Record<string, Advice>,
    /** "Answer for me", by conversation. */
    standing: {} as Record<string, Standing>,
    /** The same for everybody who writes. */
    all: { on: false, rule: '', since: 0 },
    sent: [] as Sent[],
    /** Texts of ours, so that nobody learns the player's voice from them. */
    ours: [] as string[],
    /** Gaps that were left in a text: '[start date]'. */
    gaps: [] as string[],
    /** What probably belongs into a gap, for the player to say yes to. */
    guesses: {} as Record<string, string>
  }),
  {
    compact: (s) => ({
      ...s,
      suggested: newest(s.suggested, 80),
      advice: newest(s.advice, 60),
      standing: Object.fromEntries(
        Object.entries(s.standing).filter(([, one]) => one.on || clock.now() - one.since < 60 * DAY)
      ),
      sent: s.sent.slice(0, 200),
      ours: s.ours.slice(-200),
      gaps: s.gaps.slice(-120),
      guesses: Object.fromEntries(Object.entries(s.guesses ?? {}).slice(-120))
    })
  }
);

/** What is being written right now, and what went wrong. */
export const atWork = createSlice(
  'helper_work',
  () => ({ busy: {} as Record<string, string>, problem: {} as Record<string, string> }),
  { persist: false }
);

export const keyOf = ({ app, ref }: { app: HelperApp; ref: string }): string => `${app}:${ref}`;

const places = new Map<HelperApp, Place>();
const onArrival = new Set<(app: HelperApp, ref: string) => void>();
/** For whoever answers by themselves. The apps start in any order, so it may be told of only later. */
export function whenArrived(told: (app: HelperApp, ref: string) => void): () => void {
  onArrival.add(told);
  return () => void onArrival.delete(told);
}
/** An app opens itself to the helper. Call it in `start()`. */
export function helpIn(app: HelperApp, place: Place): Unsubscribe {
  places.set(app, place);
  const stop = place.listen?.((ref) => onArrival.forEach((told) => told(app, ref)));
  return () => stop?.();
}
export const placeOf = (app: HelperApp): Place | undefined => places.get(app);
/** Whether somebody who writes there is noticed at all, so that they can be answered for the player. */
export const hearsIn = (app: HelperApp, ref: string): boolean => {
  const place = places.get(app);
  return !!place?.listen && (place.hears?.(ref) ?? true);
};

interface Deputies {
  answers: (talk: Talk) => Deputy | undefined;
  /** Calls back when it may have changed. */
  changed: (told: () => void) => Unsubscribe;
}
let deputies: Deputies | undefined;
/** Whoever decides for a whole company comes first: two of them must never answer the same message. */
export function letDeputies(next: Deputies): Unsubscribe {
  deputies = next;
  return () => {
    if (deputies === next) deputies = undefined;
  };
}
export const deputyFor = (talk: Talk | undefined): Deputy | undefined => talk && deputies?.answers(talk);
export const whenDeputiesChange = (told: () => void): Unsubscribe =>
  deputies?.changed(told) ?? (() => undefined);

export const placesOpen = (): [HelperApp, Place][] => [...places];

export const readTalk = async (app: HelperApp, ref: string): Promise<Talk | undefined> =>
  places.get(app)?.read(ref);

const same = (text: string): string => text.replace(/\s+/g, ' ').trim().toLowerCase();
export const isOurs = (text: string): boolean => helper.get().ours.includes(same(text).slice(0, 160));
export function rememberOurs(...texts: string[]): void {
  helper.set((s) => {
    s.ours = [...s.ours, ...texts.map((text) => same(text).slice(0, 160)).filter(Boolean)].slice(-200);
  });
}

export const work = (key: string, what: string | null, problem?: string): void =>
  atWork.set((s) => {
    if (what === null) delete s.busy[key];
    else s.busy[key] = what;
    if (problem) s.problem[key] = problem;
    else delete s.problem[key];
  });

export const sentFor = (app: HelperApp, ref: string, all = helper.get().sent): Sent[] =>
  all.filter((one) => one.app === app && one.ref === ref);
export const forgetSuggested = (key: Id): void => helper.set((s) => void delete s.suggested[key]);
