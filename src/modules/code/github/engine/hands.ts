import { z } from 'zod';
import { clock, MINUTE } from '@/kernel/clock';
import { getActor, rememberActor } from '@/world/actors';
import { asMarkdown, folderOf, offerTools, openDoor, openRoom, parcel } from '@/world/hands';
import { hunkHeader } from '../../git/diff';
import { ancestorsOf, historyOf } from '../../git/history';
import { bringCommit, GitStore, gitStore } from '../../git/store';
import { inTurn, publishFiles } from '../../git/write';
import { asPerson } from './account';
import { ROLES } from './collaborators';
import { arrived, branchProblem, branchTip, ensureHistory } from './commits';
import { personOf } from './people';
import { comparePull, mergeable, mergePull, openPull, proposeCommit } from './pulls';
import { draftRepoOf, keepRepo, receiveFork, repoSlug, rightsIn } from './repos';
import { allRepos, findRepo, fullNameOf, patchThread, threads, threadsOf } from './state';
import { addEvent, openThread, pathOf, setState } from './threads';
import { findToken, isExpired, verifyToken, wasDeleted } from './tokens';
import type { Actor } from '@/contracts/actors';
import type { Unsubscribe } from '@/contracts/common';
import type { Desk, Key, Room, Tool, ToolResult, Worker } from '@/contracts/hands';
import type { Person, RepoRecord, Thread } from './types';

/* What people can do on GitHub from their own computers. Files go through git; the rest is here. */

/* ------------------------------------------------------- keys ------------------------------------------------------ */

const SHAPE = /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{40,})\b/g;

function keysIn(text: string): Key[] {
  if (!/gh[pousr]_|github_pat_/.test(text)) return [];
  return [...new Set(text.match(SHAPE) ?? [])].map((secret) => {
    const shown = `${/^(?:github_pat_|gh._)/.exec(secret)?.[0]}…${secret.slice(-4)}`;
    const token = findToken(secret);
    if (!token)
      return wasDeleted(secret)
        ? { secret, shown, works: false, what: 'an access token its owner has deleted (401 Bad credentials)' }
        : {
            secret,
            shown,
            works: false,
            unknown: true,
            what: 'a token GitHub does not know (401 Bad credentials)'
          };
    const name = `personal access token "${token.note}" of ${token.owner}`;
    const works = !token.revoked && !isExpired(token);
    return {
      secret,
      shown,
      works,
      what: works
        ? `${name} with ${token.scopes.length ? `the scopes ${token.scopes.join(', ')}` : 'no scopes at all'}${token.scopes.includes('repo') ? '' : ': it opens no repository'}`
        : `${name}, ${token.revoked ? 'revoked' : 'expired'} (401 Bad credentials)`
    };
  });
}

const isHis = (actor: Actor) => (one: { actorId: string }) => one.actorId === actor.id;

const openTheDoor = (): Unsubscribe =>
  openDoor({
    service: 'github',
    keysIn,
    rights: (actor, keys) => [
      ...allRepos().flatMap((repo) => {
        const name = fullNameOf(repo);
        const member = repo.collaborators?.find(isHis(actor));
        if (member)
          return `a collaborator in the player's ${repo.private ? 'private ' : ''}repository ${name} as ${member.login}, role ${ROLES[member.role].label}: ${ROLES[member.role].can}. git clone https://github.com/${name}`;
        return repo.invites?.some(isHis(actor))
          ? `the player has invited them to the repository ${name}. They answer that themselves with the button in the mail from GitHub`
          : [];
      }),
      ...keys
        .filter(({ secret }) => findToken(secret)?.owner !== actor.handles.github)
        .map(
          ({ shown }) =>
            `${shown}, an access token for GitHub that git on their machine signs in with. What it may do shows when they try`
        )
    ],
    env: ([key]): Record<string, string> => (key ? { GH_TOKEN: key.secret, GITHUB_TOKEN: key.secret } : {}),
    git: ([key]): Record<string, string> => (key ? { 'github.com': key.secret } : {})
  });

/* --------------------------------------------------- who may do what ----------------------------------------------- */

const refuse = (text: string): ToolResult => ({ text, failed: true });
const addressOf = (repo: RepoRecord, thread?: Thread): string =>
  `https://github.com/${thread ? pathOf(thread).slice(1) : fullNameOf(repo)}`;

interface Entry {
  repo: RepoRecord;
  /** Their own account. */
  self: Person;
  /** With which account they may write there, if any: their own, or the one a token they were given belongs to. */
  writer: Person | null;
}
/** The repository as they see it. */
function enter(name: string, { actor, keys }: Worker): Entry | ToolResult {
  const clean = name.replace(/^https?:\/\/github\.com\//, '').replace(/\.git$|\/$/g, '');
  const repo = findRepo(clean);
  const self = personOf(actor);
  const none = refuse(
    `GraphQL: Could not resolve to a Repository with the name '${clean}'. It does not exist, is private to them, or belongs to somebody these tools do not reach.`
  );
  if (!repo || repo.removal) return none;
  let seen = !repo.private;
  let writer: Person | null = null;
  const own = repo.collaborators?.find(isHis(actor));
  if (own) seen = true;
  if (own && own.role !== 'read') writer = self;
  for (const { secret, works } of keys('github')) {
    const login = works ? verifyToken(secret)?.login : undefined;
    const right = login && rightsIn(repo, login);
    if (!right) continue;
    seen = true;
    if (right !== 'read' && !writer) writer = login === self.login ? self : asPerson();
  }
  return seen ? { repo, self, writer } : none;
}
const isRefusal = (entry: Entry | ToolResult): entry is ToolResult => 'text' in entry;

/** Their account is there from the first thing they do with it. */
const withAccount = (actor: Actor): Person => {
  const person = personOf(actor);
  const known = getActor(actor.id) ?? actor;
  if (!known.handles.github) rememberActor({ ...known, handles: { ...known.handles, github: person.login } });
  return person;
};

/* ------------------------------------------------------- tools ----------------------------------------------------- */

const Repo = { repo: z.string().describe('owner/name') };

/** The commit that stands in a folder on their computer, brought into the repository it is meant for. */
async function bring(
  desk: Desk,
  folder: string,
  repo: RepoRecord
): Promise<{ sha: string; branch: string } | string> {
  const at = await folderOf(desk, folder);
  if (!at) return `fatal: cannot change to '${folder}': No such file or directory`;
  const { output, code } = await desk.run(
    `git -C '${at.replace(/'/g, `'\\''`)}' rev-parse --show-toplevel --abbrev-ref HEAD`
  );
  const [root, branch] = output.trim().split('\n').slice(-2);
  if (code || !root?.startsWith('/')) return `fatal: ${folder} is not a git repository with a commit in it`;
  const local = new GitStore(desk.volume, `${root === '/' ? '' : root}/.git`);
  const sha = (await local.ref(`refs/heads/${branch}`)) ?? (await local.resolve(branch));
  if (!sha) return `fatal: ${folder} has no commit yet`;
  await bringCommit(local, gitStore(repo.volume), sha);
  return { sha, branch };
}

const pullRequest: Tool<{ repo: string; folder: string; branch: string; title: string; text: string }> = {
  name: 'github_open_pull_request',
  what: 'Proposes what they have committed in a clone on their computer as a pull request (clone it with git, change it, try it, git commit, then this; no push needed). Pushes to a branch when they may write there, otherwise through a fork of their own. Used again with the same branch, it adds the newer commits to the open pull request.',
  input: z.object({
    ...Repo,
    folder: z.string().describe('the clone on their computer'),
    branch: z.string().describe('short name for the branch, never main'),
    title: z.string(),
    text: z.string().describe('Markdown: what it changes and why, as they would write it')
  }),
  run: async ({ repo: name, folder, branch: wanted, title, text }, worker) => {
    const entry = enter(name, worker);
    if (isRefusal(entry)) return entry;
    const { repo, self, writer } = entry;
    if (repo.archived) return refuse('This repository was archived so it is read-only.');
    const branch = wanted.trim().replace(/^refs\/heads\//, '');
    if (branchProblem(branch) || branch === repo.defaultBranch)
      return refuse(`"${branch}" cannot be the branch of a pull request into ${repo.defaultBranch}.`);
    await ensureHistory(repo);
    const base = await branchTip(repo);
    const here = await bring(worker.desk, folder, repo);
    if (typeof here === 'string') return refuse(here);
    const store = gitStore(repo.volume);
    const before = base ? await ancestorsOf(store, base) : new Set<string>();
    const commits = await historyOf(store, here.sha, { without: before });
    if (!base || !commits.length)
      return refuse(
        `No commits between ${repo.defaultBranch} and ${here.branch} in ${folder}. Changes have to be committed with git first.`
      );
    if (commits.at(-1)?.parents.every((parent) => !before.has(parent)))
      return refuse(`${folder} has no history in common with ${fullNameOf(repo)}. Clone that one first.`);
    withAccount(worker.actor);
    const what = commits.length === 1 ? 'a commit' : `${commits.length} commits`;
    // Somebody else may have a branch of that name in the repository itself.
    const own = writer?.login === self.login ? self : null;
    const open = threadsOf(repo.key).find(
      (t) => t.state === 'open' && t.pull?.head === branch && t.author.login === self.login
    );
    if (open?.pull?.sha === here.sha)
      return refuse(`Pull request #${open.num} has these commits already: ${addressOf(repo, open)}`);
    if (own) {
      const ref = `refs/heads/${branch}`;
      const tip = await store.ref(ref);
      if (tip && !(await ancestorsOf(store, here.sha)).has(tip))
        return refuse(
          `! [rejected] ${branch} -> ${branch} (non-fast-forward): the branch has other commits.`
        );
      await inTurn(repo.volume, () => store.setRef(ref, here.sha));
      await arrived(repo.key, branch, commits, undefined, own);
    }
    if (open) {
      if (!own) {
        await store.setRef(`refs/pull/${open.num}/head`, here.sha);
        const known = await ancestorsOf(store, open.pull!.sha);
        for (const commit of commits.filter(({ sha }) => !known.has(sha)).reverse())
          addEvent(open.id, { kind: 'pushed', author: self, sha: commit.sha, text: commit.message });
        patchThread(open.id, (t) => void (t.pull && (t.pull.sha = here.sha)));
      }
      if (text.trim()) addEvent(open.id, { kind: 'comment', author: self, text: text.trim() });
      return {
        text: `Updated ${addressOf(repo, open)}`,
        did: `pushed ${what} to the open pull request #${open.num} "${open.title}" on ${fullNameOf(repo)} on GitHub`,
        minutes: 2
      };
    }
    let thread: Thread;
    if (own) {
      const made = await openPull(repo.key, {
        base: repo.defaultBranch,
        head: branch,
        title,
        text,
        author: own
      });
      if (!made.ok) return refuse(made.error);
      ({ thread } = made);
    } else {
      receiveFork(repo.key, self);
      thread = await proposeCommit(repo.key, self, { title, text, branch, sha: here.sha });
    }
    const can = await mergeable(thread);
    return {
      text: `${addressOf(repo, thread)}${can.ok ? '' : `\nThis branch has conflicts that must be resolved: ${can.conflicts.join(', ')}`}`,
      did: `opened the pull request #${thread.num} "${thread.title}" (${what}) on ${fullNameOf(repo)} on GitHub`,
      minutes: 4
    };
  }
};

const publish: Tool<{ name: string; description: string; folder: string }> = {
  name: 'github_publish',
  what: 'Puts something of their own on GitHub: a folder on their computer in which they have committed with git becomes a public repository under their account. Used again with the same name, it pushes the newer commits.',
  input: z.object({
    name: z.string().describe('name of the repository, without the owner'),
    description: z.string().describe('the line under its name'),
    folder: z.string().describe('the git repository on their computer')
  }),
  run: async ({ name: wanted, description, folder }, worker) => {
    const { login } = personOf(worker.actor);
    const name = repoSlug(wanted);
    if (!name) return refuse('422 name is too short (minimum is 1 character)');
    const known = findRepo(`${login}/${name}`);
    if (known?.accountId || known?.removal) return refuse('422 name already exists on this account');
    const repo = known ?? (await draftRepoOf(login, name, description.trim().slice(0, 350)));
    const here = await bring(worker.desk, folder, repo);
    const store = gitStore(repo.volume);
    const tip = await branchTip(repo);
    if (typeof here === 'string') return refuse(here);
    if (here.sha === tip) return refuse('Everything up-to-date');
    if (tip && !(await ancestorsOf(store, here.sha)).has(tip))
      return refuse('! [rejected] main -> main (non-fast-forward)');
    withAccount(worker.actor);
    if (!known) keepRepo(repo);
    await inTurn(repo.volume, async () => {
      await store.setRef(`refs/heads/${repo.defaultBranch}`, here.sha);
      await publishFiles(repo.volume, here.sha);
    });
    await arrived(
      repo.key,
      repo.defaultBranch,
      [await store.commit(here.sha)],
      undefined,
      personOf(worker.actor)
    );
    return {
      text: addressOf(repo),
      did: `${known ? 'pushed new commits to' : 'published'} their own repository ${fullNameOf(repo)} on GitHub`,
      minutes: 4
    };
  }
};

const issue: Tool<{ repo: string; title: string; text: string }> = {
  name: 'github_open_issue',
  what: 'Opens an issue in a repository on GitHub with their own account.',
  input: z.object({ ...Repo, title: z.string(), text: z.string().describe('Markdown') }),
  run: async ({ repo: name, title, text }, worker) => {
    const entry = enter(name, worker);
    if (isRefusal(entry)) return entry;
    const { repo } = entry;
    if (!repo.hasIssues || repo.archived) return refuse(`${fullNameOf(repo)} has issues turned off.`);
    const thread = openThread({ repo: repo.key, title, text, author: withAccount(worker.actor) });
    return {
      text: addressOf(repo, thread),
      did: `opened the issue #${thread.num} "${thread.title}" on ${fullNameOf(repo)} on GitHub`,
      minutes: 2 + text.length / 500
    };
  }
};

const find = (repo: RepoRecord, number: number): Thread | undefined =>
  threadsOf(repo.key).find(({ num }) => num === number);

const read: Tool<{ repo: string; number: number }> = {
  name: 'github_read',
  what: 'Reads an issue or pull request with everything said there and, for a pull request, the lines it changes. number 0: the list of all that are open.',
  input: z.object({ ...Repo, number: z.number() }),
  run: async ({ repo: name, number }, worker) => {
    const entry = enter(name, worker);
    if (isRefusal(entry)) return entry;
    const { repo } = entry;
    if (!number) {
      const open = threadsOf(repo.key).filter(({ state }) => state === 'open');
      return {
        text: open.length
          ? open
              .map((t) => `#${t.num} ${t.kind === 'pull' ? 'PR' : 'issue'} "${t.title}" by ${t.author.login}`)
              .join('\n')
          : `${fullNameOf(repo)} has no open issues or pull requests.`,
        minutes: 1
      };
    }
    const thread = find(repo, number);
    if (!thread) return refuse(`404 ${fullNameOf(repo)} has no issue or pull request #${number}.`);
    const said = thread.events
      .filter(({ text, kind }) => text || kind === 'merged' || kind === 'closed')
      .map(
        ({ kind, author, text = '', line }) =>
          `${author.login}${kind === 'comment' ? '' : ` (${kind})`}${line ? ` on ${line.path}:${line.number}` : ''}: ${text}`
      );
    const changes = await comparePull(thread);
    const diff = changes?.files
      .map(({ path, hunks }) => {
        const lines = hunks.flatMap((hunk) => {
          let number = hunk.fromB;
          return [
            hunkHeader(hunk),
            ...hunk.lines.map(
              ({ op, text }) => `${op === '-' ? '    ' : String(number++).padStart(4)} ${op}${text}`
            )
          ];
        });
        return `--- ${path}\n${lines.join('\n')}`;
      })
      .join('\n');
    return {
      text: `#${thread.num} ${thread.title} (${thread.kind === 'pull' ? `pull request, ${thread.pull?.head} into ${thread.pull?.base}` : 'issue'}, ${thread.state})\n${said.join('\n')}${diff ? `\n\n${diff}` : ''}`,
      minutes: diff ? 4 : 1
    };
  }
};

type Verdict = 'comment' | 'approve' | 'request_changes' | 'close' | 'reopen';
const answer: Tool<{ repo: string; number: number; as: Verdict; text: string; path: string; line: number }> =
  {
    name: 'github_answer',
    what: 'Writes in an issue or pull request with their own account: a comment, a remark on one changed line of a pull request (path and line number in the new file), an approval or a request for changes; or closes or reopens it, with or without words.',
    input: z.object({
      ...Repo,
      number: z.number(),
      as: z.enum(['comment', 'approve', 'request_changes', 'close', 'reopen']),
      text: z.string().describe('Markdown'),
      path: z.string().describe('only for a remark on a line, otherwise empty'),
      line: z.number().describe('0 without a path')
    }),
    run: async ({ repo: name, number, as, text: raw, path, line }, worker) => {
      const entry = enter(name, worker);
      if (isRefusal(entry)) return entry;
      const { repo, writer } = entry;
      const thread = find(repo, number);
      const text = raw.trim();
      if (!thread) return refuse(`404 ${fullNameOf(repo)} has no issue or pull request #${number}.`);
      if (thread.locked && !writer)
        return refuse('This conversation has been locked and limited to collaborators.');
      const author = withAccount(worker.actor);
      const where = `#${thread.num} "${thread.title}" on ${fullNameOf(repo)} on GitHub`;
      if (as === 'close' || as === 'reopen') {
        if (!writer && thread.author.login !== author.login)
          return refuse('403 Only its author or somebody with write access can close or reopen it.');
        if (text) addEvent(thread.id, { kind: 'comment', author, text });
        setState(thread.id, as === 'close' ? 'closed' : 'open', author);
        return { text: 'Done.', did: `${as === 'close' ? 'closed' : 'reopened'} ${where}` };
      }
      if (as !== 'comment') {
        if (!thread.pull) return refuse('Only a pull request can be reviewed.');
        if (thread.author.login === author.login) return refuse('422 Can not review your own pull request.');
        addEvent(thread.id, {
          kind: as === 'approve' ? 'approved' : 'changes_requested',
          author,
          text: text || undefined
        });
        return {
          text: 'Done.',
          did: `${as === 'approve' ? 'approved' : 'asked for changes in'} ${where}`,
          minutes: 5
        };
      }
      if (!text) return refuse('Comment cannot be blank.');
      const spot = path.trim().replace(/^\//, '');
      if (spot) {
        const file = (await comparePull(thread))?.files.find((one) => one.path === spot);
        const shown = file?.hunks.some((hunk) => line >= hunk.fromB && line < hunk.fromB + hunk.countB);
        if (!shown) return refuse(`422 ${spot} line ${line} is not part of the diff.`);
      }
      addEvent(thread.id, {
        kind: 'comment',
        author,
        text,
        ...(spot && { line: { path: spot, side: 'after' as const, number: line } })
      });
      return {
        text: 'Done.',
        did: `commented on ${spot ? `${spot} line ${line} in ` : ''}${where}`,
        minutes: 1 + text.length / 500
      };
    }
  };

const merge: Tool<{ repo: string; number: number; method: 'merge' | 'squash' | 'rebase' }> = {
  name: 'github_merge',
  what: 'Merges an open pull request into the default branch. Needs write access.',
  input: z.object({ ...Repo, number: z.number(), method: z.enum(['merge', 'squash', 'rebase']) }),
  run: async ({ repo: name, number, method }, worker) => {
    const entry = enter(name, worker);
    if (isRefusal(entry)) return entry;
    const { repo, writer } = entry;
    const thread = find(repo, number);
    if (!thread?.pull) return refuse(`404 ${fullNameOf(repo)} has no pull request #${number}.`);
    if (!writer) return refuse('403 Must have write access to merge.');
    if (!repo.merges[method]) return refuse(`405 ${method} is not allowed on this repository.`);
    const done = await mergePull(thread.id, writer, { method });
    return done.ok
      ? {
          text: `Merged as ${done.sha.slice(0, 7)}.`,
          did: `merged the pull request #${thread.num} "${thread.title}" into ${thread.pull.base} of ${fullNameOf(repo)} on GitHub as ${writer.login}`
        }
      : refuse(done.error);
  }
};

/* ------------------------------------------------- where they come back -------------------------------------------- */

const room: Room = {
  app: 'github',
  where: ({ actorId, ref }) => {
    const thread = threads.get().byId[ref];
    const repo = thread && findRepo(thread.repo);
    const actor = getActor(actorId);
    return thread
      ? `the ${repo?.private ? 'private' : 'public'} ${thread.kind === 'pull' ? 'pull request' : 'issue'} #${thread.num} "${thread.title}" in ${repo ? fullNameOf(repo) : thread.repo} on GitHub, in Markdown; their name there is ${actor ? personOf(actor).login : 'their own'}. A comment, not a chat: one that says it all. A change to the code is not pasted there, it comes as a pull request`
      : 'an issue on GitHub';
  },
  refuses: ({ mime }) =>
    /^image\//.test(mime) ? null : 'only pictures can go into a comment, code comes as a pull request',
  say: async ({ actorId, ref, text, files, at }) => {
    const thread = threads.get().byId[ref];
    const actor = getActor(actorId);
    if (!thread || thread.locked || !actor) return false;
    const pictures = await Promise.all(files.map((file) => parcel(file, 'gh_uploads')));
    const said = [text.trim(), ...pictures.map(asMarkdown)].filter(Boolean).join('\n\n');
    if (!said) return false;
    addEvent(ref, {
      kind: 'comment',
      author: withAccount(actor),
      text: said,
      at: clock.now() - at > MINUTE ? at : clock.now()
    });
    return true;
  },
  heard: ({ actorId, ref, after }) =>
    (threads.get().byId[ref]?.events ?? [])
      .filter(({ at, text }) => at > after && !!text)
      .map(({ kind, author, text = '', line, at }) => ({
        from: author.provenance === 'player' ? 'player' : author.actorId === actorId ? 'actor' : 'other',
        name: author.login,
        text: `${kind === 'comment' ? '' : `[${kind.replace('_', ' ')}] `}${line ? `[on ${line.path} line ${line.number}] ` : ''}${text}`,
        at
      }))
};

export const startGitHubHands = (): Unsubscribe[] => [
  openTheDoor(),
  openRoom(room),
  // Whoever has nothing to do with code has no account there either.
  offerTools('github', ({ actor, job, keys }) =>
    actor.traits.techSavvy >= 0.5 ||
    job.place?.app === 'github' ||
    /git|\bPR\b|pull request|\brepo/i.test(job.goal) ||
    keys('github').length
      ? [pullRequest, publish, issue, read, answer, merge]
      : []
  )
];
