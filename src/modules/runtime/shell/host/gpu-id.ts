import type { Machine } from '@/contracts/compute';

/** The UUID the driver gives a card, the same in every program that shows it. */
export function gpuUuid(machine: Machine, index: number): string {
  let seed = 7;
  for (const ch of `${machine.id}:${index}`) seed = (Math.imul(seed, 31) + ch.charCodeAt(0)) >>> 0;
  const hex = Array.from({ length: 32 }, () =>
    ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 28).toString(16)
  ).join('');
  return `GPU-${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** '00000000:18:00.0' per card, from the table the driver prints. */
export const busIds = (smi: string): string[] =>
  [...smi.matchAll(/([0-9A-F]{8}:[0-9A-F]{2}:[0-9A-F]{2}\.0)/g)].map((m) => m[1]);
