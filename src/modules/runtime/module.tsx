import { provide } from '@/kernel/services';
import { openPython, startPython } from './python';
import { openShell, startShell } from './shell';
import type { ModuleDef } from '@/contracts/module';

/** Python and shell: what runs behind every terminal, notebook and editor. */
const definition: ModuleDef = {
  id: 'runtime',
  start: () => {
    provide('runtime', { openPython, openShell });
    return [...startPython(), ...startShell()];
  }
};

export default definition;
