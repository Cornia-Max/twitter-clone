import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { hash, rng } from '@/kernel/rng';
import { vfs } from '@/kernel/vfs';
import { MANIFEST } from './builder/output';
import { mimeOf, readBody } from './files';
import { logRuntime } from './logs';
import { fetchFrom } from './net';
import { compilePattern, filePattern, fillPattern, matchPattern } from './patterns';
import { errorPage } from './pages';
import { invoke } from './sandbox';
import { web } from './state';
import type { Manifest } from './builder/output';
import type { Deployment, HostingProject, SimRequest, SimResponse } from '@/contracts/web';

/** What a deployment answers: redirects, files, rewrites, functions, in the order Vercel applies them. */

const manifests = new Map<string, Promise<Manifest>>();
const EMPTY: Manifest = { framework: 'Other', functions: [], pages: [], config: {} };

export function manifestOf(volume: string): Promise<Manifest> {
  let manifest = manifests.get(volume);
  if (!manifest) {
    manifest = vfs.readText(volume, MANIFEST).then(
      (text) => ({ ...EMPTY, ...(JSON.parse(text) as Manifest) }),
      () => EMPTY
    );
    manifests.set(volume, manifest);
  }
  return manifest;
}
export const forgetManifest = (volume: string): void => void manifests.delete(volume);

export const requestId = (): string =>
  `iad1::${newId('x').slice(2, 7)}-${clock.now()}-${hash(newId('r')).toString(16).padStart(12, '0')}`;

const baseHeaders = (): Record<string, string> => ({
  server: 'Vercel',
  'x-vercel-id': requestId(),
  'strict-transport-security': 'max-age=63072000',
  date: new Date(clock.now()).toUTCString()
});

export const notFound = (code: string, status = 404): SimResponse => {
  const headers = baseHeaders();
  return {
    status,
    headers: { ...headers, 'content-type': 'text/html; charset=utf-8', 'x-vercel-error': code },
    body: errorPage(status, code, headers['x-vercel-id'])
  };
};

async function fileResponse(volume: string, path: string, status = 200): Promise<SimResponse> {
  const stat = await vfs.stat(volume, path);
  const { body, encoding } = await readBody(volume, path);
  const hashed = /-[\w-]{8}\.\w+$|\/_next\/static\//.test(path);
  return {
    status,
    headers: {
      ...baseHeaders(),
      'content-type': mimeOf(path),
      'content-length': String(stat?.size ?? body.length),
      etag: `"${hash(`${volume}${path}${stat?.size}`).toString(16)}"`,
      'cache-control': hashed ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate',
      'access-control-allow-origin': '*',
      'x-vercel-cache': 'HIT',
      ...(mimeOf(path).startsWith('text/html') && { 'content-disposition': 'inline' })
    },
    body,
    encoding
  };
}

/** A path as visitors write it to the file that answers it. */
export async function findFile(
  volume: string,
  path: string,
  options: { cleanUrls?: boolean } = {}
): Promise<string | null> {
  const clean = path.length > 1 ? path.replace(/\/$/, '') : path;
  if (clean.startsWith('/.vercel')) return null;
  const candidates = [
    ...(clean === '/' ? [] : [clean]),
    `${clean === '/' ? '' : clean}/index.html`,
    ...(options.cleanUrls && clean !== '/' ? [`${clean}.html`] : [])
  ];
  for (const candidate of candidates) {
    const stat = await vfs.stat(volume, candidate);
    if (stat?.type === 'file') return candidate;
  }
  return null;
}

const inFlight = new Set<string>();

async function callFunction(
  project: HostingProject,
  deployment: Deployment,
  fn: Manifest['functions'][number],
  params: Record<string, string>,
  request: SimRequest,
  manifest: Manifest
): Promise<SimResponse> {
  const url = new URL(request.url);
  const started = clock.now();
  const base = {
    deploymentId: deployment.id,
    method: request.method,
    path: url.pathname,
    source: 'function' as const
  };
  const code = await vfs.readText(deployment.volume, fn.file);
  const limits = manifest.config.functions ?? {};
  const maxDuration = Object.entries(limits).find(([glob]) =>
    new RegExp(`^${glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*+/g, '.*')}$`).test(
      `${fn.route.slice(1)}.js`
    )
  )?.[1].maxDuration;
  const headers: Record<string, string> = {
    host: url.host,
    'x-forwarded-host': url.host,
    'x-forwarded-proto': 'https',
    'x-forwarded-for': '203.0.113.24',
    'x-real-ip': '203.0.113.24',
    ...Object.fromEntries(Object.entries(request.headers).map(([k, v]) => [k.toLowerCase(), v]))
  };
  // A function that keeps calling itself would never end on this machine; hosts cut such loops off as well.
  const loop = request.origin === 'function' && inFlight.size > 12;
  if (loop) return notFound('INFINITE_LOOP_DETECTED', 508);
  const token = newId('call');
  inFlight.add(token);
  const result = await invoke({
    instance: `${deployment.id}:${fn.route}`,
    code,
    env: web.get().deployedEnv[deployment.id] ?? {},
    request: { ...request, headers },
    params,
    timeoutMs: Math.min(60, Math.max(1, maxDuration ?? 15)) * 1000,
    onLog: (level, message) => logRuntime(project.id, { ...base, level, message }),
    onFetch: (inner) => fetchFrom({ ...inner, origin: 'function' })
  }).finally(() => inFlight.delete(token));
  const durationMs = clock.now() - started;
  if (result.kind === 'timeout') {
    logRuntime(project.id, {
      ...base,
      level: 'error',
      status: 504,
      durationMs,
      message: `Vercel Runtime Timeout Error: Task timed out after ${Math.round(durationMs / 1000)} seconds`
    });
    return notFound('FUNCTION_INVOCATION_TIMEOUT', 504);
  }
  if (result.kind === 'crash') {
    logRuntime(project.id, { ...base, level: 'error', status: 500, durationMs, message: result.message });
    return notFound('FUNCTION_INVOCATION_FAILED', 500);
  }
  const { response } = result;
  logRuntime(project.id, {
    ...base,
    level: response.status >= 500 ? 'error' : response.status >= 400 ? 'warning' : 'info',
    status: response.status,
    durationMs,
    message: ''
  });
  response.headers = {
    ...baseHeaders(),
    'cache-control': 'public, max-age=0, must-revalidate',
    'x-vercel-cache': 'MISS',
    ...response.headers
  };
  return response;
}

export async function serve(
  project: HostingProject,
  deployment: Deployment,
  request: SimRequest
): Promise<SimResponse> {
  const url = new URL(request.url);
  const { volume } = deployment;
  const manifest = await manifestOf(volume);
  const { config } = manifest;
  let path: string;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    return notFound('BAD_REQUEST', 400);
  }

  for (const rule of config.redirects ?? []) {
    const params = matchPattern(compilePattern(rule.source), path);
    if (params)
      return {
        status: rule.statusCode ?? (rule.permanent ? 308 : 307),
        headers: { ...baseHeaders(), location: fillPattern(rule.destination, params) },
        body: 'Redirecting...'
      };
  }
  const extra: Record<string, string> = {};
  for (const rule of config.headers ?? [])
    if (matchPattern(compilePattern(rule.source), path))
      for (const { key, value } of rule.headers) extra[key.toLowerCase()] = value;
  const finish = (response: SimResponse): SimResponse => ({
    ...response,
    headers: { ...response.headers, ...extra },
    ...(request.method === 'HEAD' && { body: '' })
  });

  if (config.cleanUrls && path.endsWith('.html') && (await vfs.exists(volume, path)))
    return {
      status: 308,
      headers: { ...baseHeaders(), location: path.replace(/(\/index)?\.html$/, '') || '/' },
      body: 'Redirecting...'
    };

  const next = manifest.framework === 'Next.js';
  const answer = async (target: string): Promise<SimResponse | null> => {
    const fn = manifest.functions
      .map((entry) => ({ entry, params: matchPattern(filePattern(entry.route), target) }))
      .filter(({ params }) => params)
      .sort((a, b) => Number(a.entry.route.includes('[')) - Number(b.entry.route.includes('[')))[0];
    if (fn) return callFunction(project, deployment, fn.entry, fn.params!, request, manifest);
    const file = await findFile(volume, target, { cleanUrls: config.cleanUrls || next });
    if (file)
      return request.method === 'GET' || request.method === 'HEAD'
        ? fileResponse(volume, file)
        : notFound('METHOD_NOT_ALLOWED', 405);
    const page = manifest.pages.find(
      ({ route }) => route.includes('[') && matchPattern(filePattern(route), target)
    );
    return page ? fileResponse(volume, page.file) : null;
  };

  const direct = await answer(path);
  if (direct) return finish(direct);

  for (const rule of config.rewrites ?? []) {
    const params = matchPattern(compilePattern(rule.source), path);
    if (!params) continue;
    const destination = fillPattern(rule.destination, params);
    if (/^https?:/.test(destination)) {
      return finish(await fetchFrom({ ...request, url: destination + url.search, origin: 'function' }));
    }
    const target = new URL(destination, url);
    const found = await answer(decodeURIComponent(target.pathname));
    if (found) return finish(found);
  }

  if (await vfs.exists(volume, '/404.html')) return finish(await fileResponse(volume, '/404.html', 404));
  return finish(notFound('NOT_FOUND'));
}

/** Milliseconds between a visitor's device and the nearest edge. Stable per host, with a little jitter. */
export function latency(host: string): number {
  return rng(`edge:${host}`).int(14, 60) + Math.random() * 22;
}
