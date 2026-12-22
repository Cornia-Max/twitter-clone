import { describe, expect, it } from 'vitest';
import { HOUR, MINUTE } from '@/kernel/clock';
import {
  chainAt,
  coefficient,
  coolingLimit,
  feederAfter,
  heardAt,
  meterKw,
  settleSpeed,
  inletAt,
  soundPower,
  speedAt,
  sunAt,
  sunYear,
  tripAfter,
  upsAfter,
  voltageAt
} from './physics';
import { bandAt, count, emptyCount, linesFor } from './tariff';
import { flatTariff, plantOf } from './plant-fixture';
import type { Load } from './physics';

const NOON = Date.UTC(2026, 6, 15, 12);
const load = (fullKw: number, idleKw = fullKw * 0.3, rackKw = 40): Load => ({
  fullKw,
  idleKw,
  racks: [{ rack: 1, fullKw, idleKw }],
  rackKw,
  tenantsKw: 0
});

describe('power and heat', () => {
  it('adds losses and cooling to the servers', () => {
    // 480 kW behind a UPS of 96 % are 500 kW of heat. At 35 °C air cooling moves 6.3 - 2.8 = 3.5 kW per kW: 142.9 kW.
    // With 2 % for the rest of the building and 1.5 % in the cables: (500 + 142.9 + 9.6) x 1.015 = 662.2 kW.
    expect(coefficient('air', 35)).toBeCloseTo(3.5, 5);
    const { total, cooling } = meterKw(plantOf(), 480, 35);
    expect(cooling).toBeCloseTo(142.86, 1);
    expect(total).toBeCloseTo(662.25, 0);
  });

  it('loses cooling on a day hotter than the design', () => {
    // 4 x 200 kW, 5 °C too warm at 1.8 % each: 800 x 0.91.
    expect(coolingLimit(plantOf(), 40)).toBeCloseTo(728, 5);
    expect(coolingLimit(plantOf(), 30)).toBe(800);
  });

  it('heats the hall once the heat exceeds the cooling, and the cards slow down', () => {
    expect(inletAt(22, 0.5)).toBeCloseTo(22.31, 2);
    // Half as much heat again as can be carried away: 22 + 2.5 + 11.
    expect(inletAt(22, 1.5)).toBeCloseTo(35.5, 5);
    expect(speedAt(35)).toBe(1);
    expect(speedAt(39)).toBeCloseTo(0.75, 5);
    expect(speedAt(43)).toBe(0);
    // Where slower cards and cooler air meet: heat 170 x speed against 100 of cooling.
    const speed = settleSpeed((s) => 170 * s, 100, 22);
    const inlet = inletAt(22, 1.7 * speed);
    expect(speed).toBeLessThan(1);
    expect(speedAt(inlet)).toBeCloseTo(speed, 3);
    // Nothing helps when even half speed is far too much.
    expect(settleSpeed((s) => 100 * (0.5 + s), 40, 22)).toBe(0);
  });

  it('holds a limit at the meter by slowing the servers down', () => {
    const plant = plantOf({ capKw: 400 });
    const chain = chainAt(plant, load(480), NOON, 25);
    expect(chain.facilityKw).toBeCloseTo(400, 0);
    expect(chain.because).toBe('cap');
    expect(chain.speed).toBeGreaterThan(0.3);
  });

  it('knows the state of every stage', () => {
    const chain = chainAt(plantOf({ contractKw: 500 }), load(480), NOON, 35);
    const stage = (id: string): string | undefined => chain.stages.find((s) => s.id === id)?.state;
    expect(stage('contract')).toBe('over');
    expect(stage('ups')).toBe('ok');
    // 662 kW at a power factor of 0.95 are 697 kVA.
    expect(chain.stages.find((s) => s.id === 'transformer')?.load).toBeCloseTo(697, 0);
    expect(chainAt(plantOf(), load(480), NOON, 35, { source: 'none' }).facilityKw).toBe(0);
  });
});

describe('breakers and lines', () => {
  it('trips after the time of the curve', () => {
    expect(tripAfter(1.04)).toBe(Infinity);
    expect(tripAfter(1.35) / HOUR).toBeCloseTo(2, 3);
    expect(tripAfter(2) / MINUTE).toBeCloseTo(9.02, 1);
    expect(upsAfter(1.25) / MINUTE).toBeCloseTo(10, 3);
    expect(feederAfter(1.1) / HOUR).toBeCloseTo(2, 3);
  });
  it('sags beyond the rating of the line', () => {
    expect(voltageAt(0.5)).toBeCloseTo(0.975, 5);
    expect(voltageAt(1.1)).toBeCloseTo(0.91, 5);
  });
});

describe('noise', () => {
  it('falls by six decibels with every doubling of the distance', () => {
    // 1000 kW of heat: ten times 100 kW, so 86 + 10 = 96 dB at the machines; 96 - 40 - 8 = 48 dB at 100 m.
    const power = soundPower(plantOf(), 1000);
    expect(power).toBeCloseTo(96, 5);
    expect(heardAt(power, 100)).toBeCloseTo(48, 5);
    expect(heardAt(power, 100) - heardAt(power, 200)).toBeCloseTo(6.02, 2);
  });
});

describe('sun', () => {
  it('shines by day, more in Kingston than in Berlin', () => {
    expect(sunAt(18, 0, Date.UTC(2026, 5, 21, 0))).toBe(0);
    expect(sunAt(18, 0, Date.UTC(2026, 5, 21, 12))).toBeGreaterThan(0.6);
    expect(sunYear(18)).toBeGreaterThan(1500);
    expect(sunYear(18)).toBeLessThan(2000);
    expect(sunYear(52.5)).toBeGreaterThan(850);
    expect(sunYear(52.5)).toBeLessThan(1200);
  });
});

describe('the bill', () => {
  it('charges energy by the hour and demand by the highest load', () => {
    const meter = emptyCount(2);
    // A Wednesday: 100 kW all day, 300 kW from 17 to 18.
    const day = Date.UTC(2026, 6, 15);
    count(meter, flatTariff, 0, day, day + 24 * HOUR, (at) =>
      at > day + 17 * HOUR && at < day + 18 * HOUR ? 300 : 100
    );
    expect(meter.kwh).toEqual([700, 1900]);
    expect(meter.mostKw).toBe(300);
    expect(bandAt(flatTariff, Date.UTC(2026, 6, 18, 17), 0)).toBe(1);
    // 700 x 0.20 + 300 x 20 + 1900 x 0.10 + 300 x 10 + 100
    const total = linesFor(flatTariff, meter, 0.95).reduce((sum, l) => sum + l.amount, 0);
    expect(total).toBeCloseTo(140 + 6000 + 190 + 3000 + 100, 5);
  });
  it('bills apparent power in kVA and remembers earlier peaks', () => {
    const tariff = {
      ...flatTariff,
      unit: 'kVA' as const,
      ratchet: 0.8,
      bands: [flatTariff.bands[1]],
      fixed: 0
    };
    const meter = { kwh: [0], peakKw: [0], mostKw: 90, waterM3: 0 };
    // 80 % of 200 kW is more than 90 kW; at a power factor of 0.8 that is 200 kVA.
    expect(linesFor(tariff, meter, 0.8, 200)[0].amount).toBeCloseTo(2000, 5);
  });
});
