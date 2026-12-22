import { Fatal, options } from '../../host/proc';
import { fingerprint, keyBits, publicLine, readPrivate, typeName } from './keys';
import { fromHome } from './config';
import { reason } from '../../host/errors';
import type { SshKey } from './keys';
import type { Proc, Program } from '../../host/proc';

interface Agent {
  pid: number;
  socket: string;
  keys: SshKey[];
}
/** Agents hold keys in memory only, so they end with the page, as the real ones end with the device. */
const agents = new Map<string, Agent>();
const idOf = (p: Proc, socket: string): string => `${p.host.key}:${socket}`;

/** The agent the environment points to. */
export const agentOf = (p: Proc): Agent | undefined =>
  p.env.SSH_AUTH_SOCK ? agents.get(idOf(p, p.env.SSH_AUTH_SOCK)) : undefined;

export const sshAgent: Program = async (p) => {
  const { opts, rest } = options(p, 'skcda:t:E:P:D', {}, { stopAtFirst: true });
  const csh = Boolean(opts.c);
  if (opts.k) {
    const agent = agentOf(p);
    if (!agent) throw new Fatal('SSH_AGENT_PID not set, cannot kill agent', 1, false);
    agents.delete(idOf(p, agent.socket));
    return p.line(
      csh
        ? `unsetenv SSH_AUTH_SOCK;\nunsetenv SSH_AGENT_PID;\necho Agent pid ${agent.pid} killed;`
        : `unset SSH_AUTH_SOCK;\nunset SSH_AGENT_PID;\necho Agent pid ${agent.pid} killed;`
    );
  }
  const pid = p.host.newPid();
  const temporary = p.env.TMPDIR ?? '/tmp';
  const letters = Array.from(
    crypto.getRandomValues(new Uint8Array(12)),
    (n) => 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ'[n % 48]
  );
  const socket =
    typeof opts.a === 'string' ? p.path(opts.a) : `${temporary}/ssh-${letters.join('')}/agent.${pid - 1}`;
  agents.set(idOf(p, socket), { pid, socket, keys: [] });
  p.host.addProcess({ command: 'ssh-agent', pid, state: 'Ss' });
  if (rest.length)
    return p.exec(rest, { env: { ...p.env, SSH_AUTH_SOCK: socket, SSH_AGENT_PID: String(pid) } });
  p.line(
    csh
      ? `setenv SSH_AUTH_SOCK ${socket};\nsetenv SSH_AGENT_PID ${pid};\necho Agent pid ${pid};`
      : `SSH_AUTH_SOCK=${socket}; export SSH_AUTH_SOCK;\nSSH_AGENT_PID=${pid}; export SSH_AGENT_PID;\necho Agent pid ${pid};`
  );
};

export const sshAdd: Program = async (p) => {
  const { opts, rest } = options(p, 'lLdDt:qkxXcKv', {});
  const agent = agentOf(p);
  if (!agent) throw new Fatal('Could not open a connection to your authentication agent.', 2, false);
  if (opts.l || opts.L) {
    if (!agent.keys.length) {
      p.line('The agent has no identities.');
      return 1;
    }
    for (const key of agent.keys)
      p.line(
        opts.L
          ? publicLine(key)
          : `${keyBits(key)} ${await fingerprint(key.blob)} ${key.comment} (${typeName(key.algorithm)})`
      );
    return 0;
  }
  if (opts.D) {
    agent.keys = [];
    return p.err('All identities removed.\n');
  }
  const files = rest.length
    ? rest
    : ['id_rsa', 'id_ecdsa', 'id_ed25519'].map((name) => `${p.host.home}/.ssh/${name}`);
  let done = 0;
  for (const name of files) {
    const path = p.path(fromHome(p, name));
    let text: string;
    try {
      text = await p.fs.readText(path);
    } catch (error) {
      if (rest.length) p.err(`${name}: ${reason(error)}\n`);
      continue;
    }
    if (await tooOpen(p, path, name)) continue;
    const file = readPrivate(text);
    if (!file) {
      p.err(`Error loading key "${name}": error in libcrypto\n`);
      continue;
    }
    if (opts.d) {
      const known = agent.keys.length;
      agent.keys = agent.keys.filter(
        (k) => publicLine({ ...k, comment: '' }) !== publicLine({ ...file, comment: '' })
      );
      if (agent.keys.length < known) p.err(`Identity removed: ${name} (${typeName(file.algorithm)})\n`);
      done++;
      continue;
    }
    let key = await file.unlock();
    for (
      let prompt = `Enter passphrase for ${name}: `;
      !key;
      prompt = `Bad passphrase, try again for ${name}: `
    ) {
      const phrase = await p.ask(prompt, { secret: true });
      if (!phrase) break;
      key = await file.unlock(phrase, () => p.sleep(0));
    }
    if (!key) continue;
    const line = publicLine({ ...key, comment: '' });
    agent.keys = [...agent.keys.filter((k) => publicLine({ ...k, comment: '' }) !== line), key];
    if (!opts.q) p.err(`Identity added: ${name} (${key.comment || name})\n`);
    done++;
  }
  return done ? 0 : 1;
};

/** A key file others could read is refused, as ssh does. */
export async function tooOpen(p: Proc, path: string, shown: string): Promise<boolean> {
  const stat = await p.fs.stat(path);
  if (!stat || !(stat.mode & 0o077)) return false;
  const bar = '@'.repeat(59);
  p.err(
    `${bar}\n@         WARNING: UNPROTECTED PRIVATE KEY FILE!          @\n${bar}\nPermissions ${(stat.mode & 0o7777).toString(8).padStart(4, '0')} for '${shown}' are too open.\nIt is required that your private key files are NOT accessible by others.\nThis private key will be ignored.\n`
  );
  return true;
}
