import { bus } from '@/kernel/bus';
import { createSlice } from '@/kernel/slice';
import { compute } from '../../engine';
import type { CloudProvider, UsageRecord } from '@/contracts/compute';
import type { Id, Unsubscribe } from '@/contracts/common';

/**
 * Which company a rented machine belonged to. Usage records name only the machine, and the engine forgets terminated
 * ones after two weeks, while the billing pages look back a month.
 */
const owners = createSlice('compute_owners', () => ({ byMachine: {} as Record<Id, string> }), {
  compact: (s) => ({ byMachine: Object.fromEntries(Object.entries(s.byMachine).slice(-400)) })
});

export const recordOwners = (): Unsubscribe =>
  bus.on('machine.status', ({ machine }) => {
    if (machine.kind !== 'pod' || owners.get().byMachine[machine.id]) return;
    owners.set((s) => void (s.byMachine[machine.id] = machine.provider));
  });

export const usageOf = (usage: UsageRecord[], provider: CloudProvider): UsageRecord[] =>
  usage.filter((u) => {
    if (u.kind === 'network_volume') return provider === 'runpod';
    return (compute.machine(u.resourceId)?.provider ?? owners.get().byMachine[u.resourceId]) === provider;
  });
