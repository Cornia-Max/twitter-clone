import { agencyTicks, catchUp, startAgency } from './engine';
import type { ModuleDef } from '@/contracts/module';

/** Free will: companies, governments and strangers act by themselves, and the world remembers. */
const definition: ModuleDef = { id: 'agency', start: startAgency, ticks: agencyTicks, catchUp };

export default definition;
