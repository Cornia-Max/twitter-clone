import { tryService } from '@/kernel/services';
import { hash } from '@/kernel/rng';
import { dirname } from '@/kernel/vfs';
import { concat, toBytes } from '../../host/streams';
import { Fatal } from '../../host/proc';
import { getHost } from '../../host/host';
import { findMachine, isAddress, isLocal, peerOf, roundTrip, resolveHost } from '../../host/network';
import { agentOf, tooOpen } from './agent';
import { configFor, fromHome, parseOption } from './config';
import { noteLogin, noteRefusal, takesPasswords } from './logins';
import { fingerprint, parsePublic, publicLine, readPrivate, typeName } from './keys';
import { toBase64 } from '../text';
import { passwordFits } from '../users';
import type { SshConfig } from './config';
import type { Machine } from '@/contracts/compute';
import type { Host } from '../../host/host';
import type { Proc } from '../../host/proc';

export interface Target {
  user: string;
  host: string;
  port: number;
  /** The name as typed, before ~/.ssh/config changed it. */
  alias: string;
  /** Key files, those the player named first. */
  identities: { path: string; explicit: boolean }[];
  config: SshConfig;
}

export interface Login {
  port?: string | true;
  user?: string | true;
  /** -i, in order. */
  identities?: string[];
  /** -o Name=value, in order. */
  options?: string[];
  /** What is run there, for the list of who does what. */
  command?: string;
  /** -F */
  file?: string | true;
  verbose?: boolean;
}

/** How sshpass hands a password on. */
export const SSHPASS = '__SSHPASS';

const DEFAULT_KEYS = ['id_rsa', 'id_ecdsa', 'id_ed25519'].map((name) => `~/.ssh/${name}`);

/** Where "user@host" leads, with ~/.ssh/config and -o applied. */
export async function targetFor(p: Proc, destination: string, login: Login = {}): Promise<Target> {
  const url = /^ssh:\/\/(.*?)(?::(\d+))?\/?$/.exec(destination);
  const plain = url ? url[1] : destination;
  const at = plain.lastIndexOf('@');
  const alias = plain.slice(at + 1).replace(/^\[(.*)\]$/, '$1');
  const config: SshConfig = {};
  for (const text of login.options ?? []) {
    const option = parseOption(text);
    if (!option) throw new Fatal(`command-line line 0: no argument after keyword "${text}"`, 255, false);
    (config[option[0]] ??= []).push(option[1]);
  }
  const file = await configFor(p, alias, typeof login.file === 'string' ? login.file : undefined);
  for (const [key, values] of Object.entries(file)) (config[key] ??= []).push(...values);

  const port = Number(login.port ?? url?.[2] ?? config.port?.[0] ?? 22);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Fatal(`Bad port '${String(login.port ?? config.port?.[0])}'`, 255, false);
  const named = [...(login.identities ?? []), ...(config.identityfile ?? [])];
  for (const name of login.identities ?? [])
    if (!(await p.fs.exists(p.path(fromHome(p, name)))))
      p.err(`Warning: Identity file ${name} not accessible: No such file or directory.\n`);
  return {
    user:
      at > 0
        ? plain.slice(0, at)
        : typeof login.user === 'string'
          ? login.user
          : (config.user?.[0] ?? p.host.user),
    host: config.hostname?.[0]?.replace('%h', alias) ?? alias,
    port,
    alias,
    identities: named.length
      ? named.map((path) => ({ path, explicit: true }))
      : DEFAULT_KEYS.map((path) => ({ path, explicit: false })),
    config
  };
}

/** "OpenSSH_10.6p2, OpenSSL …" */
export function versionText(host: Host): string {
  if (host.kind === 'phone') {
    const own = (host.record.packages.openssh ?? '10.6p2').replace(/-\d+$/, '');
    return `OpenSSH_${own}, OpenSSL ${(host.record.packages.openssl ?? '4.1.1').replace(/^\d+:/, '')}`;
  }
  return 'OpenSSH_9.6p1 Ubuntu-3ubuntu13.14, OpenSSL 3.0.13 30 Jan 2024';
}

const field = (data: string | Uint8Array): Uint8Array => {
  const bytes = toBytes(data);
  return concat([new Uint8Array([0, 0, bytes.length >> 8, bytes.length & 255]), bytes]);
};

/** The public half of a machine's own Ed25519 key: made when it was created, the same for as long as it exists. */
export async function hostKeyOf(machineId: string): Promise<Uint8Array> {
  const point = new Uint8Array(
    await crypto.subtle.digest('SHA-256', toBytes(`hostkey:${machineId}`).slice())
  );
  return concat([field('ssh-ed25519'), field(point)]);
}

/** Checks the machine against ~/.ssh/known_hosts and asks about one it has never seen. */
async function checkHostKey(p: Proc, target: Target, address: string, machineId: string): Promise<void> {
  const known = `${p.host.home}/.ssh/known_hosts`;
  const label = target.port === 22 ? target.host : `[${target.host}]:${target.port}`;
  const blob = await hostKeyOf(machineId);
  const key = toBase64(blob);
  const print = await fingerprint(blob);
  const lines = (await p.fs.readText(known).catch(() => '')).split('\n');
  const at = lines.findIndex((l) => l.split(' ')[0].split(',').includes(label));
  const strict = target.config.stricthostkeychecking?.[0]?.toLowerCase() ?? 'ask';
  const relaxed = /^(no|off)$/.test(strict);
  if (at >= 0) {
    if (lines[at].split(/\s+/)[2] === key) return;
    const bar = '@'.repeat(59);
    p.err(
      `${bar}\n@    WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED!     @\n${bar}\nIT IS POSSIBLE THAT SOMEONE IS DOING SOMETHING NASTY!\nSomeone could be eavesdropping on you right now (man-in-the-middle attack)!\nIt is also possible that a host key has just been changed.\nThe fingerprint for the ED25519 key sent by the remote host is\n${print}.\nPlease contact your system administrator.\nAdd correct host key in ${known} to get rid of this message.\nOffending ED25519 key in ${known}:${at + 1}\n  remove with:\n  ssh-keygen -f '${known}' -R '${label}'\n`
    );
    if (relaxed) return;
    throw new Fatal(
      `Host key for ${label} has changed and you have requested strict checking.\nHost key verification failed.`,
      255,
      false
    );
  }
  if (strict === 'yes')
    throw new Fatal(
      `No ED25519 host key is known for ${label} and you have requested strict checking.\nHost key verification failed.`,
      255,
      false
    );
  if (!relaxed && strict !== 'accept-new') {
    const where = target.port === 22 ? address : `[${address}]:${target.port}`;
    p.err(
      `The authenticity of host '${label} (${where})' can't be established.\nED25519 key fingerprint is: ${print}\nThis key is not known by any other names.\n`
    );
    let question = 'Are you sure you want to continue connecting (yes/no/[fingerprint])? ';
    for (;;) {
      const answer = (await p.ask(question))?.trim();
      if (answer && (/^yes$/i.test(answer) || answer === print)) break;
      if (answer === undefined || answer === null || /^no$/i.test(answer))
        throw new Fatal('Host key verification failed.', 255, false);
      question = "Please type 'yes', 'no' or the fingerprint: ";
    }
  }
  if (!(await p.fs.exists(dirname(known)))) {
    await p.fs.mkdir(dirname(known), { parents: true });
    await p.fs.chmod(dirname(known), 0o700);
  }
  await p.fs.append(known, `${label} ssh-ed25519 ${key}\n`);
  await p.fs.chmod(known, 0o600);
  p.err(`Warning: Permanently added '${label}' (ED25519) to the list of known hosts.\n`);
}

/** Keys come from the provider's console, or from authorized_keys edited on the machine itself. */
export async function acceptsKey(remote: Host, line: string, user = remote.user): Promise<boolean> {
  const own = user === remote.user;
  if (own && remote.machineId && tryService('cloud')?.acceptsKey(remote.machineId, line)) return true;
  const body = line.split(/\s+/)[1];
  const file = await remote.fs
    .readText(
      `${own ? remote.home : (remote.accounts.user(user)?.home ?? '/nonexistent')}/.ssh/authorized_keys`
    )
    .catch(() => '');
  return file.split('\n').some((l) => !/^\s*#/.test(l) && l.split(/\s+/).includes(body));
}

/** RunPod's own door: ssh <pod>-<code>@ssh.runpod.io leads into the pod, for a shell and nothing else. */
export const isPodProxy = (target: Target): boolean => target.host === 'ssh.runpod.io';
const podBehind = (login: string): Machine | undefined =>
  tryService('compute')
    ?.machines()
    .find(
      ({ id, status }) =>
        status !== 'terminated' && login === `${id}-${hash(`proxy:${id}`).toString(16).padStart(8, '0')}`
    );

/** Linux gives up on an unanswered connection after six more tries, a little over two minutes. */
const SYN_TIMEOUT = 127_000;

/** Logs in like OpenSSH: resolves, connects, checks the host key, proves a key. Returns the machine. */
export async function connect(p: Proc, target: Target, login: Login = {}): Promise<Host> {
  const { host, port } = target;
  const fail = (message: string): Fatal => new Fatal(message, 255, false);
  const say = (text: string): void => {
    if (login.verbose) p.err(`debug1: ${text}\n`);
  };
  if (login.verbose) p.err(`debug1: ${versionText(p.host)}\n`);

  const proxied = isPodProxy(target);
  /** Another node of the same cluster: they know each other by name and trust each other's logins. */
  const peer = proxied || port !== 22 ? undefined : peerOf(p.host, host);
  const machine = proxied ? podBehind(target.user) : (peer ?? findMachine(host, port));
  const address = isAddress(host) ? host : await p.race(resolveHost(p.host, host));
  if (!address)
    throw fail(
      `ssh: Could not resolve hostname ${host}: ${p.host.kind === 'phone' ? 'No address associated with hostname' : 'Name or service not known'}`
    );
  say(`Connecting to ${host} [${address}] port ${port}.`);
  const limit = Number(target.config.connecttimeout?.[0]) * 1000 || SYN_TIMEOUT;
  const silent = async (): Promise<never> => {
    await p.sleep(limit);
    throw fail(`ssh: connect to host ${host} port ${port}: Connection timed out`);
  };
  const refused = async (ms: number): Promise<never> => {
    await p.sleep(ms);
    throw fail(`ssh: connect to host ${host} port ${port}: Connection refused`);
  };
  if (proxied && !machine) {
    await p.sleep(roundTrip(p.host, host) * 6);
    throw fail(`${target.user}@${host}: Permission denied (publickey).`);
  }
  if (!machine) {
    if (isLocal(host)) return refused(5);
    // A machine that answers here on another port; nobody listens on this one.
    if (findMachine(host)) return refused(roundTrip(p.host, host));
    if (/^(github|gitlab)\.com$/.test(host) && port === 22) {
      await p.sleep(roundTrip(p.host, host) * 6);
      throw fail(`${target.user}@${host}: Permission denied (publickey).`);
    }
    return silent();
  }
  const remote = getHost({
    machineId: machine.id,
    volume: machine.volume,
    user: machine.ssh.user,
    host: machine.kind === 'owned' ? machine.name : ''
  });
  const trip = roundTrip(p.host, host);
  if (remote.trouble === 'refused') return refused(trip);
  if (remote.trouble) return silent();
  await p.sleep(trip);
  say('Connection established.');
  // Versions, key exchange, new keys.
  await p.sleep(trip * 3 + 20);
  if (!peer) await checkHostKey(p, target, address, proxied ? host : machine.id);
  await p.sleep(trip * 2);

  await remote.ready();
  /** Who they are on that machine: the login of the provider, or an account somebody made there. */
  const as =
    proxied || target.user === machine.ssh.user
      ? remote.user
      : remote.accounts.user(target.user)?.shell.endsWith('sh')
        ? target.user
        : null;
  let how = peer ? 'hostbased for' : 'publickey for';
  let allowed = !!peer && as === remote.user;
  const offer = async (line: string, from: string): Promise<boolean> => {
    say(`Offering public key: ${from}`);
    await p.sleep(trip);
    if (!as || !(await acceptsKey(remote, line, as))) return false;
    how = `publickey for : ${from.split(' ').slice(1, 3).join(' ')}`;
    say(`Server accepts key: ${from}`);
    return true;
  };
  const only = /^yes$/i.test(target.config.identitiesonly?.[0] ?? '');
  const files: { path: string; shown: string; line: string }[] = [];
  for (const { path: shown } of target.identities) {
    const path = p.path(fromHome(p, shown));
    const text = await p.fs.readText(path).catch(() => null);
    if (text === null) continue;
    const file = readPrivate(text);
    const beside = file ? null : parsePublic(await p.fs.readText(`${path}.pub`).catch(() => ''));
    const known = file ?? beside;
    files.push({ path, shown: path, line: known ? publicLine({ ...known, comment: '' }) : '' });
  }
  const agent = agentOf(p);
  for (const key of allowed ? [] : (agent?.keys ?? [])) {
    const line = publicLine({ ...key, comment: '' });
    if (only && !files.some((f) => f.line === line)) continue;
    if (await offer(line, `${key.comment} ${typeName(key.algorithm)} ${await fingerprint(key.blob)} agent`)) {
      allowed = true;
      break;
    }
  }
  for (const { path, line } of allowed ? [] : files) {
    // The passphrase is only worth asking for once the machine knows the key.
    if (
      line &&
      !(await offer(line, `${path} ${await fingerprint(parsePublic(line)?.blob ?? new Uint8Array())}`))
    )
      continue;
    if (await tooOpen(p, path, path)) {
      p.err(`Load key "${path}": bad permissions\n`);
      continue;
    }
    const file = readPrivate(await p.fs.readText(path));
    if (!file) {
      p.err(`Load key "${path}": error in libcrypto\n`);
      continue;
    }
    let key = await file.unlock();
    for (let tries = 0; !key && tries < 3; tries++) {
      const phrase = await p.ask(`Enter passphrase for key '${path}': `, { secret: true });
      if (!phrase) break;
      key = await file.unlock(phrase, () => p.sleep(0));
    }
    if (!key) continue;
    if (agent && /^(yes|ask|confirm)$/i.test(target.config.addkeystoagent?.[0] ?? '')) agent.keys.push(key);
    allowed = true;
    break;
  }
  await p.sleep(trip);
  const passwords =
    !allowed &&
    !/^no$/i.test(target.config.passwordauthentication?.[0] ?? '') &&
    (await takesPasswords(remote, target.user));
  // sshpass types it for whoever has no terminal to type it into.
  for (let tries = 0; passwords && !allowed && tries < 3; tries++) {
    const typed = p.env[SSHPASS];
    if (typed !== undefined && tries) break;
    const given = typed ?? (await p.ask(`${target.user}@${host}'s password: `, { secret: true }));
    if (given === null) break;
    await p.sleep(trip);
    allowed = !!as && (await passwordFits(remote, as, given));
    if (allowed) how = 'password for ';
    else {
      await p.sleep(1200);
      await noteRefusal(p.host, remote, target.user, 'Failed password');
      if (tries < 2 && typed === undefined) p.err('Permission denied, please try again.\n');
    }
  }
  if (!allowed) {
    if (!passwords)
      await noteRefusal(p.host, remote, target.user, 'Connection closed by authenticating user');
    throw fail(`${target.user}@${host}: Permission denied (publickey${passwords ? ',password' : ''}).`);
  }
  say(`Authenticated to ${host} ([${address}]:${port}) using "${how.split(' ')[0]}".`);
  await noteLogin(p.host, remote, { user: as ?? remote.user, how, what: login.command ?? 'bash' });
  await remote.ready();
  return remote;
}
