import type { Cents, Id, Ms } from './common';

export interface GpuSku {
  id: string;
  name: string;
  vendor: 'NVIDIA' | 'AMD' | 'Google' | 'Intel';
  vramGb: number;
  /** Dense BF16/FP16 TFLOPS. */
  tflops: number;
  memBwGBs: number;
  tdpWatts: number;
  msrpUsd: number;
  nvlink: boolean;
  year: number;
}

export interface Region {
  id: string;
  name: string;
  city: string;
  countryCode: string;
  lat: number;
  lon: number;
  /** USD per kWh, industrial. */
  powerPrice: number;
}

export interface CloudOffer {
  id: Id;
  provider: 'runpod' | 'vast' | 'lambda' | 'coreweave';
  skuId: string;
  gpuCount: number;
  regionId: string;
  tier: 'secure' | 'community' | 'spot';
  hourlyCents: Cents;
  vcpus: number;
  ramGb: number;
  available: number;
  /** 0..1 */
  reliability: number;
  /** True when price/stock came from the provider's live public API. */
  live: boolean;
}

export type MachineStatus =
  'provisioning' | 'starting' | 'running' | 'stopped' | 'maintenance' | 'degraded' | 'offline' | 'terminated';

/** Anything code can run on: a rented pod, a Colab VM, or a node in the player's own data centre. */
export interface Machine {
  id: Id;
  name: string;
  kind: 'pod' | 'owned' | 'notebook';
  provider: string;
  skuId: string;
  gpuCount: number;
  vcpus: number;
  ramGb: number;
  diskGb: number;
  regionId: string;
  datacenterId?: Id;
  /** vfs volume mounted at /workspace */
  volume: string;
  image: string;
  status: MachineStatus;
  statusReason?: string;
  hourlyCents: Cents;
  createdAt: Ms;
  startedAt?: Ms;
  ssh: { user: string; host: string; port: number };
  /** Work currently placed on it (training jobs, endpoints). */
  load: { workId: Id; label: string; gpuUtil: number; vramGb: number }[];
}

export interface ComputeService {
  skus(): GpuSku[];
  sku(id: string): GpuSku | undefined;
  regions(): Region[];
  machines(): Machine[];
  machine(id: Id): Machine | undefined;
  offers(filter?: { skuId?: string; provider?: string; minVramGb?: number }): Promise<CloudOffer[]>;
  /** Rents an offer. Fails when credits/funds are insufficient or the offer is gone. */
  rent(
    offerId: Id,
    opts: { name: string; image: string; diskGb: number }
  ): Promise<{ ok: true; machine: Machine } | { ok: false; message: string }>;
  start(id: Id): Promise<{ ok: boolean; message?: string }>;
  stop(id: Id): void;
  terminate(id: Id): void;
  /** Reserve capacity for work. Fails like CUDA would: out of memory, machine not running. */
  attach(
    machineId: Id,
    work: { workId: Id; label: string; gpuUtil: number; vramGb: number }
  ): { ok: true } | { ok: false; error: string };
  detach(machineId: Id, workId: Id): void;
  /** Usable training/inference throughput of the whole machine after interconnect losses. */
  capacity(machineId: Id): {
    tflops: number;
    vramGb: number;
    memBwGBs: number;
    gpuName: string;
    gpuCount: number;
  };
  /** Text in the exact layout of `nvidia-smi` for this machine, right now. */
  nvidiaSmi(machineId: Id): string;
}

/** Real or simulated trouble touching a region. Backed by live NOAA/NWS/USGS data where it exists. */
export interface Hazard {
  id: Id;
  kind:
    | 'hurricane'
    | 'storm'
    | 'flood'
    | 'heatwave'
    | 'winter_storm'
    | 'wildfire'
    | 'earthquake'
    | 'grid_failure'
    | 'fiber_cut'
    | 'cooling_failure'
    | 'hardware_failure'
    | 'maintenance';
  title: string;
  detail: string;
  regionId?: string;
  machineIds: Id[];
  severity: 'minor' | 'moderate' | 'severe' | 'extreme';
  startsAt: Ms;
  endsAt?: Ms;
  source: 'live' | 'simulated';
  sourceUrl?: string;
}
