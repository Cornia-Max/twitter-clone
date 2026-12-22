import { useCallback, useEffect, useState } from 'react';
import { atWork, helper, keyOf, readTalk, standingOf, suggest } from '@/world/helper';
import type { Advice, HelperApp, Sent, Standing, Suggested, Talk } from '@/world/helper';

export interface Helped {
  talk?: Talk;
  /** Three answers to the newest message, once there are any. */
  suggested?: Suggested;
  advice?: Advice;
  busy?: string;
  problem?: string;
  standing?: Standing;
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
  const load = useCallback((again?: boolean) => void suggest(app, ref, again), [app, ref]);
  return {
    talk: now,
    suggested: state.suggested && state.suggested.stamp === now?.stamp ? state.suggested : undefined,
    advice: state.advice && state.advice.stamp === now?.stamp ? state.advice : undefined,
    busy,
    problem,
    standing: standingOf(app, ref),
    sent: state.sent.filter((one) => one.app === app && one.ref === ref),
    load
  };
}

/** Whether the player wants the assistant's buttons in the apps at all. */
export const useHelperOn = (): boolean => helper.use((s) => s.on);
