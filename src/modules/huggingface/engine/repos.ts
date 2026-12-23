import { bus } from '@/kernel/bus';
import { clock, DAY } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { vfs } from '@/kernel/vfs';
import { deliverEmail } from '@/world/comms';
import { LICENSES } from '../data/facets';
import { cardProblems, libraryOf, pipelineOf, readCard, setMeta, tagsOf } from './card';
import {
  addWave,
  lastMonth,
  launch,
  newGrowth,
  setTail,
  stop,
  totalAt,
  trendingAt,
  audience
} from './growth';
import { findSecrets } from './secrets';
import { fingerprint, findToken, revokeToken } from './tokens';
import { inspect, isLfs, isText, pointerSize } from './inspect';
import { commitReal, deleteReal, gateReal, hideReal, hushReal, isReal, moveReal } from './real';
import { asPerson, belongs, isPro, LOCKED, lockOf, me, owns } from './me';
import { filePathProblem, nounOf, repoIdProblem, repoNameProblem } from './names';
import { historyKey, onBranch } from './branches';
import { commits, findRepo, hub, keyOf, liveRepos, pathOf, repos, tell, threads } from './state';
import type { HubRepo, RepoType } from '@/contracts/hub';
import type { Id, Ms } from '@/contracts/common';
import type { Commit, CommitChange, Person, RepoFile, RepoKey, RepoRecord } from './types';

declare module '@/kernel/bus' {
  interface WorldEvents {
    /** A commit reached a repo that exists only in this world. */
    'huggingface.commit': { key: RepoKey; first: boolean };
    'huggingface.published': { key: RepoKey };
  }
}

export type Outcome<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const no = (error: string): { ok: false; error: string } => ({ ok: false, error });

const LICENCES = LICENSES.map(({ id }) => id);
const GB = 1e9;

export const newSha = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(20)), (b) => b.toString(16).padStart(2, '0')).join('');

/* ------------------------------------------------------ reading ----------------------------------------------------- */

/** Private repos are invisible to everybody else; to the player they simply do not exist when signed out. */
export const canSee = (repo: RepoRecord, account = me()): boolean =>
  !repo.private || owns(repo.owner, account) || belongs(repo.owner, account);

export const usedBytes = (list: { size: number }[]): number => list.reduce((sum, { size }) => sum + size, 0);
/** With what its branches keep. */
export const storedBytes = (repo: RepoRecord): number =>
  usedBytes(repo.files) +
  Object.values(repo.branches ?? {}).reduce((sum, { files }) => sum + usedBytes(files), 0);
export const privateLimit = (): number => (isPro() ? 1000 : 100) * GB + hub.get().storageGrantGb * GB;
export const privateUsed = (): number =>
  liveRepos()
    .filter((repo) => repo.private && owns(repo.owner))
    .reduce((sum, repo) => sum + storedBytes(repo), 0);

/** Likes the player gave themselves count like everybody's. */
export const likesOf = (repo: RepoRecord, now: Ms = clock.now()): number =>
  totalAt(repo.growth, 'likes', now) + (hub.get().likes[repo.key] ? 1 : 0);

export function toHubRepo(repo: RepoRecord): HubRepo {
  const now = clock.now();
  const type = repo.type;
  return {
    id: repo.id,
    type,
    owner: repo.owner,
    ownerAvatarUrl: ownerAvatar(repo),
    provenance: repo.by,
    private: repo.private,
    gated: !!repo.gated,
    likes: likesOf(repo, now),
    downloads: lastMonth(repo.growth, now),
    trendingScore: trendingAt(repo.growth, now),
    head: repo.head,
    tags: tagsOf(type, repo.meta, repo.files, repo.inspection),
    pipeline: type === 'model' ? pipelineOf(repo.meta, repo.inspection) : undefined,
    library: type === 'model' ? libraryOf(repo.meta, repo.files, repo.inspection) : undefined,
    license: repo.meta.license,
    createdAt: repo.createdAt,
    updatedAt: repo.updatedAt,
    readme: repo.readme,
    files: repo.files.map(({ path, size, lfs }) => ({ path, size, lfs })),
    params: repo.inspection.params,
    volume: repo.volume,
    artifactId: repo.artifactId,
    likedByPlayer: !!hub.get().likes[repo.key]
  };
}

export function ownerAvatar(repo: RepoRecord): string | undefined {
  const org = hub.get().orgs[repo.owner.toLowerCase()];
  if (org) return org.avatarUrl;
  const account = me();
  if (account?.username.toLowerCase() === repo.owner.toLowerCase()) return account.avatarUrl;
  return commits.get().byKey[repo.key]?.at(-1)?.author.avatarUrl;
}

/* ------------------------------------------------------ writing ----------------------------------------------------- */

/** One writer per repo: a push and an edit in the browser must not lose each other's files. */
const chains = new Map<RepoKey, Promise<unknown>>();
function inOrder<T>(key: RepoKey, work: () => Promise<T>): Promise<T> {
  const next = (chains.get(key) ?? Promise.resolve()).catch(() => undefined).then(work);
  chains.set(key, next);
  return next;
}
export const settled = (key: RepoKey): Promise<unknown> =>
  (chains.get(key) ?? Promise.resolve()).catch(() => undefined);

const GITATTRIBUTES = [
  ...'7z arrow bin bz2 ckpt ftz gz h5 joblib lfs.* mlmodel model msgpack npy npz onnx ot parquet pb pickle pkl pt pth rar safetensors tar.* tar tflite tgz wasm xz zip zst'
    .split(' ')
    .map((ending) => `*.${ending} filter=lfs diff=lfs merge=lfs -text`),
  'saved_model/**/* filter=lfs diff=lfs merge=lfs -text',
  '*tfevents* filter=lfs diff=lfs merge=lfs -text\n'
].join('\n');

const STATIC_PAGE = `<!doctype html>
<html>
	<head>
		<meta charset="utf-8" />
		<meta name="viewport" content="width=device-width" />
		<title>My static Space</title>
		<link rel="stylesheet" href="style.css" />
	</head>
	<body>
		<div class="card">
			<h1>Welcome to your static Space!</h1>
			<p>You can modify this app directly by editing <i>index.html</i> in the Files and versions tab.</p>
			<p>
				Also don't forget to check the
				<a href="https://huggingface.co/docs/hub/spaces" target="_blank">Spaces documentation</a>.
			</p>
		</div>
	</body>
</html>
`;
const STATIC_CSS = `body {
	padding: 2rem;
	font-family: -apple-system, BlinkMacSystemFont, "Arial", sans-serif;
}

h1 {
	font-size: 16px;
	margin-top: 0;
}

p {
	color: rgb(107, 114, 128);
	font-size: 15px;
	margin-bottom: 10px;
	margin-top: 5px;
}

.card {
	max-width: 620px;
	margin: 0 auto;
	padding: 16px;
	border: 1px solid lightgray;
	border-radius: 16px;
}

.card p:last-child {
	margin-bottom: 0;
}
`;

export interface NewRepo {
  id: string;
  type: RepoType;
  private?: boolean;
  license?: string;
  space?: {
    sdk: 'gradio' | 'docker' | 'static';
    emoji: string;
    colorFrom: string;
    colorTo: string;
    short?: string;
    hardware?: string;
    /** The app of a template. */
    files?: { path: string; content: string }[];
  };
  /** For repos of other people in this world. */
  by?: { provenance: 'fictional' | 'simulated'; actorId?: Id; person: Person };
  /** Whose token is used, when it is not whoever is signed in on the phone. */
  as?: ReturnType<typeof me>;
  at?: Ms;
}

export function createRepo(input: NewRepo): Outcome<{ repo: RepoRecord }> {
  const problem = repoIdProblem(input.id);
  if (problem) return no(problem);
  const [owner, name] = input.id.split('/');
  const key = keyOf(input.type, input.id);
  const account = input.as === undefined ? me() : input.as;
  if (!input.by) {
    if (!account)
      return no('401 Client Error: Unauthorized for url: https://huggingface.co/api/repos/create');
    if (!owns(owner, account))
      return no(
        `403 Forbidden: You don't have the rights to create a ${nounOf(input.type).toLowerCase()} under the namespace "${owner}".`
      );
    if (lockOf(account)) return no(LOCKED);
  }
  if (findRepo(input.type, input.id))
    return no(`You already created this ${nounOf(input.type).toLowerCase()} repo`);
  const now = input.at ?? clock.now();
  const sha = newSha();
  const record: RepoRecord = {
    key,
    id: input.id,
    type: input.type,
    owner,
    by: input.by?.provenance ?? 'player',
    actorId: input.by?.actorId,
    private: input.private ?? false,
    gated: false,
    createdAt: now,
    updatedAt: now,
    volume: `repo_${newId('hf').slice(3)}`,
    files: [],
    meta: readCard(undefined),
    inspection: {},
    growth: newGrowth(input.id),
    head: sha,
    hardware: input.type === 'space' ? (input.space?.hardware ?? 'cpu-basic') : undefined
  };
  repos.set((s) => {
    s.byKey[key] = record;
    delete s.moved[key];
  });
  commits.set((s) => void (s.byKey[key] = []));

  const add: Upload[] = [{ path: '.gitattributes', content: GITATTRIBUTES }];
  if (input.type === 'space' && input.space) {
    const { sdk, emoji, colorFrom, colorTo, short } = input.space;
    const title = name.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    const readme = setMeta('', {
      title,
      emoji,
      colorFrom,
      colorTo,
      sdk,
      ...(sdk === 'gradio' && { sdk_version: '6.2.0', app_file: 'app.py' }),
      pinned: false,
      ...(input.license && { license: input.license }),
      ...(short && { short_description: short })
    });
    add.push({
      path: 'README.md',
      content: `${readme}\nCheck out the configuration reference at https://huggingface.co/docs/hub/spaces-config-reference\n`
    });
    add.push(...(input.space.files ?? []));
    if (sdk === 'static')
      add.push({ path: 'index.html', content: STATIC_PAGE }, { path: 'style.css', content: STATIC_CSS });
  } else if (input.license) add.push({ path: 'README.md', content: setMeta('', { license: input.license }) });
  void commit(key, {
    title: 'initial commit',
    author: input.by?.person ?? asPerson(account),
    add,
    sha,
    quiet: true,
    at: now
  });
  bus.emit('hub.repo', { repo: toHubRepo(record), event: 'created' });
  return { ok: true, repo: record };
}

export type Upload = {
  path: string;
  /** Real size when what is stored is only a stand-in. */
  size?: number;
} & (
  | { content: string | Uint8Array; from?: undefined }
  | { content?: undefined; from: { volume: string; path: string } }
);

const contentOf = async (upload: Upload): Promise<string | Uint8Array> =>
  upload.content ?? vfs.raw(upload.from.volume, upload.from.path);
const asText = (content: string | Uint8Array): string =>
  typeof content === 'string' ? content : new TextDecoder().decode(content);

export interface CommitInput {
  title: string;
  body?: string;
  author?: Person;
  add?: Upload[];
  remove?: string[];
  rename?: { from: string; to: string };
  sha?: string;
  at?: Ms;
  pr?: number;
  artifactId?: Id;
  /** Setting up, not news. */
  quiet?: boolean;
  /** Left out: main. */
  branch?: string;
}

const history = (repo: RepoRecord): string => `${repo.base ?? repo.volume}_history`;

/** Keeps one version of a text file and returns its address. */
async function keep(repo: RepoRecord, text: string): Promise<string> {
  const address = fingerprint(`${text.length}:${text}`);
  if (!(await vfs.exists(history(repo), `/${address}`))) await vfs.write(history(repo), `/${address}`, text);
  return address;
}
export const oldText = (repo: RepoRecord, address: string): Promise<string> =>
  vfs.readText(history(repo), `/${address}`);

export const readFile = (repo: RepoRecord, path: string): Promise<string> =>
  vfs.readText(repo.volume, `/${path}`);

export function commit(key: RepoKey, input: CommitInput): Promise<Outcome<{ sha: string }>> {
  if (isReal(key)) return commitReal(key, { author: asPerson(), ...input });
  return inOrder(key, async () => {
    const main = repos.get().byKey[key];
    if (!main || main.deletedAt) return no('404 Client Error: Repository Not Found');
    const repo = onBranch(main, input.branch);
    if (!repo) return no(`404 Client Error: Invalid rev id: ${input.branch}`);
    if (repo.disabled) return no('403 Forbidden: Access to this repository is disabled.');
    const add = input.add ?? [];
    for (const { path } of add) {
      const problem = filePathProblem(path);
      if (problem) return no(`${problem}: ${path}`);
    }
    const readmeUpload = add.find(({ path }) => path === 'README.md');
    const readmeText = readmeUpload && asText(await contentOf(readmeUpload));
    if (readmeText !== undefined && !input.quiet) {
      const problems = cardProblems(readmeText, repo.type, LICENCES);
      if (problems.length) return no(`Invalid metadata in README.md.\n- ${problems.join('\n- ')}`);
    }

    const sha = input.sha ?? newSha();
    const files = new Map(repo.files.map((file) => [file.path, file]));
    const changes: CommitChange[] = [];
    const exposed: { file: string; text: string }[] = [];
    /** The disk changes only once nothing can be refused any more. */
    const work: (() => Promise<unknown>)[] = [];

    for (const upload of add) {
      const content = await contentOf(upload);
      const stored = typeof content === 'string' ? new TextEncoder().encode(content).length : content.length;
      const size = Math.max(stored, upload.size ?? pointerSize(content) ?? 0);
      const nominal = size > stored;
      const old = files.get(upload.path);
      const wasText = old && !old.nominal && isText(upload.path, old.size);
      const before = wasText ? await readFile(repo, upload.path).catch(() => undefined) : undefined;
      const after = !nominal && isText(upload.path, size) ? asText(content) : undefined;
      if (old && before !== undefined && before === after) continue;
      work.push(async () => vfs.write(repo.volume, `/${upload.path}`, await contentOf(upload)));
      if (after !== undefined) exposed.push({ file: upload.path, text: after });
      files.set(upload.path, {
        path: upload.path,
        size,
        sha,
        ...(isLfs(upload.path, size) && { lfs: true }),
        ...(nominal && { nominal: true })
      });
      changes.push({
        path: upload.path,
        kind: old ? 'modified' : 'added',
        sizeBefore: old?.size ?? 0,
        sizeAfter: size,
        before: before === undefined ? undefined : await keep(repo, before),
        after: after === undefined ? undefined : await keep(repo, after)
      });
    }
    for (const path of input.remove ?? [])
      for (const file of [...files.values()].filter(
        (f) => f.path === path || f.path.startsWith(`${path}/`)
      )) {
        const text =
          !file.nominal && isText(file.path, file.size)
            ? await readFile(repo, file.path).catch(() => undefined)
            : undefined;
        changes.push({
          path: file.path,
          kind: 'deleted',
          sizeBefore: file.size,
          sizeAfter: 0,
          before: text === undefined ? undefined : await keep(repo, text)
        });
        files.delete(file.path);
        work.push(() => vfs.rm(repo.volume, `/${file.path}`).catch(() => undefined));
      }
    if (input.rename) {
      const { from, to } = input.rename;
      const file = files.get(from);
      const problem = filePathProblem(to);
      if (!file) return no(`Entry not found: ${from}`);
      if (problem) return no(problem);
      if (files.has(to)) return no('A file with the same name already exists');
      work.push(() => vfs.move(repo.volume, `/${from}`, `/${to}`));
      files.delete(from);
      files.set(to, { ...file, path: to, sha });
      changes.push({ path: to, from, kind: 'renamed', sizeBefore: file.size, sizeAfter: file.size });
    }
    if (!changes.length && !input.quiet)
      return no('No files have been modified since last commit. Skipping to prevent empty commit.');

    const list = [...files.values()].sort((a, b) => a.path.localeCompare(b.path));
    if (
      repo.private &&
      repo.by === 'player' &&
      privateUsed() - usedBytes(repo.files) + usedBytes(list) > privateLimit()
    )
      return no(
        '403 Forbidden: Private repository storage limit reached, please upgrade your plan to increase your private storage limit.'
      );
    for (const change of work) await change();
    const readme = files.has('README.md') ? (readmeText ?? repo.readme) : undefined;
    const at = input.at ?? clock.now();
    const entry: Commit = {
      sha,
      at,
      title: input.title.trim().split('\n')[0].slice(0, 200) || 'Update files',
      body: input.body?.trim() || undefined,
      author: input.author ?? asPerson(),
      changes,
      pr: input.pr
    };
    commits.set((s) => void (s.byKey[historyKey(key, input.branch)] ??= []).unshift(entry));
    const { branch } = input;
    if (repo.base && branch) {
      repos.set((s) => {
        const target = s.byKey[key]?.branches?.[branch];
        if (target) Object.assign(target, { files: list, readme, head: sha, updatedAt: at });
      });
      if (repo.by === 'player' && !repo.private) scan(repo, exposed, at);
      return { ok: true, sha };
    }
    const inspection = repo.type === 'model' ? await inspect(repo.volume, list) : {};
    const first = !hasWork(repo.files) && hasWork(list);
    repos.set((s) => {
      const record = s.byKey[key];
      record.files = list;
      record.readme = readme?.slice(0, 200_000);
      record.meta = readCard(readme);
      record.inspection = inspection;
      record.head = sha;
      record.updatedAt = at;
      if (input.artifactId) record.artifactId = input.artifactId;
    });
    const updated = repos.get().byKey[key];
    publishIfReady(updated, at);
    if (updated.by === 'player' && !updated.private) scan(updated, exposed, at);
    if (!input.quiet) {
      bus.emit('hub.repo', { repo: toHubRepo(updated), event: 'uploaded' });
      bus.emit('huggingface.commit', { key, first });
    }
    return { ok: true, sha };
  });
}

/** More than the files every new repo starts with. */
export const hasWork = (files: readonly RepoFile[]): boolean =>
  files.some(({ path }) => !/^(\.gitattributes|README\.md|LICENSE(\.\w+)?)$/i.test(path));

/** Before anybody has judged it: what the repo looks like from the outside. */
export function firstGuess(repo: RepoRecord): { card: number; interest: number } {
  const length = repo.readme?.length ?? 0;
  const card =
    (length > 1500 ? 0.4 : length > 300 ? 0.2 : 0) +
    (repo.meta.license ? 0.1 : 0) +
    (/```/.test(repo.readme ?? '') ? 0.1 : 0) +
    (repo.meta.baseModels.length || repo.meta.datasets.length ? 0.05 : 0);
  return { card, interest: hasWork(repo.files) ? 0.18 : 0 };
}

/** How many already look at what this owner does: what they built before, not what they say. */
export function reputationOf(owner: string): number {
  const now = clock.now();
  const likes = liveRepos()
    .filter((repo) => repo.owner.toLowerCase() === owner.toLowerCase())
    .reduce((sum, repo) => sum + totalAt(repo.growth, 'likes', now), 0);
  return 1 + Math.sqrt(likes) / 3;
}

const appeal = (repo: RepoRecord): Parameters<typeof launch>[1] => ({
  ...(repo.verdict ?? firstGuess(repo)),
  reputation: repo.by === 'simulated' ? 260 : reputationOf(repo.owner),
  billions: repo.inspection.params && repo.inspection.params / 1e9,
  hasFiles: hasWork(repo.files),
  type: repo.type
});

function publishIfReady(repo: RepoRecord, at: Ms): void {
  if (repo.private || repo.publishedAt || !hasWork(repo.files)) return;
  repos.set((s) => {
    const record = s.byKey[repo.key];
    record.publishedAt = at;
    record.growth = launch(record.growth, appeal(record), at);
  });
  bus.emit('huggingface.published', { key: repo.key });
}

/** Somebody who knows the field has looked at it: from now on the numbers follow that. */
export function judge(key: RepoKey, verdict: { card: number; interest: number }): void {
  const now = clock.now();
  repos.set((s) => {
    const repo = s.byKey[key];
    if (!repo) return;
    const first = !repo.verdict;
    const before = audience(appeal(repo));
    repo.verdict = { ...verdict, at: now, sha: repo.head };
    if (repo.private || !repo.publishedAt || repo.disabled) return;
    const after = audience(appeal(repo));
    repo.growth = setTail(
      setTail(repo.growth, 'downloads', after.downloads.perDay, now),
      'likes',
      after.likes.perDay,
      now
    );
    // The launch was estimated without knowing how good it is; what that got wrong in their favour comes on top.
    if (first)
      for (const counter of ['downloads', 'likes'] as const) {
        const missed = after[counter].launch - before[counter].launch;
        if (missed > 0.5)
          repo.growth = addWave(repo.growth, counter, { at: now, amount: missed, tau: 2.4 * DAY });
      }
  });
}

/* ------------------------------------------------------ settings ---------------------------------------------------- */

const patchRepo = (key: RepoKey, recipe: (repo: RepoRecord) => void): void =>
  repos.set((s) => {
    if (s.byKey[key]) recipe(s.byKey[key]);
  });

export function setVisibility(key: RepoKey, makePrivate: boolean): Outcome {
  if (isReal(key)) return hideReal(key, makePrivate);
  const repo = repos.get().byKey[key];
  if (!repo) return no('Repository not found');
  if (makePrivate && !repo.private && privateUsed() + storedBytes(repo) > privateLimit())
    return no(
      'Private repository storage limit reached, please upgrade your plan to increase your private storage limit.'
    );
  const now = clock.now();
  patchRepo(key, (r) => {
    r.private = makePrivate;
    if (makePrivate) r.growth = stop(r.growth, now);
    else if (r.publishedAt) {
      const { downloads, likes } = audience(appeal(r));
      r.growth = setTail(setTail(r.growth, 'downloads', downloads.perDay, now), 'likes', likes.perDay, now);
    }
  });
  if (!makePrivate) {
    publishIfReady(repos.get().byKey[key], now);
    void Promise.all(
      repo.files
        .filter(({ path, size, nominal }) => !nominal && isText(path, size))
        .map(async ({ path }) => ({ file: path, text: await readFile(repo, path).catch(() => '') }))
    ).then((texts) => scan(repos.get().byKey[key], texts, now));
  }
  return { ok: true };
}

export const setGated = (key: RepoKey, gated: RepoRecord['gated']): void =>
  isReal(key) ? gateReal(key, gated) : patchRepo(key, (r) => void (r.gated = gated));
export const noteInvented = (key: RepoKey): void => patchRepo(key, (r) => void (r.sizeInvented = true));
export const noteCopy = (key: RepoKey, id: string, sha: string): void =>
  patchRepo(key, (r) => void (r.copyOf = { id, sha }));
export const setDiscussionsOff = (key: RepoKey, off: boolean): void =>
  isReal(key) ? hushReal(key, off) : patchRepo(key, (r) => void (r.discussionsOff = off));

/** Rename or transfer. The old address keeps leading here. */
export function moveRepo(
  key: RepoKey,
  toId: string,
  /** Whoever moves it, or the namespaces they may move it to. */
  by: ReturnType<typeof me> | string[] = me()
): Outcome<{ repo?: RepoRecord }> {
  const mayUse = (space: string): boolean =>
    Array.isArray(by) ? by.some((own) => own.toLowerCase() === space.toLowerCase()) : owns(space, by);
  if (isReal(key)) return moveReal(key, toId, mayUse(toId.split('/')[0]) ? [toId.split('/')[0]] : []);
  const repo = repos.get().byKey[key];
  if (!repo) return no('Repository not found');
  const [owner, name = ''] = toId.split('/');
  const problem = repoNameProblem(name);
  if (problem) return no(problem);
  if (repo.by === 'player' && !mayUse(owner))
    return no(`You don't have the rights to move a repo to "${owner}"`);
  const next = keyOf(repo.type, toId);
  if (next !== key && findRepo(repo.type, toId))
    return no(`A ${nounOf(repo.type)} with this name already exists`);
  repos.set((s) => {
    const record = s.byKey[key];
    delete s.byKey[key];
    s.byKey[next] = { ...record, key: next, id: toId, owner };
    if (next !== key) s.moved[key] = next;
    delete s.moved[next];
  });
  if (next !== key) {
    commits.set((s) => {
      for (const from of [key, ...Object.keys(repo.branches ?? {}).map((name) => historyKey(key, name))]) {
        s.byKey[next + from.slice(key.length)] = s.byKey[from] ?? [];
        delete s.byKey[from];
      }
    });
    threads.set((s) => {
      for (const thread of Object.values(s.byId)) if (thread.key === key) thread.key = next;
    });
    hub.set((s) => {
      if (s.likes[key]) s.likes[next] = s.likes[key];
      delete s.likes[key];
      for (const gate of s.gates) if (gate.key === key) gate.key = next;
    });
  }
  return { ok: true, repo: repos.get().byKey[next] };
}

/** The bytes go, the record stays for as long as Hugging Face could restore it. */
export function deleteRepo(key: RepoKey): void {
  if (isReal(key)) return deleteReal(key);
  const repo = repos.get().byKey[key];
  if (!repo) return;
  const now = clock.now();
  const last = toHubRepo(repo);
  patchRepo(key, (r) => {
    r.deletedAt = now;
    r.growth = stop(r.growth, now);
  });
  bus.emit('hub.repo', { repo: last, event: 'deleted' });
}

export function restoreRepo(key: RepoKey): Outcome {
  const repo = repos.get().byKey[key];
  if (!repo?.deletedAt && !repo?.disabled) return no('There is nothing to restore');
  patchRepo(key, (r) => {
    delete r.deletedAt;
    delete r.disabled;
  });
  return { ok: true };
}

export function disableRepo(
  key: RepoKey,
  reason: string,
  more: Pick<NonNullable<RepoRecord['disabled']>, 'cause' | 'noticeUrl'> = {}
): void {
  const now = clock.now();
  patchRepo(key, (r) => {
    r.disabled = { reason: reason.charAt(0).toUpperCase() + reason.slice(1), at: now, ...more };
    r.growth = stop(r.growth, now);
  });
}

/* ------------------------------------------------- leaked credentials ----------------------------------------------- */

/** What the Hub's scanner does on every public push: tell the owner, and kill tokens of its own. */
function scan(repo: RepoRecord, texts: { file: string; text: string }[], at: Ms): void {
  const known = new Set(hub.get().exposures.map(({ secret, repoId }) => `${repoId} ${secret}`));
  const found = texts
    .flatMap(({ file, text }) => findSecrets(text).map((secret) => ({ ...secret, file })))
    .filter(({ secret }) => !known.has(`${repo.id} ${secret}`));
  if (!found.length) return;
  hub.set(
    (s) =>
      void s.exposures.unshift(...found.map((entry) => ({ ...entry, repoId: repo.id, type: repo.type, at })))
  );
  for (const { secret } of found) {
    const own = findToken(secret);
    if (!own || own.revoked) continue;
    revokeToken(own.id, 'leaked');
    deliverEmail({
      from: { name: 'Hugging Face', email: 'noreply@huggingface.co' },
      brand: 'huggingface',
      subject: '[Hugging Face] Your access token was invalidated',
      text: `Hi ${repo.owner},\n\nYour access token "${own.name}" (hf_...${own.tail}) was found in a public repository:\n\nhttps://huggingface.co${pathOf(repo.type, repo.id)}\n\nTo protect your account we have invalidated it. Create a new one at https://huggingface.co/settings/tokens and update everything that used it.\n\nThe Hugging Face team`,
      category: 'updates',
      important: true,
      at
    });
  }
  const files = [...new Set(found.map(({ file, issuer }) => `- ${file} (${issuer})`))].join('\n');
  deliverEmail({
    from: { name: 'Hugging Face', email: 'noreply@huggingface.co' },
    brand: 'huggingface',
    subject: `[Hugging Face] Secrets detected in your repository ${repo.id}`,
    text: `Hi ${repo.owner},\n\nOur scanner found what looks like a secret in ${repo.id}:\n\n${files}\n\nThe repository is public, so anybody may have copied it by now. Revoke the secret where it was issued: deleting the file is not enough, it stays in the history.\n\nThe Hugging Face team`,
    category: 'updates',
    important: true,
    at
  });
  tell({
    title: 'Secrets detected',
    text: `${repo.id}: ${found.map(({ file }) => file).join(', ')}`,
    path: pathOf(repo.type, repo.id),
    at
  });
}

/* ------------------------------------------------------- likes ------------------------------------------------------ */

export function toggleLike(key: RepoKey): boolean {
  const liked = !!hub.get().likes[key];
  hub.set((s) => {
    if (liked) delete s.likes[key];
    else s.likes[key] = clock.now();
  });
  return !liked;
}

/** One like from somebody with a name. */
export const receiveLike = (key: RepoKey, at: Ms = clock.now()): void =>
  patchRepo(
    key,
    (r) => void (r.growth = addWave(r.growth, 'likes', { at: at - 1, amount: 1.0001, tau: 0.05 }))
  );
