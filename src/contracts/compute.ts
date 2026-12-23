import type { Ability } from './actors';
import type { Cents, Id, Ms } from './common';
import type { PaySource } from './money';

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
  /** What exists there: a provider's data centre id space, colocation/building land, or the player's own address. */
  kind?: 'runpod' | 'hyperscale' | 'partner' | 'metro' | 'home';
}

/** The hardware of one marketplace host, as its listing states it. Empty text where the host says nothing. */
export interface HostMachine {
  id: string;
  hostId: string;
  /** A verified data centre and not somebody's own room. */
  datacenter: boolean;
  /** 'California, US' */
  place: string;
  board: string;
  pcie: { generation: number; lanes: number; gbs: number };
  cpu: string;
  cpuGhz: number;
  /** Of the whole machine; `CloudOffer.vcpus` is the rented part. */
  cpuThreads: number;
  ramGb: number;
  disk: { name: string; mbs: number; freeGb: number };
  ports: number;
  /** Of all its rented GPUs together, as the marketplace measures it (FP32). */
  tflops?: number;
  /** The marketplace's own benchmark score. */
  dlperf?: number;
  /** Measured, GB/s. */
  gpuBandwidth?: number;
  driver: string;
  /** The newest CUDA version this driver runs. */
  cuda: string;
  ubuntu: string;
  staticIp: boolean;
}

export interface CloudOffer {
  id: Id;
  provider: CloudProvider | 'lambda' | 'coreweave';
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
  /** Real price date when `live` is false. */
  priceAsOf?: Ms;
  /** What the console prints next to the price. */
  stock?: 'High' | 'Medium' | 'Low' | 'None';
  /** Largest GPU count one host of this kind takes. */
  maxGpuCount?: number;
  /** Community hosts: a stable host number and how long it stays listed. */
  host?: {
    id: string;
    verified: boolean;
    inetDownMbps: number;
    inetUpMbps: number;
    listedUntil: Ms;
    machine: HostMachine;
  };
  /** Spheron resells machines of several operators; what its deploy page shows about this one. */
  vm?: {
    /** Provider key as in Spheron's API: 'spheron-ai', 'data-crunch', 'massed-compute', … */
    operator: string;
    operatorName: string;
    /** The operator's own name for the place: 'CANADA-1', 'Finland 3'. */
    cluster: string;
    storageGb: number;
    osOptions: string[];
    canStop: boolean;
    canRestart: boolean;
    minimumMinutes: number;
    /** Id and GPU type of the offer in Spheron's public API. */
    offerId: string;
    gpuType: string;
    /** 'B300 SXM6', as its catalogue writes it. */
    gpuName: string;
    /** Its place in the catalogue, 1 first. */
    popularity?: number;
    /** 'SXM5', 'PCIe', 'NVLink'; empty when the operator does not say. */
    interconnect: string;
    bareMetal: boolean;
    /** Whether the machine runs a startup script on its first boot. */
    startupScripts: boolean;
    /** Spot price that follows a live market and can be capped with a max price. */
    liveSpotPrice: boolean;
    /** Why it cannot be stopped, in the operator's words. */
    noStopReason?: string;
  };
}

/** A GPU in Spheron's catalogue that nobody can deploy right now. */
export interface SoldOutGpu {
  gpuType: string;
  gpuName: string;
  vramGb: number;
  gpuCounts: number[];
}

/** What acts on a Spheron instance by itself. */
export interface VmTimers {
  /** Used up once the instance stops. `fireAt` is missing until the instance runs, because the hours count from then. */
  stopAfter?: { hours: number; action: 'stop' | 'terminate'; fireAt?: Ms; setAt: Ms };
  terminateAt?: { fireAt: Ms; setAt: Ms };
}
/** A field left out keeps its timer, null removes it. */
export interface VmTimerInput {
  /** 0.5 to 720. */
  stopAfterHours?: number | null;
  /** 15 minutes to 90 days ahead. */
  terminateAt?: Ms | null;
  /** Needed for `stopAfterHours` on a machine that cannot be stopped: it is terminated instead. */
  terminateIfCannotStop?: boolean;
}

/** Persistent storage at one of Spheron's operators. Chosen when an instance is deployed and mounted at /workspace. */
export interface VmVolume {
  id: Id;
  name: string;
  sizeGb: number;
  operator: string;
  cluster: string;
  regionId: string;
  /** 'NVMe_Shared', 'Cloud-SSD', as Spheron names them. */
  type: string;
  hourlyCents: number;
  /** vfs volume. */
  volume: string;
  createdAt: Ms;
  lastAttachedAt?: Ms;
}
export interface VmVolumeRegion {
  operator: string;
  operatorName: string;
  cluster: string;
  name: string;
  regionId: string;
  type: string;
  minSizeGb: number;
  maxSizeGb: number;
  hourlyCentsPerGb: number;
  /** Several instances can use one volume at the same time. */
  shared: boolean;
}

/**
 * provisioning  container/image on its way, or a server being racked
 * maintenance   planned window, down. offline: down without a plan. degraded: runs, slower or with a dead GPU
 */
export type MachineStatus =
  'provisioning' | 'starting' | 'running' | 'stopped' | 'maintenance' | 'degraded' | 'offline' | 'terminated';

export interface GpuWork {
  /** `py_…` is a program that this page itself computes: it ends with the page. */
  workId: Id;
  label: string;
  /** Mean over all GPUs of the machine. */
  gpuUtil: number;
  /** Sum over all GPUs. */
  vramGb: number;
  /** Which GPUs it is on, when that is not all of them alike. */
  gpus?: GpuShare[];
}
export interface GpuShare {
  index: number;
  util: number;
  vramGb: number;
}

/** Anything code can run on: a rented pod, a Colab VM, or a node in the player's own data centre. */
export interface Machine {
  id: Id;
  name: string;
  kind: 'pod' | 'owned' | 'notebook';
  provider: string;
  /** One of the nodes that were reserved together: a contract pays for them, not the hourly meter. */
  clusterId?: Id;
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
  /** Work currently placed on it (training jobs, endpoints). `gpuUtil` is 0..1, `vramGb` the total over all GPUs. */
  load: GpuWork[];
  /** The program that ended because the page was closed. Said at the next login, until something runs again. */
  cutOff?: string;
  /** How full its disks are, 0..1, as the shell last counted the files on them. */
  diskUse?: { container: number; volume: number };
  /** When it entered `status`. After an absence this lies in the past: stamp consequences with it, not with now. */
  statusSince?: Ms;
  /** When a machine that is `provisioning` or `starting` will be up. */
  readyAt?: Ms;
  tier?: CloudOffer['tier'] | 'owned';
  /** Vast, interruptible: `hourlyCents` is the bid. `rivalCents` while somebody else pays more and has the GPUs. */
  bid?: { minimumCents: number; rivalCents?: number };
  ports?: MachinePort[];
  /** The other half of storage: container disk is wiped on stop, `diskGb` (the volume) is kept. */
  containerDiskGb?: number;
  networkVolumeId?: Id;
  templateId?: string;
  env?: Record<string, string>;
  startCommand?: string;
  offerId?: Id;
  /** Vast: the hardware it runs on. */
  host?: HostMachine;
  /** GPUs that fell off the bus and wait for a replacement (indexes). */
  deadGpus?: number[];
  /** What it costs per hour while stopped (volume storage). */
  stoppedHourlyCents?: Cents;
  /** Public keys it accepts, one OpenSSH line each. Anyone else gets `Permission denied (publickey).` */
  authorizedKeys?: string[];
  /** A virtual machine or bare metal: the whole disk survives stop, start and restart. Containers lose all but the volume. */
  vm?: {
    operator: string;
    cluster: string;
    os: string;
    canStop: boolean;
    canRestart: boolean;
    minimumMinutes: number;
    offerId?: string;
    gpuType?: string;
    gpuName?: string;
    interconnect?: string;
    noStopReason?: string;
    liveSpotPrice?: boolean;
    /** Above this price per hour a spot instance is stopped. */
    maxHourlyCents?: number;
    timers?: VmTimers;
  };
  /** Minimum runtime: ending it earlier is refused or waits until then. */
  earliestTerminateAt?: Ms;
  /** Will be terminated then because the player asked for it before the minimum was met. */
  terminateAt?: Ms;
  /** Announced work on the host. */
  maintenance?: { startsAt: Ms; endsAt: Ms; note: string };
}

export interface MachinePort {
  port: number;
  protocol: 'http' | 'tcp';
  /** http: 'https://<id>-<port>.proxy.runpod.net'. tcp: '<ip>:<external port>'. */
  url: string;
  label?: string;
}

/** One instant of a machine, always a pure function of time and attached work. */
export interface Telemetry {
  at: Ms;
  up: boolean;
  gpus: {
    index: number;
    utilization: number;
    memoryUsedMiB: number;
    memoryTotalMiB: number;
    temperatureC: number;
    powerWatts: number;
    powerLimitWatts: number;
    fanPercent?: number;
    dead?: boolean;
  }[];
  cpuPercent: number;
  ramUsedGb: number;
  ramTotalGb: number;
  containerDiskPercent: number;
  volumePercent: number;
  diskReadMBs: number;
  diskWriteMBs: number;
  netInMbps: number;
  netOutMbps: number;
}

export type TelemetryMetric =
  'gpu' | 'vram' | 'temperature' | 'power' | 'cpu' | 'ram' | 'disk' | 'netIn' | 'netOut';

export interface MachineLogLine {
  at: Ms;
  /** RunPod's two tabs. */
  stream: 'container' | 'system';
  text: string;
}

export interface StatusChange {
  machineId: Id;
  at: Ms;
  status: MachineStatus;
  reason?: string;
}

export interface RentOptions {
  name: string;
  image: string;
  /** Volume disk, mounted at /workspace, kept when the pod stops. */
  diskGb: number;
  containerDiskGb?: number;
  templateId?: string;
  networkVolumeId?: Id;
  env?: Record<string, string>;
  /** '8888/http,22/tcp' */
  ports?: string;
  startCommand?: string;
  /** Ids from `cloud.sshKeys(provider)`. Default: every key saved with that provider. Spheron refuses to deploy without one. */
  sshKeyIds?: Id[];
  /** Spheron: one of the offer's `vm.osOptions`. */
  os?: string;
  /** Spheron: id of a `VmVolume` at the same operator and place. */
  vmVolumeId?: Id;
  /** Spheron. */
  timers?: VmTimerInput;
  /** Spheron, live spot prices only. */
  maxHourlyCents?: number;
  /** Vast, interruptible: what to pay per hour. Default: the least that wins. */
  bidCents?: number;
}

export interface ComputeService {
  skus(): GpuSku[];
  sku(id: string): GpuSku | undefined;
  regions(): Region[];
  machines(): Machine[];
  machine(id: Id): Machine | undefined;
  /** Best region per card, tier and count, cheapest first. `regionId`/`allRegions` list each data centre separately. */
  offers(filter?: {
    skuId?: string;
    provider?: string;
    minVramGb?: number;
    tier?: CloudOffer['tier'];
    gpuCount?: number;
    regionId?: string;
    allRegions?: boolean;
  }): Promise<CloudOffer[]>;
  /** Rents an offer. Fails when credits/funds are insufficient or the offer is gone. */
  rent(
    offerId: Id,
    opts: RentOptions
  ): Promise<{ ok: true; machine: Machine } | { ok: false; message: string }>;
  start(id: Id): Promise<{ ok: boolean; message?: string }>;
  stop(id: Id): void;
  terminate(id: Id): void;
  /** Reserve capacity for work. Fails like CUDA would: out of memory, machine not running. */
  attach(machineId: Id, work: GpuWork): { ok: true } | { ok: false; error: string };
  detach(machineId: Id, workId: Id): void;
  /** What the shell counted on the disks. */
  reportDisks(machineId: Id, use: { container: number; volume: number }): void;
  /** What the operating system and the image take of the disk before anybody writes to it. */
  imageGb(machineId: Id): number;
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
  /** A hosted notebook VM (Colab, Kaggle). The host bills it itself; it counts as a machine for everything else. */
  openNotebook(opts: {
    name: string;
    provider: string;
    skuId: string;
    volume: string;
    ramGb: number;
    vcpus: number;
    diskGb: number;
    /** The host reclaims it by then at the latest. */
    maxHours?: number;
  }): Machine;
  closeNotebook(machineId: Id, reason?: string): void;
  telemetry(machineId: Id, at?: Ms): Telemetry | undefined;
  series(
    machineId: Id,
    metric: TelemetryMetric,
    range: { from: Ms; to: Ms; points: number }
  ): { x: Ms; y: number }[];
  /** Oldest first. */
  logs(machineId: Id, stream?: MachineLogLine['stream'], limit?: number): MachineLogLine[];
  /** What a process on the machine prints to the container log. */
  log(machineId: Id, text: string, at?: Ms): void;
  statusHistory(machineId: Id): StatusChange[];
  /** Milliseconds within the range in which the machine was up (running or degraded). */
  uptimeMs(machineId: Id, from: Ms, to: Ms): Ms;
  hazards(filter?: { regionId?: string; machineId?: Id; active?: boolean }): Hazard[];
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
  datacenterId?: Id;
  /** Provider status page entries, oldest first. */
  updates?: {
    at: Ms;
    status: 'announced' | 'investigating' | 'identified' | 'monitoring' | 'resolved';
    text: string;
  }[];
}

/* ------------------------------------------------ renting: account ----------------------------------------------- */

export type CloudProvider = 'runpod' | 'vast' | 'spheron';

/** A public key saved in the settings of a provider. */
export interface SshKey {
  id: Id;
  provider: CloudProvider;
  name: string;
  /** 'ssh-ed25519 AAAA… comment' */
  publicKey: string;
  createdAt: Ms;
}

/** GPUs a partner holds for the player at a price the two agreed on. */
export interface HeldCapacity {
  provider: CloudProvider;
  skuId: string;
  gpuCount: number;
  /** Per GPU. 0: the partner pays for them. */
  hourlyCents: number;
  days: number;
  agreementId: Id;
  /** Whose deal it is, as the console names it. */
  fromName: string;
}

/** GPUs held for the player under a signed contract: a monthly fee instead of the hourly price. */
export interface Reservation {
  id: Id;
  provider: CloudProvider;
  skuId: string;
  gpuCount: number;
  /** 0..1 off the list price of the day it was signed. */
  discount: number;
  monthlyCents: Cents;
  startsAt: Ms;
  endsAt: Ms;
  nextFeeAt: Ms;
  agreementId: Id;
  /** paused: a fee could not be collected; the GPUs cost the normal price until it is. */
  status: 'active' | 'paused' | 'ended';
  /** Agreed with a partner: no fee, but this much per GPU and hour while a machine runs on it (0 is free). */
  hourlyCents?: number;
  /** The partner. */
  fromName?: string;
}

export interface CloudTemplate {
  id: string;
  name: string;
  image: string;
  category: 'NVIDIA' | 'AMD' | 'CPU';
  containerDiskGb: number;
  volumeGb: number;
  ports: string;
  readme: string;
  official: boolean;
  env?: Record<string, string>;
  startCommand?: string;
  createdAt?: Ms;
}

export interface NetworkVolume {
  id: Id;
  name: string;
  sizeGb: number;
  regionId: string;
  /** vfs volume. */
  volume: string;
  createdAt: Ms;
}

export interface AutoPay {
  enabled: boolean;
  /** Pay when the balance falls below this. */
  thresholdCents: Cents;
  amountCents: Cents;
}

export interface Payment {
  id: Id;
  provider: CloudProvider;
  at: Ms;
  amountCents: Cents;
  kind: 'top_up' | 'auto_pay' | 'sla_credit' | 'refund';
  status: 'paid' | 'declined';
  message?: string;
  receiptNumber: string;
  /** The customer asked the bank for the money back; `reversed`: and got it, so the credits are gone again. */
  dispute?: { since: Ms; status: 'open' | 'reversed' };
}

/** Usage of one machine or volume in one hour. */
export interface UsageRecord {
  /** Start of the hour (or of the day for records older than two weeks). */
  at: Ms;
  resourceId: Id;
  resourceName: string;
  kind: 'gpu' | 'storage' | 'network_volume';
  skuId?: string;
  seconds: number;
  /** Fractional cents. */
  cents: number;
}

/** The player's accounts with GPU clouds: prepaid credits, templates, volumes, billing. */
/** Machines handed over under a reservation, as one cluster of nodes with eight GPUs each. */
export interface ClusterOrder {
  clusterId: Id;
  /** A cloud with a console here, or the address of any other company that rents out machines. */
  provider: string;
  skuId: string;
  gpuCount: number;
  /** Of the nodes: 'atlas' makes 'atlas-001'. */
  name: string;
  operator: string;
  region: string;
  regionId: string;
  until: Ms;
}

export interface CloudService {
  openCluster(order: ClusterOrder): Id[];
  /** Switches the nodes off and on again; their disks are kept. */
  pauseCluster(clusterId: Id, reason: string): void;
  resumeCluster(clusterId: Id): void;
  closeCluster(clusterId: Id, reason: string): void;
  /** Lets every SSH key saved at the provider into all nodes. */
  shareKeys(clusterId: Id): void;
  /** Puts one more public key on every node. What is wrong with it, when it is none. */
  letIn(clusterId: Id, publicKey: string): string | null;
  /** Balance right now, to the second. */
  balanceCents(provider?: CloudProvider): number;
  /** What everything currently running costs per hour. */
  burnRateCents(provider?: CloudProvider): number;
  /** When the credits run out at the current rate; null when nothing is billing. */
  runsOutAt(provider?: CloudProvider): Ms | null;
  accountId(provider?: CloudProvider): Id | null;
  /** RunPod $10, Vast $5, Spheron $15 to $5,000. Uses the method on file when no source is given, and keeps the source on file. */
  topUp(
    amountCents: Cents,
    source?: PaySource,
    provider?: CloudProvider
  ): { ok: true; payment: Payment } | { ok: false; message: string };
  /** Smallest and largest payment the provider takes. */
  topUpRange(provider?: CloudProvider): { minCents: Cents; maxCents: Cents };
  autoPay(provider?: CloudProvider): AutoPay;
  setAutoPay(settings: AutoPay, provider?: CloudProvider): void;
  /** Hourly spend a RunPod account may reach; new accounts start at $80/hr. */
  spendLimitCents(): Cents;
  /** Ask support for more. Decided within hours from account age and payments, answered by email. */
  requestSpendLimit(cents: Cents, reason: string): { ok: boolean; message: string };
  payments(): Payment[];
  usage(range: { from: Ms; to: Ms }): UsageRecord[];
  templates(): CloudTemplate[];
  saveTemplate(
    template: Omit<CloudTemplate, 'id' | 'official' | 'createdAt'> & { id?: string }
  ): CloudTemplate;
  removeTemplate(id: string): void;
  volumes(): NetworkVolume[];
  createVolume(input: {
    name: string;
    sizeGb: number;
    regionId: string;
  }): { ok: true; volume: NetworkVolume } | { ok: false; message: string };
  removeVolume(id: Id): { ok: boolean; message?: string };
  /** Rename, change image/env/ports (restarts the container) or grow the volume. */
  editPod(
    id: Id,
    patch: Partial<
      Pick<Machine, 'name' | 'image' | 'env' | 'startCommand' | 'diskGb' | 'containerDiskGb'> & {
        ports: string;
      }
    >
  ): { ok: boolean; message?: string };
  /** Restarts the container: the container disk is wiped, /workspace stays. */
  /** `inside`: somebody typed `reboot` on the machine itself, which needs no button of the provider. */
  restart(id: Id, from?: { inside?: boolean }): { ok: boolean; message?: string };
  sshKeys(provider?: CloudProvider): SshKey[];
  /** Checks the key the way providers do: one line, known type, complete body. */
  addSshKey(
    key: { name: string; publicKey: string },
    provider?: CloudProvider
  ): { ok: true; key: SshKey } | { ok: false; message: string };
  removeSshKey(id: Id): void;
  /** Whether sshd on the machine would let in the owner of this public key (comment ignored). */
  acceptsKey(machineId: Id, publicKey: string): boolean;
  /** Replaces the authorized keys of an own server, or of a rented one from inside it. */
  setAuthorizedKeys(machineId: Id, publicKeys: string[]): void;
  /** Spheron has a minimum runtime, counted while the machine runs. `terminate()` before it is met waits until then. */
  canTerminate(machineId: Id): { now: boolean; at?: Ms; minimumMinutes: number };
  /** Spheron: takes back a terminate that waits for the minimum runtime. */
  cancelTerminate(machineId: Id): void;
  /** Spheron: what stays on the bill while the instance is stopped, in cents per hour. */
  quoteStop(machineId: Id): { hourlyCents: number; breakdown: { label: string; cents: number }[] };
  setTimers(machineId: Id, input: VmTimerInput): { ok: boolean; message?: string; field?: string };
  /** Null removes the limit. */
  setMaxPrice(machineId: Id, hourlyCents: number | null): { ok: boolean; message?: string };
  setBid(machineId: Id, hourlyCents: number): { ok: boolean; message?: string };
  vmVolumes(): VmVolume[];
  vmVolumeRegions(): VmVolumeRegion[];
  createVmVolume(input: {
    name: string;
    sizeGb: number;
    operator: string;
    cluster: string;
  }): { ok: true; volume: VmVolume } | { ok: false; message: string };
  /** Verda volumes only: larger, never smaller. */
  resizeVmVolume(id: Id, sizeGb: number): { ok: boolean; message?: string };
  removeVmVolume(id: Id): { ok: boolean; message?: string };
  /** State of Spheron's public offer list, and the GPUs on it that are sold out. */
  spheronMarket(): { at: Ms; live: boolean; soldOut: SoldOutGpu[] };
  /** Whether this provider may send offers nobody asked for. */
  marketing(provider: CloudProvider): boolean;
  setMarketing(provider: CloudProvider, on: boolean): void;
  /** GPUs held under a contract with RunPod or Vast.ai. Deals come from their support desk and are signed in DocuSign. */
  reservations(): Reservation[];
  /** What a partner agreed to: from now on so many GPUs are kept for the player at that price. */
  hold(input: HeldCapacity): Reservation | null;
  /** The deal is over: machines keep running at the normal price. Returns what was held. */
  release(agreementId: Id): Reservation[];
  /** What a machine like this would cost per hour from now on, with everything that is held for the player. */
  priceOf(offer: Pick<CloudOffer, 'provider' | 'skuId' | 'gpuCount' | 'hourlyCents' | 'tier'>): number;
  /** What one GPU of each kind costs per hour there on demand, as the console lists it now. */
  listPrices(provider: CloudProvider): { skuId: string; hourlyCents: number }[];
  /** What a running machine is billed per hour for its GPUs right now. */
  billedCents(machine: Machine): number;
  /** The prepaid account there, opened when there is none yet. */
  openCredits(provider: CloudProvider): Id;
  /** Takes promotional credits back, as far as they have not been used. Returns the amount. */
  takeCredits(provider: CloudProvider, upTo: Cents, memo: string): Cents;
  /**
   * What a provider's support can see and really do in this engine: raise the spend limit, credit an outage, keep data of
   * an empty account longer, offer a reservation. For whoever opens the provider's desk; RunPod's and Vast.ai's are open.
   */
  support(provider: CloudProvider): { facts: string; abilities: Ability[] };
  /** Hourly storage price in cents of a volume, running or stopped. */
  storageHourlyCents(sizes: { volumeGb: number; containerGb: number; running: boolean }): number;
}

/* --------------------------------------------- the player's data centre ------------------------------------------- */

export type SiteKind = 'home' | 'colo' | 'lease' | 'build';

export interface SitePlan {
  id: string;
  kind: SiteKind;
  /** 'Equinix DA11', '12,000 sq ft industrial shell, Reno'. */
  name: string;
  regionId: string;
  operator?: string;
  /** Critical IT load it can feed. */
  powerKw: number;
  racks: number;
  rackKw: number;
  pue: number;
  cooling: string;
  redundancy: 'none' | 'N' | 'N+1' | '2N';
  upsMinutes: number;
  generatorHours: number;
  fibreCarriers: number;
  uplinkGbps: number;
  /** Paid at signing. */
  upfrontCents: Cents;
  /** Rent or committed power, before metered electricity. */
  monthlyCents: Cents;
  /** Electricity per kWh of IT load, PUE included; 0 when part of the rent. */
  kwhCents: number;
  leadDays: number;
  termMonths: number;
  notes: string[];
}

export interface Site {
  id: Id;
  name: string;
  kind: SiteKind;
  regionId: string;
  planId: string;
  operator?: string;
  status: 'building' | 'active' | 'past_due' | 'suspended' | 'closed';
  createdAt: Ms;
  readyAt: Ms;
  milestones: { title: string; at: Ms }[];
  powerKw: number;
  racks: number;
  rackKw: number;
  pue: number;
  redundancy: SitePlan['redundancy'];
  upsMinutes: number;
  generatorHours: number;
  fibreCarriers: number;
  uplinkGbps: number;
  monthlyCents: Cents;
  kwhCents: number;
  termEndsAt: Ms;
  nextBillAt: Ms;
  payWith: PaySource | null;
  insurance: null | { since: Ms; monthlyCents: Cents; insuredCents: Cents; deductibleCents: Cents };
  /** Quarterly inspections: fewer failures, a few hours of planned downtime per node. */
  preventive: null | { nextAt: Ms; hours: number };
  /** Extra kit bought for the site. */
  upgrades: { id: Id; kind: SiteUpgradeKind; at: Ms; readyAt: Ms; costCents: Cents }[];
  /** Halls the player built: how they are fed and cooled. Space rented from an operator has none. */
  plant?: Plant;
}

/** Hours of the day (local, end excluded) with their price. The last band is every other hour. */
export interface TariffBand {
  name: string;
  hours: [from: number, to: number][];
  /** Not at weekends. */
  weekdays?: boolean;
  /** Local money per kWh, fuel and taxes included. */
  energy: number;
  /** Local money per unit of the highest demand of the month within the band. */
  demand: number;
}

/** What a large customer pays for electricity. */
export interface PowerTariff {
  name: string;
  /** Where the prices are from; 'estimate' where nothing is published. */
  source: string;
  currency: string;
  unit: 'kW' | 'kVA';
  bands: TariffBand[];
  /** Per unit of the highest demand of the month, whatever the hour. */
  demand: number;
  /** A month. */
  fixed: number;
  /** Share of the highest demand of the last five months that is billed at least. */
  ratchet?: number;
  /** Water for cooling towers, local money. */
  waterM3?: number;
}

/** The medium voltage line in the street with everybody on it. */
export interface Feeder {
  id: Id;
  /** 'Hunts Point feeder 7' */
  name: string;
  substation: { name: string; lat: number; lon: number; km: number };
  utilityId: string;
  utility: string;
  kv: number;
  /** What it carries for hours without harm. */
  limitKw: number;
  /** Everybody else on a hot weekday evening. */
  othersKw: number;
  homes: number;
  /** Who suffers first when it is gone: 'a dialysis clinic with a small generator'. */
  sensitive?: string;
}

/** Everything between the street and the racks of a hall. */
export interface Plant {
  /** Of the `property` module. */
  holdingId: Id;
  lat: number;
  lon: number;
  climate: { meanC: number; swingC: number; /** Real daily means, by day. */ seen: Record<string, number> };
  feeder: Feeder;
  secondFeeder: boolean;
  /** Most the utility allows at the meter. */
  contractKw: number;
  /** The player's own limit at the meter: servers are slowed down to keep it. */
  capKw?: number;
  /** A limit somebody else imposed for a while. */
  curtail?: { kw: number; until: Ms; by: string };
  transformerKva: number;
  powerFactor: number;
  ups: { units: number; unitKw: number; efficiency: number };
  cooling: { kind: 'air' | 'evaporative' | 'liquid'; units: number; unitKw: number; designC: number };
  generators: { units: number; unitKw: number; litres: number; refuel: boolean };
  battery: { kw: number; kwh: number };
  solarKwp: number;
  acoustics: { screened: boolean; boundaryM: number; homesM: number; nightLimitDb: number };
  tenants: { id: Id; name: string; racks: number; kw: number }[];
  tariff: PowerTariff;
}

export interface PowerStage {
  id: 'feeder' | 'contract' | 'transformer' | 'generators' | 'ups' | 'racks' | 'cooling';
  label: string;
  load: number;
  limit: number;
  unit: 'kW' | 'kVA';
  state: 'ok' | 'high' | 'over' | 'off';
}

/** The whole chain of a hall at one instant. */
export interface PowerChain {
  at: Ms;
  source: 'grid' | 'generators' | 'batteries' | 'none';
  outsideC: number;
  inletC: number;
  itKw: number;
  tenantsKw: number;
  coolingKw: number;
  lossesKw: number;
  solarKw: number;
  /** At the meter, solar subtracted. */
  facilityKw: number;
  pue: number;
  /** Of what the servers could do; 1 when nothing holds them back. */
  speed: number;
  /** Why they are slowed down. */
  because?: 'heat' | 'cap' | 'curtailment' | 'contract';
  coolingLimitKw: number;
  stages: PowerStage[];
  racks: { rack: number; kw: number; limitKw: number; trippedAt?: Ms }[];
  /** Everybody on the line, and the voltage at the end of it as a share of nominal. */
  street: { othersKw: number; totalKw: number; share: number; voltage: number };
  noise: { boundaryDb: number; homesDb: number; limitDb: number };
  waterM3Day: number;
  /** Something is over its limit and will trip then if nothing changes. */
  tripsAt?: Ms;
}

export interface PlantEvent {
  at: Ms;
  siteId: Id;
  kind: 'throttled' | 'shutdown' | 'cooled' | 'tripped' | 'reset' | 'sagging' | 'steady' | 'dark' | 'powered';
  text: string;
}

/** Halls that belong to the player. The `property` module builds them; from the handover on they are ordinary sites. */
export interface HallsService {
  adopt(site: Omit<Site, 'milestones' | 'insurance' | 'preventive' | 'upgrades' | 'nextBillAt'>): Site;
  adjust(siteId: Id, change: (site: Site) => void): void;
  /** The building is handed over: servers can move in. */
  open(siteId: Id, at?: Ms): void;
  /** Without fee: the building was sold or lost. */
  close(siteId: Id): void;
  chain(siteId: Id, at?: Ms): PowerChain | undefined;
  /** Puts a tripped breaker back. Fails while the load is still too high. */
  reset(siteId: Id, what: 'ups' | 'main' | number): { ok: boolean; message?: string };
  setCap(siteId: Id, kw: number | undefined): void;
  /** Money for what the electricity of the running month has cost so far, by line, local money. */
  meter(siteId: Id): { peakKw: number; kwh: number; lines: { label: string; amount: number }[] } | undefined;
  /** The line in a street fails, and everybody on it with it. */
  fail(feeder: Feeder, input: { cause: string; hours: number; at?: Ms }): void;
  /** The utility disconnects this one meter; the street keeps its power. */
  cutOff(siteId: Id, input: { by: string; hours: number; at?: Ms }): void;
  /** Of a line, or of one meter with `meter:<siteId>`. */
  outageOf(feederId: Id): { from: Ms; until: Ms; cause: string } | undefined;
  events(siteId: Id): PlantEvent[];
  /** What a hall that is not built yet would need on its hottest hour, and what the neighbours would hear. */
  estimate(plant: Plant, itKw: number): PlantEstimate;
}
export interface PlantEstimate {
  hottestC: number;
  /** At the meter in that hour. */
  meterKw: number;
  coolingLimitKw: number;
  /** Over the year. */
  pue: number;
  homesDb: number;
  boundaryDb: number;
  waterM3Day: number;
  /** Full-load hours of the sun there. */
  sunHours: number;
}

export type SiteUpgradeKind = 'ups' | 'generator' | 'cooling' | 'fibre';

export interface SiteBill {
  id: Id;
  siteId: Id;
  at: Ms;
  from: Ms;
  to: Ms;
  lines: { label: string; amountCents: Cents }[];
  kwh: number;
  totalCents: Cents;
  status: 'paid' | 'open' | 'failed';
  dueAt: Ms;
}

export interface ServerModel {
  id: string;
  vendor: 'NVIDIA' | 'Supermicro' | 'Dell' | 'Custom' | 'Used';
  name: string;
  description: string;
  skuId: string;
  gpuCount: number;
  /** Barebones without cards: how many loose GPUs fit. */
  slots?: number;
  cpu: string;
  vcpus: number;
  ramGb: number;
  storageTb: number;
  /** Height and nameplate power of the whole system. */
  units: number;
  watts: number;
  cooling: 'air' | 'liquid';
  psuRedundant: boolean;
  /** Needs 208-240 V three-phase and a real rack. */
  datacenterOnly: boolean;
  priceCents: Cents;
  leadDays: [number, number];
  warrantyMonths: number;
}

export interface HardwareQuote {
  id: Id;
  number: string;
  at: Ms;
  /** The sales desk answers in business hours. */
  readyAt: Ms;
  validUntil: Ms;
  siteId: Id;
  status: 'requested' | 'open' | 'ordered' | 'expired';
  vendor: string;
  lines: { modelId: string; name: string; quantity: number; unitCents: Cents; amountCents: Cents }[];
  shippingCents: Cents;
  taxCents: Cents;
  totalCents: Cents;
  /** 1 = everything up front, 0.5 = half now, half before shipping. */
  depositShare: number;
  leadDays: number;
  /** What a government put on the prices, or took off, and with which act. */
  duty?: string;
}

export interface HardwareOrder {
  id: Id;
  quoteId: Id;
  number: string;
  siteId: Id;
  vendor: string;
  placedAt: Ms;
  shipsAt: Ms;
  arrivesAt: Ms;
  lines: HardwareQuote['lines'];
  totalCents: Cents;
  paidCents: Cents;
  status: 'in_production' | 'awaiting_payment' | 'shipped' | 'delivered' | 'canceled';
}

/** Hardware the player owns that is not in service: boxes in the hallway or in a site's storage room. */
export interface StockItem {
  id: Id;
  kind: 'server' | 'gpu' | 'chassis' | 'psu' | 'nvme' | 'fan';
  title: string;
  skuId?: string;
  /** For servers. */
  modelId?: string;
  quantity: number;
  /** 'home' or a site id. */
  location: Id;
  used: boolean;
  unitCostCents: Cents;
  receivedAt: Ms;
  warrantyUntil?: Ms;
}

export interface OwnedNode extends Machine {
  kind: 'owned';
  datacenterId: Id;
  modelId: string;
  serial: string;
  rack: number;
  unit: number;
  units: number;
  watts: number;
  psuRedundant: boolean;
  used: boolean;
  costCents: Cents;
  installedAt: Ms;
  warrantyUntil: Ms;
  /** Since then it stands somewhere else: somebody carried it away. The owner may not know yet. */
  gone?: Ms;
  /** Metered so far, kWh at the wall of the server. */
  energyKwh: number;
  rental: null | {
    pricePerGpuCents: Cents;
    listedAt: Ms;
    unlisting?: boolean;
    contract: null | { id: Id; startedAt: Ms; endsAt: Ms; pricePerGpuCents: Cents };
    earnedCents: number;
    reliability: number;
  };
}

export type Component = 'gpu' | 'psu' | 'nvme' | 'dimm' | 'motherboard' | 'fan' | 'nic' | 'firmware';
export type Crew = 'self' | 'team' | 'contractor';

export interface WorkOrder {
  id: Id;
  siteId: Id;
  machineId?: Id;
  kind: 'install' | 'repair' | 'maintenance' | 'removal';
  title: string;
  component?: Component;
  /** Printed by the kernel or the BMC. */
  evidence?: string;
  gpuIndex?: number;
  createdAt: Ms;
  /** open: nobody has been sent. waiting_part: ordered, not here yet. */
  status: 'open' | 'waiting_part' | 'scheduled' | 'in_progress' | 'done' | 'canceled';
  crew?: Crew;
  technician?: string;
  partFrom?: 'spares' | 'warranty' | 'purchase' | 'none';
  partAt?: Ms;
  startsAt?: Ms;
  endsAt?: Ms;
  costCents: Cents;
}

export interface SiteClimate {
  at: Ms;
  outsideC: number;
  inletC: number;
  itKw: number;
  facilityKw: number;
  pue: number;
  coolingLoad: number;
  powerLoad: number;
}

export interface DatacenterService {
  plans(regionId?: string): SitePlan[];
  sites(): Site[];
  site(id: Id): Site | undefined;
  nodes(siteId?: Id): OwnedNode[];
  /** Signs the lease or buys the land: the upfront amount is charged now, the site is ready after the lead time. */
  open(
    planId: string,
    opts: { name?: string; source: PaySource }
  ): { ok: true; site: Site } | { ok: false; message: string };
  close(siteId: Id): { ok: boolean; message?: string };
  setPayment(siteId: Id, source: PaySource): void;
  climate(siteId: Id, at?: Ms): SiteClimate | undefined;
  bills(siteId?: Id): SiteBill[];
  payBill(billId: Id, source?: PaySource): { ok: boolean; message?: string };
  /** Cost so far of the running month, per line. */
  runningBill(siteId: Id): Pick<SiteBill, 'lines' | 'kwh' | 'totalCents' | 'from' | 'to'> | undefined;

  catalogue(): ServerModel[];
  requestQuote(input: { siteId: Id; items: { modelId: string; quantity: number }[] }): HardwareQuote;
  quotes(): HardwareQuote[];
  /** Used and custom gear is paid in full; new systems half now, half before they ship. */
  order(quoteId: Id, source: PaySource): { ok: true; order: HardwareOrder } | { ok: false; message: string };
  orders(): HardwareOrder[];

  stock(): StockItem[];
  spareParts(): { kind: StockItem['kind']; title: string; unitCents: Cents }[];
  /** Spares on the shelf turn a week of waiting into an hour of work. Arrive in two to three days. */
  buySpares(input: {
    siteId: Id;
    kind: StockItem['kind'];
    skuId?: string;
    quantity: number;
    source: PaySource;
  }): { ok: boolean; message?: string };
  /** Cash offer from an IT asset broker for something in stock. */
  resaleCents(stockId: Id): Cents;
  sell(stockId: Id, quantity: number, to: Id): { ok: boolean; message?: string };
  /** Whoever gave cards under a condition has them collected again, as far as they still lie around. Returns how many. */
  handBack(skuId: string, quantity: number): number;
  /** Puts a server, or loose cards with a chassis, into a rack. Returns the job; the node appears when it is done. */
  install(input: {
    siteId: Id;
    stockId: Id;
    chassisId?: Id;
    gpuCount?: number;
    name?: string;
    crew: Crew;
    source?: PaySource;
  }): { ok: true; order: WorkOrder } | { ok: false; message: string };
  /** Takes a node out of service and back into stock. */
  uninstall(machineId: Id): { ok: boolean; message?: string };
  /** `why`: what the server's page says when it was not the player who switched it off. */
  power(machineId: Id, action: 'on' | 'off' | 'cycle', why?: string): { ok: boolean; message?: string };
  /** The line to a place is dead, or back with `null`. What stands there runs on. */
  reach?(siteId: Id, problem: string | null): void;
  /** Somebody carried it away, disks and all. It only stops answering until `writeOff`. */
  steal?(machineId: Id, at: Ms): boolean;
  /** The owner knows that these are gone. */
  writeOff?(machineIds: Id[]): void;

  workOrders(filter?: { siteId?: Id; machineId?: Id; open?: boolean }): WorkOrder[];
  /** Sends somebody. Parts come from spares, warranty or a purchase, in that order. */
  dispatch(workOrderId: Id, crew: Crew, source?: PaySource): { ok: boolean; message?: string };
  crews(
    siteId: Id
  ): { crew: Crew; label: string; hourlyCents: Cents; startsInMs: Ms; available: boolean; note?: string }[];
  scheduleMaintenance(input: { siteId: Id; startsAt: Ms; hours: number; machineIds?: Id[] }): WorkOrder;
  setPreventive(siteId: Id, on: boolean): void;
  setInsurance(siteId: Id, on: boolean): void;
  upgradeOptions(
    siteId: Id
  ): { kind: SiteUpgradeKind; title: string; costCents: Cents; leadDays: number; effect: string }[];
  upgrade(siteId: Id, kind: SiteUpgradeKind, source: PaySource): { ok: boolean; message?: string };

  /** Offers a node on the public marketplace (Vast.ai hosting): paid weekly to `payoutTo`, minus the platform fee. */
  listForRent(machineId: Id, pricePerGpuCents: Cents, payoutTo: Id): { ok: boolean; message?: string };
  unlist(machineId: Id): void;
  /** Going rate per GPU-hour and what share of the time similar nodes are rented at a price. */
  rentalMarket(
    skuId: string,
    pricePerGpuCents?: Cents
  ): { medianCents: Cents; expectedOccupancy: number; live: boolean };
  payouts(): { at: Ms; amountCents: Cents; hours: number }[];
}

declare module '@/kernel/services' {
  interface Services {
    cloud: CloudService;
    datacenter: DatacenterService;
    halls: HallsService;
  }
}
declare module '@/kernel/bus' {
  interface WorldEvents {
    'plant.event': PlantEvent;
    /** Voltage of a street sagged, its line failed, or both are over. */
    'feeder.state': {
      feeder: Feeder;
      state: 'sagging' | 'steady' | 'failed' | 'back';
      at: Ms;
      cause?: string;
      hours?: number;
      siteId?: Id;
    };
  }
}
