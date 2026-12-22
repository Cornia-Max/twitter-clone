import { useEffect, useRef, useState } from 'react';

export interface Live<T> {
  data?: T;
  loading: boolean;
  reload: () => void;
}

/**
 * For answers the mirror deliberately never keeps (prices, raw files). `useMirror` asks again when an answer
 * arrives and expects to find it in memory, so these would be asked for without end.
 */
export function useLive<T>(ask: () => Promise<T> | null, key: string): Live<T> {
  const latest = useRef(ask);
  useEffect(() => void (latest.current = ask));
  const [attempt, setAttempt] = useState(0);
  const [answer, setAnswer] = useState<{ of: string; data?: T }>();
  const of = `${key} ${attempt}`;
  useEffect(() => {
    let current = true;
    void Promise.resolve(latest.current()).then(
      (data) => current && setAnswer({ of, data: data ?? undefined }),
      () => current && setAnswer({ of })
    );
    return () => void (current = false);
  }, [of]);
  const here = answer?.of === of;
  return {
    data: here ? answer.data : undefined,
    loading: !here,
    reload: () => setAttempt((n) => n + 1)
  };
}
