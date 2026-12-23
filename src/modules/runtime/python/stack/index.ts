import { clock } from '@/kernel/clock';
import { vfs } from '@/kernel/vfs';
import { tryService } from '@/kernel/services';
import { toBase64 } from '../bytes';
import { registerPythonHost } from '../hosts';
import {
  commitOf,
  commitsOf,
  digest,
  discussionOf,
  discussionsOf,
  infoOf,
  isLfs,
  pathsOf,
  refsOf,
  revisionOf,
  blobOf,
  routeOf,
  treeOf
} from './hub-api';
import type { HubDone, HubRepo, HubService, RepoType, SpaceSdk } from '@/contracts/hub';
import type { Unsubscribe } from '@/contracts/common';
import type { HubRoute } from './hub-api';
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
  /** `url`: where it is on the real Hub when it has another name here. `commit`: the number the repository has here. */
  | { direct: true; gated?: boolean; url?: string; commit?: string }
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
  // What the player changes there counts from that moment.
  if (hub.changed?.(id, type)) return hub.repo(id, type).catch(() => null);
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

/** What came of a change, as the Hub says it. */
const outcome = (done: HubDone | undefined, value: unknown = {}): Answer => {
  if (done?.ok) return json(200, value);
  const [, status, text] = /^(\d{3}) ?(?:Client Error: |Forbidden: )?([^]*)$/.exec(done?.error ?? '') ?? [];
  return problem(
    Number(status ?? 400),
    text ?? done?.error ?? 'Not possible here.',
    status === '404' && /epository/.test(text) ? 'RepoNotFound' : undefined
  );
};

const BRANCH = /^refs\/heads\//;
/** Everything that changes a repo of this world or talks in its Community tab. Null: only a look at it. */
async function change(
  hub: HubService,
  route: HubRoute,
  method: string,
  body: string | null | undefined
): Promise<Answer | null> {
  if (
    !('id' in route) ||
    !route.id ||
    !route.type ||
    (/^(GET|HEAD)$/.test(method) && route.kind !== 'discussions')
  )
    return null;
  const at = { repoId: route.id, type: route.type };
  const asked = (body?.startsWith('{') ? JSON.parse(body) : {}) as Record<string, unknown>;
  const text = (key: string): string | undefined => {
    const value = asked[key];
    return typeof value === 'string' ? value : undefined;
  };
  switch (route.kind) {
    case 'branch':
      return outcome(
        method === 'DELETE'
          ? await hub.deleteBranch?.({ ...at, name: route.name })
          : await hub.createBranch?.({
              ...at,
              name: route.name,
              from: text('startingPoint')?.replace(BRANCH, '')
            })
      );
    case 'tag':
      return outcome(
        method === 'DELETE'
          ? hub.deleteTag?.({ ...at, name: route.name })
          : hub.createTag?.({
              ...at,
              name: text('tag') ?? '',
              revision: route.name,
              message: text('message')
            })
      );
    case 'settings': {
      const hidden = asked.private ?? (asked.visibility && asked.visibility === 'private');
      const { gated } = asked;
      return outcome(
        hub.updateRepo?.({
          ...at,
          ...(typeof hidden === 'boolean' && { private: hidden }),
          ...((gated === false || gated === 'auto' || gated === 'manual') && { gated })
        }),
        asked
      );
    }
    case 'discussions': {
      const list = hub.discussions(at.repoId, at.type);
      const one = list.find(({ num }) => num === route.num);
      if (/^(GET|HEAD)$/.test(method)) {
        if (one) return json(200, discussionOf(one));
        // The threads of a real repo that nobody of this world wrote in are on the real Hub.
        const ours = list.length || !!hub.refs?.(at.repoId, at.type);
        return ours && !route.num ? json(200, discussionsOf(list)) : null;
      }
      if (!route.num) {
        if (asked.pullRequest)
          return problem(
            400,
            '[mirrorworld] An empty pull request cannot be opened here. Send the files with it: create_commit(..., create_pr=True) or upload_file(..., create_pr=True).'
          );
        const opened = await hub.openDiscussion?.({
          ...at,
          title: text('title') ?? '',
          text: text('description') ?? ''
        });
        return outcome(opened, { num: opened?.ok ? opened.num : 0, pullRequest: false });
      }
      if (route.action === 'comment') {
        const done = await hub.comment?.({ ...at, num: route.num, text: text('comment') ?? '' });
        const said = hub.discussions(at.repoId, at.type).find(({ num }) => num === route.num);
        const events = said ? (discussionOf(said) as { events: unknown[] }).events : [];
        return outcome(done, { newMessage: events.at(-1) });
      }
      const to = route.action === 'merge' ? 'merged' : asked.status === 'open' ? 'open' : 'closed';
      if (route.action !== 'merge' && route.action !== 'status')
        return problem(400, '[mirrorworld] This can only be changed on the page of the discussion.');
      const done = await hub.settle?.({ ...at, num: route.num, to, text: text('comment') });
      return outcome(done, {
        newStatus: {
          id: digest(`${at.repoId}#${route.num}/${to}`, 40).slice(0, 24),
          type: 'status-change',
          author: { name: hub.whoami()?.username },
          createdAt: new Date(clock.now()).toISOString(),
          data: { status: to }
        }
      });
    }
    default:
      return null;
  }
}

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
      sdk?: SpaceSdk;
    };
    const type = asked.type ?? 'model';
    const id = asked.name.includes('/') ? asked.name : `${asked.organization ?? user.username}/${asked.name}`;
    const page = `https://huggingface.co/${type === 'model' ? '' : `${type}s/`}${id}`;
    if (await find(hub, id, type))
      return json(409, { error: `You already created this ${type} repo`, url: page });
    const made = hub.createRepo({
      id,
      type,
      private: asked.private ?? asked.visibility === 'private',
      sdk: asked.sdk
    });
    if (!made.ok)
      return problem(/^40[13]/.test(made.error) ? Number(made.error.slice(0, 3)) : 400, made.error);
    return json(200, { url: page, name: id, id });
  }
  if (route.kind === 'delete' || route.kind === 'move') {
    if (!hub || !user) return problem(401, 'Invalid username or password.');
    const asked = JSON.parse(body || '{}') as Partial<
      Record<'name' | 'organization' | 'fromRepo' | 'toRepo', string>
    > & { type?: RepoType };
    const type = asked.type ?? 'model';
    const id = asked.name?.includes('/')
      ? asked.name
      : `${asked.organization ?? user.username}/${asked.name}`;
    return outcome(
      route.kind === 'delete'
        ? hub.deleteRepo?.({ repoId: id, type })
        : hub.moveRepo?.({ from: asked.fromRepo ?? '', to: asked.toRepo ?? '', type })
    );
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
    const invented = [...own, player?.username, ...(player?.orgs ?? [])].some(
      (name) => name?.toLowerCase() === author
    );
    // What was changed or published here under a real name stands among what is really there.
    const { pathname, search } = new URL(url);
    const there = invented ? null : ((await hub?.ask?.(pathname + search).catch(() => null)) ?? null);
    if (!there && !repos.length && !invented) return { direct: true };
    return json(200, [
      ...(Array.isArray(there?.data) ? (there.data as object[]) : []),
      ...repos
        .filter((repo) => !repo.private || own.includes(repo.owner))
        .filter((repo) => repo.id.toLowerCase().includes(route.search.toLowerCase()))
        .map(infoOf)
    ]);
  }
  if (!('id' in route) || !route.id || !route.type)
    return method === 'GET' || method === 'HEAD'
      ? { direct: true }
      : problem(403, 'This page of the Hub cannot be changed from here.');

  const { id, type } = route;
  if (hub && (user || /^(GET|HEAD)$/.test(method))) {
    const done = await change(hub, route, method, body);
    if (done) return done;
  }
  const laid = hub?.changed?.(id, type);
  if (laid?.gone) return notThere(!!user);
  let repo = await find(hub, id, type);
  // InferenceClient asks this before it calls a model.
  if (type === 'model' && route.kind === 'info' && url.includes('inferenceProviderMapping')) {
    const listed = await service?.providers?.(id, user?.username ?? null);
    const info =
      repo && isOurs(repo) ? infoOf(repo) : (await hub?.ask?.(`/api/models/${id}`).catch(() => null))?.data;
    if (listed && info) return json(200, { ...info, inferenceProviderMapping: listed });
  }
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
    if (!laid) return { direct: true, gated: repo.gated };
    // Changed here: its lists come from here, its files too where they differ, and the rest from the real one.
    const commit = laid.sha ?? commitOf(repo);
    const api = `/api/${type}s/${repo.id}`;
    if (route.kind === 'info') {
      const info = await hub?.ask?.(api);
      return info?.data ? json(200, { ...info.data, ...(!laid.sha && { sha: commit }) }) : notThere(!!user);
    }
    if (route.kind === 'refs')
      return json(200, {
        tags: [],
        branches: [{ name: 'main', ref: 'refs/heads/main', targetCommit: commit }],
        converts: []
      });
    if (route.kind === 'commits') return json(200, (await hub?.ask?.(`${api}/commits/main`))?.data ?? []);
    if (route.kind === 'resolve') {
      if (!laid.own.includes(route.path)) {
        const page = `${type === 'model' ? '' : `${type}s/`}${laid.original}`;
        const revision = revisionOf(url);
        const file = route.path.split('/').map(encodeURIComponent).join('/');
        return {
          direct: true,
          gated: laid.closed,
          url: `https://huggingface.co/${page}/resolve/${revision === commit ? 'main' : encodeURIComponent(revision)}/${file}`,
          commit
        };
      }
    } else if (route.kind !== 'tree' && route.kind !== 'paths') return { direct: true };
    repo = { ...repo, volume: laid.volume };
  }

  if (!laid && repo.gated && user?.username !== repo.owner && hub?.access(id, type) !== 'granted')
    return problem(
      403,
      `Access to ${type} ${id} is restricted and you are not in the authorized list.`,
      'GatedRepo'
    );

  const revision = revisionOf(url);
  let texts: Record<string, string> = {};
  const lines = hub?.commits?.(id, type, revision) ?? [];
  const newest = laid?.sha ?? commitOf(repo);
  if (!/^(main|refs\/heads\/main|HEAD)$/.test(revision) && revision !== newest && !laid) {
    const then = await hub?.at?.(id, type, revision);
    if (!then) return problem(404, `Invalid rev id: ${revision}`, 'RevisionNotFound');
    ({ texts } = then);
    repo = {
      ...repo,
      files: then.files,
      updatedAt: then.at,
      head: then.sha,
      volume: then.volume ?? repo.volume
    };
  }

  switch (route.kind) {
    case 'info':
      return json(200, infoOf(repo));
    case 'refs':
      return json(200, refsOf(repo, hub?.refs?.(id, type)));
    case 'commits':
      return json(200, commitsOf(repo, lines));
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
      return tree
        ? json(200, tree)
        : problem(404, `${route.path} does not exist on "${revision}"`, 'EntryNotFound');
    }
    case 'resolve': {
      const file = repo.files.find(({ path }) => path === route.path);
      const headers = { ...REQUEST_ID(), 'x-repo-commit': newest, 'accept-ranges': 'bytes' };
      if (!file || !repo.volume) {
        const missing = problem(404, 'Entry not found', 'EntryNotFound');
        return 'direct' in missing ? missing : { ...missing, headers: { ...missing.headers, ...headers } };
      }
      if (file.lost)
        return problem(
          404,
          '[mirrorworld] Of this old version only the size is still known.',
          'EntryNotFound'
        );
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
  if ('direct' in found) {
    if (!found.url || found.gated) return null;
    // Whether this visitor may have it has been looked at: the file itself is the real one.
    const { untouched } = await import('@/mirror');
    const file = await untouched.raw(found.url, { base64: true });
    return (
      file && {
        status: file.status,
        headers: { 'content-type': file.contentType, 'x-repo-commit': found.commit ?? '' },
        body: file.body,
        ...(file.encoding && { encoding: 'base64' as const })
      }
    );
  }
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
    ...(['ready', 'failed', 'next', 'emit', 'done'] as const).map((name) =>
      registerPythonHost(`endpoint.${name}`, (payload: unknown, { host, onEnd }) =>
        tryService('hub')?.serve?.(name, payload, { volume: host.volume, onEnd })
      )
    ),
    // The real library asks this too (preupload), so nobody waits for an upload that will be turned away.
    registerPythonHost<{ repoId: string; type: RepoType; token: string | null; createPr?: boolean }>(
      'hub.mayUpload',
      ({ token, ...input }, { host }) => {
        const service = tryService('hub');
        const no = (service?.as?.(token, { volume: host.volume }) ?? service)?.mayUpload?.(input);
        if (no) throw new Error(no);
      }
    ),
    registerPythonHost<{
      repoId: string;
      type: RepoType;
      dir: string;
      message: string;
      token: string | null;
      sizes: Record<string, number>;
      files: string[];
      body: string | null;
      branch: string | null;
      createPr?: boolean;
      remove?: string[];
    }>('hub.upload', async ({ token, files, dir, ...change }, { host, settled }) => {
      const { repoId, body, branch, ...rest } = change;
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
        const done = await hub.uploadFolder({
          ...rest,
          repoId,
          body: body ?? undefined,
          branch: branch ?? undefined,
          volume,
          dir: path
        });
        if (!done.ok) throw new Error(/^\d{3} /.test(done.error) ? done.error : `400 ${done.error}`);
        // The address of the commit ends with its hash, which is what the library builds its own address from.
        return { oid: done.commit.split('/').at(-1), pull: done.pull };
      } finally {
        await vfs.rm(volume, path).catch(() => undefined);
      }
    })
  ];
}
