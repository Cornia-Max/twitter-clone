import { clock, DAY, MINUTE } from '@/kernel/clock';
import { service } from '@/kernel/services';
import { mirror } from '@/mirror';
import { me, SERVICE, team } from '../account';
import { groupOffers, loadOffers } from '../catalog';
import { deploy } from '../deploy';
import { instanceById, instances, liveInstances, renameInstance, startInstance } from '../instances';
import { toCloudConfig } from '../startup';
import { ApiError, invalid } from './errors';
import { deploymentView, groupView, keyView, statusOf, timersView, volumeView } from './views';
import type { Machine, VmTimerInput } from '@/contracts/compute';

export interface Call {
  query: URLSearchParams;
  /** The parsed JSON body; empty when there was none. */
  body: Record<string, unknown>;
  /** What the `*` parts of the path stand for. */
  ids: string[];
}
export interface Answer {
  status?: number;
  body: unknown;
}
export interface Route {
  method: string;
  path: string;
  /** Answers without a key. */
  open?: boolean;
  run: (call: Call) => Answer | Promise<Answer>;
}

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
const pageOf = (query: URLSearchParams, limit: number): { page: number; limit: number } => ({
  page: Math.max(1, Math.floor(Number(query.get('page')) || 1)),
  limit: Math.min(100, Math.max(1, Math.floor(Number(query.get('limit')) || limit)))
});

function machineOf(id: string): Machine {
  const machine = instanceById(id);
  if (!machine) throw new ApiError(404, 'deployment_not_found', 'Deployment not found');
  return machine;
}
function runningOf(id: string, action: string): Machine {
  const machine = machineOf(id);
  if (statusOf(machine) !== 'running')
    throw new ApiError(409, 'instance_not_running', `Only a running instance can be ${action}.`);
  return machine;
}
const view = async (id: string): Promise<Answer> => ({
  body: await deploymentView(machineOf(id), clock.now())
});

function termination(id: string): {
  canTerminate: boolean;
  timeRemaining: number;
  minimumRuntime: number;
  at?: number;
} {
  const { now, at, minimumMinutes } = service('cloud').canTerminate(id);
  return {
    canTerminate: now,
    timeRemaining: now || !at ? 0 : Math.ceil((at - clock.now()) / MINUTE),
    minimumRuntime: minimumMinutes,
    at
  };
}

function readTimers(value: unknown): VmTimerInput {
  const input = (value ?? {}) as Record<string, unknown>;
  const timers: VmTimerInput = {};
  if (input.idleStopMinutes)
    throw new ApiError(
      400,
      'action_not_supported',
      'An idle timer needs an instance that reports GPU usage. Use stopAfterHours instead.'
    );
  if (input.stopAfterHours === null) timers.stopAfterHours = null;
  else if (input.stopAfterHours !== undefined) {
    timers.stopAfterHours = Number(input.stopAfterHours);
    if (!Number.isFinite(timers.stopAfterHours))
      throw invalid('stopAfterHours', 'stopAfterHours must be a number.');
  }
  if (input.terminateAt === null) timers.terminateAt = null;
  else if (input.terminateAt !== undefined) {
    timers.terminateAt = Date.parse(text(input.terminateAt));
    if (!Number.isFinite(timers.terminateAt))
      throw invalid('terminateAt', 'terminateAt must be an ISO time.');
  }
  if (input.terminateIfCannotStop === true) timers.terminateIfCannotStop = true;
  return timers;
}

function readCloudInit(value: unknown): string | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const { packages, runcmd, writeFiles } = value as Record<string, unknown>;
  const files = (Array.isArray(writeFiles) ? (writeFiles as Record<string, unknown>[]) : []).flatMap(
    (file) => {
      const path = text(file.path);
      if (!path.startsWith('/'))
        throw invalid('cloudInit', 'Each file in writeFiles needs an absolute path.');
      const target = `'${path.replace(/'/g, `'\\''`)}'`;
      return [
        `mkdir -p "$(dirname ${target})"\ncat > ${target} <<'EOF_FILE'\n${String(file.content ?? '')}\nEOF_FILE`,
        ...(/^[0-7]{3,4}$/.test(text(file.permissions)) ? [`chmod ${text(file.permissions)} ${target}`] : [])
      ];
    }
  );
  const config = { packages: strings(packages), runcmd: [...files, ...strings(runcmd)] };
  return config.packages.length || config.runcmd.length ? toCloudConfig(config) : undefined;
}

/** The saved key a deployment asks for, or the one it brings along. */
function keyFor(body: Record<string, unknown>): string {
  const cloud = service('cloud');
  if (body.sshKeyId) return text(body.sshKeyId);
  const publicKey = text(body.ssh_public_key);
  if (!publicKey) throw invalid('sshKeyId', 'An SSH key is required: send sshKeyId or ssh_public_key.');
  const same = cloud.sshKeys(SERVICE).find((k) => k.publicKey.split(/\s+/)[1] === publicKey.split(/\s+/)[1]);
  if (same) return same.id;
  const added = cloud.addSshKey({ name: `temp-${clock.now().toString(36)}`, publicKey }, SERVICE);
  if (!added.ok) throw new ApiError(400, 'ssh_key_invalid', added.message);
  return added.key.id;
}

async function createDeployment({ body }: Call): Promise<Answer> {
  for (const field of ['provider', 'offerId', 'gpuType', 'region', 'operatingSystem', 'instanceType'])
    if (!text(body[field])) throw invalid(field, `${field} is required.`);
  const spot = text(body.instanceType).toUpperCase() === 'SPOT';
  const offers = (await loadOffers()).filter(
    ({ vm }) => vm.operator === text(body.provider) && vm.offerId === text(body.offerId)
  );
  const right = offers.filter((o) => (o.tier === 'spot') === spot);
  if (!right.length)
    throw new ApiError(
      409,
      'offer_unavailable',
      'This offer is no longer available. Refresh the offers and pick another one.'
    );
  if (!right.some((o) => o.vm.gpuType === text(body.gpuType)))
    throw invalid('gpuType', `gpuType does not match the offer, which has ${right[0].vm.gpuType}.`);
  if (Number(body.gpuCount) !== right[0].gpuCount)
    throw invalid('gpuCount', `gpuCount does not match the offer, which has ${right[0].gpuCount}.`);
  const offer = right.find((o) => o.vm.cluster === text(body.region));
  if (!offer) throw invalid('region', `This offer is not sold in ${text(body.region)}.`);
  if (!offer.available)
    throw new ApiError(409, 'offer_unavailable', 'This offer sold out. Pick another offer or region.');
  const startup = readCloudInit(body.cloudInit);
  const [volumeId, another] = strings(body.volumeIds);
  if (another) throw invalid('volumeIds', 'This instance takes one volume.');
  if (
    volumeId &&
    !service('cloud')
      .vmVolumes()
      .some((v) => v.id === volumeId)
  )
    throw invalid('volumeIds', `Volume ${volumeId} does not exist.`);
  const maxHourlyCents =
    offer.vm.liveSpotPrice && body.maxHourlyRate !== undefined ? Number(body.maxHourlyRate) * 100 : undefined;
  if (maxHourlyCents !== undefined && !(maxHourlyCents >= 1 && maxHourlyCents <= 100_000))
    throw invalid('maxHourlyRate', 'maxHourlyRate must be between 0.01 and 1000.');
  const result = await deploy({
    offer,
    name: text(body.name),
    os: text(body.operatingSystem),
    sshKeyId: keyFor(body),
    startup,
    volumeId,
    timers: body.timers ? readTimers(body.timers) : undefined,
    maxHourlyCents
  });
  if (result.ok) return { status: 201, body: await deploymentView(result.machine, clock.now()) };
  const status = {
    validation_error: 400,
    insufficient_credits: 402,
    offer_unavailable: 409,
    account_restricted: 403
  };
  throw new ApiError(
    status[result.code],
    result.code,
    result.message,
    result.code === 'insufficient_credits' && result.requiredCents !== undefined
      ? { requiredAmount: result.requiredCents / 100, balance: Math.floor(result.balanceCents ?? 0) / 100 }
      : result.field
        ? { field: result.field }
        : undefined
  );
}

async function listDeployments({ query }: Call): Promise<Answer> {
  const wanted = query.get('status');
  const live = liveInstances();
  const now = clock.now();
  const ended = Object.values(instances.get().byId)
    .filter((r) => r.endedAt && (query.get('include') === 'archived' || now - r.endedAt < 90 * DAY))
    .map((r) => r.machine);
  const all = [...live, ...ended].sort((a, b) => b.createdAt - a.createdAt);
  const list = all.filter((machine) => {
    const status = statusOf(machine);
    if (!wanted) return true;
    if (wanted === 'active') return status !== 'terminated';
    if (wanted === 'inactive') return status === 'terminated';
    return status === wanted;
  });
  return { body: await Promise.all(list.map((machine) => deploymentView(machine, now))) };
}

async function listOffers({ query }: Call): Promise<Answer> {
  const { page, limit } = pageOf(query, 10);
  const search = (query.get('search') ?? '').toLowerCase().replace(/[\s_-]+/g, '');
  const type = query.get('instanceType')?.toUpperCase();
  const offers = (await loadOffers()).filter(
    (o) =>
      (query.get('includeSoldOut') === 'true' || o.available > 0) &&
      (!type || (type === 'SPOT') === (o.tier === 'spot')) &&
      (!search ||
        `${o.vm.gpuType}${o.vm.gpuName}`
          .toLowerCase()
          .replace(/[\s_-]+/g, '')
          .includes(search))
  );
  const groups = groupOffers(offers);
  const by = query.get('sortBy');
  const low = (i: number): number => groups[i].offers[0]?.hourlyCents ?? Infinity;
  const order = groups.map((_, i) => i);
  if (by === 'lowestPrice') order.sort((a, b) => low(a) - low(b));
  if (by === 'highestPrice') order.sort((a, b) => low(b) - low(a));
  if (query.get('sortOrder') === 'desc') order.reverse();
  const rows = order.map((i, rank) => groupView(groups[i], rank + 1));
  return {
    body: {
      data: rows.slice((page - 1) * limit, page * limit),
      total: rows.length,
      page,
      limit,
      totalPages: Math.ceil(rows.length / limit)
    }
  };
}

const terminateRoute = ({ ids: [id], query }: Call): Answer => {
  const machine = machineOf(id);
  if (statusOf(machine) === 'terminated')
    throw new ApiError(409, 'deployment_not_terminable', 'This instance has already been terminated.');
  const { canTerminate, timeRemaining, minimumRuntime } = termination(id);
  if (canTerminate) {
    service('compute').terminate(id);
    return {
      body: {
        message: 'Instance destruction initiated',
        deployment: { id, status: 'terminated', stoppedAt: new Date(clock.now()).toISOString() }
      }
    };
  }
  if (query.get('whenAllowed') !== 'true')
    throw new ApiError(
      400,
      'minimum_runtime_not_met',
      `Instance must run for at least ${minimumRuntime} minutes before it can be terminated. Time remaining: ${timeRemaining} minutes.`,
      { timeRemaining, minimumRuntime }
    );
  service('compute').terminate(id);
  const at = service('compute').machine(id)?.terminateAt ?? clock.now() + timeRemaining * MINUTE;
  return {
    status: 202,
    body: {
      message: `Scheduled to terminate in about ${timeRemaining} minutes, once its minimum runtime of ${minimumRuntime} minutes is met.`,
      scheduled: true,
      terminateAt: new Date(at).toISOString(),
      timeRemaining,
      minimumRuntime
    }
  };
};

const teamView = (): Record<string, unknown> => {
  const { id, name, createdAt, members } = team.get();
  return {
    id,
    name,
    slug: `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${createdAt}`,
    ownerId: me()?.id,
    balance: Math.floor(service('cloud').balanceCents(SERVICE)) / 100,
    members: members.map((m) => ({
      userId: m.actorId ?? me()?.id,
      email: m.email,
      name: m.name,
      role: m.role,
      joinedAt: new Date(m.joinedAt).toISOString()
    })),
    createdAt: new Date(createdAt).toISOString()
  };
};

const volumeOf = (id: string): ReturnType<ReturnType<typeof service<'cloud'>>['vmVolumes']>[number] => {
  const volume = service('cloud')
    .vmVolumes()
    .find((v) => v.id === id);
  if (!volume) throw new ApiError(404, 'volume_not_found', 'Volume not found');
  return volume;
};
const sshKeyOf = (id: string): ReturnType<ReturnType<typeof service<'cloud'>>['sshKeys']>[number] => {
  const key = service('cloud')
    .sshKeys(SERVICE)
    .find((k) => k.id === id);
  if (!key) throw new ApiError(404, 'ssh_key_not_found', 'SSH key not found');
  return key;
};

export const ROUTES: Route[] = [
  {
    method: 'GET',
    path: '/api/providers',
    open: true,
    run: async () => ({ body: [...new Set((await loadOffers()).map((o) => o.vm.operator))] })
  },
  { method: 'GET', path: '/api/gpu-offers', open: true, run: listOffers },
  {
    method: 'GET',
    path: '/api/gpu-offers/price-history',
    open: true,
    run: async ({ query }) => {
      if (!query.get('gpuType')) throw invalid('gpuType', 'gpuType is required.');
      const answer = await mirror.raw(
        `https://app.spheron.ai/api/gpu-offers/price-history?${query.toString()}`
      );
      if (!answer)
        throw new ApiError(503, 'service_unavailable', 'Price history is not available right now.');
      return { status: answer.status, body: JSON.parse(answer.body) as unknown };
    }
  },
  { method: 'GET', path: '/api/deployments', run: listDeployments },
  { method: 'POST', path: '/api/deployments', run: createDeployment },
  { method: 'GET', path: '/api/deployments/*', run: ({ ids: [id] }) => view(id) },
  {
    method: 'PATCH',
    path: '/api/deployments/*',
    run: ({ ids: [id], body }) => {
      machineOf(id);
      if (!text(body.name)) throw new ApiError(404, 'nothing_to_update', 'Nothing to update');
      renameInstance(id, text(body.name));
      return view(id);
    }
  },
  { method: 'DELETE', path: '/api/deployments/*', run: terminateRoute },
  {
    method: 'GET',
    path: '/api/deployments/*/timeline',
    run: ({ ids: [id] }) => {
      machineOf(id);
      const entries = [...(instances.get().byId[id]?.timeline ?? [])].reverse();
      return { body: { entries: entries.map((e) => ({ ...e, at: new Date(e.at).toISOString() })) } };
    }
  },
  {
    method: 'GET',
    path: '/api/deployments/*/can-terminate',
    run: ({ ids: [id] }) => {
      const machine = machineOf(id);
      const { canTerminate, timeRemaining, minimumRuntime } = termination(id);
      const now = clock.now();
      const runtime = Math.floor(service('compute').uptimeMs(id, machine.createdAt, now) / MINUTE);
      const status = statusOf(machine);
      return {
        body: {
          canTerminate,
          runtime,
          timeRemaining,
          minimumRuntime,
          ...(!canTerminate && {
            reason:
              status === 'running' ? 'Minimum runtime not met' : `Instance status is ${status}, not running`
          })
        }
      };
    }
  },
  {
    method: 'GET',
    path: '/api/deployments/*/pause-quote',
    run: ({ ids: [id] }) => {
      const machine = runningOf(id, 'quoted');
      if (!machine.vm?.canStop)
        throw new ApiError(
          400,
          'action_not_supported',
          machine.vm?.noStopReason ?? 'This instance cannot be stopped.'
        );
      const { hourlyCents, breakdown } = service('cloud').quoteStop(id);
      return {
        body: {
          hourlyRate: Number((hourlyCents / 100).toFixed(4)),
          originalHourlyRate: Number((hourlyCents / 100).toFixed(4)),
          currentHourlyRate: machine.hourlyCents / 100,
          breakdown: breakdown.map(({ label, cents }) => ({
            label,
            amount: Number((cents / 100).toFixed(4))
          }))
        }
      };
    }
  },
  {
    method: 'POST',
    path: '/api/deployments/*/pause',
    run: ({ ids: [id] }) => {
      const machine = runningOf(id, 'stopped');
      if (!machine.vm?.canStop)
        throw new ApiError(
          400,
          'action_not_supported',
          machine.vm?.noStopReason ?? 'This instance cannot be stopped.'
        );
      service('compute').stop(id);
      return view(id);
    }
  },
  {
    method: 'POST',
    path: '/api/deployments/*/resume',
    run: async ({ ids: [id] }) => {
      const machine = machineOf(id);
      if (machine.status !== 'stopped')
        throw new ApiError(409, 'instance_not_stopped', 'Only a stopped instance can be started.');
      const result = await startInstance(id);
      if (result.ok) return view(id);
      const message = result.message ?? 'The instance could not be started.';
      if (/max price/i.test(message)) throw new ApiError(409, 'above_max_price', message);
      if (/balance|credits/i.test(message))
        throw new ApiError(402, 'insufficient_credits', message, {
          requiredAmount: Number((machine.hourlyCents / 200).toFixed(2)),
          balance: Math.floor(service('cloud').balanceCents(SERVICE)) / 100
        });
      throw new ApiError(503, 'provider_start_failed', message);
    }
  },
  {
    method: 'POST',
    path: '/api/deployments/*/restart',
    run: ({ ids: [id] }) => {
      const machine = runningOf(id, 'restarted');
      const result = machine.vm?.canRestart
        ? service('cloud').restart(id)
        : { ok: false, message: 'This instance cannot be restarted.' };
      if (!result.ok)
        throw new ApiError(
          400,
          'action_not_supported',
          result.message ?? 'This instance cannot be restarted.'
        );
      return view(id);
    }
  },
  {
    method: 'GET',
    path: '/api/deployments/*/reboot-status',
    run: ({ ids: [id] }) => {
      const machine = machineOf(id);
      const restarting = machine.status === 'starting' && statusOf(machine) === 'running';
      return {
        body: {
          restarting,
          ...(restarting && { since: new Date(machine.statusSince ?? clock.now()).toISOString() })
        }
      };
    }
  },
  {
    method: 'PUT',
    path: '/api/deployments/*/max-price',
    run: ({ ids: [id], body }) => {
      machineOf(id);
      const rate = body.maxHourlyRate;
      if (rate !== null && !(typeof rate === 'number' && rate >= 0.01 && rate <= 1000))
        throw invalid('maxHourlyRate', 'maxHourlyRate must be a number from 0.01 to 1000, or null.');
      const result = service('cloud').setMaxPrice(id, rate === null ? null : rate * 100);
      if (!result.ok) throw invalid('maxHourlyRate', result.message ?? 'The max price was not saved.');
      return view(id);
    }
  },
  {
    method: 'GET',
    path: '/api/deployments/*/timers',
    run: ({ ids: [id] }) => ({ body: timersView(machineOf(id)) })
  },
  {
    method: 'PUT',
    path: '/api/deployments/*/timers',
    run: ({ ids: [id], body }) => {
      if (statusOf(machineOf(id)) === 'terminated')
        throw new ApiError(400, 'action_not_supported', 'This instance has ended.');
      const result = service('cloud').setTimers(id, readTimers(body));
      if (!result.ok) throw invalid(result.field ?? 'timers', result.message ?? 'The timers were not saved.');
      return { body: timersView(machineOf(id)) };
    }
  },
  {
    method: 'GET',
    path: '/api/ssh-keys',
    run: async () => ({ body: await Promise.all(service('cloud').sshKeys(SERVICE).map(keyView)) })
  },
  {
    method: 'POST',
    path: '/api/ssh-keys',
    run: async ({ body }) => {
      if (!text(body.name)) throw invalid('name', 'name is required.');
      if (!text(body.publicKey)) throw invalid('publicKey', 'publicKey is required.');
      const added = service('cloud').addSshKey(
        { name: text(body.name), publicKey: text(body.publicKey) },
        SERVICE
      );
      if (!added.ok) throw new ApiError(400, 'ssh_key_invalid', added.message);
      return { status: 201, body: await keyView(added.key) };
    }
  },
  {
    method: 'GET',
    path: '/api/ssh-keys/*',
    run: async ({ ids: [id] }) => ({ body: await keyView(sshKeyOf(id)) })
  },
  {
    method: 'DELETE',
    path: '/api/ssh-keys/*',
    run: ({ ids: [id] }) => {
      service('cloud').removeSshKey(sshKeyOf(id).id);
      return { body: { success: true } };
    }
  },
  {
    method: 'GET',
    path: '/api/volumes/regions',
    run: ({ query }) => {
      const provider = query.get('provider');
      if (!provider)
        throw new ApiError(400, 'provider_required', 'The provider query parameter is required.');
      const regions = service('cloud')
        .vmVolumeRegions()
        .filter((r) => r.operator === provider);
      return {
        body: {
          provider,
          regions: regions.map((r) => ({
            id: r.cluster,
            name: r.name,
            volumeType: r.type,
            minSizeGb: r.minSizeGb,
            maxSizeGb: r.maxSizeGb,
            pricePerGbHour: r.hourlyCentsPerGb / 100
          }))
        }
      };
    }
  },
  {
    method: 'GET',
    path: '/api/volumes',
    run: ({ query }) => {
      const { page, limit } = pageOf(query, 20);
      const wanted = query.get('status');
      const all = service('cloud')
        .vmVolumes()
        .map(volumeView)
        .filter((v) => !wanted || v.status === wanted);
      return {
        body: {
          volumes: all.slice((page - 1) * limit, page * limit),
          total: all.length,
          page,
          limit,
          totalPages: Math.ceil(all.length / limit)
        }
      };
    }
  },
  {
    method: 'POST',
    path: '/api/volumes',
    run: ({ body }) => {
      if (body.deploymentId)
        throw invalid('deploymentId', 'Attach this volume at deploy time with volumeIds.');
      const created = service('cloud').createVmVolume({
        name: text(body.name),
        sizeGb: Number(body.sizeInGb),
        operator: text(body.provider),
        cluster: text(body.region)
      });
      if (!created.ok) throw new ApiError(400, 'validation_error', created.message);
      return { status: 201, body: volumeView(created.volume) };
    }
  },
  { method: 'GET', path: '/api/volumes/*', run: ({ ids: [id] }) => ({ body: volumeView(volumeOf(id)) }) },
  {
    method: 'PATCH',
    path: '/api/volumes/*',
    run: ({ ids: [id], body }) => {
      volumeOf(id);
      const result = service('cloud').resizeVmVolume(id, Number(body.sizeInGb));
      if (!result.ok) throw invalid('sizeInGb', result.message ?? 'The volume was not resized.');
      return { body: volumeView(volumeOf(id)) };
    }
  },
  {
    method: 'DELETE',
    path: '/api/volumes/*',
    run: ({ ids: [id] }) => {
      volumeOf(id);
      const result = service('cloud').removeVmVolume(id);
      if (!result.ok) throw new ApiError(409, 'volume_attached', result.message ?? 'The volume is attached.');
      return { body: { success: true } };
    }
  },
  {
    method: 'GET',
    path: '/api/balance',
    run: () => {
      const { id, name } = team.get();
      return {
        body: {
          teams: [
            {
              teamId: id,
              teamName: name,
              balance: Math.floor(service('cloud').balanceCents(SERVICE)) / 100,
              isCurrentTeam: true,
              role: 'owner'
            }
          ],
          currency: 'USD'
        }
      };
    }
  },
  { method: 'GET', path: '/api/teams', run: () => ({ body: [teamView()] }) },
  {
    method: 'GET',
    path: '/api/teams/*',
    run: ({ ids: [id] }) => {
      if (id !== team.get().id) throw new ApiError(404, 'team_not_found', 'Team not found');
      return { body: teamView() };
    }
  }
];
