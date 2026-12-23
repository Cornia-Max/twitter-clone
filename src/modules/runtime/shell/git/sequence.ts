import { inGraphOrder } from './graph';
import { options } from '../host/proc';
import {
  madeBy,
  blockedText,
  committer,
  compare,
  editMessage,
  fail,
  identity,
  indexTree,
  modeLines,
  patch,
  readName,
  setting,
  short,
  signature,
  statText,
  subject,
  threeWay,
  withConflicts,
  withMoves,
  withoutNotes,
  ZERO
} from './common';
import { lineList, REBASE, rebasing, statusNotes } from './status';
import type { Command } from './common';
import type { Proc } from '../host/proc';
import type { Commit } from './objects';
import type { Repo } from './repo';
import type { Rebasing } from './status';

/* Commits that are put onto another place one after the other. Where one of them does not fit, everything stops, is
   written down in the repository like git does, and goes on with --continue, --skip or --abort. */

type Sign = 'cherry-pick' | 'revert';
const HEADS = { 'cherry-pick': 'CHERRY_PICK_HEAD', revert: 'REVERT_HEAD' } as const;

const favorOf = (opts: Record<string, string | true>): 'ours' | 'theirs' | undefined =>
  opts.X === 'ours' || opts.X === 'theirs' ? opts.X : undefined;

/** Is something staged, changed or in conflict? */
async function changedFiles(repo: Repo): Promise<{ conflicts: string[]; staged: boolean; dirty: boolean }> {
  const { conflicts, staged, unstaged } = await repo.status();
  return { conflicts, staged: staged.size > 0, dirty: unstaged.size > 0 };
}
async function write(
  p: Proc,
  repo: Repo,
  input: { message: string; author?: Commit['author']; parents: string[]; note: string }
): Promise<string> {
  const by = await identity(p, repo, 'COMMITTER');
  const sha = await repo.objects.writeCommit({
    tree: await repo.objects.writeTree(indexTree(await repo.index())),
    parents: input.parents,
    author: input.author ?? (await identity(p, repo, 'AUTHOR')),
    committer: by,
    message: `${input.message.trimEnd()}\n`
  });
  await repo.advance(sha, `${input.note}: ${subject(input.message)}`, signature(by));
  return sha;
}
/** What `git commit` says about a new commit. */
async function told(p: Proc, repo: Repo, sha: string, dated: boolean): Promise<string> {
  const c = await repo.objects.commit(sha);
  const { branch } = await repo.head();
  const made = await withMoves(
    repo,
    compare(await repo.tree(c.parents[0] ?? null), await repo.objects.flatten(c.tree))
  );
  return `[${branch ?? 'detached HEAD'} ${short(sha)}] ${subject(c.message)}\n${madeBy(p, c, dated)}${await statText(p, repo, made, 'summary')}${modeLines(made)}`;
}
const sameAsHead = async (repo: Repo): Promise<boolean> => {
  const { sha } = await repo.head();
  return !compare(await repo.tree(sha), indexTree(await repo.index())).length;
};

/* ----------------------------------------------- cherry-pick and revert ------------------------------------------- */

const usage: Record<Sign, string> = {
  'cherry-pick':
    'usage: git cherry-pick [--edit] [-n] [-m <parent-number>] [-s] [-x] [--ff]\n                       [-S[<keyid>]] <commit>...\n   or: git cherry-pick (--continue | --skip | --abort | --quit)\n',
  revert:
    'usage: git revert [--[no-]edit] [-n] [-m <parent-number>] [-s] [-S[<keyid>]] <commit>...\n   or: git revert (--continue | --skip | --abort | --quit)\n'
};

async function endPicks(repo: Repo): Promise<void> {
  for (const name of ['CHERRY_PICK_HEAD', 'REVERT_HEAD', 'MERGE_MSG', 'sequencer']) await repo.remove(name);
}
/** What is left of a stopped pick of several commits. */
const leftOver = async (repo: Repo): Promise<string[]> =>
  ((await repo.text('sequencer/todo')) ?? '').split('\n').flatMap((l) => l.split(' ')[1] ?? []);

/** Called after a commit that was made by hand: the pick that had stopped is done with it. */
export async function afterCommit(repo: Repo): Promise<void> {
  if ((await leftOver(repo)).length) {
    for (const name of ['CHERRY_PICK_HEAD', 'REVERT_HEAD', 'MERGE_MSG']) await repo.remove(name);
  } else await endPicks(repo);
}

const reverted = (c: Commit): string => {
  const first = subject(c.message);
  const again = /^Revert "(.*)"$/.exec(first)?.[1];
  return `${again && !again.startsWith('Revert "') ? `Reapply "${again}"` : `Revert "${first}"`}\n\nThis reverts commit ${c.sha}.`;
};

/** Applies one commit, or takes it back. Returns what the shell gets when it had to stop. */
async function pick(
  p: Proc,
  repo: Repo,
  verb: Sign,
  c: Commit,
  opts: Record<string, string | true>
): Promise<number> {
  const failed = (text: string): never => fail(`error: ${text}\nfatal: ${verb} failed`);
  if (c.parents.length > 1 && !opts.m) failed(`commit ${c.sha} is a merge but no -m option was given.`);
  if (opts.m && c.parents.length < 2) failed(`mainline was specified but commit ${c.sha} is not a merge.`);
  const parent = (opts.m ? c.parents[Number(opts.m) - 1] : c.parents[0]) ?? null;
  if (opts.m && !parent) failed(`commit ${c.sha} does not have parent ${opts.m}`);
  const back = verb === 'revert';
  const name = `${short(c.sha)} (${subject(c.message)})`;
  if (back && !parent) failed('cannot revert the first commit');
  const { conflicts, messages } = await threeWay(repo, {
    base: back ? c.sha : parent,
    theirs: back ? (parent as string) : c.sha,
    label: back ? `parent of ${name}` : name,
    favor: favorOf(opts)
  });
  if (messages.length) p.line(messages.join('\n'));
  let message = back ? reverted(c) : c.message;
  if (opts.x) message = `${message.trimEnd()}\n\n(cherry picked from commit ${c.sha})`;
  if (opts.s) {
    const who = await identity(p, repo, 'COMMITTER');
    message = `${message.trimEnd()}\n\nSigned-off-by: ${who.name} <${who.email}>`;
  }
  if (conflicts.length || opts.n) {
    await repo.put('MERGE_MSG', withConflicts(message, conflicts));
    if (!conflicts.length && back) await repo.put(HEADS.revert, `${c.sha}\n`);
  }
  if (conflicts.length) {
    await repo.put(HEADS[verb], `${c.sha}\n`);
    p.err(
      `error: could not ${back ? 'revert' : 'apply'} ${short(c.sha)}... ${subject(c.message)}\n${[
        'After resolving the conflicts, mark them with',
        '"git add/rm <pathspec>", then run',
        `"git ${verb} --continue".`,
        `You can instead skip this commit with "git ${verb} --skip".`,
        `To abort and get back to the state before "git ${verb}",`,
        `run "git ${verb} --abort".`
      ]
        .map((l) => `hint: ${l}\n`)
        .join('')}`
    );
    return 1;
  }
  if (opts.n) return 0;
  if ((await sameAsHead(repo)) && !opts.empty) {
    await repo.put(HEADS[verb], `${c.sha}\n`);
    await repo.put('MERGE_MSG', `${message.trimEnd()}\n`);
    p.err(
      `The previous cherry-pick is now empty, possibly due to conflict resolution.\nIf you wish to commit it anyway, use:\n\n    git commit --allow-empty\n\nOtherwise, please use 'git cherry-pick --skip'\n`
    );
    await p.exec(['git', 'status']);
    return 1;
  }
  if (opts.edit || (back && !opts.keep && p.tty)) {
    message = await editMessage(p, repo, message, await statusNotes(p, repo));
    if (!message) fail('Aborting commit due to empty commit message.', 1);
  }
  const { sha } = await repo.head();
  const made = await write(p, repo, {
    message,
    author: back ? undefined : c.author,
    parents: sha ? [sha] : [],
    note: verb
  });
  p.out(await told(p, repo, made, true));
  return 0;
}

const picker =
  (verb: Sign): Command =>
  async (p, args, repo) => {
    const { opts, rest } = options(
      p,
      'nxesm:X:',
      {
        'no-commit': 'n',
        edit: 'edit',
        'no-edit': 'keep',
        'mainline:': 'm',
        signoff: 's',
        'allow-empty': 'empty',
        'strategy-option:': 'X',
        'strategy:': 'strategy',
        ff: 'ff',
        continue: 'continue',
        skip: 'skip',
        abort: 'abort',
        quit: 'quit'
      },
      { args, status: 129 }
    );
    if (opts.e) opts.edit = true;
    const stopped = (await repo.ref(HEADS['cherry-pick'])) ?? (await repo.ref(HEADS.revert));
    const waiting = await leftOver(repo);
    const running = !!stopped || (await repo.text('sequencer/head')) !== null;
    const who = await committer(p, repo);
    const run = async (commits: Commit[], how: Record<string, string | true>): Promise<number> => {
      for (const [i, c] of commits.entries()) {
        await repo.put(
          'sequencer/todo',
          commits
            .slice(i + 1)
            .map((next) => `${verb === 'revert' ? 'revert' : 'pick'} ${next.sha} ${subject(next.message)}\n`)
            .join('')
        );
        const code = await pick(p, repo, verb, c, how);
        if (code) return code;
      }
      await repo.remove('sequencer');
      return 0;
    };
    const goOn = async (): Promise<number> => {
      const how = JSON.parse((await repo.text('sequencer/opts')) ?? '{}') as Record<string, string | true>;
      return run(await Promise.all(waiting.map((sha) => repo.objects.commit(sha))), how);
    };
    if (opts.continue || opts.skip || opts.abort || opts.quit) {
      if (!running) fail(`error: no cherry-pick or revert in progress\nfatal: ${verb} failed`);
      if (opts.quit) return endPicks(repo);
      const { conflicts } = await changedFiles(repo);
      const { sha } = await repo.head();
      if (opts.abort || opts.skip) {
        const back = opts.abort ? ((await repo.ref('sequencer/head')) ?? sha) : sha;
        await repo.switchTo(back, true);
        if (back && back !== sha) await repo.advance(back, `reset: moving to ${back}`, who);
        if (opts.abort) return endPicks(repo);
        for (const name of ['CHERRY_PICK_HEAD', 'REVERT_HEAD', 'MERGE_MSG']) await repo.remove(name);
        return goOn();
      }
      if (conflicts.length || stopped) {
        const code = await p.exec(['git', 'commit']);
        if (code) return code;
      }
      return goOn();
    }
    if (!rest.length) fail(usage[verb], 129);
    if (running)
      fail(
        `error: ${stopped && (await repo.ref(HEADS.revert)) ? 'revert' : 'cherry-pick'} is already in progress\nhint: try "git ${verb} (--continue | --skip | --abort | --quit)"\nfatal: ${verb} failed`
      );
    const commits: Commit[] = [];
    for (const name of rest) {
      const range = /^(.*?)\.\.(.*)$/.exec(name);
      if (range) {
        const stop = await repo.ancestors(await readName(p, repo, range[1] || 'HEAD'));
        const found = await repo.history([await readName(p, repo, range[2] || 'HEAD')], Infinity, stop);
        commits.push(...(verb === 'revert' ? found : found.reverse()));
      } else {
        if (!(await repo.resolve(name))) fail(`fatal: bad revision '${name}'`);
        commits.push(await repo.objects.commit(await readName(p, repo, name)));
      }
    }
    const { staged, dirty } = await changedFiles(repo);
    if (verb === 'cherry-pick' && staged && !opts.n)
      fail(
        'error: your local changes would be overwritten by cherry-pick.\nhint: commit your changes or stash them to proceed.\nfatal: cherry-pick failed'
      );
    if (verb === 'revert' && (staged || dirty) && !opts.n)
      fail(
        'error: your local changes would be overwritten by revert.\nhint: commit your changes or stash them to proceed.\nfatal: revert failed'
      );
    await repo.put('sequencer/head', `${(await repo.head()).sha ?? ''}\n`);
    await repo.put('sequencer/opts', JSON.stringify(opts));
    const code = await run(commits, opts);
    if (!code) await repo.remove('sequencer');
    return code;
  };
export const cherryPick = picker('cherry-pick');
export const revert = picker('revert');

/* ------------------------------------------------------ rebase ---------------------------------------------------- */

const DIR = REBASE;
const VERBS: Record<string, string> = {
  p: 'pick',
  r: 'reword',
  e: 'edit',
  s: 'squash',
  f: 'fixup',
  x: 'exec',
  b: 'break',
  d: 'drop'
};
const KNOWN = new Set(Object.values(VERBS));
const HELP = `Commands:
p, pick <commit> = use commit
r, reword <commit> = use commit, but edit the commit message
e, edit <commit> = use commit, but stop for amending
s, squash <commit> = use commit, but meld into previous commit
f, fixup [-C | -c] <commit> = like "squash" but keep only the previous
                   commit's log message, unless -C is used, in which case
                   keep only this commit's message; -c is same as -C but
                   opens the editor
x, exec <command> = run command (the rest of the line) using shell
b, break = stop here (continue rebase later with 'git rebase --continue')
d, drop <commit> = remove commit

These lines can be re-ordered; they are executed from top to bottom.

If you remove a line here THAT COMMIT WILL BE LOST.

However, if you remove everything, the rebase will be aborted.
`;
const joined = (messages: string[]): string =>
  `# This is a combination of ${messages.length} commits.\n${messages
    .map(
      (m, i) => `# This is ${i ? `the commit message #${i + 1}` : 'the 1st commit message'}:\n\n${m.trim()}\n`
    )
    .join('\n')}`;

async function endRebase(repo: Repo): Promise<void> {
  for (const name of [DIR, 'REBASE_HEAD', 'MERGE_MSG']) await repo.remove(name);
}
/** Works through the list until it is empty or somebody is needed. */
async function advance(p: Proc, repo: Repo): Promise<number> {
  const quiet = !!(await repo.ref(`${DIR}/quiet`));
  const favor = favorOf({ X: (await repo.ref(`${DIR}/favor`)) ?? '' });
  const total = Number(await repo.ref(`${DIR}/end`));
  const who = await committer(p, repo);
  for (;;) {
    p.job.check();
    const now = (await rebasing(repo)) as Rebasing;
    const line = now.todo.shift();
    if (!line) break;
    await repo.put(`${DIR}/git-rebase-todo`, now.todo.map((l) => `${l}\n`).join(''));
    await repo.put(`${DIR}/done`, [...now.done, line].map((l) => `${l}\n`).join(''));
    const [verb, name = '', ...more] = line.split(' ');
    const count = now.done.length + 1;
    if (!quiet) p.err(`Rebasing (${count}/${Math.max(total, count + now.todo.length)})\r`);
    if (verb === 'drop') continue;
    if (verb === 'break') {
      await repo.put(`${DIR}/amend`, `${(await repo.head()).sha}\n`);
      return 0;
    }
    if (verb === 'exec') {
      const command = [name, ...more].join(' ');
      p.err(`Executing: ${command}\n`);
      const code = await p.exec(['bash', '-c', command]);
      if (!code) continue;
      await repo.put(`${DIR}/amend`, `${(await repo.head()).sha}\n`);
      p.err(
        `warning: execution failed: ${command}\nYou can fix the problem, and then run\n\n  git rebase --continue\n\n\n`
      );
      return 1;
    }
    const c = await repo.objects.commit(await readName(p, repo, name));
    const head = (await repo.head()).sha as string;
    const melt = verb === 'squash' || verb === 'fixup';
    if (c.parents[0] === head && !melt && verb !== 'reword') {
      await repo.switchTo(c.sha, true);
      await repo.advance(c.sha, 'rebase: fast-forward', who);
    } else {
      const { conflicts, messages } = await threeWay(repo, {
        base: c.parents[0] ?? null,
        theirs: c.sha,
        label: `${short(c.sha)} (${subject(c.message)})`,
        favor
      });
      if (messages.length) p.line(messages.join('\n'));
      if (melt) {
        const before = await repo.text(`${DIR}/messages`);
        const old = await repo.objects.commit(head);
        const list = before ? (JSON.parse(before) as string[]) : [old.message];
        if (verb === 'squash') list.push(c.message);
        await repo.put(`${DIR}/messages`, JSON.stringify(list));
      }
      if (conflicts.length) {
        await repo.put('REBASE_HEAD', `${c.sha}\n`);
        await repo.put('MERGE_MSG', withConflicts(c.message, conflicts));
        p.err(
          `error: could not apply ${short(c.sha)}... ${subject(c.message)}\nhint: Resolve all conflicts manually, mark them as resolved with\nhint: "git add/rm <conflicted_files>", then run "git rebase --continue".\nhint: You can instead skip this commit: run "git rebase --skip".\nhint: To abort and get back to the state before "git rebase", run "git rebase --abort".\nCould not apply ${short(c.sha)}... ${subject(c.message)}\n`
        );
        return 1;
      }
      const before = await repo.tree(c.parents[0] ?? null);
      const wasEmpty = !compare(before, await repo.objects.flatten(c.tree)).length;
      if (!melt && !wasEmpty && (await sameAsHead(repo))) {
        p.err(`dropping ${c.sha} ${subject(c.message)} -- patch contents already upstream\n`);
        continue;
      }
      await settle(p, repo, c, verb, now.todo);
    }
    if (verb === 'edit') {
      const { sha } = await repo.head();
      await repo.put(`${DIR}/amend`, `${sha}\n`);
      p.err(
        `\r\x1b[KStopped at ${short(c.sha)}...  ${subject(c.message)}\nYou can amend the commit now, with\n\n  git commit --amend \n\nOnce you are satisfied with your changes, run\n\n  git rebase --continue\n`
      );
      return 0;
    }
  }
  const { branch, onto } = (await rebasing(repo)) as Rebasing;
  const { sha } = await repo.head();
  const stash = await repo.ref(`${DIR}/autostash`);
  if (branch && sha) {
    const ref = `refs/heads/${branch}`;
    const old = await repo.ref(ref);
    await repo.setRef(ref, sha);
    await repo.put('HEAD', `ref: ${ref}\n`);
    await repo.log(null, sha, sha, `rebase (finish): returning to ${ref}`, who);
    const text = `${(await repo.text(`logs/${ref}`)) ?? ''}${old ?? ZERO} ${sha} ${who}\trebase (finish): ${ref} onto ${onto}\n`;
    await repo.put(`logs/${ref}`, text);
  }
  await endRebase(repo);
  if (stash) await p.exec(['git', 'stash', 'pop', '--quiet']);
  if (stash) p.err('Applied autostash.\n');
  if (!quiet)
    p.err(`\r\x1b[KSuccessfully rebased and updated ${branch ? `refs/heads/${branch}` : 'detached HEAD'}.\n`);
  return 0;
}
/** Makes the commit of a step out of what is staged now. */
async function settle(
  p: Proc,
  repo: Repo,
  c: Commit,
  verb: string,
  todo: string[],
  after?: 'conflict'
): Promise<void> {
  const head = (await repo.head()).sha as string;
  const edit = async (start: string, author?: Commit['author']): Promise<string> =>
    p.tty || p.env.GIT_EDITOR
      ? editMessage(p, repo, start, await statusNotes(p, repo, author))
      : withoutNotes(start);
  if (verb === 'squash' || verb === 'fixup') {
    const old = await repo.objects.commit(head);
    const list = JSON.parse((await repo.text(`${DIR}/messages`)) ?? '[]') as string[];
    // Only the last of a row of them asks for the message.
    const more = /^(squash|fixup) /.test(todo[0] ?? '');
    const message =
      list.length < 2 ? (list[0] ?? old.message) : more ? joined(list) : await edit(joined(list), old.author);
    const sha = await write(p, repo, {
      message: message || old.message,
      author: old.author,
      parents: old.parents,
      note: `rebase (${verb})`
    });
    if (more) return;
    await repo.remove(`${DIR}/messages`);
    if (list.length > 1) p.out(await told(p, repo, sha, true));
    return;
  }
  const start = after ? ((await repo.text('MERGE_MSG')) ?? c.message) : c.message;
  const message = verb === 'reword' || after ? await edit(start) : c.message;
  if (!message.trim()) fail('Aborting commit due to empty commit message.', 1);
  const sha = await write(p, repo, {
    message,
    author: c.author,
    parents: [head],
    note: after ? 'rebase (continue)' : `rebase (${verb})`
  });
  if (after || verb === 'reword') p.out(await told(p, repo, sha, verb === 'reword'));
}

/** The changes of a commit without the places they are at: the same change made twice has the same. */
const essence = async (p: Proc, repo: Repo, c: Commit): Promise<string> =>
  (
    await patch(
      p,
      repo,
      compare(await repo.tree(c.parents[0] ?? null), await repo.objects.flatten(c.tree)),
      0
    )
  )
    .split('\n')
    .filter((l) => !/^(\x1b\[1m)?index |^(\x1b\[36m)?@@/.test(l))
    .join('\n');

export const rebase: Command = async (p, args, repo) => {
  const { opts, rest } = options(
    p,
    'iqX:xfrk',
    {
      interactive: 'i',
      'onto:': 'onto',
      root: 'root',
      quiet: 'q',
      autostash: 'autostash',
      'no-autostash': 'noautostash',
      autosquash: 'autosquash',
      'strategy-option:': 'X',
      'force-rebase': 'f',
      'no-ff': 'f',
      'keep-empty': 'k',
      'no-verify': 'n',
      'exec:': 'exec',
      'reapply-cherry-picks': 'reapply',
      continue: 'continue',
      skip: 'skip',
      abort: 'abort',
      quit: 'quit',
      'edit-todo': 'edit',
      'show-current-patch': 'show'
    },
    { args, status: 129 }
  );
  const now = await rebasing(repo);
  const head = await repo.head();
  const who = await committer(p, repo);
  if (opts.continue || opts.skip || opts.abort || opts.quit || opts.edit || opts.show) {
    if (!now) return fail('fatal: No rebase in progress?');
    if (opts.quit) return endRebase(repo);
    if (opts.show) return p.exec(['git', 'show', 'REBASE_HEAD']);
    if (opts.edit) {
      await repo.put(
        `${DIR}/git-rebase-todo`,
        `${(await editList(p, repo, now.todo, 'You are editing the todo file of an ongoing interactive rebase.\nTo continue rebase after editing, run:\n    git rebase --continue\n')).join('\n')}\n`
      );
      return;
    }
    if (opts.abort) {
      const old = (await repo.ref(`${DIR}/orig-head`)) as string;
      const stash = await repo.ref(`${DIR}/autostash`);
      await repo.switchTo(old, true);
      const ref = now.branch && `refs/heads/${now.branch}`;
      await repo.put('HEAD', ref ? `ref: ${ref}\n` : `${old}\n`);
      await repo.log(null, head.sha, old, `rebase (abort): returning to ${ref ?? old}`, who);
      await endRebase(repo);
      if (stash) await p.exec(['git', 'stash', 'pop', '--quiet']);
      return;
    }
    if (opts.skip) {
      await repo.switchTo(head.sha, true);
      await repo.remove('REBASE_HEAD');
      await repo.remove(`${DIR}/amend`);
      return advance(p, repo);
    }
    const { conflicts, staged, dirty } = await changedFiles(repo);
    if (conflicts.length || dirty) {
      p.line(
        `${conflicts.map((path) => `${path}: needs merge\n`).join('')}You must edit all merge conflicts and then\nmark them as resolved using git add`
      );
      return 1;
    }
    const stopped = await repo.ref('REBASE_HEAD');
    if (staged && stopped) {
      const verb = now.done.at(-1)?.split(' ')[0] ?? 'pick';
      await settle(p, repo, await repo.objects.commit(stopped), verb, now.todo, 'conflict');
    } else if (staged && now.amending && head.sha) {
      const old = await repo.objects.commit(head.sha);
      await write(p, repo, {
        message: old.message,
        author: old.author,
        parents: old.parents,
        note: 'rebase (edit)'
      });
    }
    for (const name of ['REBASE_HEAD', 'MERGE_MSG', `${DIR}/amend`]) await repo.remove(name);
    return advance(p, repo);
  }
  if (now)
    fail(
      `fatal: It seems that there is already a rebase-merge directory, and\nI wonder if you are in the middle of another rebase.  If that is the\ncase, please try\n\tgit rebase (--continue | --abort | --skip)\nIf that is not the case, please\n\trm -fr ".git/rebase-merge"\nand run me again.  I am stopping in case you still have something\nvaluable there.\n`
    );
  const upstream = head.branch ? (await repo.config())[`branch.${head.branch}`] : undefined;
  const name = opts.root
    ? null
    : (rest[0] ??
      (upstream?.merge
        ? `${upstream.remote}/${upstream.merge.replace('refs/heads/', '')}`
        : fail(
            `There is no tracking information for the current branch.\nPlease specify which branch you want to rebase against.\nSee git-rebase(1) for details.\n\n    git rebase '<branch>'\n\nIf you wish to set tracking information for this branch you can do so with:\n\n    git branch --set-upstream-to=<remote>/<branch> ${head.branch}\n`,
            1
          )));
  const base = name && ((await repo.resolve(name)) ?? fail(`fatal: invalid upstream '${name}'`));
  const target =
    typeof opts.onto === 'string'
      ? ((await repo.resolve(opts.onto)) ?? fail(`fatal: Does not point to a valid commit '${opts.onto}'`))
      : base;
  const { staged, dirty } = await changedFiles(repo);
  const stash =
    (staged || dirty) && (opts.autostash || (await setting(p, repo, 'rebase.autostash')) === 'true');
  if ((staged || dirty) && !stash) {
    p.err(
      `error: cannot rebase: ${dirty ? 'You have unstaged changes.' : 'Your index contains uncommitted changes.'}\n${dirty && staged ? 'error: additionally, your index contains uncommitted changes.\n' : ''}error: Please commit or stash them.\n`
    );
    return 1;
  }
  if (rest[1]) {
    const code = await p.exec(['git', 'switch', '--quiet', rest[1]]);
    if (code) return code;
    return rebase(
      p,
      args.filter((a) => a !== rest[1]),
      repo
    );
  }
  if (!head.sha) return fail('fatal: You are on a branch yet to be born');
  if (!target) return fail('fatal: --root needs --onto here');
  const mine = inGraphOrder(
    await repo.history([head.sha], Infinity, base ? await repo.ancestors(base) : new Set())
  );
  const list = mine.filter((c) => c.parents.length < 2).reverse();
  const line = list.length === mine.length;
  if (
    !opts.i &&
    !opts.f &&
    !opts.exec &&
    line &&
    target === base &&
    (await repo.ancestors(head.sha)).has(target)
  )
    return p.line(`Current branch ${head.branch ?? 'HEAD'} is up to date.`);
  // What the other side has already, taken over by hand, is not put on it again.
  const theirs = base && !opts.reapply ? await repo.history([base], 200, await repo.ancestors(head.sha)) : [];
  const known = new Set<string>();
  for (const c of theirs) if (c.parents.length < 2) known.add(await essence(p, repo, c));
  let steps: string[] = [];
  for (const c of list) {
    if (known.size && known.has(await essence(p, repo, c))) {
      p.err(`warning: skipped previously applied commit ${short(c.sha)}\n`);
      continue;
    }
    steps.push(`pick ${opts.i ? short(c.sha) : c.sha} ${subject(c.message)}`);
  }
  if (known.size && steps.length < list.length)
    p.err(
      'hint: use --reapply-cherry-picks to include skipped commits\nhint: Disable this message with "git config advice.skippedCherryPicks false"\n'
    );
  if (opts.autosquash && opts.i) steps = squashed(steps);
  if (typeof opts.exec === 'string') steps = steps.flatMap((s) => [s, `exec ${opts.exec as string}`]);
  if (opts.i) {
    steps = await editList(
      p,
      repo,
      steps,
      `Rebase ${base ? `${short(base)}..` : ''}${short(head.sha)} onto ${short(target)} (${steps.length} command${steps.length === 1 ? '' : 's'})\n\n${HELP}`
    );
    if (!steps.length) return fail('error: nothing to do', 1);
  }
  if (stash) {
    p.line('Created autostash');
    await p.exec(['git', 'stash', 'push', '--quiet']);
  }
  const files = {
    'head-name': head.branch ? `refs/heads/${head.branch}` : 'detached HEAD',
    'orig-head': head.sha,
    onto: target,
    end: String(steps.length),
    ...(opts.q && { quiet: 't' }),
    ...(opts.X && { favor: opts.X as string }),
    ...(stash && { autostash: 't' })
  };
  const result = await repo.switchTo(target);
  if (result.blocked.length || result.untracked.length)
    fail(`${blockedText(result, 'checkout')}\nerror: could not detach HEAD`, 1);
  await repo.put('ORIG_HEAD', `${head.sha}\n`);
  for (const [file, text] of Object.entries(files)) await repo.put(`${DIR}/${file}`, `${text}\n`);
  await repo.put(`${DIR}/git-rebase-todo`, steps.map((s) => `${s}\n`).join(''));
  await repo.put('HEAD', `${target}\n`);
  await repo.log(
    null,
    head.sha,
    target,
    `rebase (start): checkout ${opts.onto ?? name ?? short(target)}`,
    who
  );
  await skipUnchanged(p, repo);
  return advance(p, repo);
};

/** The first commits that stay where they are need no new ones. */
async function skipUnchanged(p: Proc, repo: Repo): Promise<void> {
  const { done, todo } = (await rebasing(repo)) as Rebasing;
  let { sha } = await repo.head();
  while (/^(pick|p) /.test(todo[0] ?? '')) {
    const c = await repo.objects.commit(await readName(p, repo, todo[0].split(' ')[1]));
    if (c.parents[0] !== sha) break;
    sha = c.sha;
    done.push(todo.shift() as string);
  }
  if (!done.length) return;
  await repo.switchTo(sha, true);
  await repo.put('HEAD', `${sha}\n`);
  await repo.put(`${DIR}/done`, done.map((l) => `${l}\n`).join(''));
  await repo.put(`${DIR}/git-rebase-todo`, todo.map((l) => `${l}\n`).join(''));
}
/** Commits named "fixup! …" go right behind the one they are for. */
function squashed(steps: string[]): string[] {
  const out: string[] = [];
  for (const step of steps) {
    const [, sha, title] = /^pick (\S+) (.*)$/.exec(step) ?? [];
    const [, kind, wanted] = /^(fixup|squash)! (.*)$/.exec(title ?? '') ?? [];
    let at = wanted ? out.findIndex((o) => o.split(' ').slice(2).join(' ').startsWith(wanted)) : -1;
    if (at < 0) {
      out.push(step);
      continue;
    }
    while (/^(fixup|squash) /.test(out[at + 1] ?? '')) at++;
    out.splice(at + 1, 0, `${kind} ${sha} ${title}`);
  }
  return out;
}
/** Lets the player change the list of steps in their editor. */
async function editList(p: Proc, repo: Repo, steps: string[], notes: string): Promise<string[]> {
  const editor =
    p.env.GIT_SEQUENCE_EDITOR ||
    (await setting(p, repo, 'sequence.editor')) ||
    p.env.GIT_EDITOR ||
    (await setting(p, repo, 'core.editor')) ||
    p.env.VISUAL ||
    p.env.EDITOR ||
    (p.tty ? 'nano' : fail('error: Terminal is dumb, but EDITOR unset', 1));
  await repo.put(
    'git-rebase-todo',
    `${steps.join('\n')}\n\n${notes
      .trimEnd()
      .split('\n')
      .map((l) => (l ? `# ${l}` : '#'))
      .join('\n')}\n#\n`
  );
  const code = await p.exec(['sh', '-c', `${editor} "$1"`, editor, `${repo.dir}/git-rebase-todo`]);
  const text = await repo.text('git-rebase-todo');
  await repo.remove('git-rebase-todo');
  if (code) fail(`error: there was a problem with the editor '${editor}'`, 1);
  return lineList(text)
    .map((raw) => {
      const [word, ...more] = raw.trim().split(/\s+/);
      if (word === 'noop') return '';
      const verb = VERBS[word] ?? word;
      if (!KNOWN.has(verb))
        fail(
          `error: invalid command '${word}'\nerror: invalid line: ${raw}\nYou can fix this with 'git rebase --edit-todo' and then run 'git rebase --continue'.\nOr you can abort the rebase with 'git rebase --abort'.`,
          1
        );
      return [verb, ...more.filter((w, i) => i || !/^-[cC]$/.test(w))].join(' ');
    })
    .filter(Boolean);
}
