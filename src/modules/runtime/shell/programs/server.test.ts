import { describe, expect, it } from 'vitest';
import { clock } from '@/kernel/clock';
import { provide } from '@/kernel/services';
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
