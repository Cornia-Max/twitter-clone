import { DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos, clamp, rng } from '@/kernel/rng';
import { schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { findSecrets } from '@/world/key-shapes';
import { accountsState } from '@/world/accounts-state';
import { getActor } from '@/world/actors';
import { receiveSms } from '@/world/comms';
import { debit, money, usd } from '@/world/money';
import { hostOf, look, spotKeys } from './look';
import { begin, lose, patienceMs, roomCents, trace } from './incidents';
import { askApi, machineFor, SPHERON, STRIPE } from './issuers';
import { addressOf, logLogin, newInstance, newSignIn, strayCode, trafficSpike } from './signals';
import { guarded } from './shield';
import { incidentOf, loot, openingOf, running, threats } from './state';
import type { Id, Ms } from '@/contracts/common';
import type { CheckoutGuard, Opening } from '@/contracts/security';
import type { StoredIncident } from './state';

/* What an attack does to the player's things. Every one looks first whether its way in is still open, and says '' when it
   got nowhere. What is described here are consequences in this world, not methods. */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'threats.enter': { host: string };
  }
}

/* ----------------------------------------------------- machines --------------------------------------------------- */

/** Unwanted work on a machine: a process one can see, and stop. */
export async function mine(
  opening: Opening,
  machineId: Id,
  actorId: Id,
  at: Ms
): Promise<StoredIncident | null> {
  const compute = tryService('compute');
  const machine = compute?.machine(machineId);
  if (!compute || !machine || !['running', 'degraded'].includes(machine.status)) return null;
  if (running('miner').some(({ ref }) => ref === machineId)) return null;
  const workId = newId('proc');
  // It takes what is free, and leaves nothing to whoever pays.
  const free = 1 - machine.load.reduce((sum, { gpuUtil }) => sum + gpuUtil, 0);
  const work = compute.attach(machineId, {
    workId,
    label: '/tmp/.cache/xmrig -B',
    gpuUtil: clamp(free, 0.15, 0.97),
    vramGb: 2.4
  });
  if (!work.ok) return null;
  await logLogin(
    machineId,
    machine.name,
    actorId,
    opening.kind === 'leaked_key' ? 'publickey' : 'password',
    at
  );
  return begin({
    kind: 'miner',
    actorId,
    openingId: opening.id,
    ref: machineId,
    target: machine.name,
    at,
    lastsMs: patienceMs(actorId),
    hold: { workId, machineId },
    trace: `Login from ${addressOf(actorId)}; a process that nobody in the company started keeps the GPU busy.`
  });
}

/** A key to a cloud account is used the way the owner would: machines are ordered, and the owner pays. */
async function rentWith(
  secret: string,
  opening: Opening,
  actorId: Id,
  at: Ms
): Promise<StoredIncident | null> {
  const listed = await askApi(SPHERON, '/api/gpu-offers?limit=50', secret);
  if (listed?.status !== 200) return null;
  type Offer = {
    provider: string;
    offerId: string;
    gpuCount: number;
    price: number;
    name: string;
    available: boolean;
    clusters: string[];
    os_options: string[];
    instanceType: string;
  };
  const groups = (JSON.parse(listed.body) as { data: { gpuType: string; offers: Offer[] }[] }).data;
  const room = roomCents('key_misuse', at);
  // Greedy, but not so greedy that it is over before anybody can look: credits for half a day, the limit for a day.
  const most = Math.min(room / 24, (tryService('cloud')?.balanceCents('spheron') ?? 0) / 12);
  const best = groups
    .flatMap(({ gpuType, offers }) => offers.map((offer) => ({ ...offer, gpuType })))
    .filter(
      ({ available, price, clusters, instanceType }) =>
        available && instanceType !== 'SPOT' && clusters.length && price * 100 <= most
    )
    .sort((a, b) => b.price - a.price)[0];
  if (!best) return null;
  const bytes = (n: number): string => String.fromCharCode(0, 0, 0, n);
  const body = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => String.fromCharCode(b)).join('');
  const name = `node-${newId('n').slice(-5).toLowerCase()}`;
  const made = await askApi(SPHERON, '/api/deployments', secret, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      provider: best.provider,
      offerId: best.offerId,
      gpuType: best.gpuType,
      gpuCount: best.gpuCount,
      region: best.clusters[0],
      operatingSystem: best.os_options[0],
      instanceType: best.instanceType,
      ssh_public_key: `ssh-ed25519 ${btoa(`${bytes(11)}ssh-ed25519${bytes(32)}${body}`)}`,
      name
    })
  });
  if (made?.status !== 201) return null;
  const { id } = JSON.parse(made.body) as { id: Id };
  const hourlyCents = tryService('compute')?.machine(id)?.hourlyCents ?? best.price * 100;
  newInstance({ name, what: best.name, hourlyCents, at });
  return begin({
    kind: 'key_misuse',
    actorId,
    openingId: opening.id,
    ref: id,
    target: name,
    at,
    capCents: room,
    lastsMs: Math.min(patienceMs(actorId), (room / hourlyCents) * HOUR),
    noticed: true,
    hold: { machineId: id, service: 'spheron' },
    trace: `${name} (${best.name}) was ordered with the API key from ${addressOf(actorId)}.`
  });
}

async function customersWith(
  secret: string,
  opening: Opening,
  actorId: Id,
  at: Ms
): Promise<StoredIncident | null> {
  const listed = await askApi(STRIPE, '/v1/customers?limit=100', secret);
  if (listed?.status !== 200) return null;
  const { data } = JSON.parse(listed.body) as { data: unknown[] };
  if (!data.length) return null;
  return begin({
    kind: 'data_theft',
    actorId,
    openingId: opening.id,
    ref: 'stripe',
    target: 'the customer list in Stripe',
    at,
    lastsMs: patienceMs(actorId) * 2,
    status: 'held',
    hold: { service: 'stripe' },
    taken: { records: data.length, what: 'customers with names and mail addresses' },
    trace: `${data.length} customers were read with the API key from ${addressOf(actorId)}.`
  });
}

const markdownOnly = (text: string): string => text.replace(/[<>]/g, '').slice(0, 1200);

/** A write token of Hugging Face: whoever has it can put something on the page of a model. */
async function writeWith(
  secret: string,
  opening: Opening,
  actorId: Id,
  words: string,
  at: Ms
): Promise<StoredIncident | null> {
  const open = tryService('hub');
  // What the token opens, whoever is signed in on the phone.
  const hub = open?.as?.(secret) ?? open;
  const [repo] = (hub?.repos({ mine: true }) ?? [])
    .filter((r) => !r.private)
    .sort((a, b) => b.downloads - a.downloads);
  if (!hub || !repo || !words) return null;
  const volume = 'threats_tmp';
  const before = repo.volume
    ? await vfs.readText(repo.volume, '/README.md').catch(() => '')
    : (repo.readme ?? '');
  await vfs.write(volume, '/README.md', markdownOnly(words));
  const done = await hub.uploadFolder({
    repoId: repo.id,
    type: repo.type,
    volume,
    dir: '/',
    message: 'Update README.md'
  });
  await vfs.removeVolume(volume).catch(() => undefined);
  if (!done.ok) return null;
  return begin({
    kind: 'defacement',
    actorId,
    openingId: opening.id,
    ref: repo.id,
    target: `${repo.id} on Hugging Face`,
    at,
    lastsMs: 30 * DAY,
    hold: { service: 'huggingface', volume: repo.volume, path: '/README.md', text: before },
    trace: `Commit ${done.commit.slice(0, 7)} "Update README.md" was pushed with the token.`
  });
}

const MOST_READ = 300;

/** What nobody else can see is copied with the key, and whatever key lies in it is the next one they try. */
async function copyWith(
  secret: string,
  service: 'github' | 'huggingface',
  opening: Opening,
  actorId: Id,
  at: Ms
): Promise<StoredIncident | null> {
  if (allTaken(opening.id)) return null;
  const hub = tryService('hub');
  const closed =
    service === 'github'
      ? (tryService('github')?.opens?.(secret) ?? []).filter((repo) => repo.private)
      : ((hub?.as?.(secret) ?? hub)?.repos({ mine: true }) ?? []).flatMap(
          ({ id, volume, private: hidden }) => (hidden && volume ? [{ fullName: id, volume }] : [])
        );
  let files = 0;
  const names: string[] = [];
  for (const { fullName, volume } of closed) {
    const tree = (await vfs.tree(volume).catch(() => [])).filter(
      ({ type, path }) => type === 'file' && !path.startsWith('/.git/')
    );
    if (!tree.length) continue;
    files += tree.length;
    names.push(fullName);
    for (const { path, size } of tree.slice(0, MOST_READ))
      if (size < 400_000) {
        const text = await vfs.readText(volume, path).catch(() => '');
        spotKeys(
          findSecrets(text).map((found) => ({
            secret: found.secret,
            where: `${path.slice(1)} of the private repository ${fullName}`
          }))
        );
      }
  }
  if (!files) return null;
  const incident = begin({
    kind: 'data_theft',
    actorId,
    openingId: opening.id,
    ref: service,
    target: names.slice(0, 3).join(', '),
    at,
    lastsMs: patienceMs(actorId) * 2,
    status: 'held',
    hold: { service },
    taken: {
      records: files,
      what: service === 'github' ? 'files of private source code' : 'files of private models and datasets'
    },
    trace: `The private repositories ${names.join(', ')} were downloaded with the token from ${addressOf(actorId)}.`
  });
  void look(true);
  return incident;
}

export async function tryKey(
  openingId: Id,
  actorId: Id,
  words: string,
  at: Ms
): Promise<StoredIncident | null> {
  const opening = openingOf(openingId);
  const key = loot.get().keys[openingId];
  if (!opening || !key) return null;
  if (key.issuerId === 'spheron') return rentWith(key.secret, opening, actorId, at);
  if (key.issuerId === 'stripe') return customersWith(key.secret, opening, actorId, at);
  if (key.issuerId === 'github') return copyWith(key.secret, 'github', opening, actorId, at);
  if (key.issuerId === 'huggingface')
    return words
      ? writeWith(key.secret, opening, actorId, words, at)
      : copyWith(key.secret, 'huggingface', opening, actorId, at);
  if (key.issuerId === 'ssh') {
    const machineId = machineFor(key.secret);
    return machineId ? mine(opening, machineId, actorId, at) : null;
  }
  return null;
}

/**
 * Whoever lives off keys and open computers has a program that searches for them and uses them at once, day and night,
 * without looking at whom it hits. Its owner sees the catch afterwards.
 */
export async function caught(openings: Opening[], actorId: Id, at: Ms): Promise<StoredIncident | null> {
  for (const opening of openings) {
    if (inUse(opening.id)) continue;
    const got =
      opening.kind === 'leaked_key'
        ? await tryKey(opening.id, actorId, '', at)
        : await mine(opening, opening.ref, actorId, at);
    if (got) return got;
  }
  return null;
}

/* ------------------------------------------------------- sites ---------------------------------------------------- */

export function takeData(opening: Opening, actorId: Id, at: Ms): StoredIncident | null {
  if (allTaken(opening.id)) return null;
  const project = tryService('web')?.project(opening.ref);
  const { records, fields = [] } = opening;
  if (!project || !records) return null;
  return begin({
    kind: 'data_theft',
    actorId,
    openingId: opening.id,
    ref: project.id,
    target: hostOf(project),
    at,
    lastsMs: patienceMs(actorId) * 2,
    status: 'held',
    hold: {},
    taken: { records, what: `records with ${fields.slice(0, 4).join(', ')}` },
    trace: `${opening.where} was read completely from ${addressOf(actorId)}.`
  });
}

/** Whoever came first has it: a second one finds nothing new there. */
export const inUse = (openingId: Id): boolean =>
  allTaken(openingId) || running().some((i) => i.opening?.id === openingId);

const allTaken = (openingId: Id): boolean =>
  Object.values(threats.get().incidents).some((i) => i.kind === 'data_theft' && i.opening?.id === openingId);

/** Far more requests than there are people. The site gets slow, the bill gets longer. */
export function flood(opening: Opening, actorId: Id, at: Ms): StoredIncident | null {
  const web = tryService('web');
  const project = web?.project(opening.ref);
  if (!web || !project || running('flood').some(({ ref }) => ref === project.id)) return null;
  const host = hostOf(project);
  if (guarded(host)) return null;
  const skill = threats.get().crews[actorId]?.skill ?? 0.3;
  const lastsMs = Math.min(patienceMs(actorId), (2 + skill * 34) * HOUR);
  const perMinute = Math.round(4000 + skill * 90_000);
  web.sendVisitors(`https://${host}/`, {
    source: 'direct',
    visitors: Math.round((perMinute * lastsMs) / MINUTE),
    overMs: lastsMs,
    at,
    bots: true
  });
  const incident = begin({
    kind: 'flood',
    actorId,
    openingId: opening.id,
    ref: project.id,
    target: host,
    at,
    lastsMs,
    noticed: true,
    hold: {},
    trace: `${perMinute.toLocaleString('en-US')} requests a minute for /, from thousands of addresses.`
  });
  trafficSpike({ project: project.name, host, requests: perMinute * 15, at: at + 15 * MINUTE });
  return incident;
}

const escape = (text: string): string => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Whoever is in the hosting account can publish. The owner's source stays as it is. */
export async function deface(from: StoredIncident, words: string, at: Ms): Promise<StoredIncident | null> {
  const web = tryService('web');
  const project = web?.projects().find(({ productionId }) => productionId);
  if (!web || !project || !words) return null;
  const root = project.root.replace(/\/$/, '');
  for (const path of [`${root}/index.html`, `${root}/public/index.html`]) {
    if (!(await vfs.exists(project.volume, path).catch(() => false))) continue;
    const before = await vfs.readText(project.volume, path);
    try {
      await vfs.write(
        project.volume,
        path,
        `<!doctype html><html><head><meta charset="utf-8"><title>${escape(words.slice(0, 40))}</title></head><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#000;color:#e6e6e6;font:22px/1.5 monospace;text-align:center;padding:24px"><pre style="white-space:pre-wrap">${escape(words.slice(0, 600))}</pre></body></html>`
      );
      const made = await web.deploy(project.id, 'update', { target: 'production' });
      if (made.status !== 'ready') return null;
      return begin({
        kind: 'defacement',
        actorId: from.actorId,
        openingId: from.opening?.id,
        ref: project.id,
        target: hostOf(project),
        at,
        lastsMs: 30 * DAY,
        hold: { service: 'vercel', deploymentId: made.id },
        trace: `Deployment "update" was made from ${addressOf(from.actorId)}.`
      });
    } finally {
      await vfs.write(project.volume, path, before);
    }
  }
  return null;
}

/** Stolen cards are tried out where nobody counts. The few that go through come back as disputes. */
export function testCards(opening: Opening, actorId: Id, at: Ms): StoredIncident | null {
  const billing = tryService('billing');
  if (!billing?.ready()) return null;
  const link = billing.paymentLinks().find(({ active }) => active);
  const price = billing
    .products()
    .flatMap(({ prices }) => prices)
    .find(({ id }) => id === link?.priceId);
  if (!link || !price) return null;
  const count = 60 + Math.round((threats.get().crews[actorId]?.skill ?? 0.3) * 240);
  const through = Math.max(1, Math.round(count * 0.03));
  for (const guard of checkouts)
    guard.failedAttempts({ count: count - through, amountCents: price.amountCents, at });
  billing.collect({
    amountCents: price.amountCents * through,
    payments: through,
    description: 'Payment link',
    ref: link.id,
    at
  });
  return begin({
    kind: 'card_testing',
    actorId,
    openingId: opening.id,
    ref: 'stripe',
    target: 'the checkout',
    at,
    lastsMs: 6 * HOUR,
    hold: {},
    trace: `${count} payment attempts with different cards within minutes, ${count - through} of them declined.`
  });
}

const checkouts = new Set<CheckoutGuard>();
export function addCheckout(guard: CheckoutGuard): () => void {
  checkouts.add(guard);
  return () => void checkouts.delete(guard);
}

/* ------------------------------------------------------ accounts -------------------------------------------------- */

/** Somebody pressed the button on a fake page: the account is tried within the hour. */
export function given(host: string, at: Ms): void {
  schedule('threats.enter', { host }, { at: at + chaos.int(4, 50) * MINUTE, key: `threats.enter:${host}` });
}

export function enter(host: string, at: Ms): StoredIncident | null {
  const fake = threats.get().pages[host];
  const account = Object.values(accountsState.get().accounts).find((a) => a.service === fake?.service);
  // Signing in through Google leaves nothing to steal here.
  if (!fake || !account || account.via !== 'password') return null;
  if (running('takeover').some(({ ref }) => ref === account.id)) return null;
  if (account.twoFactor) {
    strayCode(account.service, at);
    return null;
  }
  newSignIn(account.id, fake.actorId, at);
  const incident = begin({
    kind: 'takeover',
    actorId: fake.actorId,
    ref: account.id,
    target: `the ${fake.brand} account ${account.username ?? account.email ?? ''}`.trim(),
    at,
    lastsMs: patienceMs(fake.actorId),
    noticed: true,
    hold: { service: account.service, lock: account.passwordHash, page: host },
    trace: `Signed in from ${addressOf(fake.actorId)} with the password that was typed on ${host}.`
  });
  if (account.service === 'chase' || account.service === 'paypal') emptyOut(incident, at + 9 * MINUTE);
  return incident;
}

export function emptyOut(incident: StoredIncident, at: Ms): void {
  const paypal = incident.hold.service === 'paypal';
  const account = Object.values(money.get().accounts)
    .filter((a) => a.institution.toLowerCase().includes(paypal ? 'paypal' : 'chase') && a.status !== 'closed')
    .sort((a, b) => b.balanceCents - a.balanceCents)[0];
  if (!account) return;
  const cents = Math.min(incident.capCents, Math.floor(account.balanceCents * 0.4), 200_000);
  if (cents < 2000) return;
  const to = getActor(incident.actorId)?.handles.email ?? 'unknown';
  debit({
    accountId: account.id,
    amountCents: cents,
    merchant: paypal ? `PayPal *${to}` : `Zelle payment to ${to}`,
    category: 'transfer',
    ref: incident.id,
    at
  });
  lose(incident.id, cents);
  trace(incident.id, `${usd(cents)} was sent to ${to}.`, at);
  receiveSms({
    thread: paypal ? '729725' : '28107',
    threadName: paypal ? 'PayPal' : 'Chase',
    body: `${paypal ? 'PayPal' : 'Chase'}: You sent ${usd(cents)} to ${to}. Didn't do this? Change your password now and tell us from the app.`,
    at
  });
}

/* ------------------------------------------------------- people --------------------------------------------------- */

/** A colleague pays a bill that is none. Never more than a small part of what the company has. */
export function trick(
  opening: Opening,
  actorId: Id,
  firmId: Id,
  words: string,
  at: Ms
): StoredIncident | null {
  const hq = tryService('hq');
  const cash = hq?.cash(firmId) ?? 0;
  const cents = Math.min(
    roomCents('fraud', at, cash),
    Math.round(cash * rng(`${opening.id}:${at}`).float(0.005, 0.03))
  );
  const front = getActor(actorId);
  if (!hq || !front || cents < 5000) return null;
  if (
    !hq.book({
      companyId: firmId,
      cents: -cents,
      what: `Invoice paid: ${words.slice(0, 80) || 'services'}`,
      kind: 'other',
      at
    })
  )
    return null;
  const incident = begin({
    kind: 'fraud',
    actorId,
    openingId: opening.id,
    ref: firmId,
    target: hq.firms().find(({ id }) => id === firmId)?.name ?? 'the company',
    at,
    capCents: cents,
    status: 'over',
    lastsMs: 0,
    hold: {},
    trace: `${getActor(opening.ref)?.name ?? 'Somebody'} paid ${usd(cents)} for something nobody ordered.`
  });
  lose(incident.id, cents);
  return incidentOf(incident.id) ?? null;
}
