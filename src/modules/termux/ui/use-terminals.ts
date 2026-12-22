import { useEffect, useReducer } from 'react';
import { tryService } from '@/kernel/services';

/** Draws again when a session's title, folder or program changes. */
export function useTerminals(): void {
  const [, again] = useReducer((n: number) => n + 1, 0);
  useEffect(() => tryService('terminals')?.subscribe(again), []);
}
