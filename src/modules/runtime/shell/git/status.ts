import { options } from '../host/proc';
import { indexTree, withMoves, date, matcher, paint, plural, short, shown } from './common';
import type { Proc } from '../host/proc';
import type { Change, Command } from './common';
import type { IndexEntry, Person } from './objects';
import type { Repo, Status } from './repo';

/** Where a rebase that has stopped is written down. */
export const REBASE = 'rebase-merge';
export const lineList = (text: string | null): string[] =>
  (text ?? '').split('\n').filter((l) => l.trim() && !l.startsWith('#'));

export async function tracking(
  repo: Repo,
  branch: string | null
): Promise<{ name: string; ref: string; sha: string | null; ahead: number; behind: number } | null> {
  const config = branch ? (await repo.config())[`branch.${branch}`] : undefined;
  if (!config?.remote || !config.merge) return null;
  const name = `${config.remote}/${config.merge.replace('refs/heads/', '')}`;
  const ref = `refs/remotes/${name}`;
  const [sha, mine] = [await repo.ref(ref), await repo.ref(`refs/heads/${branch}`)];
  if (!sha || !mine) return { name, ref, sha, ahead: 0, behind: 0 };
  const [ours, theirs] = [await repo.ancestors(mine), await repo.ancestors(sha)];
  return {
    name,
    ref,
    sha,
    ahead: [...ours].filter((s) => !theirs.has(s)).length,
    behind: [...theirs].filter((s) => !ours.has(s)).length
  };
}
export async function trackingText(repo: Repo, branch: string | null): Promise<string> {
  const up = await tracking(repo, branch);
  if (!up) return '';
  if (!up.sha)
    return `Your branch is based on '${up.name}', but the upstream is gone.\n  (use "git branch --unset-upstream" to fixup)\n\n`;
  if (up.ahead && up.behind)
    return `Your branch and '${up.name}' have diverged,\nand have ${up.ahead} and ${up.behind} different commits each, respectively.\n  (use "git pull" if you want to integrate the remote branch with yours)\n\n`;
  if (up.ahead)
    return `Your branch is ahead of '${up.name}' by ${plural(up.ahead, 'commit')}.\n  (use "git push" to publish your local commits)\n\n`;
  if (up.behind)
    return `Your branch is behind '${up.name}' by ${plural(up.behind, 'commit')}, and can be fast-forwarded.\n  (use "git pull" to update your local branch)\n\n`;
  return `Your branch is up to date with '${up.name}'.\n\n`;
}
/** Untracked files with whole new directories as one entry. */
export async function foldUntracked(repo: Repo, state: Status): Promise<string[]> {
  const tracked = (await repo.index()).map((e) => e.path);
  const out = new Set<string>();
  for (const path of state.untracked) {
    const parts = path.split('/');
    let name = path;
    for (let i = 1; i < parts.length; i++) {
      const dir = `${parts.slice(0, i).join('/')}/`;
      if (!tracked.some((t) => t.startsWith(dir))) {
        name = dir;
        break;
      }
    }
    out.add(name);
  }
  return [...out].sort();
}

export const WORDS = { A: 'new file:   ', M: 'modified:   ', D: 'deleted:    ' };
/** Which sides of a conflict still have the file: 1 the common ancestor, 2 ours, 3 theirs. */
const UNMERGED: Record<string, [letters: string, words: string]> = {
  '1': ['DD', 'both deleted:'],
  '2': ['AU', 'added by us:'],
  '3': ['UA', 'added by them:'],
  '12': ['UD', 'deleted by them:'],
  '13': ['DU', 'deleted by us:'],
  '23': ['AA', 'both added:'],
  '123': ['UU', 'both modified:']
};
const stagesOf = (index: IndexEntry[], path: string): string =>
  index
    .filter((e) => e.path === path && e.stage)
    .map((e) => e.stage)
    .sort()
    .join('');

/** Staged files that are an old one under a new name. */
async function stagedMoves(repo: Repo, state: Status): Promise<Map<string, Change>> {
  const letters = new Set(state.staged.values());
  if (!letters.has('A') || !letters.has('D')) return new Map();
  const [before, after] = [await repo.tree((await repo.head()).sha), indexTree(await repo.index())];
  const changes = [...state.staged.keys()]
    .sort()
    .map((path) => ({ path, old: before.get(path) ?? null, now: after.get(path) ?? null }));
  return new Map((await withMoves(repo, changes)).flatMap((c) => (c.from ? [[c.path, c]] : [])));
}
export const status: Command = async (p, args, repo) => {
  const { opts, rest } = options(
    p,
    'sbu:v',
    { short: 's', branch: 'b', 'porcelain?': 'porcelain', ignored: 'ignored', long: 'long' },
    { args, status: 129 }
  );
  const state = await repo.status();
  const match = matcher(p, repo, rest);
  const index = state.conflicts.length ? await repo.index() : [];
  const { branch, sha } = await repo.head();
  const untracked = (await foldUntracked(repo, state)).filter(match);
  if (opts.s || opts.porcelain) {
    if (opts.b) {
      const up = await tracking(repo, branch);
      p.line(
        `## ${sha ? '' : 'No commits yet on '}${branch ?? 'HEAD (no branch)'}${up ? `...${up.name}${up.ahead || up.behind ? ` [${[up.ahead && `ahead ${up.ahead}`, up.behind && `behind ${up.behind}`].filter(Boolean).join(', ')}]` : ''}` : ''}`
      );
    }
    const name = (path: string): string => (opts.porcelain ? path : shown(p, repo, path));
    const moves = await stagedMoves(repo, state);
    const left = new Set([...moves.values()].map((c) => c.from));
    for (const path of [...new Set([...state.staged.keys(), ...state.unstaged.keys(), ...state.conflicts])]
      .filter((path) => match(path) && !left.has(path))
      .sort())
      p.line(
        state.conflicts.includes(path)
          ? `${paint(p, '31', UNMERGED[stagesOf(index, path)]?.[0] ?? 'UU')} ${name(path)}`
          : `${paint(p, '32', moves.has(path) ? 'R' : (state.staged.get(path) ?? ' '))}${paint(p, '31', state.unstaged.get(path) ?? ' ')} ${moves.has(path) ? `${name(moves.get(path)?.from as string)} -> ` : ''}${name(path)}`
      );
    for (const path of untracked) p.line(`${paint(p, '31', '??')} ${name(path)}`);
    return;
  }
  p.out(await statusText(p, repo, state, match));
};

export interface Rebasing {
  /** Null when HEAD was not on a branch. */
  branch: string | null;
  onto: string;
  done: string[];
  todo: string[];
  /** Stopped to change a commit, not because of a conflict. */
  amending: boolean;
}
/** The rebase that is under way here, if any. */
export async function rebasing(repo: Repo): Promise<Rebasing | null> {
  const onto = await repo.ref(`${REBASE}/onto`);
  if (!onto) return null;
  const name = (await repo.ref(`${REBASE}/head-name`)) ?? '';
  return {
    branch: name.startsWith('refs/heads/') ? name.slice(11) : null,
    onto,
    done: lineList(await repo.text(`${REBASE}/done`)),
    todo: lineList(await repo.text(`${REBASE}/git-rebase-todo`)),
    amending: !!(await repo.ref(`${REBASE}/amend`))
  };
}
/** The part of `git status` about it. */
export async function rebaseText(repo: Repo, now: Rebasing, conflicts: boolean): Promise<string> {
  const row = (line: string): string => {
    const [verb, sha = '', ...more] = line.split(' ');
    return `   ${verb} ${/^[0-9a-f]{8,40}$/.test(sha) ? short(sha) : sha} ${more.join(' ')}`.trimEnd();
  };
  const { done, todo } = now;
  let out = `interactive rebase in progress; onto ${short(now.onto)}\n`;
  if (done.length) {
    out += `Last command${done.length > 1 ? 's' : ''} done (${done.length} command${done.length > 1 ? 's' : ''} done):\n${done.slice(-2).map(row).join('\n')}\n`;
    if (done.length > 2) out += `  (see more in file .git/${REBASE}/done)\n`;
  } else out += 'No commands done.\n';
  if (todo.length)
    out += `Next command${todo.length > 1 ? 's' : ''} to do (${todo.length} remaining command${todo.length > 1 ? 's' : ''}):\n${todo.slice(0, 2).map(row).join('\n')}\n  (use "git rebase --edit-todo" to view and edit)\n`;
  else out += 'No commands remaining.\n';
  const where = now.branch ? ` branch '${now.branch}' on '${short(now.onto)}'` : '';
  if (conflicts || (!now.amending && (await repo.ref('REBASE_HEAD'))))
    return `${out}You are currently rebasing${where}.\n${
      conflicts
        ? '  (fix conflicts and then run "git rebase --continue")\n  (use "git rebase --skip" to skip this patch)\n  (use "git rebase --abort" to check out the original branch)\n\n'
        : '  (all conflicts fixed: run "git rebase --continue")\n\n'
    }`;
  return `${out}You are currently editing a commit${where && ` while rebasing${where}`}.\n  (use "git commit --amend" to amend the current commit)\n  (use "git rebase --continue" once you are satisfied with your changes)\n\n`;
}

/** All that `git status` says. */
async function statusText(
  p: Proc,
  repo: Repo,
  state: Status,
  match: (path: string) => boolean = () => true
): Promise<string> {
  const index = state.conflicts.length ? await repo.index() : [];
  const { branch, sha } = await repo.head();
  const untracked = (await foldUntracked(repo, state)).filter(match);
  const rebase = await rebasing(repo);
  let out = branch
    ? `On branch ${branch}\n`
    : rebase
      ? ''
      : `${paint(p, '31', 'HEAD detached at ')}${short(sha ?? '')}\n`;
  if (!sha) out += '\nNo commits yet\n\n';
  else out += await trackingText(repo, branch);
  const merging = await repo.ref('MERGE_HEAD');
  const picking = await repo.ref('CHERRY_PICK_HEAD');
  const reverting = await repo.ref('REVERT_HEAD');
  const unmerged = state.conflicts.length > 0;
  if (rebase) out += await rebaseText(repo, rebase, unmerged);
  if (merging)
    out += unmerged
      ? 'You have unmerged paths.\n  (fix conflicts and run "git commit")\n  (use "git merge --abort" to abort the merge)\n\n'
      : 'All conflicts fixed but you are still merging.\n  (use "git commit" to conclude merge)\n\n';
  else if (picking ?? reverting) {
    const verb = picking ? 'cherry-pick' : 'revert';
    out += `You are currently ${verb}ing commit ${short(picking ?? reverting ?? '')}.\n  ${unmerged ? `(fix conflicts and run "git ${verb} --continue")` : `(all conflicts fixed: run "git ${verb} --continue")`}\n  (use "git ${verb} --skip" to skip this patch)\n  (use "git ${verb} --abort" to cancel the ${verb} operation)\n\n`;
  }
  const list = (entries: [string, string][], color: string): string =>
    entries
      .filter(([path]) => match(path))
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([path, words]) => `\t${paint(p, color, `${words}${shown(p, repo, path)}`)}\n`)
      .join('');
  const worded = (entries: Status['staged']): [string, string][] =>
    [...entries].map(([path, letter]) => [path, WORDS[letter as keyof typeof WORDS]]);
  const moves = await stagedMoves(repo, state);
  const left = new Set([...moves.values()].map((c) => c.from));
  const staged = [...state.staged]
    .filter(([path]) => match(path) && !left.has(path))
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([path, letter]) => {
      const from = moves.get(path)?.from;
      const words = from ? 'renamed:    ' : WORDS[letter as keyof typeof WORDS];
      return `\t${paint(p, '32', `${words}${from ? `${shown(p, repo, from)} -> ` : ''}${shown(p, repo, path)}`)}\n`;
    })
    .join('');
  const unstaged = list(worded(state.unstaged), '31');
  const kinds = state.conflicts.map((path): [string, string, string] => {
    const [letters, words] = UNMERGED[stagesOf(index, path)] ?? UNMERGED['123'];
    return [path, words, letters];
  });
  const widest = Math.max(0, ...kinds.map(([, words]) => words.length));
  const conflicts = list(
    kinds.map(([path, words]) => [path, `${words.padEnd(Math.max(16, widest))} `]),
    '31'
  );
  const unstage = `  (use "${sha ? 'git restore --staged' : 'git rm --cached'} <file>..." to unstage)\n`;
  if (staged) out += `Changes to be committed:\n${merging || picking ? '' : unstage}${staged}\n`;
  if (conflicts)
    out += `Unmerged paths:\n${merging || picking ? '' : unstage}${kinds.some(([, , letters]) => letters.includes('D')) ? '  (use "git add/rm <file>..." as appropriate to mark resolution)' : '  (use "git add <file>..." to mark resolution)'}\n${conflicts}\n`;
  if (unstaged)
    out += `Changes not staged for commit:\n  (use "git add${[...state.unstaged.values()].includes('D') ? '/rm' : ''} <file>..." to update what will be committed)\n  (use "git restore <file>..." to discard changes in working directory)\n${unstaged}\n`;
  if (untracked.length)
    out += `Untracked files:\n  (use "git add <file>..." to include in what will be committed)\n${untracked.map((path) => `\t${paint(p, '31', shown(p, repo, path))}\n`).join('')}\n`;
  if (!staged)
    out +=
      unstaged || conflicts
        ? 'no changes added to commit (use "git add" and/or "git commit -a")\n'
        : untracked.length
          ? 'nothing added to commit but untracked files present (use "git add" to track)\n'
          : merging
            ? ''
            : sha
              ? 'nothing to commit, working tree clean\n'
              : 'nothing to commit (create/copy files and use "git add" to track)\n';
  return out;
}
/** What stands below a commit message while it is written: what is going to be committed. */
export async function statusNotes(p: Proc, repo: Repo, author?: Person): Promise<string> {
  const plain = Object.create(p, { isTty: { value: false } }) as Proc;
  const text = (await statusText(plain, repo, await repo.status()))
    .split('\n')
    .filter((l) => !/^ {2}\(/.test(l))
    .join('\n');
  return `Please enter the commit message for your changes. Lines starting\nwith '#' will be ignored, and an empty message aborts the commit.\n\n${author ? `Date:      ${date(p, author)}\n\n` : ''}${text}`;
}
