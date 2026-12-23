import { mirror } from '@/mirror';
import { tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { failureCode, request, resolveHost } from '../host/network';
import { Fatal } from '../host/proc';
import { importReal, realCommits, units } from './github';
import { fetchHub, hubBranches, isHub, pushHub } from './huggingface';
import { savedLogins } from './logins';
import { volumeFiles } from './objects';
import { Refs, Repo } from './repo';
import type { RealBranch } from './github';
import type { Proc } from '../host/proc';
import type { Person, TreeEntry } from './objects';

export interface Address {
  url: string;
  kind: 'https' | 'ssh' | 'file';
  host: string;
  /** owner/name on github.com. */
  repo: string;
  user?: string;
  secret?: string;
}
export function parseUrl(url: string): Address | null {
  if (url.startsWith('file://')) return { url, kind: 'file', host: '', repo: url.slice(7) };
  const web = /^https?:\/\/(?:([^:@/]*)(?::([^@/]*))?@)?([^/]+)\/(.+?)(?:\.git)?\/?$/.exec(url);
  if (web)
    return {
      url,
      kind: 'https',
      user: web[1] || undefined,
      secret: web[2] || undefined,
      host: web[3].toLowerCase(),
      repo: web[4]
    };
  const ssh = /^(?:ssh:\/\/)?(?:([\w.-]+)@)?([\w.-]+)[:/](.+?)(?:\.git)?\/?$/.exec(url);
  if (ssh && (url.startsWith('ssh://') || (url.includes(':') && !url.startsWith('/'))))
    return { url, kind: 'ssh', user: ssh[1], host: ssh[2].toLowerCase(), repo: ssh[3] };
  return { url, kind: 'file', host: '', repo: url };
}
const plainUrl = (address: Address): string => address.url.replace(/^(https?:\/\/)[^@/]*@/, '$1');

/** A repository that exists in this world, kept in a volume of its own. */
export interface Hosted {
  fullName: string;
  refs: Refs;
  volume: string;
  defaultBranch: string;
}
export async function hostedRepo(repo: string): Promise<(Hosted & { private: boolean }) | null> {
  const known = tryService('github')?.repo(repo);
  if (!known) return null;
  return {
    fullName: known.fullName,
    volume: known.volume,
    defaultBranch: known.defaultBranch,
    private: known.private,
    refs: new Refs(volumeFiles(known.volume), '/.git')
  };
}

/** A repo whose files were made on the website has no history yet: its files become the first commit. */
async function adopt(hosted: Hosted, owner: string): Promise<void> {
  const { refs, volume, defaultBranch } = hosted;
  if (await refs.ref(`refs/heads/${defaultBranch}`)) return;
  const files = (await vfs.tree(volume, '/')).filter(
    (e) => e.type === 'file' && !e.path.startsWith('/.git/')
  );
  if (!files.length) return;
  const entries = new Map<string, TreeEntry>();
  for (const file of files)
    entries.set(file.path.slice(1), {
      mode: '100644',
      sha: await refs.objects.write('blob', await vfs.read(volume, file.path))
    });
  const who: Person = {
    name: owner,
    email: `${owner}@users.noreply.github.com`,
    at: Math.floor(Math.max(...files.map((f) => f.mtime)) / 1000),
    zone: '+0000'
  };
  await refs.setRef(
    `refs/heads/${defaultBranch}`,
    await refs.objects.writeCommit({
      tree: await refs.objects.writeTree(entries),
      parents: [],
      author: who,
      committer: who,
      message: 'Initial commit'
    })
  );
  await refs.put('HEAD', `ref: refs/heads/${defaultBranch}\n`);
}

const unreachable = (address: Address): Fatal =>
  new Fatal(
    address.kind === 'ssh'
      ? `ssh: Could not resolve hostname ${address.host}: Temporary failure in name resolution\nfatal: Could not read from remote repository.\n\nPlease make sure you have the correct access rights\nand the repository exists.`
      : `fatal: unable to access '${plainUrl(address)}/': Could not resolve host: ${address.host}`,
    128,
    false
  );
async function reach(p: Proc, address: Address): Promise<void> {
  try {
    await p.race(resolveHost(p.host, address.host));
  } catch (error) {
    p.job.check();
    if (!failureCode(error)) throw error;
    throw unreachable(address);
  }
  if (address.kind === 'ssh')
    throw new Fatal(
      `git@${address.host}: Permission denied (publickey).\nfatal: Could not read from remote repository.\n\nPlease make sure you have the correct access rights\nand the repository exists.`,
      128,
      false
    );
  const locked = /(^|\.)github\.com$/.test(address.host)
    ? tryService('github')?.locked?.(address.repo)
    : null;
  if (locked)
    throw new Fatal(
      `remote: ${locked}\nfatal: unable to access '${plainUrl(address)}/': The requested URL returned error: 403`,
      128,
      false
    );
}

interface Login {
  login: string;
}
/** Asks for a username and token like git does when no credential helper knows them. */
export async function signIn(p: Proc, repo: Repo | null, address: Address): Promise<Login> {
  const github = tryService('github');
  const store = `${p.env.HOME || p.host.home}/.git-credentials`;
  const saved = (await savedLogins(p))
    .map((l) => parseUrl(`${l}/x`))
    .find((a) => a?.host === address.host && a.secret);
  let { user, secret } = address;
  // https://TOKEN@github.com puts the token where the name goes.
  if (user && !secret && github?.verifyToken(user)) secret = user;
  const fromStore = !secret && !!saved;
  if (fromStore) ({ user, secret } = saved as Address);
  if (!secret) {
    if (!p.tty)
      throw new Fatal(
        `fatal: could not read Username for 'https://${address.host}': No such device or address`,
        128,
        false
      );
    user ??= (await p.ask(`Username for 'https://${address.host}': `)) ?? '';
    secret = (await p.ask(`Password for 'https://${user}@${address.host}': `, { secret: true })) ?? '';
  }
  await p.sleep(350);
  const who = github?.verifyToken(secret.trim());
  if (!who)
    throw new Fatal(
      `remote: Invalid username or token. Password authentication is not supported for Git operations.\nfatal: Authentication failed for '${plainUrl(address).replace(/\/?$/, '/')}'`,
      128,
      false
    );
  const global = await import('./repo').then(async (m) =>
    m.parseConfig(await p.fs.readText(`${p.env.HOME || p.host.home}/.gitconfig`).catch(() => ''))
  );
  const helper = (await repo?.config())?.credential?.helper ?? global.credential?.helper ?? '';
  if (!fromStore && helper.startsWith('store')) {
    await p.fs.append(store, `https://${who.login}:${secret.trim()}@${address.host}\n`);
    await p.fs.chmod(store, 0o600);
  }
  return who;
}

/** A private repository is not there for whoever may not see it. */
async function enter(p: Proc, repo: Repo | null, address: Address, { fullName }: Hosted): Promise<void> {
  const { login } = await signIn(p, repo, address);
  const owner = fullName.split('/')[0].toLowerCase() === login.toLowerCase();
  if (!owner && !tryService('github')?.mayUse?.(login, fullName))
    throw new Fatal(
      `remote: Repository not found.\nfatal: repository '${plainUrl(address)}/' not found`,
      128,
      false
    );
}

/** Brings all branches of the remote into refs/remotes/<name>. Returns what moved. */
export async function fetchRemote(
  p: Proc,
  repo: Repo,
  name: string,
  url: string,
  {
    depth,
    branch: wanted,
    tags = true,
    onTag
  }: { depth?: number; branch?: string; tags?: boolean; onTag?: (name: string) => void } = {}
): Promise<{ branch: string; from: string | null; to: string }[]> {
  const address = parseUrl(url);
  if (!address) throw new Fatal(`fatal: '${url}' does not appear to be a git repository`, 128, false);
  let source: Refs;
  let real: string | null = null;
  if (address.kind === 'file') {
    const other = await Repo.find(p.fs, p.path(address.repo));
    if (!other || other.root !== p.path(address.repo).replace(/\/$/, ''))
      throw new Fatal(
        `fatal: '${url}' does not appear to be a git repository\nfatal: Could not read from remote repository.\n\nPlease make sure you have the correct access rights\nand the repository exists.`,
        128,
        false
      );
    source = other;
  } else {
    await reach(p, address);
    const hosted = isHub(address) ? null : await hostedRepo(address.repo);
    if (hosted) {
      if (hosted.private) await enter(p, repo, address, hosted);
      await adopt(hosted, hosted.fullName.split('/')[0]);
      source = hosted.refs;
    } else if (isHub(address)) source = repo;
    else if (/(^|\.)github\.com$/.test(address.host)) {
      real = address.repo;
      source = repo;
    } else throw new Fatal(`fatal: repository '${plainUrl(address)}/' not found`, 128, false);
  }
  const fromGitHub = async (fullName: string): Promise<RealBranch[]> => {
    const previous = (branch: string): Promise<string | null> => repo.ref(`refs/remotes/${name}/${branch}`);
    const newest = await importReal(p, repo, fullName, { branch: wanted, depth, previous });
    if (newest?.isTag) {
      if ((await repo.ref(`refs/tags/${newest.name}`)) === newest.sha) return [];
      await repo.setRef(`refs/tags/${newest.name}`, newest.sha);
      onTag?.(newest.name);
      return [];
    }
    return newest ? [newest] : wanted ? [] : missing(p, repo, address);
  };
  const branches = real
    ? await fromGitHub(real)
    : isHub(address)
      ? await fetchHub(p, repo, address, name, depth)
      : await source.branches();
  const moved: { branch: string; from: string | null; to: string }[] = [];
  let count = 0;
  let bytes = 0;
  for (const { name: branch, sha } of branches) {
    const ref = `refs/remotes/${name}/${branch}`;
    const from = await repo.ref(ref);
    if (from === sha) continue;
    if (source !== repo) {
      const copied = await p.race(source.objects.copyTo(repo.objects, sha));
      count += copied.count;
      bytes += copied.bytes;
    }
    await repo.setRef(ref, sha);
    moved.push({ branch, from, to: sha });
  }
  // Tags come along with the commits they stand on.
  for (const { name: tag, sha } of source === repo ? [] : await source.refs('refs/tags/')) {
    if (!tags && tag !== wanted) continue;
    const commit = await source.objects.peeled(sha);
    if (
      !commit ||
      (tag !== wanted && !(await repo.objects.has(commit))) ||
      (await repo.ref(`refs/tags/${tag}`))
    )
      continue;
    const copied = await source.objects.copyTo(repo.objects, sha);
    count += copied.count;
    bytes += copied.bytes;
    await repo.setRef(`refs/tags/${tag}`, sha);
    onTag?.(tag);
  }
  if (count)
    p.err(
      `remote: Enumerating objects: ${count}, done.\nremote: Counting objects: 100% (${count}/${count}), done.\nremote: Compressing objects: 100% (${count}/${count}), done.\nremote: Total ${count} (delta 0), reused ${count} (delta 0), pack-reused 0 (from 0)\nReceiving objects: 100% (${count}/${count}), ${units(bytes)} | ${units(Math.max(bytes, 2 ** 20) * 3)}/s, done.\n`
    );
  return moved;
}

/** What stands on the other side, without bringing it here: 'number, name' as `git ls-remote` prints it. */
export async function listRemote(
  p: Proc,
  repo: Repo | null,
  url: string
): Promise<{ sha: string; name: string }[]> {
  const address = parseUrl(url);
  const gone = (): Fatal =>
    new Fatal(
      `fatal: '${url}' does not appear to be a git repository\nfatal: Could not read from remote repository.\n\nPlease make sure you have the correct access rights\nand the repository exists.`,
      128,
      false
    );
  if (!address) throw gone();
  const branchesOf = async (refs: Refs, main?: string): Promise<{ sha: string; name: string }[]> => {
    const branches = await refs.branches();
    const head = branches.find(({ name }) => name === main) ?? branches[0];
    const tags: { sha: string; name: string }[] = [];
    for (const { name, sha } of await refs.refs('refs/tags/')) {
      tags.push({ sha, name: `refs/tags/${name}` });
      const commit = await refs.objects.peeled(sha);
      if (commit && commit !== sha) tags.push({ sha: commit, name: `refs/tags/${name}^{}` });
    }
    return [
      ...(head ? [{ sha: head.sha, name: 'HEAD' }] : []),
      ...branches.map(({ name, sha }) => ({ sha, name: `refs/heads/${name}` })),
      ...tags
    ];
  };
  if (address.kind === 'file') {
    const other = await Repo.find(p.fs, p.path(address.repo));
    if (!other) throw gone();
    return branchesOf(other, (await other.head()).branch ?? undefined);
  }
  await reach(p, address);
  const single = (sha: string | null | undefined, branch: string) =>
    sha
      ? [
          { sha, name: 'HEAD' },
          { sha, name: `refs/heads/${branch}` }
        ]
      : [];
  if (isHub(address)) {
    const refs = await hubBranches(p, address);
    return refs.length ? [{ sha: refs[0].sha, name: 'HEAD' }, ...refs] : [];
  }
  const hosted = await hostedRepo(address.repo);
  if (hosted) {
    if (hosted.private) await enter(p, repo, address, hosted);
    await adopt(hosted, hosted.fullName.split('/')[0]);
    return branchesOf(hosted.refs, hosted.defaultBranch);
  }
  const known = /(^|\.)github\.com$/.test(address.host)
    ? await p.race(mirror.githubRepo(address.repo))
    : null;
  if (!known) throw new Fatal(`fatal: repository '${plainUrl(address)}/' not found`, 128, false);
  const [latest] = (await realCommits(p, address.repo, undefined, 1)) ?? [];
  return single(latest?.sha, known.defaultBranch);
}

/** GitHub does not say whether a repository is missing or private: it asks for a login. */
async function missing(p: Proc, repo: Repo, address: Address): Promise<never> {
  // Without an answer from the API the repository's page tells a missing repository from a broken line.
  const page = (await p.race(mirror.githubRepo(address.repo)))
    ? { status: 200 }
    : await p.race(request(p.host, { url: `https://github.com/${address.repo}` })).catch(() => null);
  if (!page) throw unreachable(address);
  if (page.status !== 404)
    throw new Fatal(
      `fatal: unable to access '${plainUrl(address)}/': The requested URL returned error: ${page.status === 200 ? 503 : page.status}`,
      128,
      false
    );
  if (!p.tty)
    throw new Fatal(
      `fatal: could not read Username for 'https://${address.host}': No such device or address`,
      128,
      false
    );
  await signIn(p, repo, address);
  throw new Fatal(
    `remote: Repository not found.\nfatal: repository '${plainUrl(address)}/' not found`,
    128,
    false
  );
}

/** What git says about the objects that went over. */
function sent(p: Proc, { count, bytes }: { count: number; bytes: number }): void {
  if (!count) return void p.err('Total 0 (delta 0), reused 0 (delta 0), pack-reused 0\n');
  p.err(
    `Enumerating objects: ${count}, done.\nCounting objects: 100% (${count}/${count}), done.\nDelta compression using up to ${p.host.vcpus} threads\nCompressing objects: 100% (${count}/${count}), done.\nWriting objects: 100% (${count}/${count}), ${units(bytes)} | ${units(Math.max(bytes, 1024))}/s, done.\nTotal ${count} (delta 0), reused 0 (delta 0), pack-reused 0\n`
  );
}

/** The repository a push goes to, once it is clear who pushes and that they may. */
async function pushTarget(
  p: Proc,
  repo: Repo,
  address: Address,
  url: string
): Promise<{ target: Refs; hosted?: Hosted; login?: string }> {
  if (address.kind === 'file') {
    const other = await Repo.find(p.fs, p.path(address.repo));
    if (!other)
      throw new Fatal(
        `fatal: '${url}' does not appear to be a git repository\nfatal: Could not read from remote repository.\n\nPlease make sure you have the correct access rights\nand the repository exists.`,
        128,
        false
      );
    return { target: other };
  }
  await reach(p, address);
  const who = await signIn(p, repo, address);
  const hosted = await hostedRepo(address.repo);
  if (!hosted) {
    if (/(^|\.)github\.com$/.test(address.host) && (await p.race(mirror.githubRepo(address.repo))))
      throw new Fatal(
        `remote: Permission to ${address.repo}.git denied to ${who.login}.\nfatal: unable to access '${plainUrl(address)}/': The requested URL returned error: 403`,
        128,
        false
      );
    throw new Fatal(
      `remote: Repository not found.\nfatal: repository '${plainUrl(address)}/' not found`,
      128,
      false
    );
  }
  if (
    hosted.fullName.split('/')[0].toLowerCase() !== who.login.toLowerCase() &&
    tryService('github')?.mayUse?.(who.login, hosted.fullName) !== 'write'
  )
    throw new Fatal(
      `remote: Permission to ${hosted.fullName}.git denied to ${who.login}.\nfatal: unable to access '${plainUrl(address)}/': The requested URL returned error: 403`,
      128,
      false
    );
  await adopt(hosted, hosted.fullName.split('/')[0]);
  return { target: hosted.refs, hosted, login: who.login };
}

/**
 * Sends tags, or takes them away there (`sha: null`). Returns the lines git prints about them, or null when the
 * other side has no tag of that name to take away.
 */
export async function pushTags(
  p: Proc,
  repo: Repo,
  input: { url: string; tags: { from: string; to: string; sha: string | null }[]; force: boolean }
): Promise<string[] | null> {
  const address = parseUrl(input.url);
  if (!address) throw new Fatal(`fatal: '${input.url}' does not appear to be a git repository`, 128, false);
  if (address.kind !== 'file' && isHub(address))
    throw new Fatal(
      'error: tags cannot be pushed to Hugging Face from this computer; push a branch',
      1,
      false
    );
  const { target } = await pushTarget(p, repo, address, input.url);
  const lines: string[] = [];
  for (const { from, to, sha } of input.tags) {
    const ref = `refs/tags/${to}`;
    const there = await target.ref(ref);
    if (!sha) {
      if (!there) return null;
      await target.remove(ref);
      lines.push(` - [deleted]         ${to}`);
      continue;
    }
    if (there === sha) continue;
    if (there && !input.force)
      throw new Fatal(
        `To ${plainUrl(address)}\n ! [rejected]        ${from} -> ${to} (already exists)\nerror: failed to push some refs to '${plainUrl(address)}'\nhint: Updates were rejected because the tag already exists in the remote.`,
        1,
        false
      );
    sent(p, await p.race(repo.objects.copyTo(target.objects, sha)));
    await target.setRef(ref, sha);
    lines.push(
      there
        ? ` + ${there.slice(0, 7)}...${sha.slice(0, 7)} ${from} -> ${to} (forced update)`
        : ` * [new tag]         ${from} -> ${to}`
    );
  }
  return lines;
}

/** Sends a branch. Returns the previous commit there. */
export async function pushRemote(
  p: Proc,
  repo: Repo,
  input: { url: string; local: string; branch: string; sha: string | null; force: boolean; name: string }
): Promise<{ from: string | null; address: Address }> {
  const address = parseUrl(input.url);
  if (!address) throw new Fatal(`fatal: '${input.url}' does not appear to be a git repository`, 128, false);
  if (address.kind !== 'file' && isHub(address)) {
    await reach(p, address);
    return { from: await pushHub(p, repo, address, input), address };
  }
  const { target, hosted, login } = await pushTarget(p, repo, address, input.url);
  if (address.kind === 'file' && (await target.text('HEAD')) === `ref: refs/heads/${input.branch}\n`)
    throw new Fatal(
      `remote: error: refusing to update checked out branch: refs/heads/${input.branch}\nTo ${input.url}\n ! [remote rejected] ${input.local} -> ${input.branch} (branch is currently checked out)\nerror: failed to push some refs to '${input.url}'`,
      1,
      false
    );
  const ref = `refs/heads/${input.branch}`;
  const from = await target.ref(ref);
  if (!input.sha) {
    if (!from)
      throw new Fatal(
        `error: unable to delete '${input.branch}': remote ref does not exist\nerror: failed to push some refs to '${plainUrl(address)}'`,
        1,
        false
      );
    if (hosted?.defaultBranch === input.branch)
      throw new Fatal(
        `To ${plainUrl(address)}\n ! [remote rejected] ${input.branch} (refusing to delete the current branch: ${ref})\nerror: failed to push some refs to '${plainUrl(address)}'`,
        1,
        false
      );
    await target.remove(ref);
    return { from, address };
  }
  if (from === input.sha) return { from, address };
  const known = from ? await repo.objects.has(from) : true;
  if (from && !input.force && (!known || !(await repo.ancestors(input.sha)).has(from))) {
    throw new Fatal(
      `To ${plainUrl(address)}\n ! [rejected]        ${input.local} -> ${input.branch} (${known ? 'non-fast-forward' : 'fetch first'})\nerror: failed to push some refs to '${plainUrl(address)}'\n${known ? "hint: Updates were rejected because the tip of your current branch is behind\nhint: its remote counterpart. If you want to integrate the remote changes,\nhint: use 'git pull' before pushing again." : "hint: Updates were rejected because the remote contains work that you do not\nhint: have locally. This is usually caused by another repository pushing to\nhint: the same ref. If you want to integrate the remote changes, use\nhint: 'git pull' before pushing again."}\nhint: See the 'Note about fast-forwards' in 'git push --help' for details.`,
      1,
      false
    );
  }
  sent(p, await p.race(repo.objects.copyTo(target.objects, input.sha)));
  await p.sleep(300);
  const first = !(await target.branches()).length;
  const fresh = await repo.history([input.sha], 200, from && known ? await repo.ancestors(from) : undefined);
  const refused = hosted
    ? await tryService('github')?.refusesPush?.({
        fullName: hosted.fullName,
        branch: input.branch,
        commits: fresh.map(({ sha }) => ({ sha }))
      })
    : null;
  if (refused)
    throw new Fatal(
      `${refused}\nTo ${plainUrl(address)}\n ! [remote rejected] ${input.local} -> ${input.branch} (push declined due to repository rule violations)\nerror: failed to push some refs to '${plainUrl(address)}'`,
      1,
      false
    );
  await target.setRef(ref, input.sha);
  if (hosted) {
    if (!from && !first)
      p.err(
        `remote: \nremote: Create a pull request for '${input.branch}' on GitHub by visiting:\nremote:      https://github.com/${hosted.fullName}/pull/new/${input.branch}\nremote: \n`
      );
    if (first || !(await target.text('HEAD'))) await target.put('HEAD', `ref: ${ref}\n`);
    if (first || input.branch === hosted.defaultBranch) await publishFiles(hosted, input.sha);
    tryService('github')?.pushed?.({
      fullName: hosted.fullName,
      branch: input.branch,
      by: login,
      from: p.host.volume,
      commits: fresh.map((c) => ({
        sha: c.sha,
        message: c.message.trimEnd(),
        author: c.author.name,
        at: c.author.at * 1000
      }))
    });
  }
  return { from, address };
}

/** The website and Vercel read the files of the default branch straight from the volume. */
async function publishFiles(hosted: Hosted, sha: string): Promise<void> {
  const wanted = await hosted.refs.tree(sha);
  const present = (await vfs.tree(hosted.volume, '/'))
    .filter((e) => e.type === 'file' && !e.path.startsWith('/.git/'))
    .map((e) => e.path.slice(1));
  for (const path of present) if (!wanted.has(path)) await vfs.rm(hosted.volume, `/${path}`);
  for (const [path, entry] of wanted)
    await vfs.write(hosted.volume, `/${path}`, (await hosted.refs.objects.read(entry.sha)).data);
}
