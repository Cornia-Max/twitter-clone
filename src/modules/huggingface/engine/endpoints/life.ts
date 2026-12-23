import { clock, DAY, MINUTE, SECOND } from '@/kernel/clock';
import { newId, newToken } from '@/kernel/ids';
import { deliverEmail } from '@/world/comms';
import { me, namespaces, accountNamed } from '../me';
import { gb, isWeights, lookUpAs } from './kinds';
import { fits, needsGb, perHour, roomOf } from './hardware';
import { containerKey, keepLoaded, start, stop } from './runner';
import { endpoints, findEndpoint, walletOf, write } from './state';
import { canPay, closeMonths, spend } from './wallet';
import type { Id, Ms } from '@/contracts/common';
import type { Endpoint, Setup, Stage } from './state';
import type { Answerer } from './kinds';
import type { Listener } from './runner';

/*
 * What an endpoint does over time. All of it follows from moments: when it was made, when it is ready, when it was called
 * last. So it goes on while the phone is away, and `settle` works out what has happened since somebody looked.
 */

export type Done<T = unknown> = ({ ok: true } & T) | { ok: false; status: number; error: string };
const no = (status: number, error: string): { ok: false; status: number; error: string } => ({
  ok: false,
  status,
  error
});

const change = (id: Id, patch: Partial<Endpoint>): void =>
  endpoints.set((s) => {
    if (s.byId[id]) Object.assign(s.byId[id], patch);
  });
export const endpointOf = (id: Id): Endpoint | undefined => endpoints.get().byId[id];
export const urlOf = ({ host }: Pick<Endpoint, 'host'>): string => `https://${host}`;
export const pageOf = ({ owner, name }: Pick<Endpoint, 'owner' | 'name'>): string =>
  `https://endpoints.huggingface.co/${owner}/endpoints/${name}`;

/** Models that were loaded for this endpoint, to find their containers again. */
const models = new Map<Id, Answerer>();
export const settingsOf = ({ env, secrets, task }: Setup): { env: Record<string, string>; task: string } => ({
  env: { ...env, ...secrets },
  task
});
export const containerOf = (endpoint: Endpoint): string | null => {
  const model = models.get(endpoint.id);
  return model ? containerKey(model, settingsOf(endpoint)) : null;
};
/** Whoever pays for a machine that runs does not wait for it again after every pause. */
keepLoaded((key) =>
  Object.values(endpoints.get().byId).some((one) => one.stage === 'running' && containerOf(one) === key)
);
export async function modelOf(endpoint: Endpoint): Promise<Answerer | null> {
  const known = models.get(endpoint.id);
  if (known) return known;
  const found = await lookUpAs(endpoint.repository, endpoint.payer);
  if (!found.ok) return null;
  models.set(endpoint.id, found.model);
  return found.model;
}

/* ------------------------------------------------------- money ----------------------------------------------------- */

const microPerMinute = ({ compute }: Pick<Endpoint, 'compute'>): number => (compute.usdPerHour * 1e6) / 60;
const paidUntil = ({ from = 0, minutes }: Endpoint): Ms => from + minutes * MINUTE;

/** Whether anybody pays for at least a minute of this machine. */
const affords = (username: string, compute: Endpoint['compute']): boolean => {
  const { credits, source } = walletOf(username);
  return canPay(username) && (!!source || credits >= microPerMinute({ compute }));
};
/** When the money ends if nobody adds any: with the last minute the credits cover. A card is asked as it goes. */
function coveredUntil(endpoint: Endpoint): Ms {
  const { credits, source, refused } = walletOf(endpoint.payer);
  if (refused) return paidUntil(endpoint);
  if (source) return Infinity;
  return paidUntil(endpoint) + Math.floor(credits / microPerMinute(endpoint)) * MINUTE;
}
/** After a long absence the card is taken in steps like this one, and what it refuses stays small. */
const CARD_STEP: number = 100_000_000;
const stepOf = (endpoint: Endpoint): Ms =>
  Math.min(DAY, Math.max(10 * MINUTE, (CARD_STEP / microPerMinute(endpoint)) * MINUTE));

/** Every minute that has begun counts, once. */
function bill(endpoint: Endpoint, until: Ms): void {
  if (endpoint.from === undefined) return;
  const minutes = Math.max(0, Math.ceil((until - endpoint.from) / MINUTE) - endpoint.minutes);
  if (!minutes) return;
  const micro = Math.round(minutes * microPerMinute(endpoint));
  change(endpoint.id, { minutes: endpoint.minutes + minutes, micro: endpoint.micro + micro });
  spend(
    endpoint.payer,
    micro,
    {
      ref: `endpoint:${endpoint.id}`,
      label: `${endpoint.name} (${endpoint.compute.type} ${endpoint.compute.size})`,
      units: minutes
    },
    until
  );
}

function outOfMoney(endpoint: Endpoint, at: Ms): void {
  halt(endpoint.id, 'paused', at, 'Paused: there are no credits left and no card that could be charged.');
  deliverEmail({
    from: { name: 'Hugging Face', email: 'billing@huggingface.co' },
    brand: 'huggingface',
    subject: `[Inference Endpoints] ${endpoint.name} was paused`,
    text: `Hello ${endpoint.payer},\n\nYour Inference Endpoint ${endpoint.owner}/${endpoint.name} was paused because we could not charge you for it. Your account has no credits left, and there is no payment method that works.\n\nIt answers no requests and costs nothing until you resume it. Add credits or a payment method here:\n\nhttps://huggingface.co/settings/billing\n\nThen resume it on its page:\n\n${pageOf(endpoint)}\n\nThe Hugging Face team`,
    category: 'updates',
    important: true,
    at
  });
}

/* ------------------------------------------------------- stages ---------------------------------------------------- */

function enter(id: Id, stage: Stage, at: Ms, patch: Partial<Endpoint> = {}): void {
  change(id, { stage, since: at, dueAt: undefined, message: undefined, ...patch });
}

/** Stops the machine and what it costs. */
function halt(id: Id, stage: 'paused' | 'scaledToZero' | 'failed', at: Ms, message?: string): void {
  const endpoint = endpointOf(id);
  if (!endpoint) return;
  enter(id, stage, at, { from: undefined, minutes: 0, message });
  const key = containerOf(endpoint);
  if (key) stop(key);
  write(
    id,
    message ?? (stage === 'paused' ? 'Endpoint paused. Replicas: 0' : 'Endpoint scaled to zero. Replicas: 0'),
    at
  );
}

/** Weights travel at about a gigabyte a second there, and then they have to be put in memory. */
const loadingTime = (bytes: number): Ms => Math.min(75 * SECOND, 12 * SECOND + (bytes / 1e9) * SECOND);

function goOn(endpoint: Endpoint, at: Ms): void {
  const { id, compute } = endpoint;
  if (endpoint.stage === 'pending') {
    enter(id, 'initializing', at, {
      ...(endpoint.kind === 'played' && { dueAt: at + loadingTime(endpoint.bytes) })
    });
    write(id, `Replica scheduled on ${compute.id} (${compute.architecture}, ${roomOf(compute)} GB)`, at);
    if (endpoint.kind === 'played')
      write(
        id,
        `${endpoint.repository}${endpoint.bytes ? `, ${gb(endpoint.bytes)} of weights` : ''}: the real model does not run in this world. Claude answers in its role.`,
        at
      );
    else void launch(id);
  } else {
    // Loading is paid for once it has worked.
    enter(id, 'running', at, { from: endpoint.since, minutes: 0 });
    write(id, 'Endpoint is ready. Replicas: 1', at);
  }
}

/** What the container prints stands in the log of the endpoint. */
export const listener = (id: Id): Listener => ({
  by: id,
  hear: (text) => {
    if (endpointOf(id)) write(id, text, clock.now(), 'container');
  }
});

/** A model whose weights compute: its container says when it is ready, and what goes wrong. */
async function launch(id: Id): Promise<void> {
  const endpoint = endpointOf(id);
  if (endpoint?.stage !== 'initializing') return;
  const model = await modelOf(endpoint);
  const here = (): boolean =>
    endpointOf(id)?.stage === 'initializing' && endpointOf(id)?.since === endpoint.since;
  if (!model || model.kind === 'empty') {
    if (here()) halt(id, 'failed', clock.now(), model?.why ?? `${endpoint.repository} is gone.`);
    return;
  }
  change(id, { head: model.head });
  try {
    await start(model, settingsOf(endpoint), listener(id));
    if (!here()) return;
    // The machine that computes is this one, so only the time it serves is paid for.
    enter(id, 'running', clock.now(), { from: clock.now(), minutes: 0 });
    write(id, 'Endpoint is ready. Replicas: 1', clock.now());
  } catch (error) {
    if (here())
      halt(id, 'failed', clock.now(), error instanceof Error ? error.message : 'The container stopped.');
  }
}

/** Brings one endpoint to `now`, step by step, whatever happened in between. */
function advance(id: Id, now: Ms): void {
  for (let steps = 0; steps < 500; steps++) {
    const endpoint = endpointOf(id);
    if (!endpoint) return;
    if (endpoint.dueAt !== undefined) {
      if (endpoint.dueAt > now) return;
      goOn(endpoint, endpoint.dueAt);
      continue;
    }
    if (endpoint.stage !== 'running' || endpoint.from === undefined) return;
    const idleAt =
      endpoint.scaleToZero === null
        ? Infinity
        : Math.max(endpoint.lastCallAt ?? 0, endpoint.since) + endpoint.scaleToZero * MINUTE;
    // After a long absence it stops where the money ended, not where somebody looked.
    const covered = coveredUntil(endpoint);
    const until = Math.min(now, idleAt, covered, paidUntil(endpoint) + stepOf(endpoint));
    bill(endpoint, until);
    if (until === idleAt) return halt(id, 'scaledToZero', idleAt);
    if (until === covered || walletOf(endpoint.payer).refused) return outOfMoney(endpoint, until);
    if (until >= now) return;
  }
}

/** Endpoints that live on the same credits use them up side by side, not one after the other. */
function nextStop(now: Ms): Ms {
  const running = Object.values(endpoints.get().byId).filter(({ from }) => from !== undefined);
  return [...new Set(running.map(({ payer }) => payer))].reduce((stop, payer) => {
    const mine = running.filter((one) => one.payer === payer);
    const { credits, source } = walletOf(payer);
    if (mine.length < 2 || source) return stop;
    const rate = mine.reduce((sum, one) => sum + microPerMinute(one), 0);
    const minutes = Math.max(1, Math.floor(credits / rate));
    return Math.min(stop, Math.min(...mine.map(paidUntil)) + minutes * MINUTE);
  }, now);
}

let last = 0;
export function settle(now = clock.now()): void {
  for (let steps = 0; steps < 500; steps++) {
    const stop = nextStop(now);
    for (const id of Object.keys(endpoints.get().byId)) advance(id, stop);
    if (stop >= now) break;
  }
  if (last) closeMonths(last, now);
  last = now;
}

/** After a reload nothing is loaded any more: what was starting starts again, the rest wakes with the next call. */
export function resumeAll(): void {
  settle();
  for (const { id, stage, kind } of Object.values(endpoints.get().byId))
    if (stage === 'initializing' && kind === 'computes') void launch(id);
}

/* ------------------------------------------------------ actions ---------------------------------------------------- */

const NAME = /^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$/;
export const nameProblem = (name: string): string | null =>
  NAME.test(name) ? null : 'Use 1 to 32 lower-case letters, numbers and dashes.';
export const nameFor = (repository: string): string =>
  `${
    (repository.split('/').at(-1) ?? 'model')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 28)
      .replace(/-+$/, '') || 'model'
  }-${newToken('', 12)
    .toLowerCase()
    .replace(/[^a-z]/g, '')
    .slice(0, 3)
    .padEnd(3, 'x')}`;

/** Whose bill it is: an organisation's endpoints are paid by whoever owns it here. */
function payerOf(owner: string, by: string): string {
  const player = me()?.username;
  const same = (name: string | undefined): boolean => name?.toLowerCase() === owner.toLowerCase();
  if (same(by)) return by;
  return player && namespaces().some(same) ? player : by;
}

export async function create(
  input: Setup & { owner: string; name: string },
  by = me()?.username
): Promise<Done<{ endpoint: Endpoint }>> {
  if (!by) return no(401, 'You need to be logged in.');
  const account = accountNamed(by);
  if (!namespaces(account).some((name) => name.toLowerCase() === input.owner.toLowerCase()))
    return no(403, `You may not create endpoints for ${input.owner}.`);
  const problem = nameProblem(input.name);
  if (problem) return no(400, problem);
  if (findEndpoint(input.owner, input.name))
    return no(409, `There is an endpoint called ${input.name} already.`);
  const payer = payerOf(input.owner, by);
  if (!affords(payer, input.compute))
    return no(402, 'Add a payment method or credits first: https://huggingface.co/settings/billing');
  const found = await lookUpAs(input.repository, by);
  if (!found.ok) return no(found.status, found.error);
  const { model } = found;
  const at = clock.now();
  const id = newId('hfe');
  const place = `${input.compute.region}.${input.compute.vendor}`;
  const endpoint: Endpoint = {
    ...input,
    repository: model.id,
    id,
    payer,
    by,
    host: `${newToken('', 40)
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 16)}.${place}.endpoints.huggingface.cloud`,
    task: input.task || model.task,
    kind: model.kind === 'played' ? 'played' : 'computes',
    bytes: model.bytes,
    head: model.head,
    createdAt: at,
    updatedAt: at,
    stage: 'pending',
    since: at,
    dueAt: at + 4 * SECOND,
    minutes: 0,
    micro: 0,
    calls: 0
  };
  endpoints.set((s) => void (s.byId[id] = endpoint));
  models.set(id, model);
  write(
    id,
    `Endpoint created by ${by}: ${model.id} on ${input.compute.id} (${perHour(input.compute.usdPerHour)}/h)`,
    at
  );
  const trouble = troubleWith(endpoint, model);
  if (trouble) failNow(id, trouble);
  return { ok: true, endpoint: endpointOf(id) ?? endpoint };
}

/** What can be seen before anything starts. */
function troubleWith(endpoint: Endpoint, model: Answerer): string | null {
  if (model.kind === 'empty') return [model.why, model.help].filter(Boolean).join(' ');
  if (!fits(endpoint.compute, endpoint.bytes))
    return `Out of memory: ${model.id} needs about ${Math.ceil(needsGb(endpoint.bytes))} GB, ${endpoint.compute.type} ${endpoint.compute.size} has ${roomOf(endpoint.compute)} GB. Choose a larger machine in Settings.`;
  return null;
}
function failNow(id: Id, message: string): void {
  const at = clock.now();
  const files = models.get(id)?.record?.files.filter(({ path }) => isWeights(path)) ?? [];
  for (const { path, size, nominal } of files.slice(0, 12))
    write(id, `${path}  ${gb(size)}${nominal ? '  described only, holds no numbers' : ''}`, at);
  halt(id, 'failed', at, message);
}

/** Starts it again: after a pause, out of its sleep, or with other settings. */
export async function wake(id: Id, why: 'resume' | 'call' | 'update'): Promise<Done> {
  const endpoint = endpointOf(id);
  if (!endpoint) return no(404, 'Endpoint not found.');
  if (!affords(endpoint.payer, endpoint.compute))
    return no(402, 'Add a payment method or credits first: https://huggingface.co/settings/billing');
  const at = clock.now();
  const sayings = {
    resume: 'Endpoint resumed. Replicas: 0 -> 1',
    call: 'A request came in. Scaling up. Replicas: 0 -> 1',
    update: 'New configuration. Starting a new replica.'
  };
  // At once, so that a second call does not start it twice.
  enter(id, 'pending', at, { from: undefined, minutes: 0, dueAt: at + 3 * SECOND });
  write(id, sayings[why], at);
  models.delete(id);
  const found = await lookUpAs(endpoint.repository, endpoint.payer);
  const now = endpointOf(id);
  if (!now || (now.stage !== 'pending' && now.stage !== 'initializing') || now.since < at)
    return { ok: true };
  if (!found.ok) {
    halt(id, 'failed', clock.now(), found.error);
    return { ok: true };
  }
  models.set(id, found.model);
  change(id, {
    bytes: found.model.bytes,
    head: found.model.head,
    kind: found.model.kind === 'played' ? 'played' : 'computes'
  });
  const trouble = troubleWith(endpointOf(id) ?? now, found.model);
  if (trouble) failNow(id, trouble);
  return { ok: true };
}

export function pause(id: Id): Done {
  settle();
  const endpoint = endpointOf(id);
  if (!endpoint) return no(404, 'Endpoint not found.');
  if (endpoint.stage !== 'paused') halt(id, 'paused', clock.now());
  return { ok: true };
}
export function sleep(id: Id): Done {
  settle();
  const endpoint = endpointOf(id);
  if (!endpoint) return no(404, 'Endpoint not found.');
  if (endpoint.stage !== 'running') return no(400, 'Only a running endpoint can be scaled to zero.');
  halt(id, 'scaledToZero', clock.now());
  return { ok: true };
}

/** What changes the replica starts a new one; the rest counts at once. */
export async function update(id: Id, patch: Partial<Setup>): Promise<Done> {
  settle();
  const endpoint = endpointOf(id);
  if (!endpoint) return no(404, 'Endpoint not found.');
  if (patch.repository && patch.repository !== endpoint.repository) {
    const found = await lookUpAs(patch.repository, endpoint.by);
    if (!found.ok) return no(found.status, found.error);
    patch = { ...patch, repository: found.model.id, task: patch.task ?? found.model.task };
  }
  const { access: _access, scaleToZero: _sleep, ...replica } = patch;
  const again = Object.entries(replica).some(
    ([key, value]) =>
      value !== undefined && JSON.stringify(value) !== JSON.stringify(endpoint[key as keyof Setup])
  );
  const old = containerOf(endpoint);
  change(id, { ...patch, updatedAt: clock.now() });
  write(id, 'Configuration updated.', clock.now());
  if (!again || endpoint.stage === 'paused') return { ok: true };
  if (old) stop(old);
  return wake(id, 'update');
}

export function remove(id: Id): Done {
  settle();
  const endpoint = endpointOf(id);
  if (!endpoint) return no(404, 'Endpoint not found.');
  const key = containerOf(endpoint);
  if (key) stop(key);
  models.delete(id);
  endpoints.set((s) => {
    delete s.byId[id];
    delete s.logs[id];
    delete s.calls[id];
  });
  return { ok: true };
}

/** The "Speed up" of this world: the next step is there at once. */
export function hurry(id: Id): void {
  for (let steps = 0; steps < 2; steps++) {
    if (endpointOf(id)?.dueAt === undefined) return;
    change(id, { dueAt: clock.now() });
    settle();
  }
}
