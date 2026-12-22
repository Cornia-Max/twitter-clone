import { compact } from '@/ui/format';

/** Numbers under a post on the phone: "4.8K", but "48K". There is no room for more. */
export const brief = (n: number): string =>
  n < 10_000 || (n >= 1e6 && n < 1e7) || (n >= 1e9 && n < 1e10)
    ? compact(n)
    : `${Math.floor(n / (n < 1e6 ? 1e3 : n < 1e9 ? 1e6 : 1e9))}${n < 1e6 ? 'K' : n < 1e9 ? 'M' : 'B'}`;
