import { useEffect, useMemo, useState } from 'react';
import { MINUTE, SECOND, useNow } from '@/kernel/clock';
import { service } from '@/kernel/services';
import { createSlice } from '@/kernel/slice';
import { SERVICE } from '../engine/account';
import { groupOffers, loadOffers, priceHistory, soldOutGpus } from '../engine/catalog';
import { liveInstances } from '../engine/instances';
import { fingerprint } from '../engine/keys';
import type { Machine, SoldOutGpu, SshKey } from '@/contracts/compute';
import type { Ms } from '@/contracts/common';
import type { GpuGroup, PriceSeries, VmOffer } from '../engine/catalog';

/** The last list of offers, so that moving between pages never shows an empty catalogue. */
const market = createSlice('spheron_market', () => ({ offers: null as VmOffer[] | null, failed: false }), {
  persist: false
});

export interface Market {
  offers: VmOffer[];
  groups: GpuGroup[];
  soldOut: SoldOutGpu[];
  loading: boolean;
  live: boolean;
  /** When the prices were last read. */
  at: Ms;
  reload: () => Promise<void>;
}
async function reload(): Promise<void> {
  try {
    const offers = await loadOffers();
    market.set((s) => ({ ...s, offers, failed: false }));
  } catch {
    market.set((s) => ({ ...s, failed: true }));
  }
}
export function useMarket(): Market {
  const minute = useNow(MINUTE);
  const { offers, failed } = market.use((s) => s);
  useEffect(() => void reload(), [minute]);
  return useMemo(() => {
    const groups = groupOffers(offers ?? []);
    const { at, live, soldOut } = service('cloud').spheronMarket();
    return {
      offers: offers ?? [],
      groups,
      soldOut: soldOutGpus(groups, soldOut),
      loading: !offers && !failed,
      live,
      at,
      reload
    };
  }, [offers, failed]);
}

export interface Money {
  balanceCents: number;
  burnCents: number;
  runsOutAt: Ms | null;
}
/** Balance to the second. */
export function useBalance(): Money {
  useNow(SECOND);
  const cloud = service('cloud');
  const balanceCents = cloud.balanceCents(SERVICE);
  return {
    // The last second before zero is billed too, which leaves a debt of less than a cent.
    balanceCents: balanceCents > -1 && balanceCents < 0 ? 0 : balanceCents,
    burnCents: cloud.burnRateCents(SERVICE),
    runsOutAt: cloud.runsOutAt(SERVICE)
  };
}
export function useInstances(): Machine[] {
  useNow(SECOND);
  return liveInstances();
}

export function useSshKeys(): SshKey[] {
  useNow(SECOND);
  return service('cloud').sshKeys(SERVICE);
}
export function useFingerprint(publicKey: string): string {
  const [found, setFound] = useState({ of: '', print: '' });
  useEffect(() => {
    let gone = false;
    void fingerprint(publicKey).then((print) => !gone && setFound({ of: publicKey, print }));
    return () => {
      gone = true;
    };
  }, [publicKey]);
  return found.of === publicKey ? found.print : '';
}

/** Undefined while it loads, null when Spheron's record cannot be reached. */
export function useHistory(gpuType: string): PriceSeries[] | null | undefined {
  const [found, setFound] = useState<{ of: string; series: PriceSeries[] | null }>();
  useEffect(() => {
    let gone = false;
    void priceHistory(gpuType).then((series) => !gone && setFound({ of: gpuType, series }));
    return () => {
      gone = true;
    };
  }, [gpuType]);
  return found?.of === gpuType ? found.series : undefined;
}
