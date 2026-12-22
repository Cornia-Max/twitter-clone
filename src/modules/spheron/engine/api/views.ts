import { HOUR } from '@/kernel/clock';
import { service } from '@/kernel/services';
import { me, SERVICE, team } from '../account';
import { costOf, instances, sshCommand } from '../instances';
import { fingerprint } from '../keys';
import type { CloudOffer, Machine, SshKey, VmVolume } from '@/contracts/compute';
import type { Ms } from '@/contracts/common';
import type { GpuGroup, VmOffer } from '../catalog';

/** The objects of the documented API, built from the world. */

const iso = (at: Ms | undefined): string | null => (at === undefined ? null : new Date(at).toISOString());
const dollars = (cents: number, digits = 4): number => Number((cents / 100).toFixed(digits));
const owner = (): { userId: string; teamId: string } => ({ userId: me()?.id ?? '', teamId: team.get().id });

export type ApiStatus = 'deploying' | 'running' | 'stopped' | 'terminated';
/** A start stays on the stopped rate until the machine is up; a reboot keeps its status. */
export function statusOf(machine: Machine): ApiStatus {
  if (machine.status === 'provisioning') return 'deploying';
  if (machine.status === 'stopped' || machine.status === 'terminated') return machine.status;
  if (machine.status === 'starting') return isResuming(machine) ? 'stopped' : 'running';
  return 'running';
}
export function isResuming(machine: Machine): boolean {
  if (machine.status !== 'starting') return false;
  const states = service('compute').statusHistory(machine.id);
  return states.at(-2)?.status === 'stopped';
}

const instanceType = (tier: CloudOffer['tier'] | 'owned' | undefined): string =>
  tier === 'spot' ? 'SPOT' : 'DEDICATED';

const STOP_EFFECT =
  'Stops the instance: the GPU is released and billing drops to the stopped rate. The disk and attached volumes are kept.';

export function offerView(offers: VmOffer[]): Record<string, unknown> {
  const [offer] = offers;
  const { vm, gpuCount, vcpus, ramGb } = offer;
  const spot = offer.tier === 'spot';
  const price = dollars(offer.hourlyCents);
  return {
    provider: vm.operator,
    offerId: vm.offerId,
    name: `${gpuCount}x ${vm.gpuName}${spot ? ' SPOT' : ''}`,
    description: `${gpuCount}x ${vm.gpuName}, ${vcpus} vCPUs, ${ramGb}GB RAM.${vm.bareMetal ? ' Bare Metal.' : ''}`,
    vcpus,
    memory: ramGb,
    storage: vm.storageGb,
    gpuCount,
    price,
    ...(spot && { spot_price: price }),
    available: offers.some((o) => o.available > 0),
    clusters: offers.filter((o) => o.available > 0).map((o) => o.vm.cluster),
    gpu_memory: service('compute').sku(offer.skuId)?.vramGb ?? 0,
    os_options: vm.osOptions,
    maintenance: false,
    interconnectType: vm.interconnect,
    instanceType: instanceType(offer.tier),
    supportsCloudInit: vm.startupScripts,
    extras: {
      deployment_type: vm.bareMetal ? 'baremetal' : 'vm',
      ...(vm.liveSpotPrice && { live_spot_price: true })
    },
    minimumRuntimeMinutes: vm.minimumMinutes,
    pauseUnsupportedReason: vm.canStop ? null : (vm.noStopReason ?? 'This machine cannot be stopped.'),
    stopEffect: vm.canStop ? STOP_EFFECT : null
  };
}

export function groupView(group: GpuGroup, rank: number): Record<string, unknown> {
  const byOffer = new Map<string, VmOffer[]>();
  for (const offer of [...group.offers, ...group.soldOut]) {
    const key = `${offer.vm.operator}:${offer.vm.offerId}:${offer.tier}:${offer.hourlyCents}`;
    byOffer.set(key, [...(byOffer.get(key) ?? []), offer]);
  }
  const offers = [...byOffer.values()].map(offerView);
  const prices = group.offers.map((o) => dollars(o.hourlyCents));
  return {
    gpuType: group.gpuType,
    gpuModel: group.gpuType,
    baseGpuType: group.gpuType,
    interconnectVariants: group.interconnect ? [group.interconnect] : [],
    hasMultipleVariants: false,
    displayName: group.name,
    popularity: rank,
    totalAvailable: offers.filter((o) => o.available).length,
    lowestPrice: prices.length ? Math.min(...prices) : null,
    highestPrice: prices.length ? Math.max(...prices) : null,
    averagePrice: prices.length ? prices.reduce((a, b) => a + b, 0) / prices.length : null,
    providers: [...new Set(group.offers.map((o) => o.vm.operator))],
    offers
  };
}

export async function keyView(key: SshKey): Promise<Record<string, unknown>> {
  return {
    id: key.id,
    ...owner(),
    name: key.name,
    publicKey: key.publicKey,
    fingerprint: await fingerprint(key.publicKey),
    createdAt: iso(key.createdAt)
  };
}

/** Time spent stopped so far. */
function stoppedHours(id: string, until: Ms): number {
  const states = service('compute').statusHistory(id);
  return states.reduce(
    (sum, state, i) =>
      state.status === 'stopped' ? sum + ((states[i + 1]?.at ?? until) - state.at) / HOUR : sum,
    0
  );
}

export async function deploymentView(machine: Machine, now: Ms): Promise<Record<string, unknown>> {
  const { vm } = machine;
  const record = instances.get().byId[machine.id];
  const status = statusOf(machine);
  const line = machine.authorizedKeys?.[0];
  const key = service('cloud')
    .sshKeys(SERVICE)
    .find((k) => k.publicKey === line);
  const up = status !== 'deploying';
  return {
    id: machine.id,
    name: machine.name,
    ...owner(),
    gpuModelId: `${vm?.gpuType ?? machine.skuId}-${vm?.offerId ?? ''}`,
    gpuType: vm?.gpuType ?? machine.skuId,
    offerId: vm?.offerId ?? null,
    providerId: vm?.operator ?? null,
    gpuCount: machine.gpuCount,
    region: vm?.cluster ?? machine.regionId,
    operatingSystem: vm?.os ?? machine.image,
    instanceType: instanceType(machine.tier),
    sshKeyId: key?.id ?? null,
    tempSshKeyId: null,
    sshKeyName: key?.name ?? null,
    sshKeyFingerprint: line ? await fingerprint(line) : null,
    ipAddress: up ? machine.ssh.host : null,
    user: up ? machine.ssh.user : null,
    status,
    startedAt: iso(machine.startedAt),
    stoppedAt: iso(record?.endedAt),
    lastCreditDeduction: machine.startedAt ? iso(record?.endedAt ?? now) : null,
    totalCost: dollars(costOf(machine.id), 2),
    hourlyRate: dollars(machine.hourlyCents),
    stoppedHourlyRate: machine.stoppedHourlyCents === undefined ? null : dollars(machine.stoppedHourlyCents),
    pausedAt: status === 'stopped' ? iso(machine.statusSince) : null,
    totalPausedHours: Number(stoppedHours(machine.id, record?.endedAt ?? now).toFixed(2)),
    supportsPause: !!vm?.canStop,
    supportsRestart: !!vm?.canRestart,
    pauseUnsupportedReason: vm?.canStop ? null : (vm?.noStopReason ?? 'This machine cannot be stopped.'),
    providerMinimumRuntimeMinutes: vm && vm.minimumMinutes > 20 ? vm.minimumMinutes : null,
    originalHourlyRate: dollars(machine.hourlyCents),
    discountPercentage: 0,
    hasDiscount: false,
    ...(vm?.liveSpotPrice && {
      liveSpotPrice: true,
      maxHourlyRate: vm.maxHourlyCents === undefined ? null : dollars(vm.maxHourlyCents)
    }),
    vcpus: machine.vcpus,
    memory: machine.ramGb,
    storage: machine.containerDiskGb ?? machine.diskGb,
    volumeIds: machine.networkVolumeId ? [machine.networkVolumeId] : [],
    sshCommand: status === 'running' ? sshCommand(machine) : null,
    sshPort: up ? machine.ssh.port : null,
    portForwards: [],
    createdAt: iso(machine.createdAt)
  };
}

export function timersView(machine: Machine): Record<string, unknown> {
  const { stopAfter, terminateAt } = machine.vm?.timers ?? {};
  const setBy = me()?.id ?? '';
  const asked = machine.terminateAt;
  return {
    deploymentId: machine.id,
    timers: {
      ...(stopAfter && {
        stopAfter: {
          hours: stopAfter.hours,
          action: stopAfter.action,
          fireAt: iso(stopAfter.fireAt),
          setAt: iso(stopAfter.setAt),
          setBy,
          source: 'user',
          warnedAt: null
        }
      }),
      ...(terminateAt && {
        terminateAt: {
          fireAt: iso(terminateAt.fireAt),
          action: 'terminate',
          setAt: iso(terminateAt.setAt),
          setBy,
          source: 'user',
          warnedAt: null
        }
      }),
      ...(asked && {
        terminateAt: { fireAt: iso(asked), action: 'terminate', setBy, source: 'terminate_request' }
      })
    },
    options: {
      canStop: !!machine.vm?.canStop,
      cannotStopReason: machine.vm?.canStop ? null : (machine.vm?.noStopReason ?? null),
      stopAction: machine.vm?.canStop ? 'stop' : 'terminate',
      stopEffect: STOP_EFFECT,
      terminateEffect:
        'Terminates the instance: it and its disk are deleted and billing stops. Attached volumes are kept. This cannot be undone.',
      idleAvailable: false
    }
  };
}

export function volumeView(volume: VmVolume): Record<string, unknown> {
  const attached = service('compute')
    .machines()
    .filter((m) => m.networkVolumeId === volume.id)
    .map((m) => m.id);
  return {
    id: volume.id,
    volumeId: volume.id,
    name: volume.name,
    ...owner(),
    providerId: volume.operator,
    region: volume.cluster,
    sizeInGb: volume.sizeGb,
    attachedToDeploymentIds: attached,
    attachedToOrderIds: [],
    status: attached.length ? 'attached' : 'available',
    hourlyRate: dollars(volume.hourlyCents, 6),
    extras: { volumeType: volume.type },
    createdAt: iso(volume.createdAt),
    ...(volume.lastAttachedAt && { lastAttachedAt: iso(volume.lastAttachedAt) })
  };
}
