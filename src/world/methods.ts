import { createSlice } from '@/kernel/slice';
import { resolveSource } from './money';
import type { PaySource } from '@/contracts/money';

/** The card or account each service keeps "on file" ('runpod', 'amazon', 'vercel'...). */
const methods = createSlice('payment_methods', () => ({ byService: {} as Record<string, PaySource> }));

const usable = (source: PaySource | undefined): PaySource | null => {
  const account = source && resolveSource(source).account;
  return source && account && account.status !== 'closed' ? source : null;
};

export const methodOnFile = (service: string): PaySource | null => usable(methods.get().byService[service]);
export const useMethodOnFile = (service: string): PaySource | null =>
  usable(methods.use((s) => ({ source: s.byService[service] })).source);
export const setMethodOnFile = (service: string, source: PaySource | null): void =>
  methods.set((s) => {
    if (source) s.byService[service] = source;
    else delete s.byService[service];
  });
