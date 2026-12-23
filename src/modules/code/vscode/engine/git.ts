import { vfs } from '@/kernel/vfs';
import { box, input, notice, pick } from './ask';
import { identify, signedIn } from './credentials';
import { inFolder } from './folders';
import { quote, sh } from './sh';
import { code, live, log } from './state';
import type { Folder } from './types';
import type { ShResult } from './sh';

export type Letter = 'M' | 'A' | 'D' | 'U' | 'R' | '!';
export interface Change {
  /** Below the repository. */
  path: string;
  letter: Letter;
}
export interface GitState {
  branch: string;
  /** Not on any branch. */
  detached: boolean;
  /** No commit yet. */
  empty: boolean;
  upstream: string | null;
  ahead: number;
  behind: number;
  staged: Change[];
  changes: Change[];
  conflicts: Change[];
}

/** `git status --porcelain -b`; whole new directories are listed as one line that ends with a slash. */
export function parseStatus(text: string): GitState {
  const state: GitState = {
    branch: 'main',
    detached: false,
    empty: false,
    upstream: null,
    ahead: 0,
    behind: 0,
    staged: [],
    changes: [],
    conflicts: []
  };
  for (const line of text.split('\n')) {
    if (line.startsWith('## ')) {
      const head = /^## (No commits yet on )?(.+?)(?:\.\.\.(\S+?))?(?: \[(.+)\])?$/.exec(line);
      if (!head) continue;
      state.empty = !!head[1];
      state.detached = head[2].startsWith('HEAD (');
      state.branch = state.detached ? 'HEAD' : head[2];
      state.upstream = head[3] ?? null;
      state.ahead = Number(/ahead (\d+)/.exec(head[4] ?? '')?.[1] ?? 0);
      state.behind = Number(/behind (\d+)/.exec(head[4] ?? '')?.[1] ?? 0);
      continue;
    }
    if (line.length < 4) continue;
    const [index, work] = line;
    const path = line.slice(3).replace(/^"(.*)"$/, '$1');
    if (`${index}${work}` === 'UU') state.conflicts.push({ path, letter: '!' });
    else if (index === '?') state.changes.push({ path, letter: 'U' });
    else {
      if (index !== ' ') state.staged.push({ path, letter: index as Letter });
      if (work !== ' ') state.changes.push({ path, letter: work as Letter });
    }
  }
  return state;
}

/** Runs git and writes it to the output, as the real extension does. */
export async function git(folder: Folder, args: string): Promise<ShResult> {
  const result = await sh(folder, `git ${args}`);
  log('Git', `> git ${args}\n${result.out}${result.err}`.trimEnd());
  return result;
}

export async function readStatus(folder: Folder): Promise<GitState | null> {
  const { exit, out } = await sh(folder, 'git status --porcelain -b');
  if (exit !== 0) return null;
  const state = parseStatus(out);
  const changes: Change[] = [];
  for (const change of state.changes) {
    if (!change.path.endsWith('/')) changes.push(change);
    else
      for (const { type, path } of await vfs.tree(folder.volume, inFolder(folder, change.path)))
        if (type === 'file')
          changes.push({ path: path.slice(folder.root === '/' ? 1 : folder.root.length + 1), letter: 'U' });
  }
  return { ...state, changes };
}

/** A file as it was: 'HEAD', a commit, or ':' for the index. Null when it did not exist. */
export async function showFile(folder: Folder, ref: string, path: string): Promise<string | null> {
  if (ref === ':') {
    const entry = await sh(folder, `git ls-files -s -- ${quote(path)}`);
    const sha = /^\d+ ([0-9a-f]+) 0\t/m.exec(entry.out)?.[1];
    if (!sha) return null;
    const blob = await sh(folder, `git cat-file -p ${sha}`);
    return blob.exit === 0 ? blob.out : null;
  }
  const { exit, out } = await sh(folder, `git show ${quote(`${ref}:${path}`)}`);
  return exit === 0 ? out : null;
}

const failed = (result: ShResult, what: string): false => {
  const lines = `${result.err}\n${result.out}`.trim().split('\n');
  const why = lines.find((line) => /^(fatal|error|! \[)/.test(line.trim())) ?? lines[0];
  notice(`Git: ${why.replace(/^(fatal|error): /, '') || `${what} failed.`}`, {
    severity: 'error',
    source: 'Git',
    actions: [
      {
        label: 'Open Git Log',
        run: () => {
          live.set((s) => void (s.channel = 'Git'));
          code.set((s) => void Object.assign(s, { panel: 'output', panelOpen: true }));
        }
      }
    ]
  });
  return false;
};
const run = async (folder: Folder, args: string, what: string): Promise<boolean> => {
  const result = await git(folder, args);
  return result.exit === 0 || failed(result, what);
};
const list = (paths: string[]): string => paths.map(quote).join(' ');

export const initRepo = (folder: Folder): Promise<boolean> => run(folder, 'init -b main', 'Init');
export const stage = (folder: Folder, paths: string[]): Promise<boolean> =>
  run(folder, `add -A -- ${list(paths)}`, 'Stage');
export const unstage = (folder: Folder, paths: string[], empty: boolean): Promise<boolean> =>
  run(folder, empty ? `rm --cached -r -- ${list(paths)}` : `restore --staged -- ${list(paths)}`, 'Unstage');

export async function discard(folder: Folder, changes: Change[]): Promise<boolean> {
  const one = changes.length === 1 ? changes[0] : null;
  const fresh = changes.filter(({ letter }) => letter === 'U');
  const known = changes.filter(({ letter }) => letter !== 'U');
  const label = one
    ? one.letter === 'U'
      ? 'Delete File'
      : 'Discard File'
    : `Discard All ${changes.length} Files`;
  const button = await box(
    one
      ? one.letter === 'U'
        ? `Are you sure you want to DELETE the following untracked file: ‘${one.path}’?`
        : `Are you sure you want to discard changes in ‘${one.path}’?`
      : `Are you sure you want to discard ALL changes in ${changes.length} files?`,
    {
      detail: 'This is IRREVERSIBLE! Your current working set will be FOREVER LOST if you proceed.',
      buttons: [label]
    }
  );
  if (!button) return false;
  for (const { path } of fresh) await vfs.rm(folder.volume, inFolder(folder, path)).catch(() => undefined);
  code.set((s) => {
    for (const { path } of changes) delete s.drafts[`${folder.volume}:${inFolder(folder, path)}`];
  });
  return !known.length || run(folder, `restore -- ${list(known.map(({ path }) => path))}`, 'Discard');
}

/** Commits what is staged; with nothing staged it offers to take everything, like the real one. */
export async function commit(
  folder: Folder,
  state: GitState,
  options: { amend?: boolean } = {}
): Promise<boolean> {
  let message = (code.get().messages[folder.id] ?? '').trim();
  if (!state.staged.length && !options.amend) {
    if (!state.changes.length && !state.conflicts.length) {
      notice('There are no changes to commit.', { source: 'Git' });
      return false;
    }
    const button = await box('There are no staged changes to commit.', {
      detail: 'Would you like to stage all your changes and commit them directly?',
      buttons: ['Yes']
    });
    if (!button || !(await run(folder, 'add -A', 'Stage'))) return false;
  }
  if (!message && !options.amend) {
    message = (
      (await input({ placeholder: 'Commit message', prompt: 'Please provide a commit message' })) ?? ''
    ).trim();
    if (!message) return false;
  }
  await identify(folder);
  const done = await run(
    folder,
    `commit${options.amend ? ' --amend' : ''}${message ? ` -m ${quote(message)}` : ' --no-edit'}`,
    'Commit'
  );
  if (done) code.set((s) => void delete s.messages[folder.id]);
  return done;
}

export async function push(folder: Folder, state: GitState, force = false): Promise<boolean> {
  if (!(await hasRemote(folder))) return publish(folder, state);
  if (!(await signedIn(folder))) return false;
  const result = await git(
    folder,
    `push${force ? ' --force-with-lease' : ''}${state.upstream ? '' : ` -u origin ${quote(state.branch)}`}`
  );
  if (result.exit === 0) return true;
  if (/rejected/.test(result.err)) {
    const button = await box(
      'Can’t push refs to remote. Try running “Pull” first to integrate your changes.',
      { buttons: ['Pull'] }
    );
    return !!button && (await pull(folder, state)) && push(folder, state);
  }
  return failed(result, 'Push');
}
export async function pull(folder: Folder, state: GitState): Promise<boolean> {
  if (!state.upstream) {
    notice(`The branch “${state.branch}” has no remote branch to pull from.`, {
      severity: 'warning',
      source: 'Git'
    });
    return false;
  }
  await identify(folder);
  return run(folder, 'pull --no-rebase', 'Pull');
}
export async function sync(folder: Folder, state: GitState): Promise<boolean> {
  if (!state.upstream) return push(folder, state);
  if (code.get().settings.confirmSync) {
    const button = await box(`This action will pull and push commits from and to “${state.upstream}”.`, {
      severity: 'info',
      buttons: ['OK', 'OK, Don’t Show Again']
    });
    if (!button) return false;
    if (button !== 'OK') code.set((s) => void (s.settings.confirmSync = false));
  }
  return (await pull(folder, state)) && push(folder, state);
}
export const fetchAll = (folder: Folder): Promise<boolean> => run(folder, 'fetch', 'Fetch');

export const hasRemote = async (folder: Folder): Promise<boolean> =>
  !!(await sh(folder, 'git remote')).out.trim();

/** Makes a repository on github.com and pushes to it. */
export async function publish(folder: Folder, state: GitState): Promise<boolean> {
  if (await hasRemote(folder)) return push(folder, state);
  if (!(await signedIn(folder))) return false;
  const [{ createRepo, repoNameProblem, repoSlug }, { me }, { fullNameOf }] = await Promise.all([
    import('../../github/engine/repos'),
    import('../../github/engine/account'),
    import('../../github/engine/state')
  ]);
  const login = me()?.username ?? '';
  const name = await input({
    title: 'Publish to GitHub',
    prompt: 'Name of the repository',
    value: repoSlug(folder.name),
    problem: (text) => repoNameProblem(login, repoSlug(text))
  });
  if (!name) return false;
  const visibility = await pick<'private' | 'public'>({
    title: 'Publish to GitHub',
    placeholder: `${login}/${repoSlug(name)}`,
    items: [
      {
        label: 'Publish to GitHub private repository',
        description: `${login}/${repoSlug(name)}`,
        icon: 'lock',
        value: 'private'
      },
      {
        label: 'Publish to GitHub public repository',
        description: `${login}/${repoSlug(name)}`,
        icon: 'repo',
        value: 'public'
      }
    ]
  });
  if (!visibility) return false;
  // Something has to be pushed. Asked before the repository exists, so that changing one's mind leaves nothing behind.
  if (state.empty && !(await commit(folder, state))) return false;
  const made = await createRepo({ name, private: visibility === 'private' });
  if (!made.ok) {
    notice(made.error, { severity: 'error', source: 'GitHub' });
    return false;
  }
  const fullName = fullNameOf(made.repo);
  const done =
    (await run(folder, `remote add origin https://github.com/${fullName}.git`, 'Publish')) &&
    (await run(folder, `push -u origin ${quote(state.branch)}`, 'Push'));
  if (done) {
    const { openUrl } = await import('@/os/api');
    notice(`Successfully published the “${made.repo.name}” repository to GitHub.`, {
      source: 'GitHub',
      actions: [{ label: 'Open on GitHub', run: () => openUrl(`https://github.com/${fullName}`) }]
    });
  }
  return done;
}

export interface Branch {
  name: string;
  remote: boolean;
  current: boolean;
  about: string;
}
export async function branches(folder: Folder): Promise<Branch[]> {
  const { out } = await sh(folder, 'git branch -a -v');
  return out.split('\n').flatMap((line) => {
    const found = /^([* ]) (\S+)\s+([0-9a-f]{7,}) (.*)$/.exec(line);
    if (!found || found[2].endsWith('/HEAD')) return [];
    const remote = found[2].startsWith('remotes/');
    return [
      {
        name: found[2].replace(/^remotes\//, ''),
        remote,
        current: found[1] === '*',
        about: `${found[3]} ${found[4]}`
      }
    ];
  });
}

export async function switchBranch(folder: Folder): Promise<boolean> {
  const all = await branches(folder);
  const local = new Set(all.filter(({ remote }) => !remote).map(({ name }) => name));
  const choice = await pick<string>({
    placeholder: 'Select a branch to checkout',
    typed: (text) => ({ label: 'Create new branch…', icon: 'add', value: `+${text}` }),
    items: [
      ...all
        .filter(({ name, remote }) => !remote || !local.has(name.replace(/^[^/]+\//, '')))
        .map(({ name, remote, current, about }) => ({
          label: name,
          description: `${current ? 'current · ' : ''}${about}`,
          icon: remote ? ('cloud' as const) : ('source-control' as const),
          group: remote ? 'remote branches' : 'branches',
          value: remote ? name.replace(/^[^/]+\//, '') : name
        }))
    ]
  });
  if (!choice) return false;
  if (!choice.startsWith('+')) return run(folder, `switch ${quote(choice)}`, 'Checkout');
  const { branchProblem } = await import('../../github/engine/commits');
  const name = await input({
    placeholder: 'Branch name',
    prompt: 'Please provide a new branch name',
    value: choice.slice(1),
    problem: (text) => (local.has(text) ? `A branch named “${text}” already exists` : branchProblem(text))
  });
  return !!name && run(folder, `switch -c ${quote(name)}`, 'Create Branch');
}

export interface LogEntry {
  sha: string;
  parents: string[];
  subject: string;
  author: string;
  at: number;
  refs: string[];
}
export function parseLog(text: string): LogEntry[] {
  return text.split('\n').flatMap((line) => {
    const [sha, parents, at, author, refs, ...subject] = line.split('\x1f');
    if (!subject.length) return [];
    return [
      {
        sha,
        parents: parents.split(' ').filter(Boolean),
        at: Number(at) * 1000,
        author,
        refs: refs.split(', ').filter(Boolean),
        subject: subject.join('\x1f')
      }
    ];
  });
}
export const history = async (folder: Folder, path?: string): Promise<LogEntry[]> =>
  parseLog(
    (
      await sh(
        folder,
        `git log -n 50 --decorate --format='${['%H', '%P', '%at', '%an', '%D', '%s'].join('\x1f')}'${path ? ` -- ${quote(path)}` : ''}`
      )
    ).out
  );
/** Files of a commit with what happened to them. */
export async function filesOfCommit(folder: Folder, sha: string): Promise<Change[]> {
  const { out } = await sh(folder, `git show --name-status --format= ${sha}`);
  return out.split('\n').flatMap((line) => {
    const found = /^([MADR])\d*\t(.+)$/.exec(line);
    return found ? [{ letter: found[1] as Letter, path: found[2].split('\t').at(-1) ?? found[2] }] : [];
  });
}
