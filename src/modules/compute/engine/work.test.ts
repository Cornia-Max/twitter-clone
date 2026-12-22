import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, MINUTE } from '@/kernel/clock';
import { compute } from '.';
import { linkEfficiency, SKUS } from './catalog';
import { machineById, patchMachine } from './machines';
import { advance } from './sim';
import { endPageWork } from './work';
import { calm, freshWorld, rentPod } from './testing';

vi.mock('@/mirror', () => ({
  mirror: { raw: async () => null, gpuPrices: async () => [], hazards: async () => [] }
}));

let id = '';
beforeEach(async () => {
  const { checking } = freshWorld();
  id = (await rentPod(checking, 100_00)).id;
  calm();
  clock.advance(20 * MINUTE);
  advance();
});

const work = (vramGb: number, workId = 'run-1') => ({ workId, label: 'train.py', gpuUtil: 0.97, vramGb });

describe('attaching work', () => {
  it('accepts what fits and frees it again', () => {
    expect(compute.attach(id, work(20))).toEqual({ ok: true });
    expect(machineById(id)?.load).toHaveLength(1);
    expect(compute.attach(id, work(22)).ok).toBe(true);
    expect(machineById(id)?.load).toHaveLength(1);
    compute.detach(id, 'run-1');
    expect(machineById(id)?.load).toHaveLength(0);
  });

  it('fails like PyTorch does when memory runs out', () => {
    expect(compute.attach(id, work(16)).ok).toBe(true);
    const second = compute.attach(id, work(12, 'run-2'));
    expect(second.ok).toBe(false);
    if (second.ok) return;
    expect(second.error).toMatch(
      /^torch\.OutOfMemoryError: CUDA out of memory\. Tried to allocate [\d.]+ (GiB|MiB)\. GPU 0 has a total capacity of 23\.99 GiB of which [\d.]+ (GiB|MiB) is free\./
    );
    const [block, free] = [/allocate ([\d.]+) (\w+)/, /which ([\d.]+) (\w+)/].map((re) => {
      const [, n, unit] = re.exec(second.error) as RegExpExecArray;
      return Number(n) * (unit === 'GiB' ? 1024 : 1);
    });
    expect(block).toBeGreaterThan(free);
    expect(machineById(id)?.load).toHaveLength(1);
  });

  it('shows on the GPUs it is on and on no other', () => {
    patchMachine(id, (m) => void (m.gpuCount = 2));
    const one = { ...work(10), gpuUtil: 0.45, gpus: [{ index: 1, util: 0.9, vramGb: 10 }] };
    expect(compute.attach(id, one)).toEqual({ ok: true });
    const gpus = compute.telemetry(id)?.gpus ?? [];
    expect(gpus[0].memoryUsedMiB).toBeLessThan(10);
    expect(gpus[0].utilization).toBe(0);
    expect(gpus[1].memoryUsedMiB).toBeGreaterThan(10_000);
    expect(gpus[1].utilization).toBeGreaterThan(50);
    // The other card is free, this one is not.
    const more = { ...work(20, 'run-2'), gpus: [{ index: 0, util: 1, vramGb: 20 }] };
    expect(compute.attach(id, more).ok).toBe(true);
    expect(
      compute.attach(id, { ...more, workId: 'run-3', gpus: [{ index: 1, util: 1, vramGb: 20 }] }).ok
    ).toBe(false);
  });

  it('ends with the page that computes it, unless somebody else runs it', () => {
    compute.attach(id, { ...work(4, 'py_1'), label: 'python' });
    compute.attach(id, { ...work(2, 'proc_1'), label: 'xmrig' });
    endPageWork();
    expect(machineById(id)?.load.map((w) => w.label)).toEqual(['xmrig']);
    expect(machineById(id)?.cutOff).toBe('python');
    compute.attach(id, work(4, 'py_2'));
    expect(machineById(id)?.cutOff).toBeUndefined();
  });

  it('does not start on a machine that is down', () => {
    compute.stop(id);
    expect(compute.attach(id, work(1)).ok).toBe(false);
    expect(compute.capacity(id).tflops).toBe(0);
  });

  it('loses more to communication over PCIe than over NVLink', () => {
    expect(linkEfficiency('nvlink', 1)).toBe(1);
    for (const n of [2, 4, 8]) expect(linkEfficiency('nvlink', n)).toBeGreaterThan(linkEfficiency('pcie', n));
    expect(linkEfficiency('pcie', 8)).toBeGreaterThan(0.4);
  });
});

describe('nvidia-smi', () => {
  it('prints the driver table with every line at its exact width', () => {
    compute.attach(id, work(20));
    const lines = compute.nvidiaSmi(id).trimEnd().split('\n');
    for (const line of lines.slice(1)) if (line.trim()) expect(line, line).toHaveLength(91);
    expect(lines[2]).toMatch(
      /^\| NVIDIA-SMI \d+\.\d+\.\d+ {8,}Driver Version: \d+\.\d+\.\d+ +CUDA Version: \d+\.\d +\|$/
    );
    expect(lines.join('\n')).toMatch(/\d+MiB \/ {2}24564MiB/);
  });

  it('fits every GPU name in the catalogue', () => {
    for (const sku of SKUS.filter((s) => s.vendor === 'NVIDIA')) {
      patchMachine(id, (m) => void ((m.skuId = sku.id), (m.gpuCount = Math.min(8, sku.maxPerHost))));
      for (const line of compute.nvidiaSmi(id).split('\n').slice(1))
        if (line.trim()) expect(line, sku.id).toHaveLength(91);
    }
  });

  it('shows heat and power that follow the load', () => {
    const idle = compute.telemetry(id)?.gpus[0];
    compute.attach(id, work(20));
    clock.advance(10 * MINUTE);
    const busy = compute.telemetry(id)?.gpus[0];
    expect(idle?.powerWatts).toBeLessThan(60);
    expect(busy?.powerWatts).toBeGreaterThan(300);
    expect((busy?.temperatureC ?? 0) - (idle?.temperatureC ?? 0)).toBeGreaterThan(15);
    // The past does not change when it is looked at again.
    expect(compute.telemetry(id, clock.now())).toEqual(compute.telemetry(id, clock.now()));
  });
});
