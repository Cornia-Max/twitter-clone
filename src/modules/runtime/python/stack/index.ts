import { vfs } from '@/kernel/vfs';
import { tryService } from '@/kernel/services';
import { toBase64 } from '../bytes';
import { registerPythonHost } from '../hosts';
import {
  commitOf,
  commitsOf,
  infoOf,
  isLfs,
  pathsOf,
  refsOf,
  revisionOf,
  blobOf,
  routeOf,
  treeOf
} from './hub-api';
import type { HubRepo, HubService, RepoType } from '@/contracts/hub';
import type { Unsubscribe } from '@/contracts/common';
import type { SimRequest, SimResponse } from '@/contracts/web';
import type { Host } from '../../shell/host/host';
import type { PythonCaller } from '../hosts';

interface Asked {
  url: string;
  method: string;
  token: string | null;
  body?: string | null;
}
/** `direct`: the real Hub answers this, and the interpreter may read it there. */
type Answer =
  | { direct: true; gated?: boolean }
  | {
      status: number;
      headers?: Record<string, string>;
      json?: unknown;
      body?: string;
    };

const REQUEST_ID = (): Record<string, string> => ({
  'x-request-id': `Root=1-${crypto.randomUUID().slice(0, 8)}-${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`
});
const json = (status: number, value: unknown, headers: Record<string, string> = {}): Answer => ({
  status,
  json: value,
  headers: { 'content-type': 'application/json; charset=utf-8', ...REQUEST_ID(), ...headers }
});
/** Errors carry their code and text in headers, which is what huggingface_hub reads. */
const problem = (status: number, message: string, code?: string): Answer =>
  json(status, { error: message }, { 'x-error-message': message, ...(code && { 'x-error-code': code }) });

const notThere = (signedIn: boolean): Answer =>
  signedIn
    ? problem(404, 'Repository not found', 'RepoNotFound')
    : problem(401, 'Invalid username or password.', 'RepoNotFound');

/** Real repos hardly change while a program runs. */
const real = new Map<string, Promise<HubRepo | null>>();
function find(hub: HubService | undefined, id: string, type: RepoType): Promise<HubRepo | null> {
  if (!hub) return Promise.resolve(null);
  if (hub.repos({ type }).some((repo) => repo.id.toLowerCase() === id.toLowerCase()))
    return hub.repo(id, type);
  const key = `${type}/${id}`;
  let found = real.get(key);
  if (!found) {
    found = hub.repo(id, type).catch(() => null);
    real.set(key, found);
    void found.then((repo) => repo || real.delete(key));
  }
  return found;
}

const isOurs = (repo: HubRepo): boolean => !!repo.volume || repo.provenance !== 'mirrored';

async function answer(
  { url, method, token, body }: Asked,
  { host }: Pick<PythonCaller, 'host'>
): Promise<Answer> {
  const service = tryService('hub');
  // The token says who asks, not whoever is signed in on the player's phone.
  const hub = service?.as?.(token, { volume: host.volume }) ?? service;
  const route = routeOf(url);
  const user = token ? (hub?.verifyToken(token) ?? null) : null;
  if (token && !user) return problem(401, 'Invalid username or password.');

  if (route.kind === 'telemetry') return { status: 200, headers: REQUEST_ID() };
  if (route.kind === 'validate') return json(200, { errors: [], warnings: [] });
  if (route.kind === 'whoami') {
    if (!user) return problem(401, 'Invalid username or password.');
    const me = hub?.whoami();
    return json(200, {
      type: 'user',
      id: user.username,
      name: user.username,
      fullname: user.username,
      isPro: false,
      orgs: (me?.username === user.username ? me.orgs : []).map((name) => ({
        type: 'org',
        name,
        roleInOrg: 'admin'
      })),
      auth: { type: 'access_token', accessToken: { displayName: 'token', role: user.role } }
    });
  }
  if (route.kind === 'create') {
    if (!hub || !user) return problem(401, 'Invalid username or password.');
    if (user.role === 'read')
      return problem(
        403,
        `You don't have the rights to create a model under the namespace "${user.username}"`
      );
    const asked = JSON.parse(body || '{}') as {
      name: string;
      organization?: string;
      type?: RepoType;
      private?: boolean;
      visibility?: string;
    };
    const type = asked.type ?? 'model';
    const id = asked.name.includes('/') ? asked.name : `${asked.organization ?? user.username}/${asked.name}`;
    const page = `https://huggingface.co/${type === 'model' ? '' : `${type}s/`}${id}`;
    if (await find(hub, id, type))
      return json(409, { error: `You already created this ${type} repo`, url: page });
    const made = hub.createRepo({ id, type, private: asked.private ?? asked.visibility === 'private' });
    if (!made.ok)
      return problem(/^40[13]/.test(made.error) ? Number(made.error.slice(0, 3)) : 400, made.error);
    return json(200, { url: page, name: id, id });
  }
  if (route.kind === 'list') {
    // Accounts of this world are not on the real Hub; everybody else is.
    const author = route.author?.toLowerCase();
    const me = hub?.whoami();
    const own = [user?.username, ...(user?.username === me?.username ? (me?.orgs ?? []) : [])];
    const player = service?.whoami();
    const repos = (hub?.repos({ type: route.type }) ?? []).filter(
      (repo) => isOurs(repo) && repo.owner.toLowerCase() === author
    );
    if (
      !repos.length &&
      ![...own, player?.username, ...(player?.orgs ?? [])].some((name) => name?.toLowerCase() === author)
    )
      return { direct: true };
    return json(
      200,
      repos
        .filter((repo) => !repo.private || own.includes(repo.owner))
        .filter((repo) => repo.id.toLowerCase().includes(route.search.toLowerCase()))
        .map(infoOf)
    );
  }
  if (!('id' in route) || !route.id || !route.type)
    return method === 'GET' || method === 'HEAD'
      ? { direct: true }
      : problem(403, 'This page of the Hub cannot be changed from here.');

  const { id, type } = route;
  let repo = await find(hub, id, type);
  if (!repo) {
    // Not in this world. The real Hub may know it, unless the name belongs to an account of this world.
    const me = service?.whoami();
    const owner = id.split('/')[0].toLowerCase();
    const mine = [me?.username, user?.username, ...(me?.orgs ?? [])].some((n) => n?.toLowerCase() === owner);
    return mine || (!/^(GET|HEAD)$/.test(method) && route.kind !== 'paths')
      ? notThere(!!user)
      : { direct: true };
  }
  if (repo.private && user?.username !== repo.owner && !hub?.whoami()?.orgs.includes(repo.owner))
    return notThere(!!user);

  if (!isOurs(repo)) {
    if (method !== 'GET' && method !== 'HEAD' && route.kind !== 'paths')
      return problem(403, `You don't have write access to ${id}. This repository belongs to ${repo.owner}.`);
    if (repo.gated && route.kind === 'resolve') {
      const page = `https://huggingface.co/${type === 'model' ? '' : `${type}s/`}${id}`;
      if (!user)
        return problem(
          401,
          `Access to ${type} ${id} is restricted. You must have access to it and be authenticated to access it. Please log in.`,
          'GatedRepo'
        );
      const access = hub?.access(id, type);
      if (access !== 'granted')
        return problem(
          403,
          access === 'pending'
            ? `Your request to access ${type} ${id} is awaiting a review from the repo authors.`
            : access === 'rejected'
              ? `Your request to access ${type} ${id} has been rejected by the repo's authors.`
              : `Access to ${type} ${id} is restricted and you are not in the authorized list. Visit ${page} to ask for access.`,
          'GatedRepo'
        );
    }
    return { direct: true, gated: repo.gated };
  }

  if (repo.gated && user?.username !== repo.owner && hub?.access(id, type) !== 'granted')
    return problem(
      403,
      `Access to ${type} ${id} is restricted and you are not in the authorized list.`,
      'GatedRepo'
    );

  const revision = revisionOf(url);
  let texts: Record<string, string> = {};
  if (!/^(main|refs\/heads\/main|HEAD)$/.test(revision) && revision !== commitOf(repo)) {
    const then = await hub?.at?.(id, type, revision);
    if (!then) return problem(404, `Invalid rev id: ${revision}`, 'RevisionNotFound');
    ({ texts } = then);
    repo = { ...repo, files: then.files, updatedAt: then.at };
  }

  switch (route.kind) {
    case 'info':
      return json(200, infoOf(repo));
    case 'refs':
      return json(200, refsOf(repo));
    case 'commits':
      return json(200, commitsOf(repo));
    case 'paths': {
      const asked = body ?? '';
      const paths = asked.startsWith('{')
        ? [(JSON.parse(asked) as { paths: string | string[] }).paths].flat()
        : new URLSearchParams(asked).getAll('paths');
      return json(200, pathsOf(repo, paths));
    }
    case 'tree': {
      const tree = treeOf(
        repo,
        route.path,
        new URL(url).searchParams.get('recursive')?.toLowerCase() === 'true'
      );
      return tree ? json(200, tree) : problem(404, `${route.path} does not exist on "main"`, 'EntryNotFound');
    }
    case 'resolve': {
      const file = repo.files.find(({ path }) => path === route.path);
      const headers = { ...REQUEST_ID(), 'x-repo-commit': commitOf(repo), 'accept-ranges': 'bytes' };
      if (!file || !repo.volume) {
        const missing = problem(404, 'Entry not found', 'EntryNotFound');
        return 'direct' in missing ? missing : { ...missing, headers: { ...missing.headers, ...headers } };
      }
      const etag = `"${blobOf(repo, { ...file, lfs: isLfs(file) })}"`;
      const about = {
        ...headers,
        etag,
        'content-type': 'application/octet-stream',
        ...(isLfs(file) && { 'x-linked-etag': etag, 'x-linked-size': String(file.size) })
      };
      if (method === 'HEAD')
        return { status: 200, headers: { ...about, 'content-length': String(file.size) } };
      const text = texts[file.path];
      return {
        status: 200,
        headers: about,
        body: toBase64(
          text === undefined ? await vfs.read(repo.volume, file.path) : new TextEncoder().encode(text)
        )
      };
    }
    default:
      return problem(400, 'This request cannot be answered for repositories of this world.');
  }
}

/** The same for curl, wget and git: what the Hub of this world knows about. null: the real one answers. */
export async function askHub(host: Host, request: SimRequest): Promise<SimResponse | null> {
  const signed = Object.entries(request.headers).find(
    ([name]) => name.toLowerCase() === 'authorization'
  )?.[1];
  const token = /^Bearer\s+(\S+)/i.exec(signed ?? '')?.[1] ?? null;
  const found = await answer(
    { url: request.url, method: request.method, token, body: request.body },
    { host }
  );
  if ('direct' in found) return null;
  const { status, headers = {}, json: value, body = '' } = found;
  return value === undefined
    ? { status, headers, body, ...(body && { encoding: 'base64' as const }) }
    : { status, headers, body: JSON.stringify(value) };
}

/** What Python needs from the page to talk to the Hub. The interpreter reads real files itself. */
export function startPythonStack(): Unsubscribe[] {
  return [
    registerPythonHost<Asked>('hub.route', answer),
    ...(['launch', 'next', 'emit', 'done', 'toast'] as const).map((name) =>
      registerPythonHost(`gradio.${name}`, (payload: unknown, { host, onEnd }) =>
        tryService('hub')?.gradio?.(name, payload, { volume: host.volume, onEnd })
      )
    ),
    registerPythonHost<{
      repoId: string;
      type: RepoType;
      dir: string;
      message: string;
      token: string | null;
      sizes: Record<string, number>;
      files: string[];
    }>('hub.upload', async ({ repoId, type, dir, message, token, sizes, files }, { host, settled }) => {
      const service = tryService('hub');
      const hub = service?.as?.(token, { volume: host.volume }) ?? service;
      const user = token ? hub?.verifyToken(token) : null;
      if (!hub || !user) throw new Error('401 Invalid username or password.');
      if (user.role === 'read')
        throw new Error(
          `403 You don't have write access to ${repoId} with this token. Create one with write access.`
        );
      await settled();
      const real = host.fs.real(dir);
      const { volume, path } = host.fs.locate(real);
      try {
        for (const file of files)
          if (!(await vfs.exists(volume, `${path}/${file}`)))
            throw new Error(`413 [mirrorworld] ${file} is too large for the storage of this browser.`);
        const done = await hub.uploadFolder({ repoId, type, volume, dir: path, message, sizes });
        if (!done.ok) throw new Error(/^\d{3} /.test(done.error) ? done.error : `400 ${done.error}`);
        // The address of the commit ends with its hash, which is what the library builds its own address from.
        return done.commit.split('/').at(-1);
      } finally {
        await vfs.rm(volume, path).catch(() => undefined);
      }
    })
  ];
}
