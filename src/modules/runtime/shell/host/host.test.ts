import { expect, it } from 'vitest';
import { provide } from '@/kernel/services';
import { openShell } from '../index';
import type { ComputeService, Machine } from '@/contracts/compute';

let machine = {} as Machine;
provide('compute', {
  machine: () => machine,
  machines: () => [machine],
  sku: () => undefined,
  nvidiaSmi: () => '',
  telemetry: () => undefined
} as unknown as ComputeService);

/** What `/root` and `/workspace` hold after a machine was used, stopped and started again. */
async function afterRestart(input: Partial<Machine>): Promise<string> {
  machine = {
    id: `m-${input.provider}`,
    name: 'gpu',
    kind: 'pod',
    skuId: 'rtx-4090',
    regionId: 'us-tx-3',
    gpuCount: 1,
    vcpus: 8,
    ramGb: 32,
    diskGb: 20,
    containerDiskGb: 20,
    volume: `v-${input.provider}`,
    status: 'running',
    createdAt: 1000,
    startedAt: 5000,
    load: [],
    ssh: { user: 'root', host: '203.0.113.5', port: 22 },
    image: 'ubuntu',
    ...input
  } as Machine;
  let out = '';
  const io = {
    out: (text: string) => void (out += text),
    err: () => undefined,
    readLine: () => Promise.resolve(''),
    cols: 80,
    rows: 24
  };
  const shell = openShell({
    volume: machine.volume,
    machineId: machine.id,
    cwd: '/',
    user: 'root',
    host: 'box'
  });
  await shell.run('echo x > /root/kept.txt; echo x > /workspace/volume.txt', io);
  machine = { ...machine, startedAt: 900_000 };
  await shell.run('cd /; ls /root /workspace', io);
  return out;
}

it('starts a Runpod pod in a new container and leaves the volume alone', async () => {
  const files = await afterRestart({ provider: 'runpod' });
  expect(files).not.toContain('kept.txt');
  expect(files).toContain('volume.txt');
});

it('leaves everything on an instance of Vast.ai and on a virtual machine', async () => {
  expect(await afterRestart({ provider: 'vast' })).toContain('kept.txt');
  const vm = { os: 'Ubuntu 24.04' } as Machine['vm'];
  expect(await afterRestart({ provider: 'spheron', vm })).toContain('kept.txt');
});
