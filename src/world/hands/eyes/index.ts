import { BENCH } from '@/os/dev';
import { deskOf } from '../desk';
import { offerTools } from '../tools';
import type { Tool } from '@/contracts/hands';
import type * as Eyes from './tools';
import type { Unsubscribe } from '@/contracts/common';

/* People look at pages, terminals and pictures, and show others what they really see. Loaded when somebody does so for
   the first time. */

export { accountsFor, deviceOf } from './device';
export type { Device } from './device';

declare global {
  interface Window {
    /** Workbench only. */
    __eyes?: typeof Eyes & { deskOf: typeof deskOf };
  }
}

export function startEyes(): Unsubscribe {
  let tools: Tool[] = [];
  const loading = import('./tools').then((all) => {
    tools = all.eyesTools();
    if (BENCH) window.__eyes = { ...all, deskOf };
  });
  loading.catch((error: unknown) => console.error('[eyes]', error));
  return offerTools('eyes', () => tools);
}
