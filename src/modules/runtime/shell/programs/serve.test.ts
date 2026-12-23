import { beforeEach, describe, expect, it, vi } from 'vitest';
import { provide } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { getHost } from '../host/host';
import { openShell } from '../index';
import type { ComputeService, GpuSku, Machine } from '@/contracts/compute';
import type { HubRepo, HubService } from '@/contracts/hub';
import type { InferenceService, MlService, ModelArtifact } from '@/contracts/ml';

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
const artifact = {
  id: 'a1',
  name: 'nova',
  arch: 'LlamaForCausalLM',
  params: 5e8,
  contextLength: 4096,
  sizeBytes: 1e9,
  volume: 'pod1',
  path: '/nova'
} as unknown as ModelArtifact;

const deploy = vi.fn<InferenceService['deploy']>((input) => ({
  ok: true,
  endpoint: {
    ...input,
    id: 'e1',
    status: 'live',
    createdAt: 1,
    apiKeys: [],
    pricing: { inputPerMCents: 0, outputPerMCents: 0 },
    listed: false,
    rpm: 60
  }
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
  provide('ml', {
    artifacts: () => [artifact],
    resolveModel: (ref: string) => Promise.resolve(ref.includes('nova') ? artifact : undefined),
    generate: (_id, messages, opts) => {
      for (const word of ['Hi', ' there']) opts?.onDelta?.(word);
      return Promise.resolve({ text: 'Hi there', promptTokens: messages.length * 4, completionTokens: 2 });
    }
  } as Partial<MlService> as MlService);
  provide('inference', {
    deploy,
    remove: () => undefined,
    usage: () => [],
    endpoint: () => undefined,
    endpoints: () => []
  } as Partial<InferenceService> as InferenceService);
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
    createRepo: ({ id, type }) => ({ ok: true, repo: { id, type } as HubRepo }),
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
  it('starts nothing where no engine exists, and says so', async () => {
    const { tryService } = await import('@/kernel/services');
    const $ = await pod();
    const ml = tryService('ml')!;
    provide('ml', undefined as unknown as MlService);
    const { out, status } = await $('vllm serve ./nova');
    provide('ml', ml);
    expect(status).toBe(1);
    expect(out).toContain('no endpoint is started');
    expect(out).not.toContain('Traceback');
  });

  it('puts a model on the machine and answers like the OpenAI API', async () => {
    await vfs.write('pod1', '/nova/config.json', '{"architectures":["LlamaForCausalLM"]}');
    const $ = await pod();
    void $('nohup vllm serve ./nova --served-model-name nova --api-key secret > serve.log 2>&1');
    await vi.waitFor(
      async () => expect((await $('cat serve.log')).out).toContain('Application startup complete.'),
      { timeout: 30_000, interval: 200 }
    );
    expect(deploy).toHaveBeenCalledWith(
      expect.objectContaining({
        modelId: 'nova',
        artifactId: 'a1',
        machineIds: ['m1'],
        host: 'm1-8000.proxy.runpod.net'
      })
    );
    expect((await $('curl -s localhost:8000/v1/models')).out).toContain('Unauthorized');
    const auth = "-H 'Authorization: Bearer secret' -H 'Content-Type: application/json'";
    expect((await $(`curl -s localhost:8000/v1/models ${auth} | jq -r '.data[].id'`)).out).toBe('nova\n');
    const ask = (extra = ''): string =>
      `curl -sN localhost:8000/v1/chat/completions ${auth} -d '{"model":"nova","messages":[{"role":"user","content":"Hi"}]${extra}}'`;
    expect((await $(`${ask()} | jq -r '.choices[0].message.content'`)).out).toBe('Hi there\n');
    const streamed = (await $(ask(',"stream":true'))).out;
    expect(streamed).toContain('"content":"Hi"');
    expect(streamed.trimEnd().endsWith('data: [DONE]')).toBe(true);
    expect((await $('vllm serve ./nova')).out).toContain('Address already in use');
    await $('pkill vllm');
    expect((await $('curl -s localhost:8000/v1/models')).status).toBe(7);
  }, 45_000);
});

describe('hf', () => {
  it('signs in with a valid token only, and uploads', async () => {
    const $ = await pod();
    expect((await $('hf auth login --token hf_bad')).status).not.toBe(0);
    expect((await $('hf auth login --token hf_good')).status).toBe(0);
    expect((await $('hf auth whoami')).out).toContain('ada');
    await $('hf upload ada/nova ./nova');
    expect(uploaded).toHaveBeenCalledWith(
      expect.objectContaining({ repoId: 'ada/nova', volume: 'pod1', dir: '/nova' })
    );
  }, 20_000);
});
