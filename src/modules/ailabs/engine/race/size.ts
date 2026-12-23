import { clamp } from '@/kernel/rng';

/** Files need a size, and the maker of the model never told it: dearer means larger. It is marked as made up. */
export const sizeOf = (outputPerMUsd: number): number => Math.round(clamp(outputPerMUsd * 14, 4, 2000)) * 1e9;
