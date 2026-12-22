import { HOUR } from '@/kernel/clock';
import { isWeekend, localHour } from './physics';
import type { PowerTariff } from '@/contracts/compute';
import type { Ms } from '@/contracts/common';

/** What the meter of one month knows. */
export interface MeterCount {
  /** By band of the tariff. */
  kwh: number[];
  peakKw: number[];
  /** Highest demand whatever the hour. */
  mostKw: number;
  waterM3: number;
}
export const emptyCount = (bands: number): MeterCount => ({
  kwh: Array<number>(bands).fill(0),
  peakKw: Array<number>(bands).fill(0),
  mostKw: 0,
  waterM3: 0
});

/** Which band an instant belongs to; the last one is everything else. */
export function bandAt({ bands }: PowerTariff, at: Ms, lon: number): number {
  const hour = localHour(at, lon);
  const weekend = isWeekend(at, lon);
  const found = bands.findIndex(
    (band) =>
      !(band.weekdays && weekend) &&
      band.hours.some(([from, to]) => (from < to ? hour >= from && hour < to : hour >= from || hour < to))
  );
  return found < 0 ? bands.length - 1 : found;
}

/** Adds a stretch of constant load, cut at every full hour so that it lands in the right bands. */
export function count(
  meter: MeterCount,
  tariff: PowerTariff,
  lon: number,
  from: Ms,
  to: Ms,
  kwAt: (at: Ms) => number,
  step: Ms = HOUR
): void {
  for (let at = from; at < to;) {
    const end = Math.min(to, (Math.floor(at / step) + 1) * step);
    const middle = (at + end) / 2;
    const band = bandAt(tariff, middle, lon);
    const kw = kwAt(middle);
    meter.kwh[band] += (kw * (end - at)) / HOUR;
    meter.peakKw[band] = Math.max(meter.peakKw[band], kw);
    meter.mostKw = Math.max(meter.mostKw, kw);
    at = end;
  }
}

/** The electricity bill, line by line, in local money. */
export function linesFor(
  tariff: PowerTariff,
  meter: MeterCount,
  powerFactor: number,
  highestBefore = 0,
  months = 1
): { label: string; amount: number }[] {
  // Either the apparent power is billed, or the demand is raised for a power factor below 0.90.
  const per = tariff.unit === 'kVA' ? 1 / powerFactor : Math.max(1, 0.9 / powerFactor);
  const n = (value: number): string => Math.round(value).toLocaleString('en-US');
  const billed = (kw: number): number => kw * per;
  const lines = tariff.bands.flatMap((band, i) => [
    ...(meter.kwh[i] > 0
      ? [{ label: `${band.name} energy, ${n(meter.kwh[i])} kWh`, amount: meter.kwh[i] * band.energy }]
      : []),
    ...(band.demand && meter.peakKw[i] > 0
      ? [
          {
            label: `${band.name} demand, ${n(billed(meter.peakKw[i]))} ${tariff.unit}`,
            amount: billed(meter.peakKw[i]) * band.demand
          }
        ]
      : [])
  ]);
  const most = Math.max(meter.mostKw, highestBefore * (tariff.ratchet ?? 0));
  if (tariff.demand && most > 0)
    lines.push({
      label: `Maximum demand, ${n(billed(most))} ${tariff.unit}`,
      amount: billed(most) * tariff.demand
    });
  if (tariff.fixed) lines.push({ label: 'Customer charge', amount: tariff.fixed * months });
  return lines;
}
