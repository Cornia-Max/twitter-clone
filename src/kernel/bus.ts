import type { Unsubscribe } from '@/contracts/common';

/**
 * Facts that happened in the world. Extend from your module, never edit this file:
 *
 *   declare module '@/kernel/bus' { interface WorldEvents { 'pod.started': { machineId: Id } } }
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface WorldEvents {}

type Handler = (payload: never) => void;
const handlers = new Map<string, Set<Handler>>();

export const bus = {
  on<K extends keyof WorldEvents>(type: K, handler: (payload: WorldEvents[K]) => void): Unsubscribe {
    const set = handlers.get(type as string) ?? new Set<Handler>();
    handlers.set(type as string, set);
    set.add(handler as Handler);
    return () => void set.delete(handler as Handler);
  },
  /** Listeners are isolated: one module's bug never stops another from hearing the event. */
  emit<K extends keyof WorldEvents>(type: K, payload: WorldEvents[K]): void {
    for (const handler of [...(handlers.get(type as string) ?? [])])
      try {
        (handler as (p: WorldEvents[K]) => void)(payload);
      } catch (error) {
        console.error(`[bus] listener for ${String(type)} failed`, error);
      }
  },
  clear(): void {
    handlers.clear();
  }
};
