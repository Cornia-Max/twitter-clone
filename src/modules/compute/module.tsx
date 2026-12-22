import { computeCatchUp, computeTicks, startCompute } from './engine';
import type { ModuleDef } from '@/contracts/module';

/** GPU market, machines, hazards, own data centres, and the RunPod-style console. */
const definition: ModuleDef = {
  id: 'compute',
  start: startCompute,
  ticks: computeTicks,
  catchUp: computeCatchUp
};

export default definition;
