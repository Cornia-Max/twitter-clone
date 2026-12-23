import { createSlice } from '@/kernel/slice';

/**
 * Where the phone is while its owner is away from home. A phone on a journey shows the time of the place it is in; nothing
 * else about the player's home changes. Null at home.
 */
export const here = createSlice('here', () => ({ timezone: null as string | null }));
