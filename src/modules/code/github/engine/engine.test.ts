import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '@/kernel/bus';
import { provide } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { accountsState, createAccount } from '@/world/accounts';
import { masked } from '@/world/key-shapes';
import { testShell } from '@/modules/runtime/shell/harness';
import { gitStore, textOf } from '../../git/store';
import { blame, historyOf, lastTouched } from '../../git/history';
import { asPerson, me } from './account';
import { branchTip, commitFiles, contributions, createBranch } from './commits';
import { comparePull, mergeable, mergePull, openPull, proposeChange, revertPull } from './pulls';
import { heldAt, letThrough, setProtection, shielding } from './protection';
import { createRepo, deleteRepo, renameRepo, setVisibility } from './repos';
import { githubService } from './service';
import { github, threads } from './state';
import { openThread } from './threads';
import { createToken } from './tokens';
import type { Person, RepoRecord } from './types';

let n = 0;
const make = async (options: Partial<Parameters<typeof createRepo>[0]> = {}): Promise<RepoRecord> => {
  const made = await createRepo({ name: `project-${++n}`, readme: true, ...options });
  if (!made.ok) throw new Error(made.error);
  return made.repo;
};
const fresh = (repo: RepoRecord): RepoRecord => github.get().repos[repo.key];
const readFile = (repo: RepoRecord, path: string): Promise<string> => vfs.readText(repo.volume, path);
const OTHER: Person = { login: 'nadia-k', name: 'Nadia K', provenance: 'fictional' };

beforeAll(async () => {
  provide('github', githubService);
  vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
  await createAccount({
    service: 'github',
    username: 'ada',
    displayName: 'Ada',
    email: 'ada@example.com',
    password: 'x'
  });
});
beforeEach(() => expect(me()?.username).toBe('ada'));

describe('the website and the git command line share one repository', () => {
  it('clones what was made on the website, and shows what was pushed', async () => {
    const repo = await make({ license: 'mit', gitignore: 'Python' });
    const token = createToken({ owner: 'ada', note: 'laptop', scopes: ['repo'] });
    const { $ } = testShell({ volume: `clone-${n}` });
    await $('git config --global user.name Ada; git config --global user.email ada@example.com');
    const cloned = await $(`git clone https://${token}@github.com/ada/${repo.name}.git work`);
    expect(cloned.err).toContain("Cloning into 'work'");
    expect((await $('cd work && ls -A | grep -v .git$ | sort')).out).toContain('LICENSE\nREADME.md');
    expect((await $('git log --format="%s by %an <%ae>" | cat')).out).toBe(
      'Initial commit by Ada <ada@users.noreply.github.com>\n'
    );
    const pushed = await $(
      `mkdir -p src && echo 'print("hi")' > src/main.py && git add . && git commit -qm 'Say hi' && git push https://${token}@github.com/ada/${repo.name}.git main`
    );
    expect(pushed.err).toContain('main -> main');
    await vi.waitFor(() => expect(fresh(repo).pushes.main).toBeGreaterThan(0));
    expect(await readFile(repo, '/src/main.py')).toBe('print("hi")\n');
    const store = gitStore(repo.volume);
    const tip = await branchTip(fresh(repo));
    expect((await historyOf(store, tip)).map(({ message }) => message.trim())).toEqual([
      'Say hi',
      'Initial commit'
    ]);
    expect((await contributions([fresh(repo)], 0)).length).toBe(2);
    expect((await $('git status -s | cat; git fsck 2>&1 | cat')).out).not.toMatch(/bad|corrupt/);
  });

  it('refuses a token that was deleted or never had the right scope', async () => {
    const repo = await make();
    const weak = createToken({ owner: 'ada', note: 'read', scopes: ['gist'] });
    const { $ } = testShell({ volume: `weak-${n}` });
    await $(
      'git init -q -b main x && cd x && git config --global user.name A && git config --global user.email a@b.c'
    );
    await $('echo 1 > a && git add a && git commit -qm a');
    expect((await $(`git push https://ada:${weak}@github.com/ada/${repo.name}.git main`)).err).toContain(
      'Authentication failed'
    );
  });

  it('takes a commit on the website into the next pull', async () => {
    const repo = await make();
    const { $ } = testShell({ volume: `pull-${n}` });
    await $(`git clone -q https://github.com/ada/${repo.name}.git w`);
    const done = await commitFiles(repo.key, {
      branch: 'main',
      message: 'Explain',
      files: [{ path: 'README.md', data: '# Better\n' }],
      expected: await branchTip(repo)
    });
    expect(done.ok).toBe(true);
    expect((await $('cd w && git pull -q; cat README.md; git log --oneline | wc -l')).out).toMatch(
      /# Better\n\s*2\n$/
    );
  });

  it('does not overwrite what somebody pushed in between', async () => {
    const repo = await make();
    const seen = await branchTip(repo);
    await commitFiles(repo.key, { branch: 'main', message: 'a', files: [{ path: 'a', data: '1\n' }] });
    const late = await commitFiles(repo.key, {
      branch: 'main',
      message: 'b',
      files: [{ path: 'a', data: '2\n' }],
      expected: seen
    });
    expect(late).toMatchObject({ ok: false });
    expect(await readFile(repo, '/a')).toBe('1\n');
  });
});

describe('secrets in what is pushed', () => {
  // Put together here, so that no scanner takes this file for a leak.
  const key = (): string =>
    ['hf', Array.from({ length: 34 }, (_, i) => 'QwErTyUiOpAsDfGh'[(i * 7 + n) % 16]).join('')].join('_');
  const heard: string[] = [];
  beforeAll(() => void bus.on('github.secret', ({ secret }) => void heard.push(secret)));

  it('refuses the push, lets it through after an excuse, and opens an alert', async () => {
    const repo = await make();
    const secret = key();
    const { $ } = testShell({ volume: `leak-${n}` });
    await $('git config --global user.name Ada; git config --global user.email ada@example.com');
    await $(`git clone -q https://github.com/ada/${repo.name}.git w`);
    await $(`cd w && printf 'import os\nTOKEN = "${secret}"\n' > a.py && git add . && git commit -qm Train`);
    const push = `git push https://${createToken({ owner: 'ada', note: 'x', scopes: ['repo'] })}@github.com/ada/${repo.name}.git main`;
    const refused = await $(push);
    expect(refused.err).toContain('GH013: Repository rule violations found for refs/heads/main.');
    expect(refused.err).toContain('path: a.py:2');
    expect(refused.err).toContain('(push declined due to repository rule violations)');
    expect(refused.err).not.toContain(secret);
    expect(await vfs.exists(repo.volume, '/a.py')).toBe(false);
    const id = /unblock-secret\/(\S+)/.exec(refused.err)![1];
    expect(heldAt(repo, id)?.shown).toBe(masked(secret));
    letThrough(repo, id, 'later');
    expect((await $(push)).err).toContain('main -> main');
    await vi.waitFor(() => expect(heard).toContain(secret));
    const [alert] = shielding.get().alerts[repo.volume];
    expect(alert).toMatchObject({ num: 1, state: 'open', bypass: 'later', path: 'a.py', line: 2 });
    expect(JSON.stringify(shielding.get())).not.toContain(secret);
  });

  it('asks on the website as well, and leaves private repositories alone until they go public', async () => {
    const open = await make();
    const files = (secret: string): { path: string; data: string }[] => [
      { path: '.env', data: `K=${secret}\n` }
    ];
    const refused = await commitFiles(open.key, { branch: 'main', message: 'a', files: files(key()) });
    expect(refused).toMatchObject({ ok: false, held: [{ path: '.env', line: 1 }] });
    setProtection(open, { push: false });
    expect(await commitFiles(open.key, { branch: 'main', message: 'a', files: files(key()) })).toMatchObject({
      ok: true
    });
    const closed = await make({ private: true });
    const secret = key();
    expect(
      await commitFiles(closed.key, { branch: 'main', message: 'a', files: files(secret) })
    ).toMatchObject({ ok: true });
    await commitFiles(closed.key, { branch: 'main', message: 'b', files: [{ path: '.env', data: null }] });
    expect(heard).not.toContain(secret);
    setVisibility(closed.key, false);
    await vi.waitFor(() => expect(shielding.get().alerts[closed.volume]).toHaveLength(1));
    expect(heard).toContain(secret);
  });
});

describe('pull requests', () => {
  it('merges a proposal of somebody else, closes the issue it fixes and can be reverted', async () => {
    const repo = await make();
    await commitFiles(repo.key, {
      branch: 'main',
      message: 'Add adder',
      files: [{ path: 'add.py', data: 'def add(a, b):\n    return a - b\n' }]
    });
    const issue = openThread({ repo: repo.key, title: 'add() subtracts', text: '', author: OTHER });
    const pull = await proposeChange(repo.key, OTHER, {
      title: 'Fix add()',
      text: `Fixes #${issue.num}`,
      branch: 'patch-1',
      files: [{ path: 'add.py', data: 'def add(a, b):\n    return a + b\n' }]
    });
    if (!pull) throw new Error('no pull request');
    const shown = await comparePull(pull);
    expect(shown?.commits).toHaveLength(1);
    expect(shown?.files).toMatchObject([{ path: 'add.py', additions: 1, deletions: 1 }]);
    // Meanwhile the player changes something else.
    await commitFiles(repo.key, {
      branch: 'main',
      message: 'Docs',
      files: [{ path: 'docs.md', data: 'x\n' }]
    });
    expect(await mergeable(pull)).toEqual({ ok: true });
    const merged = await mergePull(pull.id, asPerson(), {
      method: 'merge',
      title: `Merge pull request #${pull.num}`
    });
    expect(merged.ok).toBe(true);
    expect(await readFile(repo, '/add.py')).toContain('a + b');
    expect(await readFile(repo, '/docs.md')).toBe('x\n');
    expect(threads.get().byId[pull.id].state).toBe('merged');
    expect(threads.get().byId[issue.id].state).toBe('closed');
    const tip = await gitStore(repo.volume).commit((await branchTip(repo)) as string);
    expect(tip.parents).toHaveLength(2);
    // The page still shows what was merged.
    expect((await comparePull(threads.get().byId[pull.id]))?.files).toHaveLength(1);

    const back = await revertPull(pull.id);
    if (!back.ok) throw new Error(back.error);
    const undo = await openPull(repo.key, {
      base: 'main',
      head: back.branch,
      title: 'Revert',
      text: '',
      author: asPerson()
    });
    if (!undo.ok) throw new Error(undo.error);
    await mergePull(undo.thread.id, asPerson(), { method: 'squash' });
    expect(await readFile(repo, '/add.py')).toContain('a - b');
    expect(await readFile(repo, '/docs.md')).toBe('x\n');
  });

  it('sees a conflict and leaves everything as it was', async () => {
    const repo = await make();
    await createBranch(repo.key, 'work', 'main');
    await commitFiles(repo.key, {
      branch: 'work',
      message: 'w',
      files: [{ path: 'README.md', data: 'work\n' }]
    });
    await commitFiles(repo.key, {
      branch: 'main',
      message: 'm',
      files: [{ path: 'README.md', data: 'main\n' }]
    });
    const opened = await openPull(repo.key, {
      base: 'main',
      head: 'work',
      title: 'x',
      text: '',
      author: asPerson()
    });
    if (!opened.ok) throw new Error(opened.error);
    expect(await mergeable(opened.thread)).toEqual({ ok: false, conflicts: ['README.md'] });
    for (const method of ['merge', 'squash', 'rebase'] as const)
      expect((await mergePull(opened.thread.id, asPerson(), { method })).ok).toBe(false);
    expect(await readFile(repo, '/README.md')).toBe('main\n');
  });

  it('replays commits one by one when rebasing', async () => {
    const repo = await make();
    await createBranch(repo.key, 'work', 'main');
    for (const name of ['one', 'two'])
      await commitFiles(repo.key, {
        branch: 'work',
        message: name,
        files: [{ path: name, data: `${name}\n` }]
      });
    await commitFiles(repo.key, {
      branch: 'main',
      message: 'three',
      files: [{ path: 'three', data: '3\n' }]
    });
    const opened = await openPull(repo.key, {
      base: 'main',
      head: 'work',
      title: 'x',
      text: '',
      author: asPerson()
    });
    if (!opened.ok) throw new Error(opened.error);
    expect((await mergePull(opened.thread.id, asPerson(), { method: 'rebase' })).ok).toBe(true);
    const log = await historyOf(gitStore(repo.volume), await branchTip(repo));
    expect(log).toHaveLength(4);
    expect(log.every(({ parents }) => parents.length < 2)).toBe(true);
    expect(await readFile(repo, '/two')).toBe('two\n');
  });
});

describe('history of files', () => {
  it('knows the last commit of each entry and of each line', async () => {
    const repo = await make({ readme: false });
    const put = (message: string, path: string, data: string): Promise<unknown> =>
      commitFiles(repo.key, { branch: 'main', message, files: [{ path, data }] });
    await put('first', 'src/a.txt', 'one\ntwo\nthree\n');
    await put('second', 'b.txt', 'b\n');
    await put('third', 'src/a.txt', 'one\n2\nthree\nfour\n');
    const store = gitStore(repo.volume);
    const tip = (await branchTip(repo)) as string;
    const names = async (dir: string): Promise<Record<string, string>> =>
      Object.fromEntries([...(await lastTouched(store, tip, dir))].map(([k, v]) => [k, v.message.trim()]));
    expect(await names('')).toEqual({ src: 'third', 'b.txt': 'second' });
    expect(
      (await blame(store, tip, 'src/a.txt')).map(({ commit, text }) => [commit.message.trim(), text])
    ).toEqual([
      ['first', 'one'],
      ['third', '2'],
      ['first', 'three'],
      ['third', 'four']
    ]);
    const files = await store.filesOf(tip);
    expect(textOf(await store.blob(files.get('src/a.txt')?.sha ?? ''))).toContain('four');
  });
});

describe('repositories', () => {
  it('keeps old addresses after a rename and frees the name after deletion', async () => {
    const repo = await make();
    const issue = openThread({ repo: repo.key, title: 'x', text: 'y', author: OTHER });
    const renamed = await renameRepo(repo.key, `new-${repo.name}`);
    if (!renamed.ok) throw new Error(renamed.error);
    expect(githubService.repo(`ada/${repo.name}`)?.fullName).toBe(`ada/new-${repo.name}`);
    expect(threads.get().byId[`${renamed.repo.key}#${issue.num}`].title).toBe('x');
    await deleteRepo(renamed.repo.key);
    expect(githubService.repo(`ada/new-${repo.name}`)).toBeNull();
    const again = await make({ name: `new-${repo.name}` });
    expect((await historyOf(gitStore(again.volume), await branchTip(again))).length).toBe(1);
  });

  it('revokes its own token when it is committed in public', async () => {
    const repo = await make();
    const token = createToken({ owner: 'ada', note: 'oops', scopes: ['repo'] });
    setProtection(repo, { push: false });
    await commitFiles(repo.key, {
      branch: 'main',
      message: 'x',
      files: [{ path: '.env', data: `T=${token}\n` }]
    });
    expect(githubService.verifyToken(token)).toBeNull();
    expect(Object.keys(accountsState.get().accounts).length).toBe(1);
  });
});
