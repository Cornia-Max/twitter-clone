import { mirror } from '@/mirror';
import { clock } from '@/kernel/clock';
import { request } from '../host/network';
import { Fatal } from '../host/proc';
import { readArchive } from './archive';
import { bytesOf } from './objects';
import type { ArchiveEntry } from './archive';
import type { Proc } from '../host/proc';
import type { Commit, ObjectStore, TreeEntry } from './objects';
import type { Refs } from './repo';

/*
 * Repositories of the real GitHub. It gives anybody a commit as an archive, and a list of commits; git's own protocol is
 * closed to browsers. A clone therefore has the newest commits by their real numbers and the files of the newest one.
 * Those of an older commit come when somebody looks at it, as in a clone with --filter=tree:0.
 */

/** Next to the objects: which commit to ask for when a tree is wanted, `tree commit owner/name` on each line. */
const PROMISED = 'promisor';

interface Listed {
  sha: string;
  parents: { sha: string }[];
  commit: {
    message: string;
    tree: { sha: string };
    author: { name: string; email: string; date: string };
    committer: { name: string; email: string; date: string };
  };
}

const person = ({ name, email, date }: Listed['commit']['author']): Commit['author'] => ({
  name,
  email,
  at: Math.floor(Date.parse(date) / 1000),
  zone: '+0000'
});

/** The newest commits of a branch; null when the API does not answer. */
export async function realCommits(
  p: Proc,
  fullName: string,
  branch?: string,
  count = 100
): Promise<Listed[] | null> {
  const query = new URLSearchParams({
    per_page: String(Math.min(100, count)),
    ...(branch && { sha: branch })
  });
  const answer = await p
    .race(
      request(p.host, {
        url: `https://api.github.com/repos/${fullName}/commits?${query}`,
        headers: { accept: 'application/vnd.github+json', 'user-agent': 'git/2.43.0' }
      })
    )
    .catch(() => null);
  p.job.check();
  if (answer?.status !== 200) return null;
  try {
    const list = JSON.parse(answer.body) as Listed[];
    return Array.isArray(list) && list.length ? list : null;
  } catch {
    return null;
  }
}

const entryOf = ({ path, content }: { path: string; content: string }): ArchiveEntry => ({
  path,
  mode: /\.sh$/.test(path) || content.startsWith('#!') ? '100755' : '100644',
  data: bytesOf(content)
});

export const units = (bytes: number): string =>
  bytes < 1024
    ? `${bytes} bytes`
    : bytes < 2 ** 20
      ? `${(bytes / 1024).toFixed(2)} KiB`
      : `${(bytes / 2 ** 20).toFixed(2)} MiB`;

const archiveOf = (fullName: string, what: string): string =>
  `https://codeload.github.com/${fullName}/tar.gz/${what}`;

/** Puts all files of an archive among the objects. */
async function unpack(
  objects: ObjectStore,
  source: AsyncIterable<ArchiveEntry> | Iterable<ArchiveEntry>,
  onFile?: (count: number) => Promise<void> | void
): Promise<{ tree: string; count: number }> {
  const entries = new Map<string, TreeEntry>();
  for await (const { path, mode, data } of source) {
    entries.set(path, { mode, sha: await objects.write('blob', data, { keep: false }) });
    await onFile?.(entries.size);
  }
  return { tree: await objects.writeTree(entries), count: entries.size };
}

/** The files of an older commit, the first time somebody asks for them. */
export async function promisedTree(refs: Refs, tree: string): Promise<boolean> {
  const line = ((await refs.text(PROMISED)) ?? '').split('\n').find((l) => l.startsWith(tree));
  if (!line) return false;
  const [, commit, fullName] = line.split(' ');
  const file = await mirror.file(archiveOf(fullName, commit));
  if (!file || file.refused || file.status !== 200) return false;
  const unpacked = await unpack(refs.objects, readArchive(file.body as Uint8Array<ArrayBuffer>));
  // Archives leave out submodules and whatever .gitattributes says: the tree is then not quite the one of the commit.
  if (unpacked.tree !== tree) await refs.objects.adopt(tree, await refs.objects.read(unpacked.tree));
  return true;
}

export interface RealBranch {
  name: string;
  sha: string;
  /** The name turned out to be one of a tag. */
  isTag?: boolean;
}

/** Brings the newest state of a branch or tag, or of the default branch. Null when GitHub has no such repository or name. */
export async function importReal(
  p: Proc,
  refs: Refs,
  fullName: string,
  input: { branch?: string; previous: (branch: string) => Promise<string | null>; depth?: number }
): Promise<RealBranch | null> {
  const [known, commits] = await p.race(
    Promise.all([mirror.githubRepo(fullName), realCommits(p, fullName, input.branch, input.depth)])
  );
  const name = input.branch ?? known?.defaultBranch ?? 'main';
  const [latest] = commits ?? [];
  const previous = await input.previous(name);
  if (latest && previous === latest.sha) return { name, sha: latest.sha };
  /** Without word from GitHub only the archive tells whether there is anything new, and nothing new is not talked about. */
  const quiet = !latest && !!previous;
  const say = (text: string): void => (quiet ? undefined : p.err(text));

  const tty = p.stderr.isTty;
  say('remote: Enumerating objects: ');
  const started = performance.now();
  const archive = (what: string): ReturnType<typeof mirror.file> =>
    p.race(mirror.file(archiveOf(fullName, what)));
  let isTag = false;
  let file = await archive(input.branch ? `refs/heads/${input.branch}` : (latest?.sha ?? 'HEAD'));
  if (input.branch && file && !file.refused && file.status === 404) {
    file = await archive(`refs/tags/${input.branch}`);
    isTag = true;
  }
  if (file?.refused === 'too-large') {
    say('done.\n');
    throw new Fatal(
      `error: RPC failed; the files of ${fullName} are more than the 64 MB Mirrorworld brings into the browser\nfatal: early EOF\nfatal: fetch-pack: invalid index-pack output`,
      128,
      false
    );
  }
  const body = file && !file.refused && file.status === 200 ? file.body : null;
  // Without the archive at least the text files, which another way brings.
  const texts = body || !known || input.branch ? [] : await p.race(mirror.githubTree(fullName, 600));
  if (!body && !texts.length) {
    say('done.\n');
    return null;
  }
  const seconds = Math.max(0.01, (performance.now() - started) / 1000);
  let shown = 0;
  let commitId: string | undefined;
  const named = (comment: string): void => {
    if (/^[0-9a-f]{40}$/.test(comment)) commitId = comment;
  };
  const size = body?.length ?? texts.reduce((n, { content }) => n + content.length, 0);
  const source = body ? readArchive(body as Uint8Array<ArrayBuffer>, named) : texts.map(entryOf);
  const unpacked = await unpack(refs.objects, source, async (count) => {
    p.job.check();
    if (count === 1) say('done.\n');
    if (quiet || !tty || performance.now() - shown < 120) return;
    shown = performance.now();
    p.err(`\rReceiving objects: ${count}, ${units(size)} | ${units(size / seconds)}/s`);
    await p.sleep(0);
  });
  if (!quiet || commitId !== previous)
    p.err(
      `${tty && !quiet ? '\r\x1b[K' : ''}remote: Total ${unpacked.count} (delta 0), reused 0 (delta 0), pack-reused ${unpacked.count} (from 1)\nReceiving objects: 100% (${unpacked.count}/${unpacked.count}), ${units(size)} | ${units(size / seconds)}/s, done.\n`
    );

  if (!latest || !commits) {
    const owner = fullName.split('/')[0];
    const who = {
      name: owner,
      email: `${owner}@users.noreply.github.com`,
      at: Math.floor(clock.now() / 1000),
      zone: '+0000'
    };
    const commit = {
      tree: unpacked.tree,
      parents: [],
      author: who,
      committer: who,
      message: `Files of github.com/${fullName}. GitHub did not tell who made this commit, or what it says.`
    };
    if (!commitId) return { name, sha: await refs.objects.writeCommit(commit), isTag };
    await refs.objects.adoptCommit(commitId, commit);
    return { name, sha: commitId, isTag };
  }

  const promised: string[] = [];
  for (const { sha, parents, commit } of commits) {
    const newest = sha === latest.sha;
    if (await refs.objects.has(sha)) continue;
    await refs.objects.adoptCommit(sha, {
      tree: newest ? unpacked.tree : commit.tree.sha,
      parents: parents.map((parent) => parent.sha),
      author: person(commit.author),
      committer: person(commit.committer),
      message: commit.message
    });
    if (!newest) promised.push(`${commit.tree.sha} ${sha} ${fullName}`);
  }
  const all = new Set(commits.map(({ sha }) => sha));
  const ends: string[] = [];
  for (const { sha, parents } of commits)
    for (const parent of parents)
      if (!all.has(parent.sha) && !(await refs.objects.has(parent.sha))) ends.push(sha);
  await refs.objects.setShallow(ends);
  const before = (await refs.text(PROMISED)) ?? '';
  if (promised.length) await refs.put(PROMISED, `${before}${promised.join('\n')}\n`);
  return { name, sha: latest.sha, isTag };
}
