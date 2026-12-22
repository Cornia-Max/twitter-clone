import { createSlice } from '@/kernel/slice';
import type { SimAccount } from '@/contracts/identity';
import type { Id } from '@/contracts/common';

/** Every login the player owns, on every simulated service, and which one is active per service. */
export const accountsState = createSlice('accounts', () => ({
  accounts: {} as Record<Id, SimAccount>,
  current: {} as Record<string, Id>
}));
