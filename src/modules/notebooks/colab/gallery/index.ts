import { evaluate } from './evaluate';
import { lora } from './lora';
import { pushToHub } from './push-to-hub';
import { serve } from './serve';
import { tinyGpt } from './tiny-gpt';
import { welcome } from './welcome';
import type { Example } from './make';

export type { Example } from './make';
export const EXAMPLES: Example[] = [welcome, tinyGpt, lora, evaluate, pushToHub, serve];
export const example = (id: string): Example | undefined => EXAMPLES.find((item) => item.id === id);
