import { beforeEach, describe, expect, it } from 'vitest';
import { bus } from '@/kernel/bus';
import { hash } from '@/kernel/rng';
import { provide } from '@/kernel/services';
import { PERSONAL } from '@/contracts/runtime';
import { forgetHosts, getHost } from '../../host/host';
import { testShell, testTerminal } from '../../harness';
import { fingerprint, parsePublic, publicLine, readPrivate } from './keys';
import type { NetService } from '@/contracts/web';
import type { CloudService, ComputeService, Machine } from '@/contracts/compute';

/** Made with python-cryptography: an Ed25519 key under the passphrase "secret", and its public half. */
const LOCKED = `-----BEGIN OPENSSH PRIVATE KEY-----
b3BlbnNzaC1rZXktdjEAAAAACmFlczI1Ni1jdHIAAAAGYmNyeXB0AAAAGAAAABDu
5MKGC0KIzzajiNpVXU6OAAAAEAAAAAEAAAAzAAAAC3NzaC1lZDI1NTE5AAAAIBKF
4FQDLVfinxt2FWlr49YTcKITdOulW3imay6UKxstAAAAkHpcpzmCjlI8SyC0NpPc
e0K85k6tm5oyy97lxNBT2CbKun1Rb+gaY6IRmpksh8dui02yE/EyF7d497Zmxo4G
xE2DvhySzkYOvm6r7Y+YTlszYqGE74vidCrcqjQ48azqRrFEJaeP6Lxy025lVDkS
Uc80S0LAAQc5zKOW1xVuUOs/N972AdL86r15MHkM6CzQsA==
-----END OPENSSH PRIVATE KEY-----
`;
const LOCKED_PUBLIC = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIBKF4FQDLVfinxt2FWlr49YTcKITdOulW3imay6UKxst';

const HOME = '/data/data/com.termux/files/home';
let machine: Machine;
let keys: string[];

const phone = (answers: string[] = []): ReturnType<typeof testShell> =>
  testShell({ volume: 'phone', answers });

beforeEach(async () => {
  forgetHosts();
  keys = [];
  machine = {
    id: 'm1',
    name: 'trainer',
    kind: 'pod',
    status: 'running',
    provider: 'spheron',
    volume: `disk-${Math.random()}`,
    ssh: { host: '203.0.113.7', port: 22, user: 'ubuntu' },
    regionId: 'eu',
    vm: { os: 'Ubuntu Server 22.04' },
    gpuCount: 0,
    load: []
  } as unknown as Machine;
  provide('compute', {
    machines: () => [machine],
    machine: (id: string) => (id === machine.id ? machine : undefined),
    regions: () => [{ id: 'eu', lat: 50.1, lon: 8.7 }],
    sku: () => undefined
  } as unknown as ComputeService);
  provide('cloud', {
    acceptsKey: (_: string, key: string) => keys.some((k) => k.split(' ')[1] === key.split(' ')[1])
  } as unknown as CloudService);
  getHost({ volume: 'phone', user: '', host: '' }).update(
    (r) => void (r.packages = { openssh: '10.6p2-2', rsync: '3.5.0' })
  );
  await phone().$(`rm -rf ${HOME}/.ssh`);
});

describe('key files', () => {
  it('opens a key somebody else locked, and only with its passphrase', async () => {
    const file = readPrivate(LOCKED);
    expect(file?.encrypted).toBe(true);
    expect(await file?.unlock('wrong')).toBeNull();
    const key = await file?.unlock('secret');
    expect(key && publicLine(key).trim()).toBe(LOCKED_PUBLIC);
  });

  it('writes pairs that belong together, readable without the .pub file', async () => {
    const { $ } = phone();
    const made = await $('ssh-keygen -t ed25519 -N "" -f ~/key -C me');
    expect(made.out).toContain('Your identification has been saved in');
    expect(made.out).toContain('+--[ED25519 256]--+');
    const print = await fingerprint(parsePublic((await $('cat ~/key.pub')).out)?.blob ?? new Uint8Array());
    expect(made.out).toContain(`${print} me`);
    expect((await $('rm ~/key.pub; ssh-keygen -y -f ~/key')).out).toMatch(/^ssh-ed25519 AAAAC3Nza\S+ me\n$/);
    expect((await $('stat -c %a ~/key')).out).toBe('600\n');
  });
});

describe('ssh', () => {
  const login = 'ssh -o StrictHostKeyChecking=accept-new ubuntu@203.0.113.7';

  it('lets in a key the machine knows and nobody else', async () => {
    const { $ } = phone();
    await $('ssh-keygen -q -t ed25519 -N "" -f ~/.ssh/id_ed25519');
    expect((await $(`${login} whoami`)).err).toContain('ubuntu@203.0.113.7: Permission denied (publickey).');
    keys.push((await $('cat ~/.ssh/id_ed25519.pub')).out);
    expect(await $(`${login} whoami`)).toEqual({ out: 'ubuntu\n', err: '', status: 0 });
    expect((await $('chmod 644 ~/.ssh/id_ed25519; ' + login + ' whoami')).err).toContain(
      'UNPROTECTED PRIVATE KEY'
    );
  });

  it('takes host, user and key from ~/.ssh/config and asks for the passphrase', async () => {
    const { $ } = phone(['nope', 'open sesame']);
    await $('ssh-keygen -q -t ed25519 -N "open sesame" -f ~/.ssh/gpu');
    keys.push((await $('cat ~/.ssh/gpu.pub')).out);
    await $(
      'printf "Host gpu\\n  HostName 203.0.113.7\\n  User ubuntu\\n  IdentityFile ~/.ssh/gpu\\n  StrictHostKeyChecking accept-new\\n" > ~/.ssh/config'
    );
    expect((await $('ssh gpu hostname')).out).toBe('trainer\n');
  });

  it('uses the agent, which asks for the passphrase once', async () => {
    const { $ } = phone(['open sesame']);
    await $('ssh-keygen -q -t ed25519 -N "open sesame" -f ~/.ssh/gpu');
    keys.push((await $('cat ~/.ssh/gpu.pub')).out);
    const { out, err } = await $(
      `eval "$(ssh-agent -s)"; ssh-add ~/.ssh/gpu; ssh-add -l; ${login} whoami; ssh-agent -k`
    );
    expect(err).toContain('Identity added: ');
    expect(out).toMatch(/Agent pid \d+\n256 SHA256:\S+ \S+ \(ED25519\)\nubuntu\n/);
  });

  it('goes through RunPod’s proxy with the login from the console', async () => {
    const { $ } = phone();
    await $('ssh-keygen -q -t ed25519 -N "" -f ~/.ssh/id_ed25519');
    keys.push((await $('cat ~/.ssh/id_ed25519.pub')).out);
    Object.assign(machine, { provider: 'runpod', vm: undefined, ssh: { ...machine.ssh, user: 'root' } });
    const door = `m1-${hash('proxy:m1').toString(16).padStart(8, '0')}@ssh.runpod.io`;
    provide('net', {
      isUp: () => true,
      fetch: () => Promise.reject(new Error('offline'))
    } as unknown as NetService);
    expect((await $(`ssh -o StrictHostKeyChecking=no ${door} whoami`)).out).toBe('root\n');
    expect((await $('ssh m1-00000000@ssh.runpod.io')).err).toContain('Permission denied (publickey).');
    expect((await $(`scp -o StrictHostKeyChecking=no ~/.ssh/id_ed25519.pub ${door}:`)).err).toContain(
      'scp: Connection closed'
    );
  });

  it('lets somebody in with a password once the machine allows it, shows them there, and shuts again', async () => {
    const owner = phone();
    await owner.$('ssh-keygen -q -t ed25519 -N "" -f ~/.ssh/id_ed25519');
    keys.push((await owner.$('cat ~/.ssh/id_ed25519.pub')).out);
    await owner.$(
      `${login} "sudo useradd -m -s /bin/bash imke; echo 'imke:tide-table-88' | sudo chpasswd; sudo sed -i -E 's/^#?PasswordAuthentication .*/PasswordAuthentication yes/' /etc/ssh/sshd_config; grep Pass /etc/ssh/sshd_config"`
    );
    const theirs = login.replace('ubuntu@', 'imke@');
    const { $ } = testShell({ volume: `${PERSONAL}imke-${Math.random()}` });
    expect((await $(`sshpass -p wrong ${theirs} whoami`)).err).toContain('Permission denied');
    expect((await $(`sshpass -p tide-table-88 ${theirs} "whoami; echo hi > note"`)).out).toBe('imke\n');
    const seen = (await owner.$(`${login} "last; sudo cat /var/log/auth.log; sudo cat /home/imke/note"`)).out;
    expect(seen).toMatch(/imke +pts/);
    expect(seen).toContain('Failed password for imke');
    expect(seen).toContain('Accepted password for imke');
    expect(seen).toContain('hi\n');
    await owner.$(`${login} sudo userdel imke`);
    expect((await $(`sshpass -p tide-table-88 ${theirs} whoami`)).status).not.toBe(0);
  });

  it('is refused while the machine starts and waits in vain for one that is gone', async () => {
    const { $ } = phone();
    machine.status = 'provisioning' as Machine['status'];
    expect((await $('ssh ubuntu@203.0.113.7')).err).toBe(
      'ssh: connect to host 203.0.113.7 port 22: Connection refused\n'
    );
    machine.status = 'terminated';
    expect((await $('ssh -o ConnectTimeout=1 ubuntu@203.0.113.7')).err).toBe(
      'ssh: connect to host 203.0.113.7 port 22: Connection timed out\n'
    );
  });

  it('warns about a machine that is not the one it used to be', async () => {
    const { $ } = phone();
    await $(`mkdir -p ~/.ssh; echo "203.0.113.7 ssh-ed25519 AAAA" > ~/.ssh/known_hosts`);
    const { err, status } = await $('ssh ubuntu@203.0.113.7');
    expect(status).toBe(255);
    expect(err).toContain('REMOTE HOST IDENTIFICATION HAS CHANGED!');
    expect((await $('ssh-keygen -R 203.0.113.7')).out).toContain('found: line 1');
  });

  it('copies there and back', async () => {
    const { $ } = phone();
    await $('ssh-keygen -q -t ed25519 -N "" -f ~/.ssh/id_ed25519');
    keys.push((await $('cat ~/.ssh/id_ed25519.pub')).out);
    await $(`${login} true; echo hi > ~/a.txt; mkdir -p ~/d/e; echo deep > ~/d/e/f`);
    await $('scp ~/a.txt ubuntu@203.0.113.7:b.txt; scp -r ~/d ubuntu@203.0.113.7:');
    expect((await $(`${login} 'cat b.txt d/e/f'`)).out).toBe('hi\ndeep\n');
    await $('scp ubuntu@203.0.113.7:b.txt ~/c.txt; rsync -a ubuntu@203.0.113.7:d/ ~/copy/');
    expect((await $('cat ~/c.txt ~/copy/e/f')).out).toBe('hi\ndeep\n');
    const sftp = phone(['cd d/e', 'get f got.txt', 'put a.txt', 'ls', 'bye']);
    expect((await sftp.$('cd ~; sftp ubuntu@203.0.113.7; cat got.txt')).out).toMatch(
      /a\.txt\s+f[\s\S]*deep\n$/
    );
  });
});

describe('a connection in a window', () => {
  it('asks about the host, ends with "Broken pipe" and gives the prompt back', async () => {
    const { $ } = phone();
    await $('ssh-keygen -q -t ed25519 -N "" -f ~/.ssh/id_ed25519');
    keys.push((await $('cat ~/.ssh/id_ed25519.pub')).out);
    const { type, shows } = testTerminal({ volume: 'phone', cols: 58, rows: 40 });
    await shows('~ $');
    type('ssh ubuntu@203.0.113.7\r');
    await shows('Are you sure you want to continue connecting (yes/no');
    type('yes\r');
    await shows('ubuntu@trainer:~$');
    type('sleep 100\r');
    await new Promise((resolve) => setTimeout(resolve, 100));
    machine.status = 'terminated';
    bus.emit('machine.status', { machine, from: 'running' } as never);
    expect(await shows(/Broken pipe\n[\s\S]*~ \$/)).toContain('client_loop: send disconnect: Broken pipe');
  });
});
