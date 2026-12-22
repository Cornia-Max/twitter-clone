import type { SimRequest, SimResponse } from '@/contracts/web';
import type { Unsubscribe } from '@/contracts/common';

export type Handler = (request: SimRequest) => Promise<SimResponse>;

/** Hosts answered inside the world. The newest registration for a host wins; removing it restores the one before. */
const handlers = new Map<string, Handler[]>();

export function handle(host: string, handler: Handler): Unsubscribe {
  const key = host.toLowerCase();
  handlers.set(key, [...(handlers.get(key) ?? []), handler]);
  return () => {
    const rest = (handlers.get(key) ?? []).filter((other) => other !== handler);
    if (rest.length) handlers.set(key, rest);
    else handlers.delete(key);
  };
}

export function handlerFor(host: string): Handler | undefined {
  const wanted = host.toLowerCase();
  const exact = handlers.get(wanted)?.at(-1) ?? handlers.get(wanted.replace(/:\d+$/, ''))?.at(-1);
  if (exact) return exact;
  for (const [pattern, list] of handlers)
    if (pattern.startsWith('*.') && wanted.replace(/:\d+$/, '').endsWith(pattern.slice(1)))
      return list.at(-1);
}

export const hasHandler = (host: string): boolean => !!handlerFor(host);
export const handledHosts = (): string[] => [...handlers.keys()];
