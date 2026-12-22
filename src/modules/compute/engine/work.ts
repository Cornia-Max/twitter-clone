import { hash } from '@/kernel/rng';
import { linkEfficiency, skuById } from './catalog';
import { isUp, machineById, metaOf, patchMachine } from './machines';
import { core, history } from './state';
import { simNow, sync } from './sim';
import type { GpuWork, Machine } from '@/contracts/compute';
import type { Id } from '@/contracts/common';

export const liveGpuCount = (machine: Machine): number => machine.gpuCount - (machine.deadGpus?.length ?? 0);

/** What the driver leaves for programs, per GPU, in MiB. */
const usableMiB = (memoryMiB: number): number => memoryMiB - 480;

/** What one piece of work holds on one GPU, in GB. */
export const vramOn = (work: GpuWork, index: number, gpuCount: number): number =>
  work.gpus ? (work.gpus.find((g) => g.index === index)?.vramGb ?? 0) : work.vramGb / gpuCount;
const utilOn = (work: GpuWork, index: number): number =>
  work.gpus ? (work.gpus.find((g) => g.index === index)?.util ?? 0) : work.gpuUtil;

export const cudaPid = (workId: Id): number => 1200 + (hash(workId) % 28_000);

const size = (mib: number): string =>
  mib >= 1024 ? `${(mib / 1024).toFixed(2)} GiB` : `${mib.toFixed(2)} MiB`;

/** PyTorch's message, word for word, with the numbers of this machine. */
export function oomMessage(input: {
  totalMiB: number;
  usedMiB: number;
  wantedMiB: number;
  pid: number;
  gpu?: number;
}): string {
  const { totalMiB, usedMiB, wantedMiB, pid, gpu = 0 } = input;
  const room = Math.max(0, usableMiB(totalMiB) - usedMiB);
  // The allocator fills what there is and dies on the next block.
  const mine = room * 0.965;
  const reserved = Math.min(room - mine, 40 + (pid % 160));
  const free = Math.max(4, room - mine - reserved);
  const block = Math.max(free * 1.6, Math.min(4096, (wantedMiB - room) / 6));
  return (
    `torch.OutOfMemoryError: CUDA out of memory. Tried to allocate ${size(block)}. GPU ${gpu} has a total capacity of ${size(totalMiB)} ` +
    `of which ${size(free)} is free. Process ${pid} has ${size(mine + reserved + usedMiB)} memory in use. ` +
    `Of the allocated memory ${size(mine)} is allocated by PyTorch, and ${size(reserved)} is reserved by PyTorch but unallocated. ` +
    'If reserved but unallocated memory is large try setting PYTORCH_CUDA_ALLOC_CONF=expandable_segments:True to avoid fragmentation.  ' +
    'See documentation for Memory Management  (https://pytorch.org/docs/stable/notes/cuda.html#environment-variables)'
  );
}

function remember(machine: Machine): void {
  const util = Math.min(
    1,
    machine.load.reduce((sum, w) => sum + w.gpuUtil, 0)
  );
  const vramGb = machine.load.reduce((sum, w) => sum + w.vramGb, 0);
  const alive = liveGpuCount(machine);
  const gpus = machine.load.some((w) => w.gpus)
    ? Array.from({ length: machine.gpuCount }, (_, i) => ({
        util: Math.min(
          1,
          machine.load.reduce((sum, w) => sum + utilOn(w, i), 0)
        ),
        vramGb: machine.load.reduce((sum, w) => sum + vramOn(w, i, alive), 0)
      }))
    : undefined;
  history.set((s) => void (s.load[machine.id] ??= []).push({ at: simNow(), util, vramGb, gpus }));
}

export function attach(machineId: Id, work: GpuWork): { ok: true } | { ok: false; error: string } {
  sync();
  const machine = machineById(machineId);
  if (!machine) return { ok: false, error: `No such machine: ${machineId}` };
  if (!isUp(machine.status))
    return {
      ok: false,
      error: `Machine ${machine.name} is ${machine.status}${machine.statusReason ? `: ${machine.statusReason}` : ''}`
    };
  const sku = skuById(machine.skuId);
  const gpus = liveGpuCount(machine);
  if ((!sku || gpus < 1) && work.vramGb > 0)
    return { ok: false, error: 'RuntimeError: No CUDA GPUs are available' };

  // Callers that think in percent mean the same thing.
  const gpuUtil = Math.min(1, Math.max(0, work.gpuUtil > 1.5 ? work.gpuUtil / 100 : work.gpuUtil));
  if (sku) {
    const others = machine.load.filter((w) => w.workId !== work.workId);
    for (const gpu of work.gpus?.map((g) => g.index) ?? [0]) {
      const usedMiB = others.reduce((sum, w) => sum + vramOn(w, gpu, gpus), 0) * 1024;
      const wantedMiB = vramOn(work, gpu, gpus) * 1024;
      if (usedMiB + wantedMiB > usableMiB(sku.memoryMiB))
        return {
          ok: false,
          error: oomMessage({ totalMiB: sku.memoryMiB, usedMiB, wantedMiB, pid: cudaPid(work.workId), gpu })
        };
    }
  }
  patchMachine(machineId, (m) => {
    m.load = [...m.load.filter((w) => w.workId !== work.workId), { ...work, gpuUtil }];
    delete m.cutOff;
  });
  remember(machineById(machineId) as Machine);
  return { ok: true };
}

export function detach(machineId: Id, workId: Id): void {
  if (!machineById(machineId)?.load.some((w) => w.workId === workId)) return;
  sync();
  // Settling may have taken the machine down and cleared its load already.
  if (!machineById(machineId)?.load.some((w) => w.workId === workId)) return;
  patchMachine(machineId, (m) => void (m.load = m.load.filter((w) => w.workId !== workId)));
  remember(machineById(machineId) as Machine);
}

export function imageGb(machineId: Id): number {
  const machine = machineById(machineId);
  if (machine?.vm) return 14;
  return { owned: 21, notebook: 20, pod: 0.11 }[machine?.kind ?? 'pod'];
}

export function reportDisks(machineId: Id, use: { container: number; volume: number }): void {
  const before = machineById(machineId)?.diskUse;
  if (!machineById(machineId) || (before?.container === use.container && before.volume === use.volume))
    return;
  patchMachine(machineId, (m) => void (m.diskUse = use));
}

/** Programs that the page computed are gone after it was closed or reloaded; what others run on a machine is not. */
export function endPageWork(): void {
  for (const { id, load } of Object.values(core.get().machines)) {
    const lost = load.filter((w) => w.workId.startsWith('py_'));
    if (!lost.length) continue;
    patchMachine(id, (m) => {
      m.load = m.load.filter((w) => !w.workId.startsWith('py_'));
      m.cutOff = lost[0].label;
    });
    remember(machineById(id) as Machine);
  }
}

export function capacity(machineId: Id): {
  tflops: number;
  vramGb: number;
  memBwGBs: number;
  gpuName: string;
  gpuCount: number;
} {
  const machine = machineById(machineId);
  const sku = machine && skuById(machine.skuId);
  if (!machine || !sku) return { tflops: 0, vramGb: 0, memBwGBs: 0, gpuName: '', gpuCount: 0 };
  const gpuCount = liveGpuCount(machine);
  const speed = isUp(machine.status) ? (metaOf(machineId)?.derate ?? 1) : 0;
  const share = gpuCount * linkEfficiency(sku.link, gpuCount) * speed;
  return {
    tflops: sku.tflops * share,
    vramGb: Math.round(gpuCount * (usableMiB(sku.memoryMiB) / 1024) * 10) / 10,
    memBwGBs: sku.memBwGBs * share,
    gpuName: sku.deviceName,
    gpuCount
  };
}
