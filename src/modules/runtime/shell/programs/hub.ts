import { clock } from '@/kernel/clock';
import { hash } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { mirror } from '@/mirror';
import { PERSONAL } from '@/contracts/runtime';
import { basename, dirname } from '@/kernel/vfs';
import { failureCode, request } from '../host/network';
import { Fatal, options } from '../host/proc';
import { globToRegex } from '../lang/glob';
import { bodyBytes } from './net';
import { repoCommand } from './hub-repos';
import { said, table, tqdm } from './util';
import type { Proc, Program } from '../host/proc';
import type { HubFile, HubService, RepoType, SpaceSdk } from '@/contracts/hub';

const SDKS: SpaceSdk[] = ['gradio', 'docker', 'static'];
const USAGE: Partial<Record<string, string>> = {
  upload:
    'Usage: hf upload [OPTIONS] REPO_ID [LOCAL_PATH] [PATH_IN_REPO]\n\n  Upload a file or a folder to the Hub. Recommended for single-commit uploads.\n\nOptions:\n  --repo-type [model|dataset|space]\n  --revision TEXT\n  --private\n  --include TEXT\n  --exclude TEXT\n  --delete TEXT          Glob patterns for files to be deleted from the repo while committing.\n  --commit-message TEXT\n  --create-pr\n  --token TEXT\n\nExamples:\n  $ hf upload my-cool-model . .\n  $ hf upload Wauplin/my-cool-model ./models/model.safetensors',
  download:
    'Usage: hf download [OPTIONS] REPO_ID [FILENAMES]...\n\n  Download files from the Hub.\n\nOptions:\n  --repo-type [model|dataset|space]\n  --revision TEXT\n  --include TEXT\n  --exclude TEXT\n  --local-dir TEXT\n  --token TEXT',
  'repo create':
    'Usage: hf repo create [OPTIONS] REPO_ID\n\n  Create a new repo on the Hub.\n\nOptions:\n  --repo-type [model|dataset|space]\n  --space-sdk TEXT       gradio, docker or static. Required when --repo-type is space.\n  --private\n  --exist-ok\n  --token TEXT',
  'repo-files delete':
    'Usage: hf repo-files delete [OPTIONS] REPO_ID PATTERNS...\n\n  Delete files from a repo on the Hub.\n\nOptions:\n  --repo-type [model|dataset|space]\n  --revision TEXT\n  --commit-message TEXT\n  --create-pr\n  --token TEXT\n\nExamples:\n  $ hf repo-files delete my-cool-model file.txt "*.json" folder/'
};

const tokenPath = (p: Proc): string => `${p.env.HF_HOME ?? `${p.host.home}/.cache/huggingface`}/token`;
export const hubToken = async (p: Proc): Promise<string | null> =>
  p.env.HF_TOKEN ??
  p.env.HUGGING_FACE_HUB_TOKEN ??
  ((await p.fs.readText(tokenPath(p)).catch(() => '')).trim() || null);

/** The Hub as the token on this machine opens it, whoever is signed in on the player's phone. */
export async function hubHere(p: Proc, given?: string | null): Promise<HubService | undefined> {
  const hub = tryService('hub');
  const token = given ?? (await hubToken(p));
  return hub?.as?.(token, { volume: p.host.volume }) ?? hub;
}
async function identity(p: Proc): Promise<{ username: string; role: string } | null> {
  const token = await hubToken(p);
  return token ? (tryService('hub')?.verifyToken(token) ?? null) : null;
}
const kindOf = (value: string | true | undefined): RepoType => {
  const type = typeof value === 'string' ? value : 'model';
  if (!/^(model|dataset|space)$/.test(type))
    throw new Fatal(
      `Error: Invalid value for '--repo-type': '${type}' is not one of 'model', 'dataset', 'space'.`,
      2,
      false
    );
  return type as RepoType;
};
const webPath = (type: RepoType, id: string): string => `${type === 'model' ? '' : `${type}s/`}${id}`;
const offline = (): Fatal =>
  new Fatal(
    `Error: Cannot send a request to huggingface.co: [Errno -3] Temporary failure in name resolution`,
    1,
    false
  );

async function login(p: Proc, given: string | null, forGit = false): Promise<number> {
  const hub = tryService('hub');
  if (!hub) throw offline();
  let token = given;
  if (!token) {
    p.out(
      `
    _|    _|  _|    _|    _|_|_|    _|_|_|  _|_|_|  _|      _|    _|_|_|      _|_|_|_|    _|_|      _|_|_|  _|_|_|_|
    _|    _|  _|    _|  _|        _|          _|    _|_|    _|  _|            _|        _|    _|  _|        _|
    _|_|_|_|  _|    _|  _|  _|_|  _|  _|_|    _|    _|  _|  _|  _|  _|_|      _|_|_|    _|_|_|_|  _|        _|_|_|
    _|    _|  _|    _|  _|    _|  _|    _|    _|    _|    _|_|  _|    _|      _|        _|    _|  _|        _|
    _|    _|    _|_|      _|_|_|    _|_|_|  _|_|_|  _|      _|    _|_|_|      _|        _|    _|    _|_|_|  _|_|_|_|

`
        .replace(/^ {4}.*$/gm, (line) => (p.cols >= 118 ? line : ''))
        .replace(/\n{3,}/g, '\n')
    );
    if (await hubToken(p))
      p.line(
        '    A token is already saved on your machine. Run `hf auth whoami` to get more information or `hf auth logout` if you want to log out.\n    Setting a new token will erase the existing one.'
      );
    p.line(
      '    To log in, `huggingface_hub` requires a token generated from https://huggingface.co/settings/tokens .'
    );
    token = ((await p.ask('Enter your token (input will not be visible): ', { secret: true })) ?? '').trim();
    if (!token) throw new Fatal('\nAborted!', 1, false);
  }
  await p.sleep(400);
  const user = hub.verifyToken(token);
  if (!user)
    throw new Fatal(
      token.startsWith('hf_')
        ? 'Error: Invalid user token. Check it on https://huggingface.co/settings/tokens and try again.'
        : 'ValueError: Invalid token passed!',
      1,
      false
    );
  if (forGit || (!given && said(await p.ask('Add token as git credential? [y/N] '), false))) {
    const store = `${p.host.home}/.git-credentials`;
    const others = (await p.fs.readText(store).catch(() => ''))
      .split('\n')
      .filter((line) => line && !line.endsWith('@huggingface.co'));
    await p.fs.save(store, [...others, `https://hf_user:${token}@huggingface.co`, ''].join('\n'));
    p.line('Token has been saved in your configured git credential helpers (store).');
  }
  await p.fs.save(tokenPath(p), token);
  const inTheWay = ['HF_TOKEN', 'HUGGING_FACE_HUB_TOKEN'].find(
    (name) => p.env[name] && p.env[name] !== token
  );
  await p.fs.chmod(tokenPath(p), 0o600);
  p.line(
    `Token is valid (permission: ${user.role}).\nThe token \`${user.name ?? user.username}\` has been saved to ${dirname(tokenPath(p))}/stored_tokens\nYour token has been saved to ${tokenPath(p)}\nLogin successful.\nThe current active token is: \`${user.name ?? user.username}\``
  );
  if (inTheWay)
    p.line(
      `Note: Environment variable\`${inTheWay}\` is set and is the current active token independently from the token you've just configured.`
    );
  return 0;
}

interface Listing {
  files: HubFile[];
  /** Files that are not what they are today, because another revision was asked for. */
  texts?: Record<string, string>;
  volume?: string;
  gated: boolean;
  private: boolean;
  commit: string;
  owner: string;
}
async function listing(p: Proc, id: string, type: RepoType, token?: string | null): Promise<Listing | null> {
  const hub = await hubHere(p, token);
  // Another commit, another folder: what was changed since the last download is fetched again.
  const change = hub?.changed?.(id, type);
  const commit =
    change?.sha ??
    Array.from({ length: 5 }, (_, i) => hash(`${id}:${i}`).toString(16).padStart(8, '0'))
      .join('')
      .slice(0, 40);
  const repo = await p.race(hub?.repo(id, type).catch(() => null) ?? Promise.resolve(null));
  if (repo)
    return {
      files: repo.files,
      volume: repo.volume,
      gated: repo.gated,
      private: repo.private,
      commit,
      owner: repo.owner
    };
  if (hub) return null;
  const real = await p.race(mirror.hfRepo(`${type}s`, id));
  return (
    real && {
      files: real.siblings.map((s) => ({ path: s.path, size: s.size ?? 0 })),
      gated: false,
      private: false,
      commit,
      owner: id.split('/')[0]
    }
  );
}

/** Bigger files keep their real size on disk but not their bytes. */
const KEEP_BYTES = 4_500_000;

export interface Download {
  repo: string;
  type?: RepoType;
  only?: string[];
  include?: string[];
  exclude?: string[];
  localDir?: string;
  quiet?: boolean;
  token?: string;
  /** A commit or 'refs/pr/3'. Default: main. */
  revision?: string;
}
/** snapshot_download: real small files, weights with their real size. Returns the directory. */
export async function download(p: Proc, input: Download): Promise<string> {
  const { repo, type = 'model', only = [], include = [], exclude = [] } = input;
  if (!/^[\w.-]+(\/[\w.-]+)?$/.test(repo))
    throw new Fatal(
      `HFValidationError: Repo id must be in the form 'repo_name' or 'namespace/repo_name': '${repo}'. Use \`repo_type\` argument if needed.`,
      1,
      false
    );
  const token = input.token ?? (await hubToken(p));
  const user = token ? (tryService('hub')?.verifyToken(token) ?? null) : null;
  // A wrong token is refused before anything else is looked at, also for what everybody may read.
  if (token && !user && tryService('hub'))
    throw new Fatal(
      `401 Client Error. (Request ID: Root=1-${hash(repo + clock.now()).toString(16)}-${hash(`${clock.now()}`).toString(16)})\n\nRepository Not Found for url: https://huggingface.co/api/${type}s/${repo}/revision/main.\nPlease make sure you specified the correct \`repo_id\` and \`repo_type\`.\nIf you are trying to access a private or gated repo, make sure you are authenticated.\nInvalid credentials in Authorization header`,
      1,
      false
    );
  let found: Listing | null;
  try {
    found = await listing(p, repo, type, token);
  } catch {
    p.job.check();
    throw offline();
  }
  if (!found || (found.private && !tryService('hub')?.as && user?.username !== found.owner))
    throw new Fatal(
      `404 Client Error. (Request ID: Root=1-${hash(repo + clock.now()).toString(16)}-${hash(`${clock.now()}`).toString(16)})\n\nRepository Not Found for url: https://huggingface.co/api/${type}s/${repo}/revision/main.\nPlease make sure you specified the correct \`repo_id\` and \`repo_type\`.\nIf you are trying to access a private or gated repo, make sure you are authenticated. For more details, see https://huggingface.co/docs/huggingface_hub/authentication`,
      1,
      false
    );
  if (found.gated && !user)
    throw new Fatal(
      `Access denied. This repository requires approval.\n401 Client Error.\n\nCannot access gated repo for url https://huggingface.co/${webPath(type, repo)}/resolve/main/config.json.\nAccess to ${type} ${repo} is restricted. You must have access to it and be authenticated to access it. Please log in.`,
      1,
      false
    );
  if (found.gated && user) {
    const access = (await hubHere(p, token))?.access(repo, type);
    if (access !== 'granted')
      throw new Fatal(
        `Access denied. This repository requires approval.\n403 Client Error.\n\nCannot access gated repo for url https://huggingface.co/${webPath(type, repo)}/resolve/main/config.json.\n${
          access === 'pending'
            ? `Your request to access ${type} ${repo} is awaiting a review from the repo authors.`
            : access === 'rejected'
              ? `Your request to access ${type} ${repo} has been rejected by the repo's authors.`
              : `Access to ${type} ${repo} is restricted and you are not in the authorized list. Visit https://huggingface.co/${webPath(type, repo)} to ask for access.`
        }`,
        1,
        false
      );
  }
  const revision = /^(?:main|refs\/heads\/main|HEAD|)$/.test(input.revision ?? '') ? 'main' : input.revision!;
  if (revision !== 'main' && found.volume) {
    const then = await p.race((await hubHere(p, token))?.at?.(repo, type, revision) ?? Promise.resolve(null));
    if (!then)
      throw new Fatal(
        `404 Client Error. (Request ID: Root=1-${hash(repo + clock.now()).toString(16)}-${hash(`${clock.now()}`).toString(16)})\n\nRevision Not Found for url: https://huggingface.co/api/${type}s/${repo}/revision/${encodeURIComponent(revision)}.\nInvalid rev id: ${revision}`,
        1,
        false
      );
    found = {
      ...found,
      files: then.files,
      texts: then.texts,
      commit: then.sha,
      volume: then.volume ?? found.volume
    };
  }
  const match = (globs: string[], path: string): boolean =>
    globs.some((g) => globToRegex(g.replace(/\/$/, '/*')).test(path) || globToRegex(g).test(basename(path)));
  const files = found.files.filter(
    (f) =>
      (!only.length || only.includes(f.path)) &&
      (!include.length || match(include, f.path)) &&
      !match(exclude, f.path)
  );
  for (const wanted of only)
    if (!found.files.some((f) => f.path === wanted))
      throw new Fatal(
        `404 Client Error.\n\nEntry Not Found for url: https://huggingface.co/${webPath(type, repo)}/resolve/${revision}/${wanted}.`,
        1,
        false
      );

  const cache = `${p.env.HF_HUB_CACHE ?? `${p.env.HF_HOME ?? `${p.host.home}/.cache/huggingface`}/hub`}/${type}s--${repo.replace('/', '--')}`;
  const target = input.localDir ? p.path(input.localDir) : `${cache}/snapshots/${found.commit}`;
  const speed = p.host.kind === 'phone' ? 11e6 : 420e6;
  const started = clock.now();
  const bars = p.stderr.isTty && !input.quiet;
  let done = 0;
  const overall = (): string =>
    tqdm({
      label: `Fetching ${files.length} files`,
      done,
      total: files.length,
      seconds: (clock.now() - started) / 1000,
      cols: p.cols
    });
  if (bars && files.length > 1) p.err(`\r${overall()}`);
  for (const file of files) {
    const path = `${target}/${file.path}`;
    const existing = await p.fs.stat(path);
    const text = found.texts?.[file.path];
    // Two versions of a file may be of the same length.
    if (!existing || revision !== 'main' || (file.size > 0 && existing.size !== file.size)) {
      const seconds = file.size / speed;
      const room = await p.host.free(target);
      const part = `${input.localDir ? `${target}/.cache/huggingface/download` : `${cache}/blobs`}/${hash(file.path).toString(16)}.incomplete`;
      if (file.size > room)
        p.err(
          `/usr/local/lib/python3.14/dist-packages/huggingface_hub/file_download.py:801: UserWarning: Not enough free disk space to download the file. The expected file size is: ${(file.size / 1e6).toFixed(2)} MB. The target location ${dirname(part)} only has ${(room / 1e6).toFixed(2)} MB free disk space.\n  warnings.warn(\n`
        );
      if (seconds > 0.3) {
        const from = clock.now();
        for (;;) {
          const spent = (clock.now() - from) / 1000;
          const got = Math.min(file.size, room, spent * speed);
          if (bars)
            p.err(
              `\r\x1b[K${tqdm({ label: basename(file.path), done: got, total: file.size, seconds: spent, bytes: true, cols: p.cols })}`
            );
          if (got >= file.size || got >= room) break;
          await p.sleep(Math.min(500, Math.max(20, (seconds - spent) * 1000)));
        }
        if (bars) p.err('\n');
      }
      if (file.size > room) {
        await p.fs.save(part, '');
        await p.fs.setNominalSize(part, Math.floor(room));
        throw new Fatal('OSError: [Errno 28] No space left on device', 1, false);
      }
      if (await p.fs.exists(part)) await p.fs.rm(part);
      await store(p, { repo, type, file, path, volume: found.volume, text, revision, token });
    }
    done++;
    if (bars && files.length > 1) p.err(`\r\x1b[K${overall()}`);
  }
  if (bars && files.length > 1) p.err('\n');
  if (!input.localDir) await p.fs.save(`${cache}/refs/${revision}`, found.commit);
  return target;
}

async function store(
  p: Proc,
  {
    repo,
    type,
    file,
    path,
    volume,
    text,
    revision,
    token
  }: {
    repo: string;
    type: RepoType;
    file: HubFile;
    path: string;
    volume?: string;
    text?: string;
    revision: string;
    token?: string | null;
  }
): Promise<void> {
  if (text !== undefined) return p.fs.save(path, text);
  if (volume) {
    const { vfs } = await import('@/kernel/vfs');
    await p.fs.save(path, await vfs.read(volume, `/${file.path}`));
  } else {
    let data: Uint8Array | null = null;
    if (file.size <= KEEP_BYTES)
      try {
        const answer = await p.race(
          request(p.host, {
            ...(token && { headers: { authorization: `Bearer ${token}` } }),
            url: `https://huggingface.co/${webPath(type, repo)}/resolve/${encodeURIComponent(revision)}/${file.path.split('/').map(encodeURIComponent).join('/')}`
          })
        );
        if (answer.status === 200) data = bodyBytes(answer);
      } catch (error) {
        p.job.check();
        if (!failureCode(error)) throw error;
      }
    if (data) return p.fs.save(path, data);
    // Same text git-lfs keeps in place of a big file.
    await p.fs.save(
      path,
      `version https://git-lfs.github.com/spec/v1\noid sha256:${Array.from({ length: 8 }, (_, i) => hash(`${repo}/${file.path}:${i}`).toString(16).padStart(8, '0')).join('')}\nsize ${file.size}\n`
    );
  }
  if (file.size > ((await p.fs.stat(path))?.stored ?? 0)) await p.fs.setNominalSize(path, file.size);
}

/** For what only somebody with an account may do. */
async function signIn(p: Proc, given?: string): Promise<{ hub: HubService; username: string }> {
  const token = given ?? (await hubToken(p));
  const hub = await hubHere(p, token);
  if (!hub) throw offline();
  const user = token ? hub.verifyToken(token) : null;
  if (!user)
    throw new Fatal(
      '401 Client Error: Unauthorized for url: https://huggingface.co/api/whoami-v2\nInvalid username or password.',
      1,
      false
    );
  return { hub, username: user.username };
}

async function upload(p: Proc, args: string[]): Promise<number> {
  const { opts, all, rest } = options(
    p,
    'q',
    {
      'repo-type:': 'type',
      'commit-message:': 'message',
      'commit-description:': 'description',
      private: 'private',
      'include:': 'include',
      'exclude:': 'exclude',
      'token:': 'token',
      'revision:': 'revision',
      quiet: 'q',
      'create-pr': 'pr',
      'delete:': 'delete'
    },
    { args, status: 2 }
  );
  if (!tryService('hub')) throw offline();
  const [id, local = '.', inRepo] = rest;
  if (!id)
    throw new Fatal(
      "Usage: hf upload [OPTIONS] REPO_ID [LOCAL_PATH] [PATH_IN_REPO]\nTry 'hf upload --help' for help.\n\nError: Missing argument 'REPO_ID'.",
      2,
      false
    );
  const type = kindOf(opts.type);
  const token = typeof opts.token === 'string' ? opts.token : await hubToken(p);
  const hub = (await hubHere(p, token)) as HubService;
  const user = token ? hub.verifyToken(token) : null;
  if (!user)
    throw new Fatal(
      token
        ? '401 Client Error: Unauthorized for url: https://huggingface.co/api/repos/create\nInvalid username or password.'
        : '401 Client Error: Unauthorized for url: https://huggingface.co/api/repos/create\n\nRepository Not Found or not logged in. Run `hf auth login` first.',
      1,
      false
    );
  const repoId = id.includes('/') ? id : `${user.username}/${id}`;
  if (user.role === 'read')
    throw new Fatal(
      (await hub.repo(repoId, type))
        ? `403 Forbidden: Forbidden: you must use a write token to upload to a repository..\nCannot access content at: https://huggingface.co/api/${type}s/${repoId}/preupload/main.\nMake sure your token has the correct permissions.`
        : `403 Forbidden: You don't have the rights to create a ${type} under the namespace "${user.username}".\nCannot access content at: https://huggingface.co/api/repos/create.\nMake sure your token has the correct permissions.`,
      1,
      false
    );
  const stat = await p.statOf(local);
  // On the computer of a person it is always a slip: their settings, history and logins would be public.
  if (p.host.volume.startsWith(PERSONAL) && stat.type === 'dir' && stat.path === p.host.home)
    throw new Fatal(
      `Error: Refusing to upload the whole home folder ${p.host.home}. Put the files that belong to ${repoId} into a folder of their own and upload that folder.`,
      1,
      false
    );
  const branch = typeof opts.revision === 'string' ? opts.revision.replace(/^refs\/heads\//, '') : 'main';
  if (!(await hub.repo(repoId, type))) {
    if (opts.pr)
      throw new Fatal(
        `404 Client Error: Not Found for url: https://huggingface.co/api/${type}s/${repoId}/preupload/main`,
        1,
        false
      );
    const made = hub.createRepo({ id: repoId, type, private: !!opts.private });
    if (!made.ok) throw new Fatal(made.error, 1, false);
  }
  if (
    branch !== 'main' &&
    !opts.pr &&
    !hub.refs?.(repoId, type)?.branches.some(({ name }) => name === branch)
  ) {
    const made = await hub.createBranch?.({ repoId, type, name: branch });
    if (made && !made.ok) throw new Fatal(made.error, 1, false);
  }
  const files: { path: string; name: string; size: number; stored: number }[] = [];
  const include = all.include ?? [];
  const exclude = [...(all.exclude ?? []), '.git/*', '.cache/*'];
  const keep = (name: string): boolean =>
    (!include.length ||
      include.some((g) => globToRegex(g).test(name) || globToRegex(g).test(basename(name)))) &&
    !exclude.some((g) => name.startsWith(g.replace(/\*$/, '')) || globToRegex(g).test(name));
  if (stat.type === 'dir') {
    for await (const { stat: f } of p.fs.walk(stat.path)) {
      const name = f.path.slice(stat.path.length).replace(/^\//, '');
      if (f.type === 'file' && keep(name))
        files.push({
          path: f.path,
          name: `${inRepo ? `${inRepo.replace(/^\.?\/?|\/$/g, '')}/` : ''}${name}`.replace(/^\//, ''),
          size: f.size,
          stored: f.stored
        });
    }
  } else files.push({ path: stat.path, name: inRepo ?? stat.name, size: stat.size, stored: stat.stored });
  if (!files.length)
    throw new Fatal(
      `Error: No files have been modified since last commit. Skipping to prevent empty commit.`,
      0,
      false
    );

  const total = files.reduce((sum, f) => sum + f.size, 0);
  const speed = p.host.kind === 'phone' ? 5e6 : 190e6;
  const began = clock.now();
  if (!opts.q) p.err(`Start hashing ${files.length} files.\nFinished hashing ${files.length} files.\n`);
  for (;;) {
    const spent = (clock.now() - began) / 1000;
    const sent = Math.min(total, spent * speed);
    if (p.stderr.isTty && !opts.q)
      p.err(
        `\r\x1b[K${tqdm({ label: `Processing Files (${files.filter((f) => f.size <= sent).length} / ${files.length})`, done: sent, total, seconds: spent, bytes: true, cols: p.cols })}`
      );
    if (sent >= total) break;
    await p.sleep(Math.min(500, Math.max(20, ((total - sent) / speed) * 1000)));
  }
  if (p.stderr.isTty && !opts.q) p.err('\n');

  // The Hub copies a directory of one volume, so what goes up is laid out in one first.
  const spot = p.fs.locate(stat.path);
  const staging = `/.hf-upload-${p.pid}`;
  const { vfs } = await import('@/kernel/vfs');
  const direct =
    stat.type === 'dir' &&
    !inRepo &&
    !include.length &&
    !(all.exclude ?? []).length &&
    !(await p.fs.exists(`${stat.path}/.git`));
  if (!direct)
    for (const f of files) await vfs.write(spot.volume, `${staging}/${f.name}`, await p.fs.read(f.path));
  // What `--delete` takes away: old files that this upload does not bring again.
  const gone = opts.delete
    ? ((await hub.repo(repoId, type))?.files ?? []).filter(({ path }) => !files.some((f) => f.name === path))
    : [];
  try {
    const result = await p.race(
      hub.uploadFolder({
        repoId,
        type,
        volume: spot.volume,
        dir: direct ? spot.path : staging,
        message:
          typeof opts.message === 'string'
            ? opts.message
            : `Upload ${stat.type === 'dir' ? 'folder' : files[0].name} using huggingface_hub`,
        body: typeof opts.description === 'string' ? opts.description : undefined,
        branch,
        createPr: !!opts.pr,
        remove: (all.delete ?? []).flatMap((glob) =>
          gone.filter(({ path }) => globToRegex(glob.replace(/\/$/, '/*')).test(path)).map(({ path }) => path)
        ),
        sizes: Object.fromEntries(files.filter((f) => f.size !== f.stored).map((f) => [f.name, f.size]))
      })
    );
    if (!result.ok) throw new Fatal(result.error, 1, false);
    if (result.pull) {
      p.line(result.pull);
      return 0;
    }
  } finally {
    if (!direct) await vfs.rm(spot.volume, staging).catch(() => undefined);
  }
  p.line(
    `https://huggingface.co/${webPath(type, repoId)}/${stat.type === 'dir' ? `tree/${branch}/${inRepo ?? '.'}` : `blob/${branch}/${files[0].name}`}`
  );
  return 0;
}

export const hf: Program = async (p) => {
  const legacy = p.name === 'huggingface-cli';
  let [verb, ...args] = p.args;
  if (legacy && verb) {
    const now =
      { login: 'auth login', logout: 'auth logout', whoami: 'auth whoami', 'scan-cache': 'cache ls' }[verb] ??
      verb;
    p.err(
      `${p.stderr.isTty ? '\x1b[33m' : ''}Warning: \`huggingface-cli ${verb}\` is deprecated. Use \`hf ${now}\` instead.${p.stderr.isTty ? '\x1b[0m' : ''}\n`
    );
    if (/^(login|logout|whoami)$/.test(verb)) [verb, args] = ['auth', [verb, ...args]];
    if (verb === 'scan-cache') [verb, args] = ['cache', ['ls', ...args]];
  }
  if (args.includes('--help')) {
    const how = USAGE[`${verb} ${args[0]}`] ?? USAGE[verb];
    if (how) return p.line(how);
  }
  const version = p.host.pipPackages(p.env.VIRTUAL_ENV)['huggingface-hub'] ?? '0.36.0';
  switch (verb) {
    case 'auth': {
      const [action, ...more] = args;
      if (action === 'login') {
        const { opts } = options(
          p,
          '',
          { 'token:': 'token', 'add-to-git-credential': 'git', force: 'force' },
          { args: more, status: 2 }
        );
        return login(p, typeof opts.token === 'string' ? opts.token : null, !!opts.git);
      }
      if (action === 'logout') {
        if (!(await p.fs.exists(tokenPath(p)))) return p.line('Not logged in!');
        await p.fs.rm(tokenPath(p));
        return p.line('Successfully logged out from all access tokens.');
      }
      if (action === 'token') {
        // For scripts: TOKEN=$(hf auth token)
        const token = await hubToken(p);
        if (!token) throw new Fatal('Not logged in', 1, false);
        return p.line(token);
      }
      if (action === 'whoami') {
        const token = await hubToken(p);
        if (!token) {
          p.line('Not logged in');
          return 1;
        }
        const user = await identity(p);
        if (!user)
          throw new Fatal(
            'Invalid user token.\n401 Client Error: Unauthorized for url: https://huggingface.co/api/whoami-v2',
            1,
            false
          );
        const orgs = (await hubHere(p))?.whoami()?.orgs ?? [];
        return p.line(`${user.username}${orgs.length ? `\norgs:  ${orgs.join(',')}` : ''}`);
      }
      if (action === 'list')
        return p.line(
          (await hubToken(p))
            ? `  name    token\n- ------- ----------\n* ${(await identity(p))?.username ?? 'default'}  hf_****${(await hubToken(p))?.slice(-4)}`
            : 'No access tokens found.'
        );
      break;
    }
    case 'download': {
      const { opts, all, rest } = options(
        p,
        'q',
        {
          'repo-type:': 'type',
          'local-dir:': 'dir',
          'include:': 'include',
          'exclude:': 'exclude',
          'revision:': 'revision',
          'token:': 'token',
          'cache-dir:': 'cache',
          quiet: 'q',
          'force-download': 'force',
          'max-workers:': 'workers',
          'local-dir-use-symlinks:': 'links',
          'resume-download': 'resume'
        },
        { args, status: 2 }
      );
      const [repo, ...only] = rest;
      if (!repo)
        throw new Fatal(
          "Usage: hf download [OPTIONS] REPO_ID [FILENAMES]...\nTry 'hf download --help' for help.\n\nError: Missing argument 'REPO_ID'.",
          2,
          false
        );
      const dir = await download(p, {
        repo,
        type: kindOf(opts.type),
        only,
        include: all.include,
        exclude: all.exclude,
        localDir: typeof opts.dir === 'string' ? opts.dir : undefined,
        token: typeof opts.token === 'string' ? opts.token : undefined,
        revision: typeof opts.revision === 'string' ? opts.revision : undefined,
        quiet: !!opts.q
      });
      return p.line(only.length === 1 ? `${dir}/${only[0]}` : dir);
    }
    case 'upload':
    case 'upload-large-folder':
      return upload(p, args);
    case 'repo':
    case 'repos': {
      const [action, ...more] = args;
      if (action !== 'create') {
        const done = await repoCommand(p, args, (token) => signIn(p, token), kindOf);
        if (done === null) break;
        return done;
      }
      const { opts, rest } = options(
        p,
        'y',
        {
          'repo-type:': 'type',
          'type:': 'type',
          private: 'private',
          'exist-ok': 'ok',
          'organization:': 'org',
          yes: 'y',
          'token:': 'token',
          'space_sdk:': 'sdk',
          'space-sdk:': 'sdk'
        },
        { args: more, status: 2 }
      );
      const given = typeof opts.token === 'string' ? opts.token : await hubToken(p);
      const hub = await hubHere(p, given);
      const user = given ? hub?.verifyToken(given) : null;
      if (!hub) throw offline();
      if (!user)
        throw new Fatal(
          '401 Client Error: Unauthorized for url: https://huggingface.co/api/repos/create\nInvalid username or password.',
          1,
          false
        );
      const id = rest[0]?.includes('/') ? rest[0] : `${opts.org ?? user.username}/${rest[0] ?? ''}`;
      if (!rest[0]) throw new Fatal("Error: Missing argument 'REPO_ID'.", 2, false);
      const type = kindOf(opts.type);
      const sdk = SDKS.find((one) => one === opts.sdk);
      if (type === 'space' && !sdk)
        throw new Fatal(
          opts.sdk
            ? `ValueError: Invalid space_sdk. Please choose one of ['gradio', 'docker', 'static'].`
            : `ValueError: No space_sdk provided. \`create_repo\` expects space_sdk to be one of ['gradio', 'docker', 'static'] when repo_type is 'space'\``,
          1,
          false
        );
      const made = hub.createRepo({ id, type, private: !!opts.private, sdk });
      if (!made.ok && !opts.ok) throw new Fatal(made.error, 1, false);
      return p.line(
        `Successfully created ${id} on the Hub.\nYour repo is now available at https://huggingface.co/${webPath(type, id)}`
      );
    }
    case 'repo-files': {
      if (args[0] !== 'delete') break;
      const { opts, rest } = options(
        p,
        '',
        {
          'repo-type:': 'type',
          'revision:': 'revision',
          'commit-message:': 'message',
          'create-pr': 'pr',
          'token:': 'token'
        },
        { args: args.slice(1), status: 2 }
      );
      const [repoId, ...globs] = rest;
      if (!globs.length)
        throw new Fatal(`Error: Missing argument '${repoId ? 'PATTERNS...' : 'REPO_ID'}'.`, 2, false);
      const type = kindOf(opts.type);
      const { hub } = await signIn(p, typeof opts.token === 'string' ? opts.token : undefined);
      const branch = typeof opts.revision === 'string' ? opts.revision : 'main';
      const there = (branch === 'main' ? await hub.repo(repoId, type) : await hub.at?.(repoId, type, branch))
        ?.files;
      const remove = (there ?? [])
        .map(({ path }) => path)
        .filter((path) => globs.some((glob) => globToRegex(glob.replace(/\/$/, '/*')).test(path)));
      if (there && !remove.length) throw new Fatal('Error: No files matched the given patterns.', 1, false);
      const done = await hub.commit?.({
        repoId,
        type,
        title: typeof opts.message === 'string' ? opts.message : 'Delete files with huggingface_hub',
        add: [],
        remove,
        branch,
        createPr: !!opts.pr
      });
      if (!done?.ok) throw new Fatal(done?.error ?? 'Not possible here.', 1, false);
      return p.line(`Files correctly deleted from repo. Commit: ${done.commit}.`);
    }
    case 'cache': {
      const root = `${p.env.HF_HOME ?? `${p.host.home}/.cache/huggingface`}/hub`;
      const repos = (await p.fs.isDir(root))
        ? (await p.fs.list(root)).filter((s) => /^(model|dataset|space)s--/.test(s.name))
        : [];
      if (args[0] === 'rm') {
        for (const target of args.slice(1).filter((a) => !a.startsWith('-'))) {
          const dir = repos.find((r) =>
            r.name.endsWith(target.replace(/^(model|dataset|space)s?\//, '').replace('/', '--'))
          );
          if (!dir) throw new Fatal(`Error: No cached repo matches '${target}'.`, 1, false);
          await p.fs.rm(dir.path);
          p.line(`Deleted ${target}`);
        }
        return 0;
      }
      if (!repos.length) return p.line('No cached repositories found.');
      const rows = [['ID', 'SIZE', 'NB FILES', 'LOCAL PATH']];
      for (const repo of repos) {
        let size = 0;
        let count = 0;
        for await (const { stat } of p.fs.walk(repo.path))
          if (stat.type === 'file' && stat.path.includes('/snapshots/')) {
            size += stat.size;
            count++;
          }
        rows.push([
          repo.name.replace(/^(\w+)s--/, '$1/').replace('--', '/'),
          size > 1e9 ? `${(size / 1e9).toFixed(1)}G` : `${(size / 1e6).toFixed(1)}M`,
          String(count),
          repo.path
        ]);
      }
      return p.out(table(rows, [1, 2], 2));
    }
    case 'endpoints': {
      const { endpoints } = await import('./hub-endpoints');
      return endpoints(p, args, await hubToken(p), (await identity(p))?.username);
    }
    case 'env':
      return p.line(
        `\nCopy-and-paste the text below in your GitHub issue.\n\n- huggingface_hub version: ${version}\n- Platform: Linux-${p.host.kernel}-x86_64-with-glibc2.39\n- Python version: 3.14.2\n- Running in iPython ?: No\n- Running in notebook ?: No\n- Token path ?: ${tokenPath(p)}\n- Has saved token ?: ${(await hubToken(p)) ? 'True' : 'False'}\n- Who am I ?: ${(await identity(p))?.username ?? 'None'}`
      );
    case 'version':
    case '--version':
      return p.line(legacy ? `huggingface_hub version: ${version}` : version);
    case undefined:
    case '--help':
      return p.line(
        'Usage: hf [OPTIONS] COMMAND [ARGS]...\n\n  Hugging Face Hub CLI\n\nCommands:\n  auth        Manage authentication (login, logout, token, whoami).\n  cache       Manage local cache directory.\n  download    Download files from the Hub.\n  endpoints   Manage Hugging Face Inference Endpoints.\n  repo        Manage repos on the Hub (create, delete, move, settings, list, branch, tag).\n  repo-files  Manage files in a repo on the Hub (delete).\n  upload      Upload a file or a folder to the Hub.\n  env         Print information about the environment.\n  version     Print information about the hf version.'
      );
  }
  throw new Fatal(
    `Usage: hf [OPTIONS] COMMAND [ARGS]...\nTry 'hf --help' for help.\n\nError: No such command '${[verb, ...args.slice(0, 1)].filter((a) => a && !a.startsWith('-')).join(' ')}'.`,
    2,
    false
  );
};

/* ---------------------------------------------------------- wandb -------------------------------------------------- */

export const wandb: Program = async (p) => {
  const [verb, ...args] = p.args;
  const version = p.host.pipPackages(p.env.VIRTUAL_ENV).wandb ?? '0.23.1';
  const settings = p.path('wandb/settings');
  const say = (text: string): void =>
    p.err(`${p.stderr.isTty ? '\x1b[34;1mwandb\x1b[0m' : 'wandb'}: ${text}\n`);
  switch (verb) {
    case '--version':
      return p.line(`wandb, version ${version}`);
    case 'login': {
      const { opts, rest } = options(
        p,
        '',
        { relogin: 'relogin', 'host:': 'host', cloud: 'cloud', verify: 'verify', 'anonymously:': 'anon' },
        { args, status: 2 }
      );
      const netrc = `${p.host.home}/.netrc`;
      const known = await p.fs.readText(netrc).catch(() => '');
      if (known.includes('api.wandb.ai') && !opts.relogin && !rest[0])
        return say(
          'Currently logged in to https://api.wandb.ai. Use `wandb login --relogin` to force relogin'
        );
      let key = rest[0];
      if (!key) {
        say(
          'Logging into https://api.wandb.ai. (Learn how to deploy a W&B server locally: https://wandb.me/wandb-server)'
        );
        say('Create a new API key at: https://wandb.ai/authorize');
        say('Paste an API key from your profile and hit enter:');
        key = ((await p.ask('', { secret: true })) ?? '').trim();
      }
      if (!key) throw new Fatal('Aborted!', 1, false);
      if (key.length < 40)
        throw new Fatal(`Error: API key must have 40+ characters, has ${key.length}.`, 1, false);
      // Nothing is kept of a key that this world did not make: it might open a real account.
      if (!tryService('wandb')?.viewer(key))
        throw new Fatal(
          'wandb: ERROR API key verification failed for host https://api.wandb.ai: invalid API key\n[mirrorworld] Only keys made at https://wandb.ai/authorize in this world open an account here.',
          1,
          false
        );
      await p.fs.save(
        netrc,
        `${known.replace(/machine api\.wandb\.ai\n(?:\s+.*\n?)*/, '')}machine api.wandb.ai\n  login user\n  password ${key}\n`
      );
      await p.fs.chmod(netrc, 0o600);
      return say(`Appending key for api.wandb.ai to your netrc file: ${netrc}`);
    }
    case 'offline':
    case 'online':
    case 'disabled':
    case 'enabled':
      await p.fs.save(settings, `[default]\nmode = ${verb === 'enabled' ? 'online' : verb}\n`);
      return p.line(
        {
          offline:
            'W&B offline. Running your script from this directory will only write metadata locally. Use wandb disabled to completely turn off W&B.',
          online: 'W&B online. Running your script from this directory will now sync to the cloud.',
          disabled: 'W&B disabled.',
          enabled: 'W&B enabled.'
        }[verb]
      );
    case 'status':
      return p.line(
        `Current Settings\n${JSON.stringify({ base_url: 'https://api.wandb.ai', mode: /mode = (\w+)/.exec(await p.fs.readText(settings).catch(() => ''))?.[1] ?? 'online' }, null, 2)}`
      );
    case 'sync': {
      const { opts, rest } = options(
        p,
        '',
        { 'sync-all': 'all', 'include-synced': 'again' },
        { args, status: 2 }
      );
      const folders = async (): Promise<string[]> =>
        (await p.fs.list(p.path('wandb')).catch(() => []))
          .map(({ path }) => path)
          .filter((path) => /\/offline-run-[^/]+$/.test(path));
      const done = (dir: string): Promise<boolean> => p.fs.exists(`${dir}/.synced`);
      let dirs = rest.map((path) => p.path(path));
      if (!dirs.length) {
        const waiting: string[] = [];
        for (const dir of await folders()) if (opts.again || !(await done(dir))) waiting.push(dir);
        if (!opts.all)
          return p.line(
            [
              `wandb: Number of runs to be synced: ${waiting.length}`,
              ...waiting.map((dir) => `wandb:   wandb/${basename(dir)}`),
              ...(waiting.length ? ['wandb: Sync all of them with: wandb sync --sync-all'] : [])
            ].join('\n')
          );
        dirs = waiting;
      }
      const key =
        p.env.WANDB_API_KEY ??
        /machine api\.wandb\.ai\n(?:.*\n)*?\s+password (\S+)/.exec(
          await p.fs.readText(`${p.host.home}/.netrc`).catch(() => '')
        )?.[1];
      const site = tryService('wandb');
      if (!key || !site) throw new Fatal('Error: api_key not configured. Run wandb login first.', 1, false);
      for (const dir of dirs) {
        const { volume, path } = p.host.fs.locate(p.host.fs.real(dir));
        try {
          const run = await site.sync(key, { volume, dir: path, machineId: p.host.machineId });
          p.line(`Syncing: https://wandb.ai/${run.entity}/${run.project}/runs/${run.id} ... done.`);
          await p.fs.save(`${dir}/.synced`, '');
        } catch (error) {
          throw new Fatal(`Error: ${(error as Error).message}`, 1, false);
        }
      }
      return;
    }
    case undefined:
      return p.line(
        'Usage: wandb [OPTIONS] COMMAND [ARGS]...\n\n  Use wandb.\n\nCommands:\n  disabled  Disable W&B.\n  enabled   Enable W&B.\n  login     Login to Weights & Biases\n  offline   Disable W&B sync\n  online    Enable W&B sync\n  status    Show configuration settings\n  sync      Upload existing W&B run data to the cloud'
      );
    default:
      throw new Fatal(
        `Usage: wandb [OPTIONS] COMMAND [ARGS]...\nTry 'wandb --help' for help.\n\nError: No such command '${verb}'.`,
        2,
        false
      );
  }
};
