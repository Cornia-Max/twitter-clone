import { describe, expect, it, vi } from 'vitest';
import { clock } from '@/kernel/clock';
import { provide } from '@/kernel/services';
import { mirror } from '@/mirror';
import { endLogs, noteLogs } from '../host/cut-off';
import { getHost } from '../host/host';
import { tickServers } from '../host/schedule';
import { openShell } from '../index';
import type { ComputeService, Machine } from '@/contracts/compute';
import type { NetService } from '@/contracts/web';

let count = 0;
/** A rented eight-GPU Ubuntu server and somebody who has logged in on it. */
function server(): { $: (line: string) => Promise<string>; machine: Machine } {
  const id = `srv${++count}`;
  const machine = {
    id,
    name: 'b300-sxm6-8x-abc',
    kind: 'pod',
    provider: 'spheron',
    skuId: 'b300-sxm',
    regionId: 'fi',
    gpuCount: 8,
    vcpus: 240,
    ramGb: 2040,
    diskGb: 500,
    volume: `vm_${id}`,
    status: 'running',
    createdAt: clock.now() - 60_000,
    startedAt: clock.now() - 60_000,
    load: [],
    ports: [],
    ssh: { user: 'shadeform', host: '203.0.113.5', port: 22 },
    image: 'ubuntu-24.04-cuda-13.0',
    vm: {
      operator: 'x',
      cluster: 'Finland 3',
      os: 'Ubuntu 24.04 + CUDA 13.0 Open',
      canStop: true,
      canRestart: true,
      minimumMinutes: 20,
      bareMetal: false
    }
  } as unknown as Machine;
  provide('compute', {
    machine: () => machine,
    machines: () => [machine],
    sku: () => ({
      id: 'b300-sxm',
      name: 'B300 SXM6',
      vendor: 'NVIDIA',
      vramGb: 288,
      tdpWatts: 1100,
      nvlink: true,
      year: 2025
    }),
    nvidiaSmi: () => '',
    telemetry: () => null,
    attach: () => ({ ok: true }),
    detach: () => undefined,
    series: () => []
  } as unknown as ComputeService);
  provide('net', {
    isUp: () => true,
    fetch: ({ url }: { url: string }) =>
      Promise.resolve(
        /dns\.google/.test(url)
          ? {
              status: 200,
              headers: {},
              body: JSON.stringify({
                Status: 0,
                Answer: [{ name: 'x', type: 1, TTL: 60, data: '93.184.216.34' }]
              })
            }
          : { status: 404, headers: {}, body: '' }
      )
  } as unknown as NetService);
  const shell = openShell({ machineId: id, volume: machine.volume, cwd: '~', user: 'shadeform', host: 'x' });
  return {
    machine,
    $: async (line) => {
      let text = '';
      await shell.run(line, {
        out: (t) => (text += t),
        err: (t) => (text += t),
        readLine: () => Promise.resolve(''),
        cols: 100,
        rows: 30
      });
      return text;
    }
  };
}

describe('users and rights', () => {
  it('makes users that own files and run commands', async () => {
    const { $ } = server();
    expect(
      await $("sudo useradd -m -s /bin/bash -G sudo ml && id -nG ml && sudo -u ml sh -c 'whoami; echo $HOME'")
    ).toBe('ml sudo\nml\n/home/ml\n');
    expect(await $('useradd nobodyelse; echo $?')).toMatch(/Permission denied|cannot lock[\s\S]*1\n$/);
    expect(await $('sudo install -d -o ml -g ml -m 750 /srv/x && stat -c "%U:%G %a" /srv/x')).toBe(
      'ml:ml 750\n'
    );
  });
});

describe('services', () => {
  it('starts what a unit file says, keeps its log and starts it again when it dies', async () => {
    const { $, machine } = server();
    await $(`sudo tee /etc/systemd/system/beat.service >/dev/null <<'E'
[Unit]
Description=Beat
[Service]
ExecStart=/bin/bash -c 'echo up; sleep 1000'
Restart=always
RestartSec=1
[Install]
WantedBy=multi-user.target
E`);
    expect(await $('systemctl is-active beat')).toBe('inactive\n');
    expect(await $('sudo systemctl daemon-reload && sudo systemctl enable --now beat')).toContain(
      'Created symlink /etc/systemd/system/multi-user.target.wants/beat.service'
    );
    expect(await $('systemctl is-active beat; systemctl is-enabled beat')).toBe('active\nenabled\n');
    expect(await $('journalctl -u beat --no-pager')).toMatch(/Started beat\.service - Beat\.\n.*up\n/);
    const host = getHost({ machineId: machine.id, volume: machine.volume, user: 'shadeform', host: 'x' });
    expect(host.units.state('beat.service').active).toBe('active');
    expect(await $('sudo systemctl stop beat; systemctl is-active beat; echo $?')).toBe('inactive\n3\n');
    expect(await $('sudo systemctl start nothing')).toBe(
      'Failed to start nothing.service: Unit nothing.service not found.\n'
    );
  });

  it('runs a line of the crontab when its minute comes', async () => {
    const { $ } = server();
    await $(`echo '* * * * * echo tick >> /tmp/cron.log' | crontab -`);
    tickServers();
    clock.advance(61_000);
    tickServers();
    await new Promise((done) => setTimeout(done, 300));
    expect(await $('cat /tmp/cron.log')).toContain('tick\n');
  });
});

describe('cloud-init', () => {
  it('writes files and runs commands as root, and says how it ended', async () => {
    const { $ } = server();
    await $(`sudo tee /var/lib/cloud/instance/user-data.txt >/dev/null <<'E'
#cloud-config
write_files:
  - path: /opt/a/run.sh
    permissions: '0755'
    content: |
      #!/bin/bash
      echo "run by $(whoami)"
runcmd:
  - [mkdir, -p, /data]
  - /opt/a/run.sh > /data/out
E`);
    const text = await $(
      'sudo cloud-init init; sudo cloud-init modules --mode=final; cat /data/out; stat -c %a /opt/a/run.sh; cloud-init status'
    );
    expect(text).toMatch(/run by root\n755\nstatus: done\n$/);
  });
  it('stops at the first error of a script with set -e', async () => {
    const { $ } = server();
    await $(
      `printf '#!/bin/bash\\nset -e\\necho one\\nfalse\\necho two\\n' | sudo tee /var/lib/cloud/instance/user-data.txt >/dev/null`
    );
    const text = await $(
      'sudo cloud-init init; sudo cloud-init modules --mode=final; echo "st $?"; cloud-init status'
    );
    expect(text).toContain('one\n');
    expect(text).not.toContain('two\n');
    expect(text).toMatch(/st 1\nstatus: error\n$/);
  });
});

describe('make', () => {
  it('follows a Makefile and does nothing twice', async () => {
    const { $ } = server();
    await $('sudo apt-get install -y make');
    await $(
      `printf 'N := a b\\nall: $(addsuffix .txt,$(N))\\n%%.txt:\\n\\techo $* > $@\\nbad:\\n\\t@exit 3\\n' > Makefile`
    );
    expect(await $('make')).toBe('echo a > a.txt\necho b > b.txt\n');
    expect(await $('make; cat a.txt b.txt')).toBe("make: Nothing to be done for 'all'.\na\nb\n");
    expect(await $('make bad; echo $?')).toBe('make: *** [Makefile:6: bad] Error 3\n2\n');
    expect(await $('make nope; echo $?')).toBe("make: *** No rule to make target 'nope'.  Stop.\n2\n");
  });
});

describe('packages', () => {
  it('knows what is there and what does not exist', async () => {
    const { $ } = server();
    expect(await $('sudo apt-get install -y no-such-thing-at-all; echo $?')).toMatch(
      /E: Unable to locate package no-such-thing-at-all\n100\n$/
    );
    expect(await $('apt-get install -y jq; echo $?')).toMatch(/are you root\?\n100\n$/);
    await $('sudo apt-get install -y ripgrep >/dev/null');
    expect(await $('dpkg -s ripgrep | head -2; dpkg -l ripgrep | tail -1 | cut -c1-11')).toBe(
      'Package: ripgrep\nStatus: install ok installed\nii  ripgrep\n'
    );
  });
  it('brings packages of Python into Python, some of them from the start', async () => {
    const { $ } = server();
    const has = async (): Promise<string> => await $('pip list');
    expect(await has()).toMatch(/^pyyaml +6\.0\.1\n/m);
    expect(await has()).not.toContain('numpy');
    await $('sudo apt-get update && sudo apt-get install -y python3-numpy python3-dotenv');
    expect(await has()).toMatch(/^numpy +1\.26\.4\n(.*\n)*python-dotenv +1\.0\.1\n/m);
    await $('sudo apt-get remove -y python3-numpy');
    expect(await has()).not.toContain('numpy');
    await $('sudo apt-get install -y python3-pandas');
    expect(await has()).toMatch(/^numpy +1\.26\.4\n(.*\n)*pandas +2\.1\.4\n/m);
  });
  it('brings the commands of a package under its old name too', async () => {
    const { $ } = server();
    await $('sudo apt-get install -y dnsutils >/dev/null');
    expect(await $('command -v dig nslookup')).toBe('/usr/bin/dig\n/usr/bin/nslookup\n');
  });
  it('whois answers from the public register', async () => {
    const createdAt = Date.UTC(2020, 0, 2);
    const facts = { registrar: 'Gandi SAS', createdAt, nameservers: ['ns1.gandi.net'] };
    const register = vi
      .spyOn(mirror, 'domain')
      .mockImplementation((name) =>
        Promise.resolve(
          name === 'taken.org' ? { name, registered: true, ...facts } : { name, registered: false }
        )
      );
    const { $ } = server();
    await $('sudo apt-get install -y whois >/dev/null');
    expect(await $('whois taken.org | head -4')).toBe(
      '   Domain Name: TAKEN.ORG\n   Registrar: Gandi SAS\n   Creation Date: 2020-01-02T00:00:00Z\n   Name Server: NS1.GANDI.NET\n'
    );
    register.mockRestore();
  });
  it('says what a compiler cannot do here', async () => {
    const { $ } = server();
    await $('sudo apt-get install -y gcc >/dev/null; echo "int main(){}" > a.c');
    expect(await $('gcc a.c; echo $?')).toMatch(/cannot execute ‘cc1’[\s\S]*1\n$/);
  });
});

describe('checksums and archives', () => {
  it('gives the sums the real programs give', async () => {
    const { $ } = server();
    expect(await $('printf abc | b2sum')).toBe(
      'ba80a53f981c4d0d6a2797b69f12f6e94c212f14685ac4b74b12bb6fdbffa2d17d87c5392aab792dc252d5de4533cc9518d38aa8dbf1925ab92386edd4009923  -\n'
    );
    expect(await $('printf abc | cksum; printf abc | sha224sum; printf hello | base32')).toBe(
      '1219131554 3\n23097d223405d8228642a477bda255b32aadbce4bda0b3f7e36c9da7  -\nNBSWY3DP\n'
    );
  });
});

describe('files that are no text', () => {
  it('keeps every byte of an archive behind a script', async () => {
    const { $ } = server();
    await $(
      'mkdir d && head -c 5000 /dev/urandom > d/x && tar -czf d.tgz d && sha256sum d.tgz | cut -c1-64 > sum'
    );
    await $(`printf '#!/bin/sh\\nexit\\n__DATA__\\n' > all.run && cat d.tgz >> all.run`);
    const want = await $('cat sum');
    expect(await $(`tail -n +4 all.run | sha256sum | cut -c1-64`)).toBe(want);
    expect(await $(`sed '1,/^__DATA__$/d' all.run | sha256sum | cut -c1-64`)).toBe(want);
    expect(await $(`dd if=all.run bs=1 skip=24 2>/dev/null | sha256sum | cut -c1-64`)).toBe(want);
    expect(await $(`grep -abo __DATA__ all.run`)).toBe('15:__DATA__\n');
  });
  it('unpacks bzip2', async () => {
    const { $ } = server();
    expect(
      await $(
        `echo 'QlpoOTFBWSZTWb4bgeMAAAzRAYAQQAAiRICAAAggACEVGmaQgyYjJw1qwY4VHRsPi7kinChIXw3A8YA=' | base64 -d | bunzip2 | cut -c1-20`
      )
    ).toBe('hello hello hello\naaaaaaaaaaaaaaaaaaaa\n');
  });
});

describe('tmux', () => {
  it('runs a command in a window of its own, for the user who asked', async () => {
    const { $ } = server();
    expect(
      await $(`sudo tmux new-session -d -s job 'whoami > /tmp/who; sleep 100'; sleep 0.3; cat /tmp/who`)
    ).toBe('root\n');
    expect(
      await $('sudo tmux has-session -t job; echo $?; tmux has-session -t job 2>/dev/null; echo $?')
    ).toBe('0\n1\n');
    expect(await $(`tmux new -d -s short 'true'; sleep 0.3; tmux ls; echo $?`)).toMatch(
      /no server running on \/tmp\/tmux-1000\/default\n1\n$/
    );
  });
});

describe('what a normal user may do', () => {
  it('keeps the files of root to root, and gives everybody their own', async () => {
    const { $ } = server();
    expect(await $('echo x > /etc/mine; echo $?')).toMatch(/\/etc\/mine: Permission denied\n1\n$/);
    expect(await $('mkdir /opt/a; echo $?; cat /etc/shadow; echo $?')).toMatch(
      /cannot create directory '\/opt\/a': Permission denied\n1\ncat: \/etc\/shadow: Permission denied\n1\n$/
    );
    await $('sudo mkdir -p /opt/a && sudo chown $USER /opt/a');
    expect(await $('echo hi > /opt/a/b && stat -c "%U %a" /opt/a/b')).toBe('shadeform 644\n');
    expect(await $('sudo bash -c "echo y > /etc/mine"; cat /etc/mine')).toBe('y\n');
  });
  it('heeds the umask', async () => {
    const { $ } = server();
    expect(await $('umask 077; echo a > f; mkdir d; stat -c "%a %n" f d')).toBe('600 f\n700 d\n');
  });
});

describe('devices and named pipes', () => {
  it('passes lines through a pipe with a name', async () => {
    const { $ } = server();
    expect(await $('mkfifo p; [ -p p ] && ls -l p | cut -c1; (echo through > p) & cat p')).toMatch(
      /^p\n[\s\S]*through\n/
    );
  });
  it('reads as much of /dev/zero as it is asked for', async () => {
    const { $ } = server();
    expect(await $('head -c 5M /dev/zero | wc -c; head -c 3000000 /dev/urandom | wc -c')).toBe(
      '5242880\n3000000\n'
    );
  });
});

describe('programs people bring along', () => {
  it('starts what apt installed, or says why it cannot', async () => {
    const { $ } = server();
    expect(await $('sudo apt-get install -y lz4 ffmpeg 2>&1 | grep mirrorworld')).toMatch(
      /cannot start.*ffmpeg/
    );
    expect(await $('seq 5000 > n; lz4 -q n n.lz4; lz4 -dc n.lz4 | cmp - n; echo $?')).toBe('0\n');
    expect(await $('tar -I lz4 -cf n.tlz n && tar tf n.tlz')).toBe('n\n');
    expect(await $('command -v ffmpeg; ffmpeg; echo $?')).toMatch(
      /^\/usr\/bin\/ffmpeg\n.*cannot execute binary file: Exec format error\n[\s\S]*126\n$/
    );
  });
  it('says what is wrong with a script that has Windows line ends', async () => {
    const { $ } = server();
    await $(`printf '#!/bin/bash\\r\\necho hi\\r\\n' > w.sh; chmod +x w.sh`);
    expect(await $('./w.sh; echo $?')).toMatch(/cannot execute: required file not found\n127\n$/);
    expect(await $(`sed -i 's/\\r$//' w.sh; ./w.sh`)).toBe('hi\n');
  });
  it('encrypts, signs and checks with openssl', async () => {
    const { $ } = server();
    expect(
      await $(
        'echo secret > s; openssl enc -aes-256-cbc -pbkdf2 -salt -in s -out e -pass pass:x; openssl enc -d -aes-256-cbc -pbkdf2 -in e -pass pass:x'
      )
    ).toBe('secret\n');
    expect(await $('printf abc | openssl dgst -sha256 | sed "s/.* //"')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad\n'
    );
  });
  it('knows git with a directory of its own', async () => {
    const { $ } = server();
    expect(
      await $(
        'git init -q r; cd r; echo a > a; git -c user.name=me -c user.email=me@example.org add a; git -c user.name=me -c user.email=me@example.org commit -qm one; cd /; git --git-dir ~/r/.git --work-tree ~/r log --format="%an %s"'
      )
    ).toBe('me one\n');
  });
});

describe('cloud-init that goes wrong', () => {
  const run = async (data: string): Promise<{ log: string; code: string; status: string }> => {
    const { $ } = server();
    await $(`sudo tee /var/lib/cloud/instance/user-data.txt > /dev/null <<'END'\n${data}\nEND`);
    const code = await $(
      'sudo cloud-init init > log 2>&1; a=$?; sudo cloud-init modules --mode=final >> log 2>&1; echo $a $?'
    );
    return { log: await $('cat log'), code, status: await $('cloud-init status') };
  };
  it('does not call a config finished that it could not read', async () => {
    const { code, status } = await run('#cloud-config\npackages: [git\nruncmd:\n  - echo hi');
    expect(code).not.toBe('0 0\n');
    expect(status).toMatch(/error/);
  });
  it('says that a command with a colon in it is no command', async () => {
    const { log, code } = await run('#cloud-config\nruncmd:\n  - echo a: b');
    expect(log).toMatch(/Unable to shellify type 'dict'/);
    expect(code).not.toBe('0 0\n');
  });
});

describe('after a reload', () => {
  it('ends the log of a program that stopped with the page', async () => {
    const { $, machine } = server();
    const host = getHost({ machineId: machine.id, volume: machine.volume, user: 'shadeform', host: 'x' });
    void $('for i in $(seq 100); do echo step $i; sleep 0.1; done > train.log');
    await new Promise((r) => setTimeout(r, 300));
    noteLogs(host);
    noteLogs(host);
    expect(host.record.logs).toEqual(['/home/shadeform/train.log']);
    await endLogs(host);
    expect(await $('grep -c "stopped here" train.log')).toBe('1\n');
    expect(host.record.logs).toBeUndefined();
  });
});
