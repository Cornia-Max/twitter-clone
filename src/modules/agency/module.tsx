import { startDeeds } from '@/world/deeds';
import type { ModuleDef } from '@/contracts/module';

/** Free will: companies, governments and strangers act by themselves, and the world remembers. */
const definition: ModuleDef = { id: 'agency', start: startDeeds };

export default definition;
