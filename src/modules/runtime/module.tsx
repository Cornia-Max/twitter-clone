import { provide } from '@/kernel/services';
import { watchPrograms } from '@/kernel/time';
import { openPython, startPython } from './python';
import { runningScripts } from './python/worker-link';
import { openShell, startShell } from './shell';
import type { ModuleDef } from '@/contracts/module';

/** Python and shell: what runs behind every terminal, notebook and editor. */
const definition: ModuleDef = {
  id: 'runtime',
  start: () => {
    provide('runtime', { openPython, openShell });
    return [...startPython(), ...startShell(), watchPrograms(runningScripts)];
  }
};

export default definition;
