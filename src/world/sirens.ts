import { createSlice } from '@/kernel/slice';

/** What the player allows of emergency vehicles: the light at the edges of the screen, and the sound. */
export const sirenSettings = createSlice('sirens', () => ({ lights: true, sound: true }));
