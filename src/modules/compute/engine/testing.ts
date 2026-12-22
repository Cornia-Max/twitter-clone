import { clock } from '@/kernel/clock';
import { money, openAccount } from '@/world/money';
import { player } from '@/world/player';
import { priceCache, runpodOffers } from './market/offers';
import { topUp } from './market/billing';
import { rent } from './pods/pods';
import { core, dc, hazardState, history } from './state';
import type { Machine } from '@/contracts/compute';
import type { Id } from '@/contracts/common';

/** Fixtures for the unit tests of the engine. */
export function freshWorld(seed = 'test-world'): { checking: Id } {
  for (const slice of [core, dc, hazardState, history, priceCache, money]) slice.reset();
  core.set((s) => void (s.seed = seed));
  player.set((s) => {
    s.me = {
      firstName: 'Test',
      lastName: 'Player',
      birthday: '1995-01-01',
      phone: '(212) 555-0100',
      carrier: 'Test',
      home: {
        city: 'Austin',
        region: 'Texas',
        country: 'United States',
        countryCode: 'US',
        lat: 30.27,
        lon: -97.74,
        timezone: 'America/Chicago'
      },
      startingCapitalCents: 0,
      createdAt: 0,
      setupComplete: true
    };
  });
  const checking = openAccount({
    kind: 'checking',
    institution: 'northwind',
    name: 'Checking',
    balanceCents: 100_000_000
  }).id;
  return { checking };
}

export async function rentPod(
  checking: Id,
  credits: number,
  skuId = 'rtx-4090',
  diskGb = 20
): Promise<Machine> {
  const paid = topUp(credits, { accountId: checking });
  if (!paid.ok) throw new Error(paid.message);
  const offer = runpodOffers({ skuId, gpuCount: 1 }, clock.now()).find(
    (o) => o.tier !== 'spot' && o.available > 0
  );
  if (!offer) throw new Error(`no ${skuId} offer`);
  const rented = await rent(offer.id, {
    name: 'trainer',
    image: 'runpod/pytorch:2.8.0-py3.11-cuda12.8.1-cudnn-devel-ubuntu22.04',
    diskGb
  });
  if (!rented.ok) throw new Error(rented.message);
  return rented.machine;
}

/** Keeps random trouble out of tests that are about something else. */
export const calm = (): void =>
  core.set(
    (s) => void (s.plans = s.plans.filter((p) => !/hostFailure|maintenance|^hazard|node\.day/.test(p.kind)))
  );
