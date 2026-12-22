import { usd as exact } from '@/world/money';
import type { Cents } from '@/contracts/common';

/** Salaries and checks are said without cents: $150,000, not $150,000.00. */
export const usd = (cents: Cents, options?: Parameters<typeof exact>[1]): string =>
  exact(cents, options).replace(/\.00$/, '');
