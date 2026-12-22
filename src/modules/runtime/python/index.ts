import { bus } from '@/kernel/bus';
import { closeAll, warmUp } from './pool';
import { Session } from './session';
import { startPythonStack } from './stack';
import type { Unsubscribe } from '@/contracts/common';
import type { RuntimeService } from '@/contracts/runtime';

export { registerPythonHost } from './hosts';
export type { PythonCaller } from './hosts';

/** Real CPython in a worker, on the files and hardware of one machine. */
export const openPython: RuntimeService['openPython'] = (options) => new Session(options);

/** Apps that will want an interpreter soon. */
const EAGER = /term|code|colab|jupyter|notebook|cursor/i;

/** Listeners and warm-up. Called once at boot. */
export function startPython(): Unsubscribe[] {
  return [
    bus.on('os.appOpened', ({ appId }) => void (EAGER.test(appId) && warmUp())),
    closeAll,
    ...startPythonStack()
  ];
}
