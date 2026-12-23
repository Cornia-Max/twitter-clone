import { startBrands } from './engine/start';
import type { ModuleDef } from '@/contracts/module';

/** Real companies and well-known people who answer the player on X by themselves, and what they offer. */
const definition: ModuleDef = { id: 'brands', start: startBrands };

export default definition;
