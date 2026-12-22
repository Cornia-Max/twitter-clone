import { newToken } from '@/kernel/ids';

/** Object ids look like Stripe's own: 'cus_', 'price_1', 'pi_3'. */
const LENGTH: Record<string, number> = { cus_: 14, prod_: 14, in_1: 23, coupon: 8, plink_1: 23, we_1: 23 };

export const stripeId = (prefix: string): string => newToken(prefix, LENGTH[prefix] ?? 23);
export const slugId = (): string => newToken('', 18);
