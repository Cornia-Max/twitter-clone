import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { provide } from '@/kernel/services';
import {
  excerpt,
  LOG,
  parseStartup,
  runAgain,
  runPending,
  startup,
  toCloudConfig,
  userData
} from './startup';
import type { ComputeService, Machine } from '@/contracts/compute';
import type { RuntimeService } from '@/contracts/runtime';

describe('startup scripts', () => {
  it('takes the non-empty lines of a script and drops comments', () => {
    expect(parseStartup('#!/bin/bash\n\n# prepare\n  apt-get update\npip install torch\n').runcmd).toEqual([
      'apt-get update',
      'pip install torch'
    ]);
  });

  it('reads packages and runcmd of a cloud-config, and nothing else', () => {
    const text = `#cloud-config
users:
  - name: me
packages:
  - git
  - "htop"
runcmd:
  - echo "hello: world"
  - [mkdir, -p, /workspace/data]
  - |
    cd /workspace
    git clone https://github.com/karpathy/nanoGPT
  - nvidia-smi
`;
    expect(parseStartup(text)).toMatchObject({
      packages: ['git', 'htop'],
      runcmd: [
        'echo "hello: world"',
        'mkdir -p /workspace/data',
        'cd /workspace\ngit clone https://github.com/karpathy/nanoGPT',
        'nvidia-smi'
      ]
    });
  });

  it('gives the machine the text as it is', () => {
    const script = '#!/bin/bash\n# a comment\n  cat > /etc/x <<EOF\n    indented\n\nEOF\r\n';
    expect(userData(script)).toBe(script);
    expect(userData('#cloud-config\npackages: [git]')).toBe('#cloud-config\npackages: [git]');
    expect(userData('A=1\necho $A')).toBe('#!/bin/bash\nA=1\necho $A');
  });

  it('keeps long scripts out of the record of the machine', () => {
    const long = `#!/bin/bash\n${'echo hello\n'.repeat(90_000)}`;
    expect(excerpt(long).length).toBeLessThan(5000);
    expect(excerpt(long)).toContain('more characters');
    expect(excerpt('#!/bin/bash\nls')).toBe('#!/bin/bash\nls');
  });

  it('keeps every line of what comes in through the API', () => {
    const config = {
      packages: ['git'],
      runcmd: ["echo 'a: b'", 'cat > /etc/motd <<EOF\nhello\n\n  there\nEOF']
    };
    expect(parseStartup(toCloudConfig(config))).toEqual(config);
  });
});

describe('running a startup script', () => {
  let lines: string[] = [];
  let status: Record<string, number> = {};
  beforeEach(() => {
    lines = [];
    status = {};
    startup.set((s) => void (s.runs = {}));
    const machine = {
      id: 'm1',
      provider: 'spheron',
      status: 'running',
      volume: 'v1',
      startCommand: '#!/bin/bash\necho hi',
      ssh: { user: 'ubuntu', host: 'h', port: 22 }
    } as unknown as Machine;
    provide('compute', { machines: () => [machine], machine: () => machine } as unknown as ComputeService);
    provide('runtime', {
      openShell: () => ({
        run: (line: string) => {
          lines.push(line);
          const [, code = 0] = Object.entries(status).find(([part]) => line.includes(part)) ?? [];
          return Promise.resolve(code);
        },
        dispose: () => undefined
      })
    } as unknown as RuntimeService);
  });

  it('says that it failed when the machine could not read the config', async () => {
    status = { 'cloud-init init': 1 };
    runPending();
    await vi.waitFor(() => expect(startup.get().runs.m1).toMatchObject({ exitCode: 1 }));
  });

  it('is not run a second time by itself after a reload, says so, and runs again when asked to', async () => {
    startup.set((s) => void (s.runs.m1 = { startedAt: 1 }));
    runPending();
    await vi.waitFor(() => expect(lines).toHaveLength(1));
    expect(startup.get().runs.m1.cutOff).toBe(true);
    expect(lines[0]).toContain(LOG);
    expect(lines[0]).toContain('stopped with it');
    await Promise.resolve();
    runPending();
    expect(lines).toHaveLength(1);
    await new Promise((r) => setTimeout(r, 0));
    runAgain('m1');
    await vi.waitFor(() => expect(startup.get().runs.m1).toMatchObject({ exitCode: 0 }));
    expect(startup.get().runs.m1.cutOff).toBeUndefined();
    expect(lines.some((l) => l.includes('modules --mode=final'))).toBe(true);
  });
});
