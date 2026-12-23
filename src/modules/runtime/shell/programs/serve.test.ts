import { beforeEach, describe, expect, it, vi } from 'vitest';
import { provide } from '@/kernel/services';
import { getHost } from '../host/host';
import { openShell } from '../index';
import type { ComputeService, GpuSku, Machine } from '@/contracts/compute';
import type { HubRepo, HubService } from '@/contracts/hub';

const machine = {
  id: 'm1',
  name: 'gpu',
  kind: 'pod',
  provider: 'runpod',
  skuId: 'h100',
  regionId: 'us-tx-3',
  gpuCount: 1,
  vcpus: 16,
  ramGb: 188,
  diskGb: 100,
  volume: 'pod1',
  status: 'running',
  createdAt: 1,
  startedAt: 1,
  load: [],
  ports: [{ port: 8000, protocol: 'http', url: 'https://m1-8000.proxy.runpod.net' }],
  ssh: { user: 'root', host: '203.0.113.5', port: 22011 },
  image: 'runpod/pytorch:1.0.2-cu1281-torch280-ubuntu2404'
} as unknown as Machine;
const created = vi.fn<HubService['createRepo']>(({ id, type }) => ({
  ok: true,
  repo: { id, type } as HubRepo
}));
const uploaded = vi.fn<HubService['uploadFolder']>(() => Promise.resolve({ ok: true, commit: 'c0ffee' }));

beforeEach(() => {
  provide('compute', {
    machine: () => machine,
    machines: () => [machine],
    sku: () => ({ id: 'h100', name: 'H100 SXM', vramGb: 80, year: 2022 }) as unknown as GpuSku,
    nvidiaSmi: () => '',
    telemetry: () => undefined,
    attach: () => ({ ok: true }),
    detach: () => undefined
  } as unknown as ComputeService);
  provide('hub', {
    whoami: () => null,
    verifyToken: (token) => (token === 'hf_good' ? { username: 'ada', role: 'write' } : null),
    repo: (id) =>
      Promise.resolve(
        id === 'ada/nova'
          ? ({ id, type: 'model', files: [], provenance: 'player' } as unknown as HubRepo)
          : null
      ),
    access: () => 'granted',
    createRepo: created,
    uploadFolder: uploaded
  } as Partial<HubService> as HubService);
});

type Run = (line: string, answers?: string[]) => Promise<{ out: string; status: number }>;
async function pod(): Promise<Run> {
  const shell = openShell({ machineId: 'm1', volume: 'pod1', cwd: '/workspace', user: 'root', host: 'gpu' });
  const run: Run = async (line, answers = []) => {
    let out = '';
    const add = (t: string): void => void (out += t);
    const status = await shell.run(line, {
      out: add,
      err: add,
      readLine: () => Promise.resolve(answers.shift() ?? ''),
      cols: 120,
      rows: 30
    });
    return { out, status };
  };
  // The first command starts the container; what it has installed is written down then.
  await run('true');
  getHost({ machineId: 'm1', volume: 'pod1', user: 'root', host: 'gpu' }).update((r) => {
    r.packages.jq = '1.7.1';
    r.pip.vllm = '0.11.0';
    r.pip['huggingface-hub'] = '1.1.0';
  });
  return run;
}

describe('vllm serve', () => {
  it('starts nothing, and says so', async () => {
    const $ = await pod();
    const { out, status } = await $('vllm serve ./nova');
    expect(status).toBe(1);
    expect(out).toContain('nothing is started');
    expect((await $('curl -s localhost:8000/v1/models')).status).toBe(7);
  });
});

describe('hf', () => {
  it('makes the kind of Space that was asked for, however the option is written', async () => {
    const $ = await pod();
    await $('hf auth login --token hf_good');
    for (const option of ['--space-sdk static', '--space_sdk static', '--space_sdk=static']) {
      expect((await $(`hf repo create page --repo-type space ${option}`)).status).toBe(0);
      expect(created).toHaveBeenLastCalledWith(
        expect.objectContaining({ id: 'ada/page', type: 'space', sdk: 'static' })
      );
    }
    expect((await $('hf repo create page --repo-type space')).out).toContain('No space_sdk provided');
  }, 20_000);
  it('signs in with a valid token only, and uploads', async () => {
    const $ = await pod();
    expect((await $('hf auth login --token hf_bad')).status).not.toBe(0);
    expect((await $('hf auth login --token hf_good')).status).toBe(0);
    expect((await $('hf auth whoami')).out).toContain('ada');
    expect((await $('cat ~/.cache/huggingface/stored_tokens')).out).toContain('hf_token = hf_good');
    expect((await $('hf auth list')).out).toMatch(/^\* ada +hf_\*\*\*\*good$/m);
    expect((await $('hf auth switch --token-name other')).out).toContain('Access token other not found in');
    expect((await $('hf auth switch --token-name ada')).out).toContain('The current active token is: ada');
    await $('mkdir -p nova; echo {} > nova/config.json; hf upload ada/nova ./nova');
    expect(uploaded).toHaveBeenCalledWith(
      expect.objectContaining({ repoId: 'ada/nova', volume: 'pod1', dir: '/nova' })
    );
  }, 20_000);
});
