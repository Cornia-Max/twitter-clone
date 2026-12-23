import { hash } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { failureCode, request } from '../host/network';
import { Fatal } from '../host/proc';
import { bodyBytes } from '../programs/net';
import { bytesOf } from './objects';
import { units } from './github';
import { parseUrl } from './remote';
import type { HubCommit, HubDone, HubRepo, HubService, RepoType } from '@/contracts/hub';
import type { Proc } from '../host/proc';
import type { Address } from './remote';
import type { TreeEntry } from './objects';
import type { Repo } from './repo';

/*
 * huggingface.co as a git server. The Hub of this world keeps files, a list of commits and the texts before each of them, no
 * git objects. A clone is made from that: the files as they are now, and backwards from there one commit after the other,
 * each under the number it has on the website. The real Hub shows only its newest state here, as a single commit.
 */

export const isHub = ({ kind, host }: Address): boolean =>
  kind === 'https' && /^(www\.)?(huggingface|hf)\.co$/.test(host);

const plain = ({ url }: Address): string => url.replace(/^(https?:\/\/)[^@/]*@/, '$1').replace(/\.git$/, '');
const stop = (text: string, code = 128): Fatal => new Fatal(text, code, false);

function named({ repo }: Address): { type: RepoType; id: string } {
  const [, kind, id] = /^(?:(models|datasets|spaces)\/)?(.+)$/.exec(repo) ?? [];
  return { type: (kind?.slice(0, -1) ?? 'model') as RepoType, id: id ?? repo };
}

interface Visitor {
  hub: HubService;
  user: { username: string; role: string } | null;
}
/** git knows nothing of HF_TOKEN: the token stands in the address or in ~/.git-credentials, or it has to be typed. */
async function visit(p: Proc, address: Address, mustSignIn: boolean): Promise<Visitor> {
  const service = tryService('hub');
  if (!service)
    throw stop(`fatal: unable to access '${plain(address)}/': Could not resolve host: huggingface.co`);
  let token = address.secret ?? (address.user?.startsWith('hf_') ? address.user : undefined);
  token ??= (await p.fs.readText(`${p.env.HOME || p.host.home}/.git-credentials`).catch(() => ''))
    .split('\n')
    .map((line) => parseUrl(`${line}/x`))
    .find((saved) => saved?.host === address.host && saved.secret)?.secret;
  if (!token && mustSignIn) {
    if (!p.tty)
      throw stop(`fatal: could not read Username for 'https://huggingface.co': No such device or address`);
    const name = (await p.ask(`Username for 'https://huggingface.co': `)) ?? '';
    token = (await p.ask(`Password for 'https://${name}@huggingface.co': `, { secret: true })) ?? '';
  }
  token = token?.trim();
  await p.sleep(250);
  const user = token ? service.verifyToken(token) : null;
  if (token && !user)
    throw stop(
      `remote: Password authentication in git is no longer supported. You must use a user access token or an SSH key instead. See https://huggingface.co/blog/password-git-deprecation\nfatal: Authentication failed for '${plain(address)}/'`
    );
  return { hub: service.as?.(token ?? null, { volume: p.host.volume }) ?? service, user };
}

const pointer = (seed: string, size: number): string =>
  `version https://git-lfs.github.com/spec/v1\noid sha256:${Array.from({ length: 8 }, (_, i) => hash(`${seed}:${i}`).toString(16).padStart(8, '0')).join('')}\nsize ${size}\n`;

/** What git holds in memory for a file. Weights and other big things stay pointers, as without git-lfs. */
const MOST_BYTES = 4_500_000;
const MOST_FILES = 300;

async function treeOf(
  p: Proc,
  repo: Repo,
  source: HubRepo
): Promise<{ entries: Map<string, TreeEntry>; bytes: number }> {
  const entries = new Map<string, TreeEntry>();
  let bytes = 0;
  const { files, volume, type, id } = source;
  for (const [i, { path, size, lfs }] of files.entries()) {
    let data: Uint8Array | null = null;
    if (volume) {
      const stored = await vfs.stat(volume, `/${path}`);
      if (stored && stored.size >= size) data = await vfs.read(volume, `/${path}`);
    } else if (!lfs && size <= MOST_BYTES && i < MOST_FILES) {
      const page = `https://huggingface.co/${type === 'model' ? '' : `${type}s/`}${id}/resolve/main/`;
      const answer = await p
        .race(request(p.host, { url: page + path.split('/').map(encodeURIComponent).join('/') }))
        .catch((error: unknown) => {
          p.job.check();
          if (!failureCode(error)) throw error;
          return null;
        });
      if (answer?.status === 200) data = bodyBytes(answer);
    }
    data ??= bytesOf(pointer(`${id}/${path}`, size));
    bytes += data.length;
    entries.set(path, {
      mode: /\.sh$/.test(path) ? '100755' : '100644',
      sha: await repo.objects.write('blob', data)
    });
  }
  return { entries, bytes };
}

async function look(p: Proc, address: Address, { hub, user }: Visitor): Promise<HubRepo> {
  const { type, id } = named(address);
  const found = await p.race(hub.repo(id, type).catch(() => null));
  if (!found) {
    // Whether a repo is missing or private is not told to strangers: they are asked for a login.
    if (!user) await visit(p, address, true);
    throw stop(`remote: Repository not found\nfatal: repository '${plain(address)}/' not found`);
  }
  if (found.gated && hub.access(id, type) !== 'granted')
    throw stop(
      `remote: Access to ${type} ${found.id} is restricted and you are not in the authorized list. Visit ${plain(address)} to ask for access.\nfatal: unable to access '${plain(address)}/': The requested URL returned error: 403`
    );
  return found;
}

/** How far back a clone goes. */
const DEEPEST = 80;

/** What the files were after each commit, newest first. */
async function past(
  repo: Repo,
  id: string,
  list: HubCommit[],
  now: Map<string, TreeEntry>
): Promise<{ commit: HubCommit; tree: string }[]> {
  const files = new Map(now);
  const out: { commit: HubCommit; tree: string }[] = [];
  for (const commit of list) {
    out.push({ commit, tree: await repo.objects.writeTree(files) });
    for (const { path, kind, from, before, sizeBefore } of [...(commit.changes ?? [])].reverse()) {
      const entry = files.get(path);
      if (kind === 'added' || kind === 'renamed') files.delete(path);
      if (kind === 'renamed' && from && entry) files.set(from, entry);
      if (kind !== 'modified' && kind !== 'deleted') continue;
      const text = await before?.().catch(() => undefined);
      files.set(path, {
        mode: entry?.mode ?? (/\.sh$/.test(path) ? '100755' : '100644'),
        // Of something that was no text only its size is still known.
        sha: await repo.objects.write(
          'blob',
          bytesOf(text ?? pointer(`${id}/${path}@${commit.sha}`, sizeBefore))
        )
      });
    }
  }
  return out;
}

/** The branches there with their newest commit, main first, for whoever may see it. */
export async function hubBranches(p: Proc, address: Address): Promise<{ name: string; sha: string }[]> {
  const visitor = await visit(p, address, false);
  const found = await look(p, address, visitor);
  const known = visitor.hub.refs?.(found.id, found.type);
  if (known)
    return [
      ...known.branches.map(({ name, sha }) => ({ name: `refs/heads/${name}`, sha })),
      ...known.tags.map(({ name, sha }) => ({ name: `refs/tags/${name}`, sha })),
      ...known.pulls
    ];
  const answer = await p
    .race(request(p.host, { url: `https://huggingface.co/api/${found.type}s/${found.id}` }))
    .catch(() => null);
  p.job.check();
  const sha = /"sha":\s*"([0-9a-f]{40})"/.exec(answer?.body ?? '')?.[1];
  return sha ? [{ name: 'refs/heads/main', sha }] : [];
}

/** The files as they are now and how they came about, branch by branch. */
export async function fetchHub(
  p: Proc,
  repo: Repo,
  address: Address,
  remote: string,
  depth = DEEPEST
): Promise<{ name: string; sha: string }[]> {
  const visitor = await visit(p, address, false);
  const found = await look(p, address, visitor);
  const refs = visitor.hub.refs?.(found.id, found.type);
  const out: { name: string; sha: string }[] = [];
  for (const { name } of refs?.branches ?? [{ name: 'main' }]) {
    const then = name === 'main' ? null : await visitor.hub.at?.(found.id, found.type, name);
    const source = then ? { ...found, files: then.files, volume: then.volume } : found;
    if (!source.files.length) continue;
    const list = visitor.hub.commits?.(found.id, found.type, name) ?? [];
    out.push({
      name,
      sha: await fetchLine(p, repo, source, list.slice(0, Math.min(DEEPEST, depth)), remote, name)
    });
  }
  for (const { name, sha } of refs?.tags ?? [])
    if ((await repo.objects.has(sha)) && !(await repo.ref(`refs/tags/${name}`)))
      await repo.setRef(`refs/tags/${name}`, sha);
  return out;
}

async function fetchLine(
  p: Proc,
  repo: Repo,
  found: HubRepo,
  list: HubCommit[],
  remote: string,
  branch: string
): Promise<string> {
  const previous = await repo.ref(`refs/remotes/${remote}/${branch}`);
  // Nothing has happened there since the last time.
  if (previous && list[0]?.sha === previous) return previous;
  const { entries, bytes } = await treeOf(p, repo, found);
  const tree = await repo.objects.writeTree(entries);
  const before = previous ? (await repo.objects.commit(previous)).tree : null;
  const signed = (name: string, at: number) => ({
    name,
    email: `${name}@users.noreply.huggingface.co`,
    at: Math.floor(at / 1000),
    zone: '+0000'
  });
  let sha: string;
  let total = entries.size;
  if (list.length) {
    const steps = await past(repo, found.id, list, entries);
    // Clones from before commits had their numbers know the same state under another one, and go on from there.
    let have = previous ? steps.findIndex(({ commit }) => commit.sha === previous) : steps.length;
    if (have < 0) have = steps.findIndex((step) => step.tree === before);
    if (have < 0) have = 1;
    if (previous && !have) return previous;
    let parent = previous;
    for (const { commit, tree: after } of steps.slice(0, have).reverse()) {
      // What two branches have in common is there already.
      if (!(await repo.objects.has(commit.sha))) {
        const who = signed(commit.author, commit.at);
        await repo.objects.adoptCommit(commit.sha, {
          tree: after,
          parents: parent ? [parent] : [],
          author: who,
          committer: who,
          message: [commit.title, commit.body].filter(Boolean).join('\n\n')
        });
      }
      parent = commit.sha;
    }
    sha = steps[0].commit.sha;
    total += have * 2;
  } else {
    if (previous && before === tree) return previous;
    const who = signed(found.owner, found.updatedAt);
    sha = await repo.objects.writeCommit({
      tree,
      parents: previous ? [previous] : [],
      author: who,
      committer: who,
      message: `Update ${found.files.length === 1 ? found.files[0].path : 'files'}`
    });
  }
  p.err(
    `remote: Enumerating objects: ${total}, done.\nremote: Counting objects: 100% (${total}/${total}), done.\nremote: Compressing objects: 100% (${total}/${total}), done.\nremote: Total ${total} (delta 0), reused 0 (delta 0), pack-reused 0\n${previous ? 'Unpacking' : 'Receiving'} objects: 100% (${total}/${total}), ${units(bytes)}, done.\n`
  );
  return sha;
}

/** What a pull request there proposes, as a commit on top of main. Null: there is no such pull request. */
export async function fetchHubPull(
  p: Proc,
  repo: Repo,
  address: Address,
  remote: string,
  name: string
): Promise<string | null> {
  const visitor = await visit(p, address, false);
  const found = await look(p, address, visitor);
  const change = await visitor.hub.at?.(found.id, found.type, name);
  const parent = await repo.ref(`refs/remotes/${remote}/main`);
  if (!change || !parent) return null;
  const files = change.volume
    ? (await treeOf(p, repo, { ...found, files: change.files, volume: change.volume })).entries
    : new Map(await repo.tree(parent));
  for (const [path, text] of Object.entries(change.texts))
    files.set(path, {
      mode: files.get(path)?.mode ?? (/\.sh$/.test(path) ? '100755' : '100644'),
      sha: await repo.objects.write('blob', bytesOf(text))
    });
  const who = {
    name: change.author,
    email: `${change.author}@users.noreply.huggingface.co`,
    at: Math.floor(change.at / 1000),
    zone: '+0000'
  };
  await repo.objects.adoptCommit(change.sha, {
    tree: await repo.objects.writeTree(files),
    parents: [parent],
    author: who,
    committer: who,
    message: change.title
  });
  return change.sha;
}

/** Sends the new commits one after the other. Returns what stood there before. */
export async function pushHub(
  p: Proc,
  repo: Repo,
  address: Address,
  { local, branch, sha, force }: { local: string; branch: string; sha: string | null; force: boolean }
): Promise<string | null> {
  const page = plain(address);
  const failed = `error: failed to push some refs to '${page}'`;
  const { hub, user } = await visit(p, address, true);
  const found = await look(p, address, { hub, user });
  const allowed = [user?.username, ...(hub.whoami()?.orgs ?? [])].some(
    (name) => name?.toLowerCase() === found.owner.toLowerCase()
  );
  if (!allowed || user?.role === 'read' || !hub.commit)
    throw stop(
      `remote: You are not authorized to push to this repo.\nfatal: unable to access '${page}/': The requested URL returned error: 403`
    );
  const at = { repoId: found.id, type: found.type };
  const done = (result: HubDone | undefined): void => {
    if (!result?.ok)
      throw stop(
        `To ${page}\n ! [remote rejected] ${local} -> ${branch} (${result?.error ?? 'not possible here'})\n${failed}`,
        1
      );
  };
  if (!sha) {
    if (branch === 'main')
      throw stop(
        `To ${page}\n ! [remote rejected] main (refusing to delete the current branch: refs/heads/main)\n${failed}`,
        1
      );
    const tagged = hub.refs?.(found.id, found.type)?.tags.some(({ name }) => name === branch);
    done(
      tagged ? hub.deleteTag?.({ ...at, name: branch }) : await hub.deleteBranch?.({ ...at, name: branch })
    );
    return null;
  }
  if ((await repo.ref(`refs/tags/${local}`)) && !(await repo.ref(`refs/heads/${local}`))) {
    done(hub.createTag?.({ ...at, name: branch, revision: sha }));
    return null;
  }
  const isNew =
    branch !== 'main' && !hub.refs?.(found.id, found.type)?.branches.some(({ name }) => name === branch);
  if (isNew) done(await hub.createBranch?.({ ...at, name: branch }));
  const then = branch === 'main' ? null : await hub.at?.(found.id, found.type, branch);
  let { entries: before } = await treeOf(
    p,
    repo,
    then ? { ...found, files: then.files, volume: then.volume } : found
  );
  const there = await repo.objects.writeTree(before);
  const mine = await repo.history([sha], 400);
  const numbers = (hub.commits?.(found.id, found.type, branch) ?? []).map((commit) => commit.sha);
  // Clones from before commits had their numbers are recognised by their files.
  const base = mine.some((commit) => numbers.includes(commit.sha))
    ? mine.findIndex((commit) => commit.sha === numbers[0])
    : mine.findIndex(({ tree }) => tree === there);
  if (base < 0 && !force && !isNew && before.size)
    throw stop(
      `To ${page}\n ! [rejected]        ${local} -> ${branch} (fetch first)\n${failed}\nhint: Updates were rejected because the remote contains work that you do not\nhint: have locally. This is usually caused by another repository pushing to\nhint: the same ref. If you want to integrate the remote changes, use\nhint: 'git pull' before pushing again.\nhint: See the 'Note about fast-forwards' in 'git push --help' for details.`,
      1
    );
  const fresh = base < 0 ? mine.slice(0, 1) : mine.slice(0, base).reverse();
  const from = mine[base]?.sha ?? null;
  let count = 0;
  let bytes = 0;
  for (const commit of fresh) {
    const after = await repo.tree(commit.sha);
    const add: { path: string; content: Uint8Array }[] = [];
    for (const [path, entry] of after)
      if (before.get(path)?.sha !== entry.sha) {
        const { data } = await repo.objects.read(entry.sha);
        add.push({ path, content: data });
        bytes += data.length;
      }
    const remove = [...before.keys()].filter((path) => !after.has(path));
    count += add.length + 2;
    before = after;
    if (!add.length && !remove.length) continue;
    const [title, ...rest] = commit.message.trim().split('\n');
    const done = await p.race(
      hub.commit({
        repoId: found.id,
        type: found.type,
        title,
        body: rest.join('\n').trim() || undefined,
        add,
        remove,
        sha: commit.sha,
        branch
      })
    );
    if (!done.ok) {
      const lines = done.error.replace(/^Invalid metadata in README\.md\.\n/, '').split('\n');
      const said = done.error.startsWith('Invalid metadata')
        ? ['Sorry, your push was rejected during YAML metadata verification:', ...lines]
        : lines;
      const rule = '-'.repeat(73);
      throw stop(
        `${[rule, ...said, rule].map((line) => `remote: ${line}`).join('\n')}\nTo ${page}\n ! [remote rejected] ${local} -> ${branch} (pre-receive hook declined)\n${failed}`,
        1
      );
    }
  }
  if (count)
    p.err(
      `Enumerating objects: ${count}, done.\nCounting objects: 100% (${count}/${count}), done.\nDelta compression using up to ${p.host.vcpus} threads\nCompressing objects: 100% (${count}/${count}), done.\nWriting objects: 100% (${count}/${count}), ${units(bytes)} | ${units(Math.max(bytes, 1024))}/s, done.\nTotal ${count} (delta 0), reused 0 (delta 0), pack-reused 0\n`
    );
  if (isNew) return null;
  return from ?? (fresh.length ? null : sha);
}
