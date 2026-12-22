import { Fatal, options } from '../host/proc';
import { Job } from '../host/job';
import { SIGNALS } from '../host/errors';
import { TextReader } from '../host/streams';
import { loginEnvironment } from '../host/login';
import { roundTrip, listen, request } from '../host/network';
import { connect, isPodProxy, SSHPASS, targetFor, versionText } from './openssh/connect';
import { fromHome } from './openssh/config';
import { publicLine } from './openssh/keys';
import { agentOf } from './openssh/agent';
import type { Host } from '../host/host';
import type { Proc, Program } from '../host/proc';
import type { Writer } from '../host/streams';

const USAGE =
  'usage: ssh [-46AaCfGgKkMNnqsTtVvXxYy] [-B bind_interface] [-b bind_address]\n           [-c cipher_spec] [-D [bind_address:]port] [-E log_file]\n           [-e escape_char] [-F configfile] [-I pkcs11] [-i identity_file]\n           [-J destination] [-L address] [-l login_name] [-m mac_spec]\n           [-O ctl_cmd] [-o option] [-P tag] [-p port] [-R address]\n           [-S ctl_path] [-W host:port] [-w local_tun[:remote_tun]]\n           destination [command [argument ...]]\n       ssh [-Q query_option]';
const LETTERS = 'p:i:l:L:R:D:o:NTtfvqAaXxYCnGJ:F:46E:gkMS:b:c:e:m:O:W:';

/** Without -t the far end has no terminal: no colours, no progress bars. */
const plain = (writer: Writer): Writer => ({
  isTty: false,
  write: (data) => writer.write(data),
  drain: () => writer.drain(),
  close: () => undefined
});

/** -L [bind:]port:host:hostport. Returns the ways to close them; throws when -o ExitOnForwardFailure=yes asks for it. */
function forward(p: Proc, remote: Host, specs: string[], strict: boolean): (() => void)[] {
  return specs.flatMap((spec) => {
    const match = /^(?:(\[[^\]]*\]|[^:\s]*)[:\s])?(\d+)[:\s](\[[^\]]+\]|[^:]+):(\d+)$/.exec(spec.trim());
    if (!match) throw new Fatal(`Bad local forwarding specification '${spec}'`, 255, false);
    const [, , port, host, hostPort] = match;
    const close = listen(p.host, Number(port), async (call) => {
      const url = new URL(call.url);
      url.protocol = 'http:';
      url.hostname = host === '0.0.0.0' ? 'localhost' : host.replace(/^\[|\]$/g, '');
      url.port = hostPort;
      const { answer } = await request(remote, { ...call, url: url.href }).then(
        (response) => ({ answer: response }),
        (error: unknown) => {
          p.stderr.write(`channel 3: open failed: connect failed: Connection refused\n`);
          throw error;
        }
      );
      return answer;
    });
    if (close) return [close];
    p.err(
      `bind [127.0.0.1]:${port}: Address already in use\nchannel_setup_fwd_listener_tcpip: cannot listen to port: ${port}\nCould not request local forwarding.\n`
    );
    if (strict) throw new Fatal('Error: remote port forwarding failed for listen port', 255, false);
    return [];
  });
}

export const ssh: Program = async (p) => {
  if (p.args[0] === '-V') return p.err(`${versionText(p.host)}\n`);
  // Options may stand on both sides of the destination: "ssh root@1.2.3.4 -p 22 -i key".
  const first = options(p, LETTERS, {}, { stopAtFirst: true, status: 255 });
  const [destination, ...after] = first.rest;
  if (!destination) throw new Fatal(USAGE, 255, false);
  const second = options(p, LETTERS, {}, { stopAtFirst: true, status: 255, args: after });
  const opts = { ...first.opts, ...second.opts };
  const every = (name: string): string[] => [...(first.all[name] ?? []), ...(second.all[name] ?? [])];
  const login = {
    port: opts.p,
    user: opts.l,
    file: opts.F,
    identities: every('i'),
    options: every('o'),
    verbose: Boolean(opts.v)
  };
  const target = await targetFor(p, destination, login);
  if (opts.G)
    return p.line(
      `host ${target.alias}\nuser ${target.user}\nhostname ${target.host}\nport ${target.port}\n${target.identities.map((i) => `identityfile ${i.path}`).join('\n')}`
    );
  const command = second.rest.join(' ') || target.config.remotecommand?.[0] || '';
  const remote = await connect(p, target, { ...login, command });
  // An account that was made on the machine, not the login it came with.
  const account = target.user === remote.user ? undefined : remote.accounts.user(target.user);

  const { whenDown, interact } = await import('../interactive');
  let dropped = false;
  let left = false;
  const connection = new Job(p.argv.join(' '), p.job);
  const off = whenDown(remote, () => {
    dropped = true;
    connection.kill(SIGNALS.KILL);
  });
  const { config } = target;
  const forwards = forward(
    p,
    remote,
    [...every('L'), ...(config.localforward ?? [])],
    /^yes$/i.test(config.exitonforwardfailure?.[0] ?? '')
  );
  const finish = (): void => {
    off();
    forwards.forEach((close) => close());
    connection.kill(SIGNALS.HUP);
  };

  const trip = roundTrip(p.host, target.host);
  const tty = p.tty && p.stdin.isTty ? p.tty : null;
  const before = tty?.lag ?? 0;
  const wantsTty = Boolean(opts.t) || /^(yes|force)$/i.test(config.requesttty?.[0] ?? '');
  if (opts.f) {
    if (!command && !opts.N) {
      finish();
      throw new Fatal('Cannot fork into background without a command to execute.', 255, false);
    }
    // The tunnel outlives this command but not the window it was started from.
    const tunnel = new Job(p.argv.join(' '));
    p.host.addProcess({ command: p.argv.join(' '), job: tunnel, state: 'Ss' });
    const down = whenDown(remote, () => tunnel.kill(SIGNALS.HUP));
    void tunnel.killed.catch(() => {
      down();
      forwards.forEach((close) => close());
    });
    off();
    if (command) void run(p, remote, command, tunnel, false, account).catch(() => undefined);
    return 0;
  }
  try {
    if (opts.N) {
      await connection.sleep(2 ** 31 - 1);
      return 0;
    }
    if (command) {
      if (tty && wantsTty) tty.lag += trip;
      return await run(p, remote, command, connection, wantsTty, account);
    }
    if (!tty) {
      p.err('Pseudo-terminal will not be allocated because stdin is not a terminal.\n');
      return await run(p, remote, await p.stdin.text(), connection, false, account);
    }
    const { welcome } = await import('../welcome');
    const { restoreMux } = await import('./mux-restore');
    await restoreMux(remote);
    if (isPodProxy(target)) p.out(`-- RUNPOD.IO --\nEnjoy your Pod #${remote.machineId} ^_^\n\n`);
    p.out(await welcome(remote));
    // OpenSSH holds back a "~" typed right after Enter: "~." hangs up whatever the machine is doing, "~~" is one "~".
    let fresh = true;
    let held = false;
    tty.intercept = (data) => {
      if (held) {
        held = false;
        if (data === '.') {
          left = true;
          p.err('~.\n');
          connection.kill(SIGNALS.KILL);
          return '';
        }
        fresh = false;
        return data === '~' ? data : `~${data}`;
      }
      held = fresh && data === '~';
      if (held) return '';
      fresh = /[\r\n]$/.test(data);
      return data;
    };
    tty.lag += trip;
    const status = await connection.race(
      interact(remote, tty, {
        parent: connection,
        login: true,
        ...(account && { user: account.name, cwd: account.home }),
        env: {
          ...(await loginEnvironment(remote)),
          SSH_CONNECTION: `100.64.0.23 51812 ${target.host} 22`,
          SSH_CLIENT: '100.64.0.23 51812 22',
          SSH_TTY: `/dev/${tty.name}`
        }
      })
    );
    if (!opts.q) p.err(`Connection to ${target.host} closed.\n`);
    return status;
  } catch (error) {
    if (!dropped && !left) throw error;
    tty?.recover();
    if (tty?.column) p.out('\n');
    p.err(left ? `Connection to ${target.host} closed.\n` : 'client_loop: send disconnect: Broken pipe\n');
    return 255;
  } finally {
    if (tty) {
      tty.lag = before;
      tty.intercept = undefined;
    }
    finish();
  }
};

/** One command line on the machine, its output here. */
async function run(
  p: Proc,
  remote: Host,
  command: string,
  connection: Job,
  wantsTty: boolean,
  account?: { name: string; home: string }
): Promise<number> {
  const { Shell } = await import('../lang/shell');
  const { parse } = await import('../lang/parser');
  const shell = new Shell(remote, {
    cwd: account?.home ?? remote.home,
    ...(account && { user: account.name }),
    env: await loginEnvironment(remote),
    tty: wantsTty ? p.tty : null,
    size: { cols: p.cols, rows: p.rows }
  });
  const io = {
    stdin: p.stdin.isTty && !wantsTty ? new TextReader('') : p.stdin,
    stdout: wantsTty ? p.stdout : plain(p.stdout),
    stderr: wantsTty ? p.stderr : plain(p.stderr)
  };
  remote.jobs.add(connection);
  try {
    return await connection.race(shell.isolated(parse(command), io, connection));
  } finally {
    remote.jobs.delete(connection);
  }
}

/** Types a password for ssh, scp and rsync: -p password, -f file, -e from $SSHPASS. */
export const sshpass: Program = async (p) => {
  const { opts, rest } = options(p, 'p:f:d:eP:vhV', {}, { stopAtFirst: true });
  if (!rest.length || opts.h)
    throw new Fatal(
      'Usage: sshpass [-f|-d|-p|-e] [-hV] command parameters\n   -f filename   Take password to use from file\n   -p password   Provide password as argument (security unwise)\n   -e            Password is passed as env-var "SSHPASS"',
      rest.length ? 0 : 1,
      false
    );
  const password =
    typeof opts.p === 'string'
      ? opts.p
      : typeof opts.f === 'string'
        ? (await p.fs.readText(p.path(opts.f))).split('\n')[0]
        : opts.e
          ? p.env.SSHPASS
          : (await p.stdin.text()).split('\n')[0];
  if (password === undefined)
    throw new Fatal('SSHPASS: -e option given but SSHPASS environment variable not set', 3);
  const status = await p.exec(rest, { env: { ...p.env, [SSHPASS]: password } });
  return status === 255 ? 5 : status;
};

export const sshCopyId: Program = async (p) => {
  const { opts, all, rest } = options(p, 'i:p:fnso:F:t:x', {});
  if (!rest[0])
    throw new Fatal(
      `Usage: ${p.argv[0]} [-h|-?|-f|-n|-s|-x] [-i [identity_file]] [-t target_path] [-F ssh_config] [[-o ssh_option] ...] [user@]hostname`,
      1,
      false
    );
  const say = (text: string): void => p.err(`${p.argv[0]}: INFO: ${text}\n`);
  let file = '';
  const candidates =
    typeof opts.i === 'string'
      ? [opts.i]
      : ['id_ed25519', 'id_ecdsa', 'id_rsa'].map((n) => `${p.host.home}/.ssh/${n}`);
  for (const name of candidates)
    if (!file && (await p.fs.exists(p.path(`${fromHome(p, name).replace(/\.pub$/, '')}.pub`))))
      file = name.replace(/\.pub$/, '');
  const lines = file
    ? [(await p.fs.readText(p.path(`${fromHome(p, file)}.pub`))).trim()]
    : typeof opts.i === 'string'
      ? []
      : (agentOf(p)?.keys ?? []).map(publicLine);
  if (typeof opts.i === 'string' && !lines.length)
    throw new Fatal(
      `\n${p.argv[0]}: ERROR: failed to open ID file '${opts.i.replace(/\.pub$/, '')}.pub': No such file`,
      1,
      false
    );
  if (!lines.length) throw new Fatal(`\n${p.argv[0]}: ERROR: No identities found`, 1, false);
  say(`Source of key(s) to be installed: "${file ? `${file}.pub` : '(ssh-add -L)'}"`);
  say('attempting to log in with the new key(s), to filter out any that are already installed');

  // The machines take no passwords, so a new key can only be added over one that already works.
  const login = { port: opts.p, file: opts.F, options: all.o };
  const target = await targetFor(p, rest[0], login);
  const remote = await connect(p, target, login);
  const path = `${remote.home}/.ssh/authorized_keys`;
  const before = await remote.fs.readText(path).catch(() => '');
  const fresh = lines.filter((line) => !before.includes(line.split(/\s+/)[1]));
  if (!fresh.length || opts.n) {
    if (opts.n)
      return p.line(
        `=-=-=-=-=-=-=-=\nWould have added the following key(s):\n\n${lines.join('\n')}\n=-=-=-=-=-=-=-=`
      );
    return p.err(
      `\n${p.argv[0]}: WARNING: All keys were skipped because they already exist on the remote system.\n\t\t(if you think this is a mistake, you may want to use -f option)\n\n`
    );
  }
  say(
    `${fresh.length} key(s) remain to be installed -- if you are prompted now it is to install the new keys`
  );
  await remote.fs.mkdir(`${remote.home}/.ssh`, { parents: true });
  await remote.fs.append(path, `${before && !before.endsWith('\n') ? '\n' : ''}${fresh.join('\n')}\n`);
  p.line(
    `\nNumber of key(s) added: ${fresh.length}\n\nNow try logging into the machine, with: "ssh ${opts.p ? `-p ${String(opts.p)} ` : ''}'${rest[0]}'"\nand check to make sure that only the key(s) you wanted were added.\n`
  );
};
