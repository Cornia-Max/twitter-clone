import { beforeEach, describe, expect, it } from 'vitest';
import { bus } from '@/kernel/bus';
import { forgetHosts, getHost } from '../../host/host';
import { testShell, testTerminal } from '../../harness';
import { aptSize } from './apt';
import { BOOTSTRAP, distance, pythonPackages, termuxRepo } from './repo';

const phone = (answers: string[] = []): ReturnType<typeof testShell> =>
  testShell({ volume: 'phone', answers });

beforeEach(async () => {
  const host = getHost({ volume: 'phone', user: '', host: '' });
  host.update((r) => void Object.assign(r, { packages: {}, manual: [], aptUpdated: false }));
  await phone().$('rm -rf ~/storage /data/data/com.termux/cache/apt');
  forgetHosts();
});

describe('the package index', () => {
  it('knows every package of the first start and what each of them needs', async () => {
    const { find } = await termuxRepo();
    for (const [name, version] of Object.entries(BOOTSTRAP)) {
      const entry = find(name);
      expect(entry?.version, name).toBe(version);
      for (const need of entry?.needs ?? [])
        expect(find(need)?.name ?? '' in BOOTSTRAP, `${name}: ${need}`).toBeTruthy();
    }
  });
  it('writes sizes as apt does', () =>
    expect([968_048, 4_901_000, 12_345_678, 512, 64_000].map(aptSize)).toEqual([
      '968 kB',
      '4,901 kB',
      '12.3 MB',
      '512 B',
      '64.0 kB'
    ]));
  it('measures typing mistakes', () => expect(distance('pyhton', 'python')).toBe(2));
});

describe('commands that are not there', () => {
  it('names the package', async () => {
    const { $ } = phone();
    expect(await $('ssh')).toEqual({
      out: '',
      err: 'The program ssh is not installed. Install it by executing:\n pkg install openssh\n',
      status: 127
    });
    expect((await $('clang')).err).toContain(' pkg install clang\n');
    expect((await $('sl')).err).toContain(' pkg install sl\n');
    expect((await $('gti')).err).toMatch(
      /^No command gti found, did you mean:\n( Command \S+ in package \S+\n)+$/
    );
    expect((await $('systemctl')).status).toBe(127);
    expect((await $('apt-frobnicate-everything')).err).toBe('apt-frobnicate-everything: command not found\n');
  });
});

describe('pkg', () => {
  it('installs with everything that belongs to it, asking first', async () => {
    const no = await phone(['n']).$('pkg install openssh');
    expect(no.out).toContain('The following additional packages will be installed:\n  krb5');
    expect(no.out).toContain('of additional disk space will be used.');
    expect(no.err).toContain('Abort.');
    const { $ } = phone(['']);
    const yes = await $('pkg install openssh');
    expect(yes.status).toBe(0);
    expect(yes.out).toMatch(/Setting up openssh \(\d/);
    expect(yes.out).toContain('Generating public/private ed25519 key pair.');
    expect((await $('ssh -V')).err).toMatch(/^OpenSSH_\d+\.\d+p\d+, OpenSSL \d/);
    expect((await $('stat -c %a ~/.ssh')).out).toBe('700\n');
    expect((await $('pkg install openssh')).out).toContain('openssh is already the newest version');
  });

  it('takes back what nothing needs any more', async () => {
    const { $ } = phone();
    await $('pkg install -y tree htop');
    expect((await $('apt list --installed 2>/dev/null | grep -c ^htop/')).out).toBe('1\n');
    await $('apt remove -y htop');
    expect((await $('htop')).err).toContain('pkg install htop');
    expect((await $('pkg uninstall bash')).err).toContain('essential packages will be removed');
  });

  it('sends whoever asks pip for PyTorch to the one Termux has', async () => {
    getHost({ volume: 'phone', user: '', host: '' }).update((r) => {
      Object.assign(r.packages, { python: '3.14.11', 'python-pip': '26.0' });
    });
    const { $ } = phone();
    const { err, out, status } = await $('pip install torch');
    expect(status).toBe(1);
    expect(`${out}${err}`).toContain('No matching distribution found for torch');
    expect(`${out}${err}`).toContain('pkg install python-torch');
  });

  it('brings the packages of Python into Python', async () => {
    const { $ } = phone();
    await $('pkg install -y python');
    expect((await $('pip list')).out).not.toContain('numpy');
    await $('pkg install -y python-scipy');
    expect((await $('pip list')).out).toMatch(/^numpy +\d+\.\d+\.\d+\n/m);
    expect((await $('pip list')).out).toMatch(/^scipy +\d+\.\d+\.\d+\n/m);
    expect((await $('pip install numpy')).out).toContain('Requirement already satisfied: numpy');
    await $('pip uninstall -y numpy');
    expect((await $('pip list')).out).not.toContain('numpy');
    await $('apt reinstall -y python-numpy');
    expect((await $('pip list')).out).toContain('numpy');
    await $('pkg uninstall -y python-numpy');
    expect((await $('pip list')).out).not.toMatch(/numpy|scipy/);
  }, 90_000); // It waits as long as the downloads take.
  it('knows which of them are called otherwise', () =>
    expect(
      pythonPackages({
        'python-crc32c': '2.9.post0+really2.8',
        'python-rpds-py': '2026.11.1',
        matplotlib: '3.11.2-2',
        'python-numpy-static': '2.5.5',
        'python-tkinter': '9.1.0-1',
        python: '3.14.11'
      })
    ).toEqual({ crc32c: '2.8', 'rpds-py': '2026.11.1', matplotlib: '3.11.2' }));

  it('refuses names nobody knows', async () =>
    expect((await phone().$('pkg install no-such-thing')).err).toBe(
      'E: Unable to locate package no-such-thing\n'
    ));
});

describe('the phone', () => {
  it('links the shared storage only once the player allows it', async () => {
    const { $ } = phone();
    let asked = 0;
    let granted = false;
    const off = bus.on('termux.askStorage', ({ id }) => {
      asked++;
      bus.emit('termux.storageAnswer', { id, granted });
    });
    await $('termux-setup-storage');
    expect((await $('ls ~/storage')).status).toBe(2);
    granted = true;
    await $('termux-setup-storage');
    await expect
      .poll(async () => (await $('readlink ~/storage/downloads')).out)
      .toBe('/storage/emulated/0/Download\n');
    off();
    expect(asked).toBe(2);
  });

  it('greets, shortens long paths in the prompt and says how a session ended', async () => {
    const { type, shows } = testTerminal({ volume: 'phone', cols: 50, rows: 40 });
    expect(await shows('~ $')).toContain('Subscribing to additional repos:');
    type('mkdir -p a/b/c && cd a/b/c\r');
    await shows('~/.../b/c $');
    type('exit 3\r');
    await shows('[Process completed (code 3) - press Enter]');
  });

  it('keeps the window of a killed shell and starts without your files in failsafe mode', async () => {
    await phone().$('echo "exit 9" > ~/.bashrc');
    const { terminals } = await import('../../session');
    const options = { volume: 'phone', cwd: '~', user: '', host: '', failsafe: true };
    const session = terminals.open(options);
    let seen = '';
    session.attach({ cols: 60, rows: 20, write: (text) => (seen += text) });
    await expect.poll(() => seen).toContain(':/data/data/com.termux/files/home $ ');
    await phone().$('rm ~/.bashrc');
    (session as unknown as { kill: () => void }).kill();
    await expect.poll(() => seen).toContain('[Process completed (signal 9) - press Enter]');
    expect([session.status, session.exitCode]).toEqual(['exited', 137]);
  });

  it('switches mirrors through a menu', async () => {
    const { type, shows } = testTerminal({ volume: 'phone', cols: 100, rows: 40 });
    await shows('~ $');
    type('termux-change-repo\r');
    await shows('Do you want to choose a mirror group');
    type('\r');
    await shows('Mirrors in Europe');
    type('\x1b[B\x1b[B\x1b[B\r');
    expect(await shows(/Picking mirror: \(\d+\)/)).toContain('etc/termux/mirrors/europe/');
  });
});
