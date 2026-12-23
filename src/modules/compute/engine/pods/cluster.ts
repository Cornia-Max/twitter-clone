import { hash } from '@/kernel/rng';
import { vfs } from '@/kernel/vfs';
import { mustSku } from '../catalog';
import { everyKey, keyBody, keyProblem, sshKeys, wholeKey } from '../keys';
import { addMachine, liveMachines, patchMachine, setStatus } from '../machines';
import { ensureAccount, rateChanged } from '../market/billing';
import { POLICY } from '../market/providers';
import { simNow, sync } from '../sim';
import { beginBoot, bootTime } from './boot';
import { dispose, halt } from './end';
import type { CloudProvider, ClusterOrder, Machine } from '@/contracts/compute';
import type { Id } from '@/contracts/common';

export const PER_NODE = 8;
const ofCluster = (clusterId: Id): Machine[] =>
  liveMachines().filter((m) => m.clusterId === clusterId) as Machine[];

/** From 198.18.0.0/15, which is set aside for tests: enough for every node to have its own, and nobody's real server. */
const address = (clusterId: Id, node: number): string => {
  const block = hash(`cluster:${clusterId}`) % 400;
  const n = block * 256 + 10 + node;
  return `198.${18 + (Math.floor(n / 65_536) % 2)}.${Math.floor(n / 256) % 256}.${n % 256}`;
};

/** Whole machines of one customer in one hall, wired to each other. A contract pays for them, not the hourly meter. */
export function openCluster(order: ClusterOrder): Id[] {
  const { clusterId, provider, skuId, gpuCount, name, operator, region, regionId, until } = order;
  if (ofCluster(clusterId).length) return ofCluster(clusterId).map(({ id }) => id);
  sync();
  const home = provider in POLICY ? (provider as CloudProvider) : undefined;
  if (home) ensureAccount(home);
  const sku = mustSku(skuId);
  const at = simNow();
  // Whoever has no console here is given the keys the player uses everywhere else.
  const keys = home ? sshKeys(home).map(({ publicKey }) => publicKey) : everyKey();
  const nodes = Math.ceil(gpuCount / PER_NODE);
  const ids: Id[] = [];
  for (let node = 0; node < nodes; node++) {
    const id = `dep${clusterId.replace(/[^a-z0-9]/gi, '').slice(-8)}${String(node + 1).padStart(3, '0')}`;
    const gpus = Math.min(PER_NODE, gpuCount - node * PER_NODE);
    addMachine(
      {
        id,
        name: `${name}-${String(node + 1).padStart(String(nodes).length, '0')}`,
        kind: 'pod',
        provider,
        clusterId,
        skuId,
        gpuCount: gpus,
        vcpus: gpus * 26,
        ramGb: gpus * 225,
        diskGb: 20_000,
        regionId,
        volume: `vm_${id}`,
        image: 'ubuntu:22.04',
        status: 'provisioning',
        statusReason: 'Deploying',
        hourlyCents: 0,
        stoppedHourlyCents: 0,
        createdAt: at,
        ssh: { user: 'ubuntu', host: address(clusterId, node), port: 22 },
        load: [],
        tier: 'secure',
        ports: [],
        authorizedKeys: keys,
        vm: {
          operator,
          cluster: region,
          os: 'Ubuntu 22.04 + CUDA',
          canStop: false,
          canRestart: true,
          minimumMinutes: 0,
          gpuType: skuId,
          gpuName: sku.name,
          interconnect: /sxm|gb200|gb300|hgx/i.test(skuId) ? 'InfiniBand' : undefined,
          noStopReason: `Reserved until ${new Date(until).toLocaleDateString('en-US', { dateStyle: 'medium' })}`
        }
      },
      { epoch: 0, imageGb: 0, facility: `${operator}:${region}`, reliability: 0.9995, unbilled: true },
      'Deploying'
    );
    beginBoot(id, bootTime('create', id));
    void vfs.mkdir(`vm_${id}`, '/').catch(() => undefined);
    ids.push(id);
  }
  rateChanged();
  return ids;
}

/** Nobody pays: the machines are switched off with everything on them, until the money is there or the end comes. */
export function pauseCluster(clusterId: Id, reason: string): void {
  for (const { id, status } of ofCluster(clusterId)) if (status !== 'stopped') halt(id, reason);
}

export function resumeCluster(clusterId: Id): void {
  for (const { id, status } of ofCluster(clusterId))
    if (status === 'stopped') {
      setStatus(id, 'starting', 'Starting');
      beginBoot(id, bootTime('start', id));
    }
}

export function closeCluster(clusterId: Id, reason: string): void {
  for (const { id } of ofCluster(clusterId)) dispose(id, reason);
  rateChanged();
}

export function letIn(clusterId: Id, publicKey: string): string | null {
  const line = wholeKey(publicKey);
  const problem = keyProblem(line);
  if (problem) return problem;
  for (const { id } of ofCluster(clusterId))
    patchMachine(id, (m) => {
      const known = m.authorizedKeys ?? [];
      if (!known.some((one) => keyBody(one) === keyBody(line))) m.authorizedKeys = [...known, line];
    });
  return null;
}

/** Keys saved after the machines were handed over. */
export function shareKeys(clusterId: Id): void {
  const keys = sshKeys('spheron').map(({ publicKey }) => publicKey);
  for (const { id } of ofCluster(clusterId))
    patchMachine(id, (m) => void (m.authorizedKeys = [...new Set([...(m.authorizedKeys ?? []), ...keys])]));
}
