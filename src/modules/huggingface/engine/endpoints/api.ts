import { accountNamed, namespaces } from '../me';
import { canWrite, verify } from '../tokens';
import { computesNow, loadComputes } from './hardware';
import { bearer, bodyOf, isRecord, reply } from './http';
import { create, pause, remove, settle, sleep, update, urlOf, wake } from './life';
import { endpoints, findEndpoint } from './state';
import type { SimRequest, SimResponse } from '@/contracts/web';
import type { Compute } from './hardware';
import type { Done } from './life';
import type { Access, Endpoint, Setup } from './state';

/** https://api.endpoints.huggingface.cloud/v2: what `hf endpoints` and huggingface_hub talk to. */

const ENGINES: Record<string, Setup['image']> = {
  huggingface: 'default',
  tgi: 'tgi',
  vllm: 'vllm',
  llamacpp: 'llamacpp',
  custom: 'custom'
};

export const asJson = (one: Endpoint): Record<string, unknown> => ({
  accountId: null,
  name: one.name,
  type: one.access,
  tags: [],
  provider: { vendor: one.compute.vendor, region: one.compute.region },
  compute: {
    id: one.compute.id,
    accelerator: one.compute.accelerator,
    instanceType: one.compute.type,
    instanceSize: one.compute.size,
    scaling: {
      minReplica: one.scaleToZero === null ? 1 : 0,
      maxReplica: 1,
      scaleToZeroTimeout: one.scaleToZero
    }
  },
  model: {
    repository: one.repository,
    framework: 'pytorch',
    revision: one.head,
    task: one.task,
    image: {
      [Object.entries(ENGINES).find(([, image]) => image === one.image)?.[0] ?? 'huggingface']: one.imageUrl
        ? { url: one.imageUrl }
        : {}
    },
    args: one.args ? one.args.split(/\s+/) : undefined,
    env: one.env,
    secrets: Object.fromEntries(Object.keys(one.secrets).map((name) => [name, '']))
  },
  status: {
    createdAt: new Date(one.createdAt).toISOString(),
    createdBy: { id: one.by, name: one.by },
    updatedAt: new Date(Math.max(one.updatedAt, one.since)).toISOString(),
    updatedBy: { id: one.by, name: one.by },
    private: null,
    state: one.stage,
    message: one.message ?? '',
    readyReplica: one.stage === 'running' ? 1 : 0,
    targetReplica: ['paused', 'scaledToZero', 'failed'].includes(one.stage) ? 0 : 1,
    ...((one.stage === 'running' || one.stage === 'scaledToZero') && { url: urlOf(one) })
  }
});

const strings = (value: unknown): Record<string, string> =>
  isRecord(value) ? Object.fromEntries(Object.entries(value).map(([key, one]) => [key, String(one)])) : {};

/** What a body asks for, laid over what there is. */
function read(body: Record<string, unknown>, computes: Compute[], old?: Endpoint): Partial<Setup> | string {
  const compute = isRecord(body.compute) ? body.compute : {};
  const provider = isRecord(body.provider) ? body.provider : {};
  const model = isRecord(body.model) ? body.model : {};
  const scaling = isRecord(compute.scaling) ? compute.scaling : {};
  const patch: Partial<Setup> = {};
  if (compute.instanceType || compute.instanceSize || compute.id || provider.region || !old) {
    const type = compute.instanceType ?? old?.compute.type;
    const size = compute.instanceSize ?? old?.compute.size;
    const region = provider.region ?? old?.compute.region ?? 'us-east-1';
    const vendor = provider.vendor ?? old?.compute.vendor ?? 'aws';
    const found = compute.id
      ? computes.find(({ id }) => id === compute.id)
      : computes.find(
          (one) => one.type === type && one.size === size && one.region === region && one.vendor === vendor
        );
    if (!found)
      return `Compute not found: ${String(vendor)} ${String(region)} ${String(type)} ${String(size)}`;
    if (found.status === 'not_available')
      return `${found.type} ${found.size} is not available in ${found.region} right now.`;
    patch.compute = found;
  }
  if (typeof model.repository === 'string') patch.repository = model.repository;
  if (typeof model.task === 'string') patch.task = model.task;
  if (isRecord(model.image)) {
    const [name, options] = Object.entries(model.image)[0] ?? [];
    patch.image = ENGINES[name ?? ''] ?? 'custom';
    if (isRecord(options) && typeof options.url === 'string') patch.imageUrl = options.url;
  }
  if (Array.isArray(model.args)) patch.args = model.args.join(' ');
  if (model.env !== undefined) patch.env = strings(model.env);
  if (model.secrets !== undefined) patch.secrets = strings(model.secrets);
  if (typeof body.type === 'string')
    patch.access = (body.type === 'private' ? 'protected' : body.type) as Access;
  if (patch.access && !['protected', 'authenticated', 'public'].includes(patch.access))
    return `Unknown type ${patch.access}. Use protected, authenticated or public.`;
  if (scaling.minReplica !== undefined || scaling.scaleToZeroTimeout !== undefined) {
    const after = Number(scaling.scaleToZeroTimeout ?? old?.scaleToZero ?? 60);
    patch.scaleToZero = Number(scaling.minReplica ?? 0) > 0 ? null : Math.max(15, after || 60);
  }
  return patch;
}

const asReply = (done: Done, status: number, body: () => unknown): SimResponse =>
  done.ok ? reply(status, body()) : reply(done.status, { error: done.error, message: done.error });

export async function answerApi(request: SimRequest): Promise<SimResponse> {
  settle();
  const parts = new URL(request.url).pathname.split('/').filter(Boolean).map(decodeURIComponent);
  const [version, what, owner, name, action] = parts;
  const { method } = request;
  if (!/^v[23]$/.test(version ?? '')) return reply(404, { error: 'Not Found' });
  if (what === 'provider' && method === 'GET') {
    await loadComputes();
    const vendors = new Map<string, Map<string, Compute[]>>();
    for (const one of computesNow()) {
      const regions = vendors.get(one.vendor) ?? new Map<string, Compute[]>();
      vendors.set(one.vendor, regions.set(one.region, [...(regions.get(one.region) ?? []), one]));
    }
    return reply(200, {
      vendors: [...vendors].map(([vendor, regions]) => ({
        name: vendor,
        status: 'available',
        regions: [...regions].map(([region, list]) => ({
          name: region,
          label: list[0].regionLabel,
          status: 'available',
          computes: list.map((one) => ({
            id: one.id,
            accelerator: one.accelerator,
            numAccelerators: one.count,
            memoryGb: one.memoryGb,
            gpuMemoryGb: one.gpuMemoryGb,
            instanceType: one.type,
            instanceSize: one.size,
            architecture: one.architecture,
            status: one.status,
            pricePerHour: one.usdPerHour
          }))
        }))
      }))
    });
  }
  if (what !== 'endpoint' || !owner) return reply(404, { error: 'Not Found' });
  const token = verify(bearer(request));
  if (!token) return reply(401, { error: 'Unauthorized' });
  if (!namespaces(accountNamed(token.owner)).some((one) => one.toLowerCase() === owner.toLowerCase()))
    return reply(403, { error: `Forbidden: ${token.owner} has no access to ${owner}.` });
  if (method !== 'GET' && !canWrite(token))
    return reply(403, { error: 'Forbidden: this needs a token with write access.' });
  if (!name) {
    if (method === 'GET')
      return reply(200, {
        items: Object.values(endpoints.get().byId)
          .filter((one) => one.owner.toLowerCase() === owner.toLowerCase())
          .sort((a, b) => b.createdAt - a.createdAt)
          .map(asJson)
      });
    if (method !== 'POST') return reply(405, { error: 'Method Not Allowed' });
    const body = bodyOf(request);
    if (!body || typeof body.name !== 'string') return reply(422, { error: 'missing field `name`' });
    const setup = read(body, await loadComputes());
    if (typeof setup === 'string') return reply(400, { error: setup, message: setup });
    if (!setup.repository || !setup.compute) return reply(422, { error: 'missing field `model.repository`' });
    const made = await create(
      {
        access: 'protected',
        scaleToZero: null,
        task: '',
        image: 'default',
        args: '',
        env: {},
        secrets: {},
        ...setup,
        repository: setup.repository,
        compute: setup.compute,
        owner,
        name: body.name
      },
      token.owner
    );
    return made.ok ? reply(202, asJson(made.endpoint)) : asReply(made, 202, () => null);
  }
  const found = findEndpoint(owner, name);
  if (!found) return reply(404, { error: `Endpoint ${owner}/${name} not found.` });
  const now = (): unknown => {
    const one = findEndpoint(owner, name);
    return one ? asJson(one) : {};
  };
  if (action) {
    if (action === 'logs' && method === 'GET')
      return {
        ...reply(200, null),
        headers: { 'content-type': 'text/plain; charset=utf-8' },
        body: (endpoints.get().logs[found.id] ?? [])
          .map(({ at, text }) => `${new Date(at).toISOString()} ${text}`)
          .join('\n')
      };
    if (method !== 'POST') return reply(405, { error: 'Method Not Allowed' });
    if (action === 'pause') return asReply(pause(found.id), 200, now);
    if (action === 'scale-to-zero') return asReply(sleep(found.id), 200, now);
    if (action === 'resume') return asReply(await wake(found.id, 'resume'), 200, now);
    return reply(404, { error: 'Not Found' });
  }
  if (method === 'GET') return reply(200, now());
  if (method === 'DELETE') return asReply(remove(found.id), 202, () => ({}));
  if (method !== 'PUT') return reply(405, { error: 'Method Not Allowed' });
  const patch = read(bodyOf(request) ?? {}, await loadComputes(), found);
  if (typeof patch === 'string') return reply(400, { error: patch, message: patch });
  return asReply(await update(found.id, patch), 200, now);
}
