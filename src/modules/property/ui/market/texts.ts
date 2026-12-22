import { factsOf } from '../../engine/market';
import type { Listing } from '@/contracts/property';

/** Until the broker has written something, the bare facts of the entry. */
export const mainText = (one: Listing): string => `${factsOf(one)}.`;
