/** Test pages and their handles exist in development and in a build made for testing, never in what visitors get. */
export const BENCH = process.env.NODE_ENV !== 'production' || process.env.NEXT_PUBLIC_BENCH === '1';
