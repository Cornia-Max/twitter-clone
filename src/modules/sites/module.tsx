import { start } from './engine/start';
import type { ModuleDef } from '@/contracts/module';

/** The web teams of the world: organisations change their own websites, and invented ones have sites of their own. */
const definition: ModuleDef = { id: 'sites', start };

export default definition;
