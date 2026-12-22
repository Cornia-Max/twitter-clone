import { createSlice } from '@/kernel/slice';
import { HOUR } from '@/kernel/clock';
import { isSpot, perGpu } from '../../engine/filters';
import type { SshKey, VmTimerInput } from '@/contracts/compute';
import type { Id, Ms } from '@/contracts/common';
import type { GpuGroup, VmOffer } from '../../engine/catalog';

export type MaxPrice = 'none' | 'plus10' | 'plus25' | 'plus50' | 'custom';
export interface Draft {
  offerId: Id | null;
  /** Kept to name the GPU and offer others once this offer is gone. */
  gpuType: string;
  gpuName: string;
  os: string;
  keyId: Id | null;
  script: string;
  scriptName: string;
  volumeId: Id | null;
  name: string;
  /** Hours; empty is off. */
  stopAfter: string;
  /** 'YYYY-MM-DDTHH:mm' in local time; empty is off. */
  endAt: string;
  endInstead: boolean;
  max: MaxPrice;
  maxCustom: string;
}
const EMPTY: Draft = {
  offerId: null,
  gpuType: '',
  gpuName: '',
  os: '',
  keyId: null,
  script: '',
  scriptName: '',
  volumeId: null,
  name: '',
  stopAfter: '',
  endAt: '',
  endInstead: false,
  max: 'none',
  maxCustom: ''
};

/** What is filled in so far. It stays while the player adds credits or looks for a key. */
export const draft = createSlice('spheron_draft', (): Draft => EMPTY);
export const patch = (change: Partial<Draft>): void => draft.set((s) => ({ ...s, ...change }));
export const clearDraft = (): void => draft.set(() => EMPTY);

/** Another machine keeps the answers that do not depend on it. */
export function pick(offer: VmOffer): void {
  draft.set((s) => ({
    ...s,
    offerId: offer.id,
    gpuType: offer.vm.gpuType,
    gpuName: offer.vm.gpuName,
    os: offer.vm.osOptions.includes(s.os) ? s.os : offer.vm.osOptions[0],
    volumeId: s.offerId === offer.id ? s.volumeId : null,
    ...(!offer.vm.liveSpotPrice && { max: 'none' as const })
  }));
}

/** The key that was picked, or the only one there is. */
export const chosenKey = (d: Draft, keys: SshKey[]): SshKey | undefined =>
  keys.find((k) => k.id === d.keyId) ?? (keys.length === 1 ? keys[0] : undefined);

export interface Choice {
  spot: boolean;
  operator: string;
  gpuCount: number;
  cluster: string;
}
export const choiceOf = (offer: VmOffer): Choice => ({
  spot: isSpot(offer),
  operator: offer.vm.operator,
  gpuCount: offer.gpuCount,
  cluster: offer.vm.cluster
});
/** Each step of the form narrows the list the next one chooses from. */
export function narrowed({ offers }: GpuGroup, choice: Choice): Record<keyof Choice, VmOffer[]> {
  const spot = offers;
  const operator = spot.filter((o) => isSpot(o) === choice.spot);
  const gpuCount = operator.filter((o) => o.vm.operator === choice.operator);
  const cluster = gpuCount.filter((o) => o.gpuCount === choice.gpuCount);
  return { spot, operator, gpuCount, cluster };
}
/** The offer to jump to when one answer changes: keeps the later answers when they still exist, else the cheapest. */
export function switchTo(group: GpuGroup, current: Choice, change: Partial<Choice>): VmOffer | undefined {
  const wanted = { ...current, ...change };
  const order: (keyof Choice)[] = ['spot', 'operator', 'gpuCount', 'cluster'];
  let left = group.offers;
  for (const key of order) {
    const kept = left.filter((o) => choiceOf(o)[key] === wanted[key]);
    if (kept.length) left = kept;
  }
  return [...left].sort((a, b) => a.hourlyCents - b.hourlyCents)[0];
}

/** Undefined for no limit, null for a number that cannot be read. */
export function maxCents(d: Draft, offer: VmOffer): number | undefined | null {
  if (!offer.vm.liveSpotPrice || d.max === 'none') return undefined;
  const factor = { plus10: 1.1, plus25: 1.25, plus50: 1.5 };
  if (d.max !== 'custom') return Math.ceil(offer.hourlyCents * factor[d.max]);
  const usd = Number(d.maxCustom);
  return d.maxCustom.trim() && Number.isFinite(usd) && usd > 0 ? Math.round(usd * 100) : null;
}
/** Someone who types the price of one GPU for a machine with several. */
export const looksPerGpu = (cents: number, offer: VmOffer): boolean =>
  offer.gpuCount > 1 && cents < offer.hourlyCents && cents >= perGpu(offer) * 0.8;

export function timersOf(d: Draft): VmTimerInput | undefined {
  const stopAfterHours = d.stopAfter ? Number(d.stopAfter) : undefined;
  const terminateAt = d.endAt ? new Date(d.endAt).getTime() : undefined;
  if (stopAfterHours === undefined && terminateAt === undefined) return undefined;
  return { stopAfterHours, terminateAt, terminateIfCannotStop: d.endInstead || undefined };
}
/** For an <input type='datetime-local'>. */
export function localTime(at: Ms): string {
  const date = new Date(at);
  return new Date(at - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
export const inHours = (now: Ms, hours: number): string => localTime(now + hours * HOUR);
