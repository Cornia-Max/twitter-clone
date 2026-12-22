import { compact as short } from '@/ui/format';

/** GitHub writes 1.2k where others write 1.2K. */
export const compact = (n: number): string => short(n).replace('K', 'k');
