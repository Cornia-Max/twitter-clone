import { clock, MINUTE } from '@/kernel/clock';
import { hash } from '@/kernel/rng';
import { createSlice } from '@/kernel/slice';
import { PERSONAL } from '@/contracts/runtime';
import { stamp } from '../util';
import type { Id, Ms } from '@/contracts/common';
import type { Host } from '../../host/host';

/* Who came in over SSH, where a server writes it down: /var/log/auth.log, `who`, `w` and `last`. */

interface Visit {
  user: string;
  from: string;
  at: Ms;
  /** The last thing they did there. */
  seenAt: Ms;
  what: string;
}
const visits = createSlice('ssh.visits', () => ({ byMachine: {} as Record<Id, Visit[]> }));

/** Somebody who works from a terminal leaves the connection open for a while after the last command. */
const OPEN = 10 * MINUTE;

/** Where a computer is seen from, always the same for the same one. Blocks kept for documentation. */
export function addressSeen(host: Host): string {
  if (!host.volume.startsWith(PERSONAL)) return '100.64.0.23';
  const n = hash(`ip:${host.volume}`);
  return `${['192.0.2', '198.51.100', '203.0.113'][n % 3]}.${2 + ((n >>> 4) % 250)}`;
}

export async function noteLogin(
  client: Host,
  server: Host,
  { user, how, what }: { user: string; how: string; what: string }
): Promise<void> {
  if (!server.machineId) return;
  const at = clock.now();
  const from = addressSeen(client);
  const log = '/var/log/auth.log';
  const pid = 1200 + (hash(`${server.machineId}:${at}`) % 30000);
  const head = `${stamp(server, '%b %e %H:%M:%S', at)} ${server.name} sshd[${pid}]:`;
  if (await server.fs.exists('/var/log').catch(() => false))
    await server.fs
      .append(
        log,
        `${head} Accepted ${how.replace(' for ', ` for ${user} from ${from} port ${32768 + (pid % 28000)} ssh2`)}\n${head} pam_unix(sshd:session): session opened for user ${user} by (uid=0)\n`
      )
      .catch(() => undefined);
  // The player's own terminal is in the list of processes already.
  if (!client.volume.startsWith(PERSONAL)) return;
  visits.set((s) => {
    const all = (s.byMachine[server.machineId!] ??= []);
    const open = all.findLast((v) => v.user === user && v.from === from && at - v.seenAt < OPEN);
    if (open) Object.assign(open, { seenAt: at, what });
    else all.push({ user, from, at, seenAt: at, what });
    s.byMachine[server.machineId!] = all.slice(-60);
  });
}
/** Failed ones are written down as well. */
export async function noteRefusal(client: Host, server: Host, user: string, how: string): Promise<void> {
  if (await server.fs.exists('/var/log/auth.log').catch(() => false))
    await server.fs
      .append(
        '/var/log/auth.log',
        `${stamp(server, '%b %e %H:%M:%S')} ${server.name} sshd[${1200 + (hash(`${user}:${clock.now()}`) % 30000)}]: ${how} for ${server.accounts.user(user) ? '' : 'invalid user '}${user} from ${addressSeen(client)} port 51812 ssh2\n`
      )
      .catch(() => undefined);
}

/** Others who came in, oldest first. */
export const visitsTo = (server: Host): (Visit & { open: boolean })[] =>
  (visits.get().byMachine[server.machineId ?? ''] ?? []).map((visit) => ({
    ...visit,
    open: clock.now() - visit.seenAt < OPEN
  }));

/** What an OpenSSH configuration allows. As in sshd, the first value of an option counts. */
export async function takesPasswords(server: Host, user: string): Promise<boolean> {
  const { acceptsPasswords } = await import('@/modules/threats/engine/sshd');
  const extra = (await server.fs.list('/etc/ssh/sshd_config.d').catch(() => []))
    .map(({ name }) => `/etc/ssh/sshd_config.d/${name}`)
    .filter((path) => path.endsWith('.conf'));
  const files = await Promise.all(
    [...extra, '/etc/ssh/sshd_config'].map((path) => server.fs.readText(path).catch(() => ''))
  );
  return acceptsPasswords(files, user);
}
