import { clock, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { clamp, hash } from '@/kernel/rng';
import { skuById } from './catalog';
import { isUp } from './machines';
import { imageGb } from './work';
import { gpuWatts, loadAt, statusAt } from './power';
import { smoothNoise } from './market/offers';
import { siteClimate } from './datacenter/climate';
import { core, isOwned } from './state';
import type { Machine, Telemetry, TelemetryMetric } from '@/contracts/compute';
import type { LoadPoint } from './state';
import type { Id, Ms } from '@/contracts/common';

const utilOf = (load: LoadPoint, index: number): number => load.gpus?.[index]?.util ?? load.util;

/** Heat soaks in and drains with a time constant of about a minute and a half. */
function thermalUtil(id: Id, index: number, load: LoadPoint, at: Ms): number {
  const before = utilOf(loadAt(id, load.at - 1), index);
  const util = utilOf(load, index);
  return util + (before - util) * Math.exp(-(at - load.at) / (95 * SECOND));
}

export function telemetryOf(machine: Machine, at: Ms = clock.now()): Telemetry {
  const { id } = machine;
  const status = statusAt(id, at) ?? 'stopped';
  const up = isUp(status);
  const sku = skuById(machine.skuId);
  const load = up ? loadAt(id, at) : { at, util: 0, vramGb: 0 };
  const alive = machine.gpuCount - (machine.deadGpus?.length ?? 0);
  const inlet = isOwned(machine)
    ? (siteClimate(machine.datacenterId, at)?.inletC ?? 24)
    : 22 + smoothNoise(`inlet:${machine.regionId}`, at, 6 * HOUR) * 3;
  const derate = machine.status === 'degraded' ? (core.get().meta[id]?.derate ?? 1) : 1;
  const wave = (key: string, period: Ms): number => smoothNoise(`${id}:${key}`, at, period) - 0.5;

  const gpus = sku
    ? Array.from({ length: machine.gpuCount }, (_, index): Telemetry['gpus'][number] => {
        const dead = machine.deadGpus?.includes(index);
        const wanted = utilOf(load, index);
        // A GPU that waits for the rest of the program most of the time shows 1 %, one without work 0 %.
        const busy = wanted > 0;
        // Data loading and synchronisation make short dips in an otherwise flat line.
        const dip = busy && hash(`${id}:dip:${Math.floor(at / (7 * SECOND))}`) % 23 === 0 ? 0.25 : 0;
        const util =
          dead || !up
            ? 0
            : busy
              ? clamp(wanted * (1 + wave(`u${index}`, 20 * SECOND) * 0.07 - dip), 0.01, 1)
              : 0;
        const soaked = up ? thermalUtil(id, index, load, at) : 0;
        const spread = (hash(`${id}:bin:${index}`) % 7) - 3;
        const temperature = up
          ? inlet +
            7 +
            (sku.loadTempC - 29) * soaked ** 0.8 +
            spread * (0.4 + soaked * 0.6) +
            wave(`t${index}`, MINUTE) * 2
          : 0;
        const watts = up
          ? Math.min(sku.tdpWatts, gpuWatts(sku, util) * derate * (1 + wave(`p${index}`, 9 * SECOND) * 0.05))
          : 0;
        const share = alive ? (load.gpus?.[index]?.vramGb ?? load.vramGb / alive) * 1024 : 0;
        return {
          index,
          utilization: dead ? 0 : Math.round(util * 100),
          memoryUsedMiB:
            dead || !up
              ? 0
              : Math.min(
                  sku.memoryMiB - 1,
                  Math.round(share + (share > 0 ? 424 + (hash(`${id}:${index}`) % 60) : sku.ecc ? 1 : 2))
                ),
          memoryTotalMiB: sku.memoryMiB,
          temperatureC: dead ? 0 : Math.round(temperature),
          powerWatts: dead ? 0 : Math.round(watts),
          powerLimitWatts: sku.tdpWatts,
          fanPercent:
            sku.fan && up && !dead
              ? Math.round(clamp((temperature - 42) * 2.1 + 30, temperature < 50 ? 0 : 30, 100))
              : undefined,
          dead: dead || undefined
        };
      })
    : [];

  const busy = load.util;
  const cpu = up ? clamp(1.5 + busy * 34 + wave('cpu', 15 * SECOND) * (2 + busy * 14), 0.3, 100) : 0;
  const since = up ? Math.max(0, at - load.at) : 0;
  // Reading the dataset and the weights fills the page cache in the first minutes.
  const warm = 1 - Math.exp(-since / (4 * MINUTE));
  const ram = up
    ? machine.ramGb * clamp(0.018 + busy * (0.16 + 0.12 * warm) + wave('ram', 5 * MINUTE) * 0.01, 0.01, 0.97)
    : 0;
  const disk = machine.diskUse ?? {
    container: imageGb(id) / Math.max(1, machine.containerDiskGb ?? machine.diskGb),
    volume: 0
  };
  const loading = busy > 0 ? Math.exp(-since / (70 * SECOND)) : 0;
  return {
    at,
    up,
    gpus,
    cpuPercent: Math.round(cpu * 10) / 10,
    ramUsedGb: Math.round(ram * 10) / 10,
    ramTotalGb: machine.ramGb,
    // A stopped Runpod pod has no container any more.
    containerDiskPercent: up || machine.provider !== 'runpod' ? disk.container * 100 : 0,
    volumePercent: disk.volume * 100,
    diskReadMBs: up ? Math.round((loading * 1450 + busy * (24 + wave('rd', 12 * SECOND) * 30)) * 10) / 10 : 0,
    diskWriteMBs: up
      ? Math.round((0.05 + busy * Math.max(0, 6 + wave('wr', 30 * SECOND) * 16)) * 10) / 10
      : 0,
    netInMbps: up
      ? Math.round((0.02 + loading * 780 + busy * (3 + wave('in', 20 * SECOND) * 4)) * 100) / 100
      : 0,
    netOutMbps: up ? Math.round((0.03 + busy * (5 + wave('out', 20 * SECOND) * 7)) * 100) / 100 : 0
  };
}

const mean = (values: number[]): number =>
  values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;

const READ: Record<TelemetryMetric, (t: Telemetry) => number> = {
  gpu: (t) => mean(t.gpus.filter((g) => !g.dead).map((g) => g.utilization)),
  vram: (t) => mean(t.gpus.filter((g) => !g.dead).map((g) => (g.memoryUsedMiB / g.memoryTotalMiB) * 100)),
  temperature: (t) => Math.max(0, ...t.gpus.map((g) => g.temperatureC)),
  power: (t) => t.gpus.reduce((sum, g) => sum + g.powerWatts, 0),
  cpu: (t) => t.cpuPercent,
  ram: (t) => (t.ramTotalGb ? (t.ramUsedGb / t.ramTotalGb) * 100 : 0),
  disk: (t) => t.volumePercent,
  netIn: (t) => t.netInMbps,
  netOut: (t) => t.netOutMbps
};

export function seriesOf(
  machine: Machine,
  metric: TelemetryMetric,
  range: { from: Ms; to: Ms; points: number }
): { x: Ms; y: number }[] {
  const from = Math.max(range.from, machine.createdAt);
  if (range.to <= from) return [];
  // A machine a few seconds old has no more than a few seconds of history to draw.
  const points = clamp(Math.min(Math.round(range.points), Math.ceil((range.to - from) / 1000)), 2, 600);
  const step = (range.to - from) / (points - 1);
  return Array.from({ length: points }, (_, i) => {
    const x = Math.round(from + step * i);
    return { x, y: Math.round(READ[metric](telemetryOf(machine, x)) * 10) / 10 };
  });
}
