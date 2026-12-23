import { clock, DAY, MINUTE } from '@/kernel/clock';
import { hash } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { containerVolume } from '@/contracts/runtime';
import { BRANDS } from '@/ui/brands';
import { accountsState } from '@/world/accounts-state';
import { getActor } from '@/world/actors';
import { playerEmail } from '@/world/comms';
import { activeEmployees, companies } from '@/world/company';
import { airedKeys } from '@/world/hands';
import { getPlayer } from '@/world/player';
import { publishedByPlayer } from '@/world/published';
import { secrets } from '@/world/settings';
import { whatItOpens } from './issuers';
import { personalRecords } from './records';
import { findSecrets } from '@/world/key-shapes';
import { guarded } from './shield';
import { acceptsPasswords } from './sshd';
import { loot, threats } from './state';
import type { Id, Ms } from '@/contracts/common';
import type { Machine } from '@/contracts/compute';
import type { Opening } from '@/contracts/security';
import type { HostingProject } from '@/contracts/web';
import type { BrandKey } from '@/ui/brands';

/* Looks at the player's things from outside, the way anybody can, and writes down what is open. Nothing is made up. */

type Sight = Omit<Opening, 'since'>;

/* ------------------------------------------------- what everybody can read ---------------------------------------- */

interface Place {
  where: string;
  volume: string;
}

const LARGEST = 400_000;
const MOST_FILES = 400;
const BINARY =
  /\.(png|jpe?g|gif|webp|avif|ico|mp[34]|wav|webm|woff2?|ttf|otf|zip|gz|tar|bin|pt|pth|safetensors|gguf|onnx|parquet|arrow|npz|npy|pdf)$/i;

export const hostOf = (project: HostingProject): string =>
  project.domains.find(({ redirect }) => !redirect)?.name ?? project.defaultHost;

/** Disks whose contents are online for everyone. */
async function publicPlaces(): Promise<Place[]> {
  const places: Place[] = [];
  for (const repo of tryService('hub')?.repos({ mine: true }) ?? [])
    if (!repo.private && repo.volume)
      places.push({ where: `${repo.id} on Hugging Face`, volume: repo.volume });
  for (const project of tryService('web')?.projects() ?? []) {
    const live = project.deployments.find(({ id }) => id === project.productionId);
    if (live) places.push({ where: `the files of ${hostOf(project)}`, volume: live.volume });
  }
  const github = tryService('github');
  for (const { platform, url } of publishedByPlayer()) {
    if (platform !== 'github') continue;
    const repo = github?.repo(new URL(url).pathname.slice(1).split('/').slice(0, 2).join('/'));
    if (repo && !repo.private) places.push({ where: `${repo.fullName} on GitHub`, volume: repo.volume });
  }
  return places;
}

interface Reading {
  secrets: { secret: string; path: string }[];
  mail: boolean;
  phone: boolean;
  people: { path: string; records: number; fields: string[] } | null;
}
/** What stood in a file, by volume, path and time of change. Files are read once. */
const read = new Map<string, Reading>();

const digits = (text: string): string => text.replace(/\D/g, '').slice(-10);

function readText(text: string, path: string): Reading {
  const own = playerEmail()?.email.toLowerCase();
  const phone = digits(getPlayer()?.phone ?? '');
  const lower = text.toLowerCase();
  const domains = tryService('web')?.domains() ?? [];
  const haul = /\.(json|csv|tsv)$/i.test(path)
    ? personalRecords(text, path.endsWith('.json') ? 'application/json' : 'text/csv')
    : null;
  return {
    secrets: findSecrets(text).map(({ secret }) => ({ secret, path })),
    mail: (!!own && lower.includes(own)) || domains.some(({ name }) => lower.includes(`@${name}`)),
    phone:
      phone.length === 10 && (text.match(/[\d(+][\d\s().-]{8,}\d/g) ?? []).some((n) => digits(n) === phone),
    people: haul && { path, records: haul.records, fields: haul.fields }
  };
}

async function readPlace({ volume }: Place): Promise<Reading[]> {
  const files = (await vfs.tree(volume).catch(() => [])).filter(
    ({ type, size, path }) =>
      // Build settings and server code are on the same disk, but no server hands them out.
      type === 'file' && size < LARGEST && !BINARY.test(path) && !/^\/\.(vercel|git)\//.test(path)
  );
  const out: Reading[] = [];
  for (const { path, mtime } of files.slice(0, MOST_FILES)) {
    const key = `${volume}:${path}:${mtime}`;
    let reading = read.get(key);
    if (!reading) {
      reading = readText(await vfs.readText(volume, path).catch(() => ''), path);
      read.set(key, reading);
      if (read.size > 5000) read.delete(read.keys().next().value!);
    }
    out.push(reading);
  }
  return out;
}

/* ------------------------------------------------------- keys ----------------------------------------------------- */

const keyId = (secret: string): Id => `leaked_key:${hash(secret).toString(36)}`;

/** A key that was public once is known: only taking it back helps, not deleting the file. */
async function leakedKeys(found: { secret: string; where: string }[]): Promise<Sight[]> {
  const mine = secrets.get().anthropicKey;
  const known = loot.get().keys;
  const seen = new Map<Id, { secret: string; where: string }>();
  for (const [id, { secret }] of Object.entries(known))
    seen.set(id, { secret, where: threats.get().openings[id]?.where ?? 'where it once stood in public' });
  for (const entry of found) if (entry.secret !== mine) seen.set(keyId(entry.secret), entry);
  const out: Sight[] = [];
  const good: Record<Id, { secret: string; issuerId: string }> = {};
  for (const [id, { secret, where }] of [...seen].slice(0, 40)) {
    const opens = await whatItOpens(secret);
    if (!opens) continue;
    good[id] = { secret, issuerId: opens.issuer.id };
    out.push({
      id,
      kind: 'leaked_key',
      what: opens.label,
      where: `in ${where}`,
      worth: opens.can.includes('spend') ? 1 : opens.can.includes('write') ? 0.7 : 0.4,
      ref: opens.issuer.id,
      remedy: `Revoke the key at ${opens.issuer.name} and use a new one. Deleting the file or message is not enough.`
    });
  }
  if (Object.keys(good).length || Object.keys(known).length) loot.set(() => ({ keys: good }));
  return out;
}

/* ----------------------------------------------------- machines --------------------------------------------------- */

const WEAK =
  /^(password|passwd|admin|root|jupyter|notebook|test|letmein|changeme|runpod|123\d*|qwerty\w*|abc123)$/i;

async function sshFiles(machineId: Id): Promise<string[]> {
  const volume = containerVolume(machineId);
  const extra = (await vfs.tree(volume, '/etc/ssh/sshd_config.d').catch(() => [])).filter(({ path }) =>
    path.endsWith('.conf')
  );
  return Promise.all(
    [...extra.map(({ path }) => path), '/etc/ssh/sshd_config'].map((path) =>
      vfs.readText(volume, path).catch(() => '')
    )
  );
}

/** A notebook server that lets anybody in: started without a password, or with one everybody tries first. */
function openNotebook({ ports, env, startCommand = '' }: Machine): string | null {
  if (!ports?.some(({ port }) => port === 8888)) return null;
  const password = env?.JUPYTER_PASSWORD ?? env?.JUPYTER_TOKEN;
  if (password !== undefined && password !== '' && (WEAK.test(password) || password.length < 6))
    return 'has a password anybody would try first';
  if (/jupyter/.test(startCommand) && /(token|password)=(''|""|\s|$)/i.test(startCommand))
    return 'asks for no password';
  return null;
}

async function openMachines(): Promise<Sight[]> {
  const out: Sight[] = [];
  for (const machine of tryService('compute')?.machines() ?? []) {
    if (machine.kind === 'notebook' || !['running', 'degraded'].includes(machine.status)) continue;
    const worth = Math.min(1, 0.25 + machine.hourlyCents / 1500);
    const base = { ref: machine.id, worth };
    const reachable =
      machine.kind === 'pod' && (!machine.ports || machine.ports.some(({ port }) => port === 22));
    if (reachable && acceptsPasswords(await sshFiles(machine.id), machine.ssh.user))
      out.push({
        ...base,
        id: `open_ssh:${machine.id}`,
        kind: 'open_ssh',
        what: `the SSH server of ${machine.name} accepts passwords`,
        where: `${machine.ssh.host} port ${machine.ssh.port}`,
        remedy: 'Set PasswordAuthentication to no in /etc/ssh/sshd_config and log in with keys.'
      });
    const notebook = openNotebook(machine);
    if (notebook)
      out.push({
        ...base,
        id: `open_notebook:${machine.id}`,
        kind: 'open_notebook',
        what: `the Jupyter server of ${machine.name} ${notebook}`,
        where: machine.ports?.find(({ port }) => port === 8888)?.url ?? machine.ssh.host,
        remedy: 'Give Jupyter a long random password, or close port 8888 and use a tunnel.'
      });
  }
  return out;
}

/* ------------------------------------------------------- sites ---------------------------------------------------- */

const MOST_ROUTES = 12;

/** Asks every route of a new deployment once, without logging in. */
async function probeRoutes(
  project: HostingProject
): Promise<{ path: string; records: number; fields: string[] }[]> {
  const live = project.deployments.find(({ id }) => id === project.productionId);
  const net = tryService('net');
  if (!live || !net) return [];
  const known = threats.get().probed[live.id];
  if (known) return known;
  const found: { path: string; records: number; fields: string[] }[] = [];
  for (const path of (live.output?.functions ?? [])
    .filter((route) => !route.includes('['))
    .slice(0, MOST_ROUTES))
    try {
      const { status, body, headers } = await net.fetch({
        url: `https://${live.host ?? project.defaultHost}${path}`,
        headers: { 'user-agent': 'Mozilla/5.0 zgrab/0.x' },
        origin: 'visitor',
        quiet: true
      });
      const haul = status === 200 ? personalRecords(body, headers['content-type'] ?? '') : null;
      if (haul) found.push({ path, records: haul.records, fields: haul.fields });
    } catch {
      // A route that does not answer gives nothing away.
    }
  threats.set((s) => void (s.probed[live.id] = found));
  return found;
}

const plural = (count: number, one: string): string =>
  `${count.toLocaleString('en-US')} ${one}${count === 1 ? '' : 's'}`;

function dataSight(project: HostingProject, path: string, records: number, fields: string[]): Sight {
  const host = hostOf(project);
  return {
    id: `open_data:${project.id}:${path}`,
    kind: 'open_data',
    what: `${host}${path} hands out ${plural(records, 'record')} with ${fields.slice(0, 4).join(', ')} to anybody`,
    where: `https://${host}${path}`,
    worth: Math.min(1, 0.3 + Math.log10(records + 1) / 4),
    ref: project.id,
    records,
    fields,
    remedy:
      'Check who is asking before the route answers, then deploy again. Files with data do not belong in a site.'
  };
}

async function openSites(readings: Map<string, Reading[]>): Promise<Sight[]> {
  const out: Sight[] = [];
  const now = clock.now();
  const web = tryService('web');
  for (const project of web?.projects() ?? []) {
    const live = project.deployments.find(({ id }) => id === project.productionId);
    if (!live) continue;
    for (const { path, records, fields } of await probeRoutes(project))
      out.push(dataSight(project, path, records, fields));
    for (const { people } of readings.get(live.volume) ?? [])
      if (people) out.push(dataSight(project, people.path, people.records, people.fields));
    const host = hostOf(project);
    if (!guarded(host)) {
      const visitors = web!
        .traffic(project.id, { from: now - 7 * DAY, to: now, buckets: 1 })
        .reduce((sum, b) => sum + b.visitors, 0);
      out.push({
        id: `unshielded_site:${project.id}`,
        kind: 'unshielded_site',
        what: `${host} answers every request, however many come`,
        where: `https://${host}`,
        worth: Math.min(1, Math.log10(visitors + 1) / 4),
        ref: project.id,
        remedy:
          'Set a rate limit in the firewall of the host, or put a proxy in front of the site, for example with the nameservers of Cloudflare.'
      });
    }
  }
  const billing = tryService('billing');
  const sells = billing?.ready() ? billing.paymentLinks().filter(({ active }) => active) : [];
  if (sells.length && !threats.get().cardLimitsAt)
    out.push({
      id: 'unlimited_cards',
      kind: 'unlimited_cards',
      what: 'the checkout lets anybody try as many cards as they like',
      where: sells[0].url,
      worth: 0.4,
      ref: 'stripe',
      remedy: 'Limit attempts per visitor on the checkout.'
    });
  for (const domain of web?.domains() ?? []) {
    const stage = web!.domainStage(domain);
    if (domain.autoRenew && stage === 'active') continue;
    if (stage === 'active' && domain.expiresAt - now > 30 * DAY) continue;
    // Nobody waits for years for a name that somebody let go.
    if (stage === 'released' && now - (domain.releasedAt ?? domain.expiresAt) > 120 * DAY) continue;
    out.push({
      id: `domain_lapsing:${domain.id}`,
      kind: 'domain_lapsing',
      what:
        stage === 'released'
          ? `${domain.name} belongs to nobody any more`
          : stage === 'active'
            ? `${domain.name} runs out on ${new Date(domain.expiresAt).toLocaleDateString('en-US', { dateStyle: 'long' })} and is not renewed automatically`
            : `${domain.name} has expired`,
      where: 'in the public registration data',
      worth: stage === 'released' ? 0.8 : 0.3,
      ref: domain.id,
      remedy: `Renew ${domain.name} at ${domain.registrar} and turn on auto-renew.`
    });
  }
  return out;
}

/* ------------------------------------------------------ people ---------------------------------------------------- */

export const TRAINING_LASTS: Ms = 180 * DAY;
const careful = (actorId: Id, now: Ms): boolean =>
  now - (threats.get().trainedAt[actorId] ?? -Infinity) < TRAINING_LASTS;

export interface Colleague {
  actorId: Id;
  title: string;
  /** Company of the player they work for; absent for their own first company without a management. */
  firmId?: Id;
  firm: string;
}

export function staffOfPlayer(): Colleague[] {
  const { items, currentId } = companies.get();
  const own = activeEmployees().map(({ actorId, title }) => ({
    actorId,
    title,
    firm: items[currentId ?? '']?.name ?? 'the player’s company'
  }));
  const hq = tryService('hq');
  const led = (hq?.firms() ?? []).flatMap(({ id, name }) =>
    (hq?.staff(id) ?? []).map(({ actorId, title }) => ({ actorId, title, firmId: id, firm: name }))
  );
  const seen = new Set<Id>();
  return [...led, ...own].filter(({ actorId }) => !seen.has(actorId) && seen.add(actorId));
}

function openPeople(now: Ms): Sight[] {
  const out: Sight[] = [];
  for (const { actorId, title, firm } of staffOfPlayer()) {
    const actor = getActor(actorId);
    if (!actor || actor.traits.skepticism >= 0.36 || careful(actorId, now)) continue;
    out.push({
      id: `careless_staff:${actorId}`,
      kind: 'careless_staff',
      what: `${actor.name}, ${title} at ${firm}, believes what a mail says`,
      where: `at ${firm}`,
      worth: 0.5,
      ref: actorId,
      remedy: `Have ${actor.name} trained to check with somebody before paying or opening anything.`
    });
  }
  for (const { id, actorId, title, endedAt = 0, status } of Object.values(companies.get().employees)) {
    if ((status !== 'fired' && status !== 'resigned') || threats.get().closedAccess[id]) continue;
    if (now - endedAt > 120 * DAY) continue;
    const actor = getActor(actorId);
    if (!actor) continue;
    out.push({
      id: `former_access:${id}`,
      kind: 'former_access',
      what: `${actor.name}, until ${new Date(endedAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })} ${title}, can still sign in everywhere`,
      where: 'in the company’s accounts',
      worth: status === 'fired' ? 0.7 : 0.4,
      ref: id,
      remedy: `Close the accounts of ${actor.name} and take back the documents.`
    });
  }
  return out;
}

/** Accounts somebody could empty or speak through. A password alone protects them. */
const WORTHWHILE: Record<string, number> = {
  google: 0.8,
  x: 0.7,
  chase: 1,
  paypal: 0.9,
  stripe: 0.9,
  github: 0.7,
  vercel: 0.7,
  spheron: 0.9,
  runpod: 0.9,
  huggingface: 0.6,
  discord: 0.4
};

function openAccounts(): Sight[] {
  return Object.values(accountsState.get().accounts)
    .filter((a) => a.service in WORTHWHILE && !a.twoFactor && a.via === 'password' && !a.restriction)
    .map((a) => ({
      id: `no_second_factor:${a.id}`,
      kind: 'no_second_factor' as const,
      what: `the ${BRANDS[a.service as BrandKey]?.name ?? a.service} account ${a.username ?? a.email ?? ''} is protected by a password alone`.replace(
        '  ',
        ' '
      ),
      where: 'at the sign-in page',
      worth: WORTHWHILE[a.service],
      ref: a.id,
      remedy: 'Turn on two-factor login in the security settings of the account.'
    }));
}

/* -------------------------------------------------------- all ------------------------------------------------------ */

export async function lookAround(): Promise<Opening[]> {
  const now = clock.now();
  const places = await publicPlaces();
  const readings = new Map<string, Reading[]>();
  for (const place of places) readings.set(place.volume, await readPlace(place));
  const posts = tryService('social');
  const me = posts?.me();
  const inPublic = places.flatMap(({ where, volume }) =>
    (readings.get(volume) ?? []).flatMap((r) =>
      r.secrets.map(({ secret, path }) => ({ secret, where: `${path.slice(1)} of ${where}` }))
    )
  );
  const said = postTexts();
  const keys = [
    ...inPublic,
    ...seenElsewhere,
    ...said.flatMap((text) => findSecrets(text).map(({ secret }) => ({ secret, where: 'a post on X' }))),
    ...airedKeys(),
    ...(tryService('hub')?.exposures() ?? []).map(({ secret, file, repoId }) => ({
      secret,
      where: `${file} of ${repoId} on Hugging Face`
    }))
  ];
  const spoken = [...said, `${me?.bio ?? ''} ${me?.website ?? ''}`].map((text) => readText(text, ''));
  const everything = [...[...readings.values()].flat(), ...spoken];
  const registered = tryService('web')
    ?.domains()
    .some(({ privacy, releasedAt }) => !privacy && !releasedAt);
  const address: Sight[] = [];
  const mail = playerEmail();
  const inCommits =
    mail &&
    (await tryService('github')
      ?.showsMail?.(mail.email)
      .catch(() => null));
  const found = {
    mail: everything.some(({ mail }) => mail) || !!registered || !!inCommits,
    phone: everything.some(({ phone }) => phone),
    x: !!me
  };
  for (const [way, there] of Object.entries(found))
    if (there && (way !== 'mail' || mail))
      address.push({
        id: `public_address:${way}`,
        kind: 'public_address',
        what: {
          mail: 'the player’s mail address',
          phone: 'the player’s phone number',
          x: `the player’s X account @${me?.handle}`
        }[way]!,
        where:
          way === 'x'
            ? 'on X'
            : everything.some((r) => r[way as 'mail'])
              ? 'in something they published'
              : registered
                ? 'in the public registration of a domain'
                : `in the commits of ${inCommits} on GitHub`,
        worth: 0.5,
        ref: way,
        remedy: 'It is out there. Be slow to believe who writes, and check the address and the link.'
      });

  const seen = [
    ...(await leakedKeys(keys)),
    ...(await openMachines()),
    ...(await openSites(readings)),
    ...openAccounts(),
    ...openPeople(now),
    ...address
  ];
  threats.set((s) => {
    const before = s.openings;
    s.openings = Object.fromEntries(
      seen.map((sight) => [sight.id, { ...sight, since: before[sight.id]?.since ?? now }])
    );
    s.lookedAt = now;
  });
  return Object.values(threats.get().openings);
}

/* ------------------------------------------------------- posts ---------------------------------------------------- */

const heard: { id: Id; text: string }[] = [];
/** What the player says on X. A post that was up for a moment has been read by machines. */
export function hear(post: { id: Id; text: string }): void {
  heard.unshift({ id: post.id, text: post.text });
  heard.splice(60);
}
const postTexts = (): string[] => heard.map(({ text }) => text);

/** Keys that stood in a commit, or in something that was copied. They stay known when the place is gone. */
const seenElsewhere: { secret: string; where: string }[] = [];
export function spotKeys(keys: { secret: string; where: string }[]): void {
  seenElsewhere.unshift(...keys.filter(({ secret }) => !seenElsewhere.some((k) => k.secret === secret)));
  seenElsewhere.splice(60);
}

const FRESH: Ms = 10 * MINUTE;
let looking: Promise<Opening[]> | null = null;
/** One look at a time, and not more often than needed. */
export function look(force = false): Promise<Opening[]> {
  const { lookedAt, openings } = threats.get();
  if (!force && clock.now() - lookedAt < FRESH && lookedAt <= clock.now())
    return Promise.resolve(Object.values(openings));
  looking ??= lookAround().finally(() => (looking = null));
  return looking;
}
