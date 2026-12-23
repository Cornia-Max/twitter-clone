import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { usage } from '@/brain';
import { secrets, settings } from '@/world/settings';
import {
  asleep,
  atWork,
  deputyFor,
  hearsIn,
  helper,
  keyOf,
  readTalk,
  standingOf,
  suggest,
  whenDeputiesChange
} from '@/world/helper';
import type { Advice, Deputy, HelperApp, Sent, Standing, Suggested, Talk } from '@/world/helper';

export interface Helped {
  talk?: Talk;
  /** Three answers to the newest message, once there are any. */
  suggested?: Suggested;
  advice?: Advice;
  busy?: string;
  problem?: string;
  standing?: Standing;
  /** The autopilot answers here, so nobody else does. */
  deputy?: Deputy;
  /** "Answer for me" can be turned on here. */
  offers: boolean;
  sent: Sent[];
  load: (again?: boolean) => void;
}

/** What the assistant has for a conversation. `version` is anything that changes with a new message. */
export function useHelper(app: HelperApp, ref: string, version: unknown): Helped {
  const key = keyOf({ app, ref });
  const [talk, setTalk] = useState<{ key: string; talk?: Talk }>({ key });
  useEffect(() => {
    let on = true;
    void readTalk(app, ref).then((next) => on && setTalk({ key, talk: next }));
    return () => void (on = false);
  }, [app, ref, key, version]);
  const now = talk.key === key ? talk.talk : undefined;
  const state = helper.use((s) => ({
    suggested: s.suggested[key],
    advice: s.advice[key],
    standing: s.standing[key],
    all: s.all,
    sent: s.sent
  }));
  const { busy, problem } = atWork.use((s) => ({ busy: s.busy[key], problem: s.problem[key] }));
  const deputy = useDeputy(now);
  const load = useCallback((again?: boolean) => void suggest(app, ref, again), [app, ref]);
  return {
    talk: now,
    suggested: state.suggested && state.suggested.stamp === now?.stamp ? state.suggested : undefined,
    advice: state.advice && state.advice.stamp === now?.stamp ? state.advice : undefined,
    busy,
    problem,
    standing: deputy ? undefined : standingOf(app, ref),
    deputy,
    offers: !deputy && hearsIn(app, ref),
    sent: state.sent.filter((one) => one.app === app && one.ref === ref),
    load
  };
}

function useDeputy(talk: Talk | undefined): Deputy | undefined {
  // As text, because React compares it with the one before.
  const one = useSyncExternalStore(
    whenDeputiesChange,
    () => JSON.stringify(deputyFor(talk) ?? null),
    () => 'null'
  );
  return (JSON.parse(one) as Deputy | null) ?? undefined;
}

/** Why "Answer for me" would not answer right now: no key, or the budget of today is used up. */
export function useAsleep(): string | undefined {
  secrets.use((s) => !!s.anthropicKey);
  settings.use((s) => s.dailyBudgetUsd);
  usage.use((s) => s.totalUsd);
  return asleep();
}

/** Whether the player wants the assistant's buttons in the apps at all. */
export const useHelperOn = (): boolean => helper.use((s) => s.on);
