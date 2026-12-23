import { clock } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { SIGNALS } from '../host/errors';
import { isListening, request as fetchFrom } from '../host/network';
import { getHost } from '../host/host';
import { Fatal, options } from '../host/proc';
import { shellState } from '../host/state';
import { readline } from '../tty/readline';
import { human, idText, megabytes, stamp, table } from './util';
import type { Daemon } from '../host/state';
import type { Host } from '../host/host';
import type { Proc, Program } from '../host/proc';
import type { ChatMessage, ModelArtifact } from '@/contracts/ml';
import type { SimRequest, SimResponse } from '@/contracts/web';

/* ----------------------------------------------- answering local requests ----------------------------------------- */

const daemonOn = (host: Host, port: number): Daemon | undefined =>
  host.record.daemons.find((d) => d.data.port === String(port) && d.kind !== 'ollama-model');
const reply = (status: number, body: unknown, headers: Record<string, string> = {}): SimResponse => ({
  status,
  headers: {
    date: new Date(clock.now()).toUTCString(),
    server: 'uvicorn',
    'content-type': 'application/json',
    ...headers
  },
  body: typeof body === 'string' ? body : JSON.stringify(body)
});

interface ChatRequest {
  model?: string;
  messages?: ChatMessage[];
  prompt?: string;
  stream?: boolean;
  max_tokens?: number;
  max_completion_tokens?: number;
}

/** An OpenAI-compatible server of this machine answers on its own port, as `curl localhost:8000` expects. */
export async function answerDaemon(
  host: Host,
  port: number,
  request: SimRequest
): Promise<SimResponse | null> {
  const daemon = daemonOn(host, port);
  if (!daemon)
    return port === 11434 && host.record.services.ollama === 'active' && host.kind === 'owned'
      ? ollamaApi(host, request)
      : null;
  if (daemon.kind === 'ollama') return ollamaApi(host, request);
  const { data } = daemon;
  if (clock.now() < Number(data.readyAt ?? 0)) return null;
  const { pathname } = new URL(request.url);
  const auth = Object.entries(request.headers).find(([k]) => k.toLowerCase() === 'authorization')?.[1];
  if (pathname === '/health') return reply(200, '');
  if (pathname === '/version') return reply(200, { version: data.version });
  if (data.apiKey && auth !== `Bearer ${data.apiKey}`) return reply(401, { error: 'Unauthorized' });
  if (pathname === '/v1/models')
    return reply(200, {
      object: 'list',
      data: [
        {
          id: data.model,
          object: 'model',
          created: Math.floor(daemon.startedAt / 1000),
          owned_by: daemon.kind === 'vllm' ? 'vllm' : 'llamacpp',
          root: data.path,
          parent: null,
          max_model_len: Number(data.context)
        }
      ]
    });
  if (!/^\/v1\/(chat\/completions|completions)$/.test(pathname)) return reply(404, { detail: 'Not Found' });
  if (request.method !== 'POST') return reply(405, { detail: 'Method Not Allowed' }, { allow: 'POST' });
  let input: ChatRequest;
  try {
    input = JSON.parse(request.body ?? '') as ChatRequest;
  } catch {
    return reply(400, {
      error: {
        message: "[{'type': 'json_invalid', 'loc': ('body', 0), 'msg': 'JSON decode error'}]",
        type: 'Bad Request',
        param: null,
        code: 400
      }
    });
  }
  if (input.model && input.model !== data.model && daemon.kind === 'vllm')
    return reply(404, {
      error: {
        message: `The model \`${input.model}\` does not exist.`,
        type: 'NotFoundError',
        param: 'model',
        code: 404
      }
    });
  const chat = pathname.includes('chat');
  const messages: ChatMessage[] = chat
    ? (input.messages ?? [])
    : [{ role: 'user', content: input.prompt ?? '' }];
  if (!messages.length)
    return reply(400, {
      error: {
        message: "[{'type': 'missing', 'loc': ('body', 'messages'), 'msg': 'Field required'}]",
        type: 'Bad Request',
        param: null,
        code: 400
      }
    });
  return complete({
    artifactId: data.artifactId,
    model: data.model,
    messages,
    chat,
    stream: !!input.stream,
    maxTokens: input.max_completion_tokens ?? input.max_tokens
  });
}

async function complete(input: {
  artifactId: string;
  model: string;
  messages: ChatMessage[];
  chat: boolean;
  stream: boolean;
  maxTokens?: number;
}): Promise<SimResponse> {
  const ml = tryService('ml');
  if (!ml)
    return reply(503, {
      error: {
        message: 'EngineCore encountered an issue. See stack trace (above) for the root cause.',
        type: 'InternalServerError',
        code: 503
      }
    });
  const { model, chat } = input;
  const id = `${chat ? 'chatcmpl' : 'cmpl'}-${idText(`${clock.now()}:${model}`, 32)}`;
  const base = {
    id,
    object: chat ? 'chat.completion' : 'text_completion',
    created: Math.floor(clock.now() / 1000),
    model
  };
  if (!input.stream) {
    const made = await ml.generate(input.artifactId, input.messages, { maxTokens: input.maxTokens });
    return reply(200, {
      ...base,
      choices: [
        {
          index: 0,
          ...(chat
            ? { message: { role: 'assistant', content: made.text, tool_calls: [] } }
            : { text: made.text }),
          logprobs: null,
          finish_reason: 'stop'
        }
      ],
      usage: {
        prompt_tokens: made.promptTokens,
        total_tokens: made.promptTokens + made.completionTokens,
        completion_tokens: made.completionTokens
      }
    });
  }
  const queue: string[] = [];
  let wake: (() => void) | undefined;
  let ended = false;
  const push = (delta: unknown, finish: string | null): void => {
    queue.push(
      `data: ${JSON.stringify({ ...base, object: chat ? 'chat.completion.chunk' : 'text_completion', choices: [{ index: 0, ...(chat ? { delta } : { text: (delta as { content?: string }).content ?? '' }), logprobs: null, finish_reason: finish }] })}\n\n`
    );
    wake?.();
  };
  const abort = new AbortController();
  if (chat) push({ role: 'assistant', content: '' }, null);
  void ml
    .generate(input.artifactId, input.messages, {
      maxTokens: input.maxTokens,
      signal: abort.signal,
      onDelta: (content) => push({ content }, null)
    })
    .then(() => push({ content: '' }, 'stop'))
    .catch(
      (error: unknown) =>
        void queue.push(`data: ${JSON.stringify({ error: { message: String(error) } })}\n\n`)
    )
    .finally(() => {
      queue.push('data: [DONE]\n\n');
      ended = true;
      wake?.();
    });
  async function* stream(): AsyncGenerator<string> {
    try {
      for (;;) {
        while (queue.length) yield queue.shift() as string;
        if (ended) return;
        await new Promise<void>((resolve) => (wake = resolve));
      }
    } finally {
      if (!ended) abort.abort();
    }
  }
  return { ...reply(200, '', { 'content-type': 'text/event-stream; charset=utf-8' }), stream: stream() };
}

/* ------------------------------------------------------- serving --------------------------------------------------- */

const needGpu = (p: Proc): void => {
  if (!p.host.machine?.gpuCount) {
    p.err(`${logTime(p)}No platform detected, vLLM is running on UnspecifiedPlatform\n`);
    throw new Fatal(
      'RuntimeError: Failed to infer device type, please set the environment variable `VLLM_LOGGING_LEVEL=DEBUG` to turn on verbose logging to help debug the issue.',
      1,
      false
    );
  }
};
const logTime = (p: Proc, tag = '__init__.py:216', who = ''): string =>
  `${who}INFO ${stamp(p.host, '%m-%d %H:%M:%S', clock.now())} [${tag}] `;

/** Finds the weights: a folder on this machine, a checkpoint of the player's, or a repo on the Hub that is fetched first. */
async function findModel(
  p: Proc,
  ref: string,
  fail: (message: string) => never
): Promise<{ artifact: ModelArtifact; path: string }> {
  const ml = tryService('ml');
  if (!ml)
    throw new Fatal(
      `[mirrorworld] ${p.argv[0]}: serving a model is not part of this world, so no endpoint is started. Small models do run for real in Python on this machine: with transformers, or with "from vllm import LLM".`,
      1,
      false
    );
  const local = p.path(ref);
  const isLocal = await p.fs.exists(local);
  const spot = p.fs.locate(local);
  let path = isLocal ? local : ref;
  if (!isLocal) {
    if (ref.startsWith('/') || ref.startsWith('.'))
      return fail(
        `OSError: ${ref} does not appear to have a file named config.json. Checkout 'https://huggingface.co/${ref}/tree/main' for available files.`
      );
    const { download } = await import('./hub');
    path = await download(p, {
      repo: ref,
      exclude: ['*.pth', '*.pt', 'original/*', '*.gguf', '*.onnx', '*.h5', '*.msgpack']
    });
  }
  const artifact =
    (await p.race(ml.resolveModel(isLocal ? spot.path : ref, isLocal ? spot.volume : p.host.volume))) ??
    (await p.race(ml.resolveModel(path, p.host.volume)));
  return artifact
    ? { artifact, path }
    : fail(
        `OSError: ${ref} is not a model this engine can load: no config.json with a known architecture was found.`
      );
}

interface Serving {
  kind: 'vllm' | 'llama.cpp';
  served: string;
  port: number;
  apiKey?: string;
  context: number;
  version: string;
}
/** Puts the model on the GPUs of this machine and registers the public endpoint. */
function place(p: Proc, model: ModelArtifact, path: string, serving: Serving): Daemon | string {
  const { machine } = p.host;
  const inference = tryService('inference');
  if (!inference || !machine) return 'No accelerator is attached to this machine.';
  const open = machine.ports?.find((q) => q.port === serving.port);
  const address = open ? open.url.replace(/^https?:\/\//, '') : `${machine.ssh.host}:${serving.port}`;
  const made = inference.deploy({
    name: serving.served,
    modelId: serving.served,
    artifactId: model.id,
    machineIds: [machine.id],
    host: address,
    engine: serving.kind
  });
  if (!made.ok) return made.error;
  attended.add(`${p.host.key}:${p.pid}`);
  return p.host.addDaemon({
    pid: p.pid,
    command: p.argv.join(' '),
    logPath: p.stdout.file ?? p.stderr.file,
    kind: serving.kind,
    data: {
      endpointId: made.endpoint.id,
      workId: made.endpoint.id,
      artifactId: model.id,
      model: serving.served,
      path,
      port: String(serving.port),
      context: String(serving.context),
      version: serving.version,
      ...(serving.apiKey && { apiKey: serving.apiKey }),
      ...((p.job.ignoresHangup || p.job.parent?.ignoresHangup || p.env.TMUX || p.env.STY) && { keep: '1' })
    }
  });
}

/** Servers whose program runs in this page. */
const attended = new Set<string>();

/** Stays in the foreground, prints what the server would, and takes the endpoint down when it is stopped. */
async function attend(p: Proc, daemon: Daemon, since: number): Promise<void> {
  let stop!: () => void;
  const stopped = new Promise<void>((resolve) => (stop = resolve));
  const off = [p.job.trap(SIGNALS.INT, stop), p.job.trap(SIGNALS.TERM, stop)];
  let from = since;
  try {
    for (;;) {
      const over = await p.race(
        Promise.race([
          stopped.then(() => true),
          new Promise<false>((resolve) => setTimeout(() => resolve(false), 10_000))
        ])
      );
      if (over || !p.host.record.daemons.some((d) => d.pid === daemon.pid)) return;
      await p.job.pass();
      const to = clock.now();
      p.out(trafficLog(p.host, daemon, from, to));
      from = to;
    }
  } finally {
    off.forEach((f) => f());
    // A closed browser never gets here: the server is then still in the process list and resumes.
    p.host.stopDaemon(daemon.pid);
  }
}

/** Access and engine lines for a span of time, from the requests customers really made. */
export function trafficLog(host: Host, daemon: Daemon, from: number, to: number): string {
  const { endpointId, model } = daemon.data;
  const inference = tryService('inference');
  if (!endpointId || !inference || to - from < 1000) return '';
  const buckets = Math.max(1, Math.min(60, Math.round((to - from) / 10_000)));
  let text = '';
  for (const bucket of inference.usage(endpointId, { from, to, buckets })) {
    if (!bucket.requests) continue;
    const seconds = (to - from) / buckets / 1000;
    const at = stamp(host, '%m-%d %H:%M:%S', bucket.at);
    const r = rng(`${endpointId}:${bucket.at}`);
    for (let i = 0; i < Math.min(6, Math.round(bucket.requests)); i++)
      text += `${daemon.kind === 'vllm' ? `(APIServer pid=${daemon.pid}) INFO:     ` : 'srv  log_server_r: request: '}10.0.${r.int(0, 254)}.${r.int(1, 254)}:${r.int(32_768, 60_000)} - "POST /v1/chat/completions HTTP/1.1" ${i < bucket.errors ? '500 Internal Server Error' : '200 OK'}\n`;
    if (daemon.kind === 'vllm')
      text += `(APIServer pid=${daemon.pid}) INFO ${at} [loggers.py:127] Engine 000: Avg prompt throughput: ${(bucket.tokensIn / seconds).toFixed(1)} tokens/s, Avg generation throughput: ${(bucket.tokensOut / seconds).toFixed(1)} tokens/s, Running: ${Math.min(256, Math.ceil((bucket.requests * bucket.p50Ms) / 1000 / seconds))} reqs, Waiting: 0 reqs, GPU KV cache usage: ${Math.min(99, (bucket.requests / seconds) * 1.7).toFixed(1)}%, Prefix cache hit rate: 0.0%\n`;
    else
      text += `slot print_timing: id  0 | task ${r.int(0, 9999)} | total tokens = ${Math.round(bucket.tokensIn + bucket.tokensOut)} (${model})\n`;
  }
  return text;
}

/**
 * Looks after servers no program of this page is attached to, because the browser was closed since they started. Ones
 * that hung on a terminal are gone; the others keep writing their log.
 */
async function tend(host: Host): Promise<void> {
  for (const daemon of host.record.daemons) {
    if (attended.has(`${host.key}:${daemon.pid}`) || daemon.kind === 'http') continue;
    if (!daemon.data.keep) {
      host.stopDaemon(daemon.pid);
      continue;
    }
    if (!daemon.logPath || !(await host.fs.exists(daemon.logPath))) continue;
    const now = clock.now();
    const at = Math.max(
      (await host.fs.stat(daemon.logPath))?.mtime ?? 0,
      tended.get(`${host.key}:${daemon.pid}`) ?? 0
    );
    tended.set(`${host.key}:${daemon.pid}`, now);
    const text = trafficLog(host, daemon, at, now);
    if (text) await host.fs.append(daemon.logPath, text);
  }
}
const tended = new Map<string, number>();

export function tendDaemons(): void {
  for (const [key, record] of Object.entries(shellState.get().hosts)) {
    if (!record.daemons.length) continue;
    const machine = tryService('compute')?.machine(key);
    const volume = key === 'phone' ? 'phone' : key.startsWith('ws_') ? key.slice(3) : machine?.volume;
    if (volume)
      void tend(
        getHost({
          machineId: machine?.id,
          volume,
          user: machine?.ssh.user ?? 'root',
          host: machine?.ssh.host ?? ''
        })
      );
  }
}

export const vllm: Program = async (p) => {
  const version = p.host.pipPackages().vllm ?? '0.12.0';
  const [verb, ...args] = p.args;
  if (verb === '--version' || verb === '-v') return p.line(version);
  if (verb !== 'serve')
    throw new Fatal(
      `usage: vllm [-h] [-v] {chat,complete,serve,bench,collect-env,run-batch} ...\n\nvLLM CLI${verb ? `\nvllm: error: argument subparser: invalid choice: '${verb}'` : ''}`,
      verb ? 2 : 0,
      false
    );
  const flat = args.map((a) => (a.startsWith('--') ? a.replace(/_/g, '-') : a));
  const { opts, rest } = options(
    p,
    'O',
    {
      'model:': 'model',
      'host:': 'host',
      'port:': 'port',
      'api-key:': 'key',
      'served-model-name:': 'name',
      'tensor-parallel-size:': 'tp',
      'gpu-memory-utilization:': 'gmu',
      'max-model-len:': 'len',
      'dtype:': 'dtype',
      'quantization:': 'quant',
      'trust-remote-code': 'trust',
      'max-num-seqs:': 'seqs',
      'enable-prefix-caching': 'prefix',
      'pipeline-parallel-size:': 'pp',
      'download-dir:': 'dir',
      'tokenizer:': 'tok',
      'enable-auto-tool-choice': 'tools',
      'tool-call-parser:': 'tcp',
      'reasoning-parser:': 'rp',
      'chat-template:': 'template',
      'seed:': 'seed',
      'max-num-batched-tokens:': 'batch',
      'data-parallel-size:': 'dp',
      'swap-space:': 'swap',
      'disable-log-requests': 'quiet',
      'uvicorn-log-level:': 'ull'
    },
    { args: flat, status: 2 }
  );
  const ref = rest[0] ?? (typeof opts.model === 'string' ? opts.model : 'Qwen/Qwen3-0.6B');
  needGpu(p);
  const port = Number(opts.port ?? 8000);
  const gpus = p.host.machine?.gpuCount ?? 0;
  const parallel = Number(opts.tp ?? 1);
  const who = `(APIServer pid=${p.pid}) `;
  const core = `(EngineCore_DP0 pid=${p.pid + 212}) `;
  p.line(`${logTime(p)}Automatically detected platform cuda.`);
  await p.sleep(1200);
  p.line(`${logTime(p, 'api_server.py:1839', who)}vLLM API server version ${version}`);
  p.line(
    `${logTime(p, 'utils.py:233', who)}non-default args: {${[
      ['model_tag', ref],
      ['host', opts.host],
      ['port', opts.port && port],
      ['api_key', opts.key && ['***']],
      ['model', ref],
      ['tensor_parallel_size', opts.tp && parallel],
      ['max_model_len', opts.len && Number(opts.len)]
    ]
      .filter(([, v]) => v)
      .map(([k, v]) => `'${k}': ${typeof v === 'string' ? `'${v}'` : JSON.stringify(v)}`)
      .join(', ')}}`
  );
  if (isListening(p.host, port))
    throw new Fatal(`${who}OSError: [Errno 98] Address already in use`, 1, false);
  if (parallel > gpus)
    throw new Fatal(
      `${core}ERROR ${stamp(p.host, '%m-%d %H:%M:%S', clock.now())} [core.py:708] EngineCore failed to start.\n${core}ValidationError: 1 validation error for ParallelConfig\n  Value error, World size (${parallel}) is larger than the number of available GPUs (${gpus}) in this node. If this is intentional and you are using:\n- ray, set '--distributed-executor-backend ray'.`,
      1,
      false
    );
  const fail = (message: string): never => {
    throw new Fatal(
      `${who}Traceback (most recent call last):\n${who}  File "/usr/local/lib/python3.14/dist-packages/vllm/entrypoints/cli/main.py", line 73, in main\n${who}    args.dispatch_function(args)\n${who}${message}`,
      1,
      false
    );
  };
  const { artifact, path } = await findModel(p, ref, fail);
  const context = Number(opts.len ?? artifact.contextLength);
  if (context > artifact.contextLength)
    fail(
      `ValidationError: 1 validation error for ModelConfig\n  Value error, User-specified max_model_len (${context}) is greater than the derived max_model_len (max_position_embeddings=${artifact.contextLength} or model_max_length=None in model's config.json).`
    );
  p.line(
    `${logTime(p, 'model.py:547', who)}Resolved architecture: ${artifact.arch}\n${logTime(p, 'model.py:1510', who)}Using max model len ${context}`
  );
  await p.sleep(1500);
  p.line(
    `${logTime(p, 'core.py:77', core)}Initializing a V1 LLM engine (v${version}) with config: model='${path}', dtype=torch.bfloat16, max_seq_len=${context}, tensor_parallel_size=${parallel}, quantization=${opts.quant ?? 'None'}, seed=${opts.seed ?? 0}`
  );
  const started = clock.now();
  const placed = place(p, artifact, path, {
    kind: 'vllm',
    served: typeof opts.name === 'string' ? opts.name.split(' ')[0] : ref,
    port,
    apiKey: typeof opts.key === 'string' ? opts.key : p.env.VLLM_API_KEY,
    context,
    version
  });
  if (typeof placed === 'string')
    throw new Fatal(
      `${core}ERROR ${stamp(p.host, '%m-%d %H:%M:%S', clock.now())} [core.py:708] EngineCore failed to start.\n${core}${placed}\n${who}RuntimeError: Engine core initialization failed. See root cause above. Failed core proc(s): {}`,
      1,
      false
    );
  try {
    p.line(`${logTime(p, 'gpu_model_runner.py:2602', core)}Starting to load model ${path}...`);
    // About 1.6 GB/s off NVMe, split into 5 GB shards as Hugging Face saves them.
    const shards = Math.max(1, Math.ceil(artifact.sizeBytes / 5e9));
    const each = (artifact.sizeBytes / shards / 1.6e9) * 1000;
    for (let i = 0; i <= shards; i++) {
      if (i) await p.sleep(each);
      const spent = (clock.now() - started) / 1000;
      p.out(
        `${p.isTty && i ? '\r' : ''}${core}Loading safetensors checkpoint shards: ${String(Math.round((i / shards) * 100)).padStart(3)}% Completed | ${i}/${shards} [00:${String(Math.floor(spent) % 60).padStart(2, '0')}<00:${String(Math.floor((spent / Math.max(1, i)) * (shards - i)) % 60).padStart(2, '0')}, ${(each / 1000).toFixed(2)}s/it]${p.isTty && i < shards ? '' : '\n'}`
      );
    }
    p.line(
      `${logTime(p, 'default_loader.py:267', core)}Loading weights took ${((clock.now() - started) / 1000).toFixed(2)} seconds\n${logTime(p, 'gpu_model_runner.py:2653', core)}Model loading took ${(artifact.sizeBytes / 2 ** 30 / parallel).toFixed(4)} GiB and ${((clock.now() - started) / 1000).toFixed(6)} seconds`
    );
    await p.sleep(4000);
    const room = Math.max(
      0,
      (p.host.sku?.vramGb ?? 0) * Number(opts.gmu ?? 0.9) - artifact.sizeBytes / 2 ** 30 / parallel - 1.2
    );
    p.line(`${logTime(p, 'gpu_worker.py:298', core)}Available KV cache memory: ${room.toFixed(2)} GiB`);
    await p.sleep(3500);
    p.line(
      `${logTime(p, 'core.py:210', core)}init engine (profile, create kv cache, warmup model) took ${((clock.now() - started) / 1000).toFixed(2)} seconds`
    );
    p.line(
      `${logTime(p, 'api_server.py:1912', who)}Starting vLLM API server 0 on http://${opts.host ?? '0.0.0.0'}:${port}\n${logTime(p, 'launcher.py:42', who)}Available routes are:\n${['/openapi.json, Methods: HEAD, GET', '/health, Methods: GET', '/v1/models, Methods: GET', '/version, Methods: GET', '/v1/chat/completions, Methods: POST', '/v1/completions, Methods: POST'].map((r) => `${logTime(p, 'launcher.py:42', who)}Route: ${r}`).join('\n')}\n${who}INFO:     Started server process [${p.pid}]\n${who}INFO:     Waiting for application startup.\n${who}INFO:     Application startup complete.`
    );
    await attend(p, placed, clock.now());
    p.line(
      `\n${who}INFO:     Shutting down\n${who}INFO:     Waiting for application shutdown.\n${who}INFO:     Application shutdown complete.\n${who}INFO:     Finished server process [${p.pid}]`
    );
  } finally {
    p.host.stopDaemon(placed.pid);
  }
};

/* ------------------------------------------------------- llama.cpp ------------------------------------------------- */

const LLAMA = {
  'model:': 'm',
  'port:': 'port',
  'host:': 'host',
  'api-key:': 'key',
  'alias:': 'a',
  'ctx-size:': 'c',
  'n-gpu-layers:': 'g',
  'hf-repo:': 'hf',
  'threads:': 't',
  'prompt:': 'p',
  'n-predict:': 'n',
  'temp:': 'temp',
  jinja: 'jinja',
  'flash-attn': 'fa',
  'parallel:': 'np',
  version: 'version',
  conversation: 'cnv',
  'gpu-layers:': 'g'
};
const llamaOptions = (p: Proc): ReturnType<typeof options> =>
  options(p, 'm:a:c:t:p:n:f', LLAMA, {
    args: p.args.map(
      (a) =>
        ({
          '-hf': '--hf-repo',
          '-ngl': '--n-gpu-layers',
          '-cnv': '--conversation',
          '-fa': '--flash-attn',
          '-np': '--parallel'
        })[a] ?? a
    )
  });
const BUILD =
  'version: 5882 (Debian)\nbuilt with cc (Ubuntu 13.3.0-6ubuntu2~24.04) 13.3.0 for x86_64-linux-gnu';
async function llamaModel(
  p: Proc,
  opts: Record<string, string | true>
): Promise<{ artifact: ModelArtifact; path: string }> {
  const ref = opts.m ?? opts.hf;
  if (typeof ref !== 'string')
    throw new Fatal(
      'error while handling argument "-m": expected value for argument\n\nusage:\n-m,    --model FNAME                    model path',
      1,
      false
    );
  if (opts.m && !(await p.fs.exists(p.path(ref))))
    throw new Fatal(
      `gguf_init_from_file: failed to open GGUF file '${ref}'\nllama_model_load: error loading model: llama_model_loader: failed to load model from ${ref}\nllama_model_load_from_file_impl: failed to load model\nmain: exiting due to model loading error`,
      1,
      false
    );
  return findModel(p, ref.replace(/:[\w-]+$/, ''), (message) => {
    throw new Fatal(
      `llama_model_load: error loading model: ${message}\nmain: exiting due to model loading error`,
      1,
      false
    );
  });
}

export const llamaServer: Program = async (p) => {
  const { opts } = llamaOptions(p);
  if (opts.version) return p.line(BUILD);
  const port = Number(opts.port ?? 8080);
  p.line(
    `build: 5882 (Debian) with cc (Ubuntu 13.3.0-6ubuntu2~24.04) 13.3.0 for x86_64-linux-gnu\nsystem info: n_threads = ${p.host.vcpus / 2}, n_threads_batch = ${p.host.vcpus / 2}, total_threads = ${p.host.vcpus}\n`
  );
  if (isListening(p.host, port))
    throw new Fatal(
      `main: binding port with default address family\nstart: couldn't bind HTTP server socket, hostname: 127.0.0.1, port: ${port}\nmain: exiting due to HTTP server error`,
      1,
      false
    );
  p.line(
    `main: binding port with default address family\nmain: HTTP server is listening, hostname: ${opts.host ?? '127.0.0.1'}, port: ${port}, http threads: ${p.host.vcpus - 1}\nmain: loading model`
  );
  const { artifact, path } = await llamaModel(p, opts);
  const context = Number(opts.c ?? 4096);
  const placed = place(p, artifact, path, {
    kind: 'llama.cpp',
    served: typeof opts.a === 'string' ? opts.a : (path.split('/').pop() ?? path),
    port,
    apiKey: typeof opts.key === 'string' ? opts.key : undefined,
    context,
    version: 'b5882'
  });
  if (typeof placed === 'string')
    throw new Fatal(
      `llama_model_load: error loading model: ${placed}\nmain: exiting due to model loading error`,
      1,
      false
    );
  try {
    p.line(
      `llama_model_loader: loaded meta data from ${path}\nprint_info: arch             = ${artifact.arch}\nprint_info: n_ctx_train      = ${artifact.contextLength}\nprint_info: model params     = ${(artifact.params / 1e9).toFixed(2)} B\nload_tensors: loading model tensors, this can take a while... (mmap = true)`
    );
    await p.sleep((artifact.sizeBytes / 1.6e9) * 1000);
    p.line(
      `load_tensors: offloaded ${opts.g ?? 0} layers to GPU\nllama_context: n_ctx         = ${context}\nsrv          init: initializing slots, n_slots = ${opts.np ?? 1}\nmain: model loaded\nmain: server is listening on http://${opts.host ?? '127.0.0.1'}:${port} - starting the main loop\nsrv  update_slots: all slots are idle`
    );
    await attend(p, placed, clock.now());
    p.line('\nsrv    operator(): operator(): cleaning up before exit...');
  } finally {
    p.host.stopDaemon(placed.pid);
  }
};

export const llamaCli: Program = async (p) => {
  const { opts } = llamaOptions(p);
  if (opts.version) return p.line(BUILD);
  const { artifact } = await llamaModel(p, opts);
  if (typeof opts.p === 'string') {
    await generate(p, artifact.id, [{ role: 'user', content: opts.p }], opts.n ? Number(opts.n) : undefined);
    return p.line();
  }
  p.line(
    '== Running in interactive mode. ==\n - Press Ctrl+C to interject at any time.\n - Press Return to return control to the AI.\n'
  );
  return converse(p, artifact.id, '> ');
};

/** Prints a reply as it is produced. Ctrl-C stops the reply, not the program. */
async function generate(
  p: Proc,
  artifactId: string,
  messages: ChatMessage[],
  maxTokens?: number
): Promise<string> {
  const ml = tryService('ml');
  if (!ml) throw new Fatal('Error: the model runtime is not available', 1, false);
  const abort = new AbortController();
  const off = p.job.trap(SIGNALS.INT, () => abort.abort());
  p.job.signal.addEventListener('abort', () => abort.abort());
  let text = '';
  try {
    await p.race(
      ml.generate(artifactId, messages, {
        maxTokens,
        signal: abort.signal,
        onDelta: (t) => {
          text += t;
          p.job.whenRunning(() => p.stdout.write(t));
        }
      })
    );
  } catch (error) {
    p.job.check();
    if (!abort.signal.aborted) throw error;
  } finally {
    off();
  }
  return text;
}
async function converse(p: Proc, artifactId: string, prompt: string, system?: string): Promise<number> {
  const { tty } = p;
  const messages: ChatMessage[] = system ? [{ role: 'system', content: system }] : [];
  const history: string[] = [];
  for (;;) {
    const line =
      tty && p.stdin.isTty
        ? await readline(tty, prompt, { history, job: p.job, complete: () => Promise.resolve(null) })
        : await p.stdin.readLine();
    if (line === null || line === '/bye' || line === '/exit') return 0;
    if (typeof line !== 'string') {
      p.line('\nUse Ctrl + d or /bye to exit.');
      continue;
    }
    const text = line.trim();
    if (!text) continue;
    history.push(text);
    if (text === '/clear') {
      messages.splice(system ? 1 : 0);
      p.line('Cleared session context');
      continue;
    }
    if (text === '/?' || text === '/help') {
      p.line(
        'Available Commands:\n  /clear          Clear session context\n  /bye            Exit\n  /?, /help       Help for a command\n'
      );
      continue;
    }
    if (text.startsWith('/')) {
      p.line(`Unknown command '${text}'. Type /? for help`);
      continue;
    }
    messages.push({ role: 'user', content: text });
    messages.push({ role: 'assistant', content: await generate(p, artifactId, messages) });
    p.line('\n');
  }
}

/* --------------------------------------------------------- ollama -------------------------------------------------- */

interface Layer {
  mediaType: string;
  digest: string;
  size: number;
}
interface Manifest {
  layers: Layer[];
  config: Layer;
}
const storeOf = (host: Host): string =>
  host.kind === 'owned' ? '/usr/share/ollama/.ollama/models' : `${host.home}/.ollama/models`;
const nameOf = (ref: string): { repo: string; tag: string } => {
  const [name, tag = 'latest'] = ref.split(/:(?=[^/]*$)/);
  return { repo: name.includes('/') ? name : `library/${name}`, tag };
};
const manifestPath = (host: Host, ref: string): string => {
  const { repo, tag } = nameOf(ref);
  return `${storeOf(host)}/manifests/${repo.startsWith('hf.co/') ? repo : `registry.ollama.ai/${repo}`}/${tag}`;
};
/** Hub repos behind the best known names of the Ollama library. */
const FAMILIES: Record<string, string> = {
  'llama3.1': 'meta-llama/Llama-3.1-8B-Instruct',
  'llama3.2': 'meta-llama/Llama-3.2-3B-Instruct',
  'llama3.3': 'meta-llama/Llama-3.3-70B-Instruct',
  qwen3: 'Qwen/Qwen3-8B',
  'qwen2.5': 'Qwen/Qwen2.5-7B-Instruct',
  gemma3: 'google/gemma-3-4b-it',
  mistral: 'mistralai/Mistral-7B-Instruct-v0.3',
  phi4: 'microsoft/phi-4',
  'gpt-oss': 'openai/gpt-oss-20b',
  'deepseek-r1': 'deepseek-ai/DeepSeek-R1-0528-Qwen3-8B',
  tinyllama: 'TinyLlama/TinyLlama-1.1B-Chat-v1.0'
};
interface Local {
  name: string;
  manifest: Manifest & { from?: string; system?: string };
  id: string;
  size: number;
  at: number;
}
async function models(host: Host): Promise<Local[]> {
  const root = `${storeOf(host)}/manifests`;
  if (!(await host.fs.isDir(root))) return [];
  const out: Local[] = [];
  for await (const { stat } of host.fs.walk(root)) {
    if (stat.type !== 'file') continue;
    const manifest = JSON.parse(await host.fs.readText(stat.path)) as Local['manifest'];
    const parts = stat.path.slice(root.length + 1).split('/');
    const tag = parts.pop();
    out.push({
      name: `${parts.join('/').replace(/^registry\.ollama\.ai\/(library\/)?/, '')}:${tag}`,
      manifest,
      id: manifest.config.digest.replace('sha256:', '').slice(0, 12),
      size: manifest.layers.reduce((s, l) => s + l.size, 0),
      at: stat.mtime
    });
  }
  return out.sort((a, b) => b.at - a.at);
}
const running = (host: Host): boolean =>
  host.record.daemons.some((d) => d.kind === 'ollama') || host.record.services.ollama === 'active';

async function pull(p: Proc, ref: string): Promise<void> {
  const { repo, tag } = nameOf(ref);
  const spinner = (text: string): void =>
    p.err(`${p.stderr.isTty ? '\r\x1b[K' : ''}${text}${p.stderr.isTty ? '' : '\n'}`);
  spinner('pulling manifest ⠋');
  const hub = /^hf\.co\/(.+)/.exec(repo)?.[1];
  const url = hub
    ? `https://hf.co/v2/${hub}/manifests/${tag}`
    : `https://registry.ollama.ai/v2/${repo}/manifests/${tag}`;
  let manifest: Manifest;
  try {
    const answer = await p.race(
      fetchFrom(p.host, { url, headers: { accept: 'application/vnd.docker.distribution.manifest.v2+json' } })
    );
    if (answer.status !== 200)
      throw new Fatal(
        `${p.stderr.isTty ? '\n' : ''}Error: pull model manifest: file does not exist`,
        1,
        false
      );
    manifest = JSON.parse(answer.body) as Manifest;
  } catch (error) {
    if (error instanceof Fatal) throw error;
    p.job.check();
    throw new Fatal(
      `${p.stderr.isTty ? '\n' : ''}Error: pull model manifest: Get "${url}": dial tcp: lookup ${new URL(url).host}: no such host`,
      1,
      false
    );
  }
  spinner('pulling manifest');
  p.err(p.stderr.isTty ? '\n' : '');
  const speed = p.host.kind === 'phone' ? 9e6 : 160e6;
  for (const layer of manifest.layers) {
    const label = `pulling ${layer.digest.replace('sha256:', '').slice(0, 12)}:`;
    const from = clock.now();
    for (;;) {
      const got = Math.min(layer.size, ((clock.now() - from) / 1000) * speed);
      const right = ` ${got >= layer.size ? '' : `${megabytes(got).padStart(7)}/`}${megabytes(layer.size)}${got >= layer.size ? '' : `  ${megabytes(speed)}/s`}`;
      const width = Math.max(5, p.cols - label.length - right.length - 9);
      const full = Math.round((got / layer.size) * width);
      if (p.stderr.isTty)
        p.err(
          `\r\x1b[K${label} ${`${Math.floor((got / layer.size) * 100)}%`.padStart(4)} ▕${'█'.repeat(full)}${' '.repeat(width - full)}▏${right}`
        );
      if (got >= layer.size) break;
      await p.sleep(Math.min(300, Math.max(20, ((layer.size - got) / speed) * 1000)));
    }
    p.err(p.stderr.isTty ? '\n' : `${label} 100%\n`);
  }
  p.err('verifying sha256 digest\nwriting manifest\n');
  await p.fs.save(manifestPath(p.host, ref), JSON.stringify(manifest));
  p.err('success\n');
}

async function loaded(p: Proc, model: Local): Promise<string> {
  const ml = tryService('ml');
  const [name, tag = ''] = model.name.split(':');
  const source =
    model.manifest.from ??
    (name.startsWith('hf.co/') ? name.slice(6) : FAMILIES[name.split('/').pop() ?? name]);
  const artifact =
    source && ml
      ? await p.race(
          ml.resolveModel(
            /^\d/.test(tag) && !name.startsWith('hf.co/')
              ? source.replace(/\d+(\.\d+)?b/i, tag.split('-')[0].toUpperCase())
              : source,
            p.host.volume
          )
        )
      : undefined;
  if (!artifact)
    throw new Fatal(
      'Error: 500 Internal Server Error: unable to load model: llama runner process has terminated: exit status 2',
      1,
      false
    );
  return artifact.id;
}

async function ollamaApi(host: Host, request: SimRequest): Promise<SimResponse> {
  const { pathname } = new URL(request.url);
  const all = await models(host);
  if (pathname === '/')
    return reply(200, 'Ollama is running', { 'content-type': 'text/plain; charset=utf-8' });
  if (pathname === '/api/version') return reply(200, { version: host.record.packages.ollama });
  if (pathname === '/api/tags')
    return reply(200, {
      models: all.map((m) => ({
        name: m.name,
        model: m.name,
        modified_at: new Date(m.at).toISOString(),
        size: m.size,
        digest: m.manifest.config.digest.replace('sha256:', '')
      }))
    });
  if (pathname === '/v1/models')
    return reply(200, {
      object: 'list',
      data: all.map((m) => ({
        id: m.name,
        object: 'model',
        created: Math.floor(m.at / 1000),
        owned_by: 'library'
      }))
    });
  const input = JSON.parse(request.body || '{}') as ChatRequest;
  const wanted = input.model ?? '';
  const model = all.find((m) => m.name === wanted || m.name === `${wanted}:latest`);
  if (!/^\/(api\/(chat|generate)|v1\/chat\/completions)$/.test(pathname))
    return reply(404, '404 page not found', { 'content-type': 'text/plain' });
  if (!model) return reply(404, { error: `model '${wanted}' not found` });
  const ml = tryService('ml');
  const source =
    model.manifest.from ??
    (FAMILIES[model.name.split(':')[0]] || model.name.replace(/^hf\.co\//, '').split(':')[0]);
  const artifact = await ml?.resolveModel(source, host.volume);
  if (!artifact)
    return reply(500, { error: 'unable to load model: llama runner process has terminated: exit status 2' });
  const messages: ChatMessage[] = input.messages ?? [{ role: 'user', content: input.prompt ?? '' }];
  const openai = await complete({
    artifactId: artifact.id,
    model: model.name,
    messages,
    chat: true,
    stream: pathname.startsWith('/v1') && !!input.stream,
    maxTokens: input.max_tokens
  });
  if (pathname.startsWith('/v1') || openai.status !== 200) return openai;
  const { content } = (JSON.parse(openai.body) as { choices: { message: { content: string } }[] }).choices[0]
    .message;
  const line = {
    model: model.name,
    created_at: new Date(clock.now()).toISOString(),
    ...(pathname.endsWith('chat') ? { message: { role: 'assistant', content } } : { response: content }),
    done_reason: 'stop',
    done: true
  };
  return reply(200, input.stream === false ? line : `${JSON.stringify(line)}\n`, {
    'content-type': input.stream === false ? 'application/json; charset=utf-8' : 'application/x-ndjson'
  });
}

export const ollama: Program = async (p) => {
  const [verb, ...args] = p.args;
  const names = args.filter((a) => !a.startsWith('-'));
  const version = p.host.record.packages.ollama;
  const connected = (): void => {
    if (!running(p.host))
      throw new Fatal(
        "Error: ollama server not responding - could not connect to ollama server, run 'ollama serve' to start it",
        1,
        false
      );
  };
  switch (verb) {
    case '-v':
    case '--version':
      return p.line(
        running(p.host)
          ? `ollama version is ${version}`
          : `Warning: could not connect to a running Ollama instance\nWarning: client version is ${version}`
      );
    case 'serve': {
      if (running(p.host))
        throw new Fatal('Error: listen tcp 127.0.0.1:11434: bind: address already in use', 1, false);
      const line = (source: string, text: string): void =>
        p.err(`time=${new Date(clock.now()).toISOString()} level=INFO source=${source} msg=${text}\n`);
      attended.add(`${p.host.key}:${p.pid}`);
      const daemon = p.host.addDaemon({
        pid: p.pid,
        command: 'ollama serve',
        kind: 'ollama',
        data: {
          port: '11434',
          ...((p.job.ignoresHangup || p.job.parent?.ignoresHangup || p.env.TMUX || p.env.STY) && {
            keep: '1'
          })
        }
      });
      line(
        'routes.go:1511',
        '"server config" env="map[OLLAMA_CONTEXT_LENGTH:4096 OLLAMA_HOST:http://127.0.0.1:11434 OLLAMA_KEEP_ALIVE:5m0s]"'
      );
      line('images.go:522', `"total blobs: ${(await models(p.host)).length * 5}"`);
      line('routes.go:1564', `"Listening on 127.0.0.1:11434 (version ${version})"`);
      const { sku, machine } = p.host;
      if (sku && machine)
        for (let i = 0; i < machine.gpuCount; i++)
          line(
            'types.go:42',
            `"inference compute" id=GPU-${i} library=CUDA compute=${sku.year > 2022 ? '8.9' : '8.6'} name=CUDA${i} description="NVIDIA ${sku.name.replace(/^NVIDIA /, '')}" total="${sku.vramGb}.0 GiB"`
          );
      else line('types.go:60', `"inference compute" id=cpu library=cpu total="${p.host.ramGb}.0 GiB"`);
      const { untilStopped } = await import('./python');
      await untilStopped(p, () => p.host.stopDaemon(daemon.pid));
      return 0;
    }
    case 'pull':
      connected();
      if (!names[0]) throw new Fatal('Error: accepts 1 arg(s), received 0', 1, false);
      return pull(p, names[0]);
    case 'list':
    case 'ls':
      connected();
      return p.out(
        table(
          [
            ['NAME', 'ID', 'SIZE', 'MODIFIED'],
            ...(await models(p.host)).map((m) => [m.name, m.id, megabytes(m.size), ago(m.at)])
          ],
          [],
          4
        )
      );
    case 'ps':
      connected();
      return p.line('NAME    ID    SIZE    PROCESSOR    CONTEXT    UNTIL');
    case 'rm':
      connected();
      for (const name of names) {
        const path = manifestPath(p.host, name);
        if (!(await p.fs.exists(path))) throw new Fatal(`Error: model '${name}' not found`, 1, false);
        await p.fs.rm(path);
        p.line(`deleted '${name}'`);
      }
      return 0;
    case 'show': {
      connected();
      const model = (await models(p.host)).find(
        (m) => m.name === names[0] || m.name === `${names[0]}:latest`
      );
      if (!model) throw new Fatal(`Error: model '${names[0] ?? ''}' not found`, 1, false);
      return p.line(
        `  Model\n    id        ${model.id}\n    size      ${human(model.size)}\n    layers    ${model.manifest.layers.length}\n`
      );
    }
    case 'create': {
      connected();
      const file = args[args.indexOf('-f') + 1];
      const text = await p.textOf(args.includes('-f') ? file : 'Modelfile').catch(() => {
        throw new Fatal('Error: no Modelfile or safetensors files found', 1, false);
      });
      const from = /^FROM\s+(\S+)/im.exec(text)?.[1];
      const name = names.find((n) => n !== file);
      if (!from || !name)
        throw new Fatal(
          from ? 'Error: accepts 1 arg(s), received 0' : 'Error: (line 1): no FROM line',
          1,
          false
        );
      const base = (await models(p.host)).find((m) => m.name === from || m.name === `${from}:latest`);
      const local = p.path(from);
      if (!base && !(await p.fs.exists(local)))
        throw new Fatal(`Error: pull model manifest: file does not exist`, 1, false);
      const size = base ? base.size : (await p.fs.stat(local))?.size || (await p.fs.usage(local));
      const digest = `sha256:${idText(`${name}${size}`, 64)}`;
      const system = /^SYSTEM\s+(?:"""([\s\S]*?)"""|"?(.*?)"?$)/im.exec(text);
      p.err(
        'gathering model components\ncopying file 100%\nparsing GGUF\nusing existing layer\nwriting manifest\nsuccess\n'
      );
      await p.fs.save(
        manifestPath(p.host, name),
        JSON.stringify({
          layers: base?.manifest.layers ?? [
            { mediaType: 'application/vnd.ollama.image.model', digest, size }
          ],
          config: { mediaType: '', digest, size: 0 },
          from: base ? (base.manifest.from ?? FAMILIES[base.name.split(':')[0]]) : p.fs.locate(local).path,
          system: system?.[1] ?? system?.[2]
        })
      );
      return 0;
    }
    case 'run': {
      connected();
      const [ref, ...words] = names;
      if (!ref) throw new Fatal('Error: requires at least 1 arg(s), only received 0', 1, false);
      const find = async (): Promise<Local | undefined> =>
        (await models(p.host)).find((m) => m.name === ref || m.name === `${ref}:latest`);
      if (!(await find())) await pull(p, ref);
      const model = await find();
      if (!model) return 1;
      const id = await loaded(p, model);
      const piped = p.stdin.isTty ? '' : await p.stdin.text();
      const prompt = [words.join(' '), piped].filter(Boolean).join('\n');
      const system: ChatMessage[] = model.manifest.system
        ? [{ role: 'system', content: model.manifest.system }]
        : [];
      if (prompt) {
        await generate(p, id, [...system, { role: 'user', content: prompt }]);
        return p.line('\n');
      }
      return converse(p, id, '>>> ', model.manifest.system);
    }
    case 'stop':
      return connected();
    case undefined:
    case '--help':
      return p.line(
        'Usage:\n  ollama [flags]\n  ollama [command]\n\nAvailable Commands:\n  serve       Start Ollama\n  create      Create a model\n  show        Show information for a model\n  run         Run a model\n  stop        Stop a running model\n  pull        Pull a model from a registry\n  list        List models\n  ps          List running models\n  rm          Remove a model'
      );
    default:
      throw new Fatal(`Error: unknown command "${verb}" for "ollama"`, 1, false);
  }
};
const ago = (at: number): string => {
  const minutes = Math.floor((clock.now() - at) / 60_000);
  if (minutes < 1) return 'Less than a minute ago';
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? `${hours} hour${hours === 1 ? '' : 's'} ago` : `${Math.floor(hours / 24)} days ago`;
};
