import { clock } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { request as fetchFrom } from '../host/network';
import { getHost } from '../host/host';
import { Fatal, options } from '../host/proc';
import { shellState } from '../host/state';
import { human, idText, megabytes, stamp, table } from './util';
import type { Host } from '../host/host';
import type { Proc, Program } from '../host/proc';
import type { SimRequest, SimResponse } from '@/contracts/web';

/* ----------------------------------------------- answering local requests ----------------------------------------- */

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

/** What listens on a port of this machine without a program of this page behind it: the service of Ollama. */
export function answerDaemon(host: Host, port: number, request: SimRequest): Promise<SimResponse | null> {
  const here =
    port === 11434 &&
    (host.record.daemons.some((d) => d.kind === 'ollama') ||
      (host.record.services.ollama === 'active' && host.kind === 'owned'));
  return here ? ollamaApi(host, request) : Promise.resolve(null);
}

/** Nothing here makes up what a model would have said, or that a server for it were running. */
const NOT_HERE =
  'answering with a model from a server of its own is not part of this world, so nothing is started. Small models do run for real in Python on this machine: with transformers, or with "from vllm import LLM".';
const refuse = (p: Proc): never => {
  throw new Fatal(`[mirrorworld] ${p.argv[0]}: ${NOT_HERE}`, 1, false);
};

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

/** Servers that hung on a terminal are gone when the page was closed since they started. */
function tend(host: Host): void {
  for (const { kind, pid, data } of host.record.daemons)
    if (kind !== 'http' && !data.keep && !attended.has(`${host.key}:${pid}`)) host.stopDaemon(pid);
}
/** Servers whose program runs in this page. */
const attended = new Set<string>();

export function tendDaemons(): void {
  for (const [key, record] of Object.entries(shellState.get().hosts)) {
    if (!record.daemons.length) continue;
    const machine = tryService('compute')?.machine(key);
    const volume = key === 'phone' ? 'phone' : key.startsWith('ws_') ? key.slice(3) : machine?.volume;
    if (volume)
      tend(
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
  const version = p.host.pipPackages(p.env.VIRTUAL_ENV).vllm ?? '0.12.0';
  const [verb] = p.args;
  if (verb === '--version' || verb === '-v') return p.line(version);
  if (verb !== 'serve')
    throw new Fatal(
      `usage: vllm [-h] [-v] {chat,complete,serve,bench,collect-env,run-batch} ...\n\nvLLM CLI${verb ? `\nvllm: error: argument subparser: invalid choice: '${verb}'` : ''}`,
      verb ? 2 : 0,
      false
    );
  needGpu(p);
  return refuse(p);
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
/** llama-server and llama-cli: they look at the file first, as the real ones do. */
export const llama: Program = async (p) => {
  const { opts } = llamaOptions(p);
  if (opts.version) return p.line(BUILD);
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
  return refuse(p);
};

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
  if (!/^\/(api\/(chat|generate)|v1\/chat\/completions)$/.test(pathname))
    return reply(404, '404 page not found', { 'content-type': 'text/plain' });
  let wanted = '';
  try {
    wanted = (JSON.parse(request.body || '{}') as { model?: string }).model ?? '';
  } catch {
    return reply(400, { error: 'invalid character in request body' });
  }
  if (!all.some((m) => m.name === wanted || m.name === `${wanted}:latest`))
    return reply(404, { error: `model '${wanted}' not found` });
  return reply(501, { error: `[mirrorworld] ollama: ${NOT_HERE}` });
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
    case 'run':
      connected();
      if (!names[0]) throw new Fatal('Error: requires at least 1 arg(s), only received 0', 1, false);
      return refuse(p);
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
