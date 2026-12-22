import { apiBalanceTxn, apiDispute } from '../api-objects';
import { flows } from '../state';
import type { JsonObject } from '../api-objects';

export const balanceTxn = (id: string): JsonObject | undefined => {
  const entry = flows.get().ledger.find((e) => e.id === id);
  return entry && apiBalanceTxn(entry);
};
export const dispute = (id: string): JsonObject | undefined => {
  const found = flows.get().disputes.find((d) => d.id === id);
  return found && apiDispute(found);
};
