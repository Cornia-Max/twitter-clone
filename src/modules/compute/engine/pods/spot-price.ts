import { DAY, HOUR, MINUTE } from '@/kernel/clock';
import { usd } from '@/world/money';
import { isUp, machineById, patchMachine } from '../machines';
import { mails } from '../mail';
import { onPlan, plan, simNow, simTarget, sync } from '../sim';
import { liveSpotCents } from '../market/spheron';
import { rateChanged } from '../market/billing';
import { stop } from './pods';
import type { Id } from '@/contracts/common';
import type { Result } from './end';

declare module '../sim' {
  interface Plans {
    'vm.spotPrice': { id: Id; rentedAtCents: number };
  }
}

/** The market sets a new price every quarter of an hour; a long absence is walked through by the hour. */
export function followSpotPrice(id: Id, rentedAtCents: number): void {
  const now = simNow();
  const step = simTarget() - now > 2 * DAY ? HOUR : 15 * MINUTE;
  plan('vm.spotPrice', { id, rentedAtCents }, (Math.floor(now / step) + 1) * step, `price:${id}`);
}
onPlan('vm.spotPrice', ({ id, rentedAtCents }, at) => {
  const machine = machineById(id);
  if (!machine?.vm || machine.status === 'terminated') return;
  const price = liveSpotCents(machine.offerId ?? '', rentedAtCents, at);
  if (price !== machine.hourlyCents) patchMachine(id, (m) => void (m.hourlyCents = price));
  const { maxHourlyCents } = machine.vm;
  if (maxHourlyCents && price > maxHourlyCents && isUp(machine.status)) {
    stop(id, 'Stopped: the spot price rose above your max price');
    mails.priceStop(machine, price, maxHourlyCents);
  }
  followSpotPrice(id, rentedAtCents);
  rateChanged();
});

export function checkMaxPrice(cents: number, atLeast: number): Result {
  if (!(cents >= 1 && cents <= 100_000))
    return { ok: false, message: 'The max price must be between $0.01 and $1,000 per hour.' };
  return cents < atLeast
    ? {
        ok: false,
        message: `The max price must be at least the current price of ${usd(Math.ceil(atLeast))}/hr.`
      }
    : { ok: true };
}

export function setMaxPrice(id: Id, cents: number | null): Result {
  sync();
  const machine = machineById(id);
  if (!machine?.vm?.liveSpotPrice || machine.status === 'terminated')
    return { ok: false, message: 'A max price is only available on spot instances with a live price.' };
  const checked =
    cents === null ? { ok: true } : checkMaxPrice(cents, isUp(machine.status) ? machine.hourlyCents : 0);
  if (checked.ok)
    patchMachine(id, ({ vm }) => {
      if (vm) vm.maxHourlyCents = cents ?? undefined;
    });
  return checked;
}
