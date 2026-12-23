import { beforeEach, describe, expect, it, vi } from 'vitest';
import { provide } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { testShell } from '../harness';
import type { GitHubService } from '@/contracts/runtime';

type Run = ReturnType<typeof testShell>['$'];
const IDENTITY =
  'git config --global user.name Ada; git config --global user.email ada@example.com; git config --global init.defaultBranch main';

let $: Run;
let repos = 0;
beforeEach(async () => {
  $ = testShell().$;
  await $(IDENTITY);
  await $('mkdir repo && cd repo && git init -q && echo one > a.txt && git add . && git commit -qm first');
});

describe('git', () => {
  it('hashes objects like git does', async () => {
    expect((await $('git rev-parse HEAD^{tree}; git hash-object a.txt; git ls-files -s')).out).toBe(
      '20e50a07feffafe7699bf38ff4027a606f406eaa\n5626abf0f72e58d7a153368ba57db4c673c0e171\n100644 5626abf0f72e58d7a153368ba57db4c673c0e171 0\ta.txt\n'
    );
  });

  it('follows files through add, commit and status', async () => {
    expect((await $('git status -s')).out).toBe('');
    await $(
      'echo two >> a.txt; echo new > b.txt; echo skip > c.log; echo "*.log" > .gitignore; git add a.txt'
    );
    expect((await $('git status -s | cat')).out).toBe('M  a.txt\n?? .gitignore\n?? b.txt\n');
    expect((await $('git diff --cached | tail -n +5')).out).toBe('@@ -1 +1,2 @@\n one\n+two\n');
    expect((await $('git commit -m second')).out).toMatch(
      /^\[main [0-9a-f]{7}\] second\n 1 file changed, 1 insertion\(\+\)\n$/
    );
    expect((await $('git log --format="%s by %an" | cat')).out).toBe('second by Ada\nfirst by Ada\n');
  });

  it('refuses to commit without a name', async () => {
    const { err, status } = await testShell().$(
      'git init -q x && cd x && touch f && git add f && git commit -m x'
    );
    expect(status).toBe(128);
    expect(err).toContain('*** Please tell me who you are.');
  });

  it('switches branches and fast-forwards', async () => {
    await $(
      'git checkout -b work && echo b > b.txt && git add . && git commit -qm work && git checkout main'
    );
    expect((await $('ls')).out.trim()).toBe('a.txt');
    expect((await $('git merge work')).out).toMatch(/^Updating [0-9a-f]{7}\.\.[0-9a-f]{7}\nFast-forward\n/);
    expect((await $('cat b.txt; git branch | cat')).out).toBe('b\n* main\n  work\n');
  });

  it('merges both sides, or marks the conflict', async () => {
    await $(
      'git checkout -qb work && echo b > b.txt && git add . && git commit -qm b && git checkout -q main && echo c > c.txt && git add . && git commit -qm c'
    );
    expect((await $('git merge work')).out).toContain("Merge made by the 'ort' strategy.");
    await $(
      'git checkout -qb x && echo x > a.txt && git commit -qam x && git checkout -q main && echo y > a.txt && git commit -qam y'
    );
    const clash = await $('git merge x');
    expect(clash).toMatchObject({
      status: 1,
      out: 'Auto-merging a.txt\nCONFLICT (content): Merge conflict in a.txt\nAutomatic merge failed; fix conflicts and then commit the result.\n'
    });
    expect((await $('cat a.txt')).out).toBe('<<<<<<< HEAD\ny\n=======\nx\n>>>>>>> x\n');
    expect((await $('git commit -m no')).status).toBe(128);
    await $('git merge --abort');
    expect((await $('cat a.txt; git status -s')).out).toBe('y\n');
  });

  it('stashes and resets', async () => {
    await $('echo dirty >> a.txt; git stash');
    expect((await $('cat a.txt')).out).toBe('one\n');
    await $('git stash pop');
    expect((await $('cat a.txt')).out).toBe('one\ndirty\n');
    await $('git commit -qam d; git reset -q --hard HEAD~1');
    expect((await $('cat a.txt')).out).toBe('one\n');
  });
});

it('shows a file as it was committed and as it is staged', async () => {
  const { $ } = testShell({ volume: `show${++repos}` });
  await $('git init -q; git config user.name Ada; git config user.email ada@example.com');
  await $(
    'echo one > a.txt; git add .; git commit -qm first; echo two > a.txt; git add a.txt; echo three > a.txt'
  );
  expect((await $('git show HEAD:a.txt')).out).toBe('one\n');
  expect((await $('git show :a.txt')).out).toBe('two\n');
  expect((await $('touch b.txt; git show :b.txt')).err).toContain(
    "path 'b.txt' exists on disk, but not in the index"
  );
});

describe('remotes', () => {
  const remote = (): { volume: string; pushed: ReturnType<typeof vi.fn> } => {
    const volume = `hosted${++repos}`;
    const pushed = vi.fn();
    const github: GitHubService = {
      verifyToken: (token) => (token === 'ghp_good' ? { login: 'ada' } : null),
      repo: (name) =>
        name === 'ada/tool' ? { fullName: name, volume, defaultBranch: 'main', private: false } : null,
      mine: () => [],
      filesAt: () => Promise.resolve(new Map()),
      pushed
    };
    provide('github', github);
    return { volume, pushed };
  };

  it('pushes with a token, and another machine clones and pulls it', async () => {
    const { volume, pushed } = remote();
    await $('git remote add origin https://github.com/ada/tool.git');
    const denied = await $('git push https://ada:ghp_bad@github.com/ada/tool.git main');
    expect(denied.status).toBe(128);
    expect(denied.err).toContain('Authentication failed');
    const push = await $('git push -u https://ada:ghp_good@github.com/ada/tool.git main');
    expect(push.err).toContain(' * [new branch]      main -> main');
    expect(pushed).toHaveBeenCalledWith(
      expect.objectContaining({
        fullName: 'ada/tool',
        branch: 'main',
        commits: [expect.objectContaining({ message: 'first' })]
      })
    );
    expect(await vfs.readText(volume, '/a.txt')).toBe('one\n');

    const other = testShell();
    expect((await other.$('git clone https://github.com/ada/tool && cd tool && cat a.txt')).out).toBe(
      'one\n'
    );
    await $(
      'echo two >> a.txt; git commit -qam second; git push -q https://ada:ghp_good@github.com/ada/tool.git main'
    );
    expect((await other.$('git pull')).out).toContain('Fast-forward');
    expect((await other.$('git log --oneline | wc -l; git status -s')).out.trim()).toBe('2');
  });

  it('says so when a repository does not exist', async () => {
    remote();
    const { err, status } = await $('git clone git@github.com:ada/tool.git');
    expect(status).toBe(128);
    expect(err).toContain('Permission denied (publickey)');
  });
});

describe('clones', () => {
  it('know the main branch of where they come from', async () => {
    const { $ } = testShell();
    const { out } = await $(
      'cd /root; git init -q -b main a; cd a; git config --global user.name Ana; git config --global user.email a@b.c; git commit -q --allow-empty -m one; git branch dev; git tag v1; git tag v2; cd ..; git clone -q a b; cd b; git remote get-url origin; git branch -a | cat; git log --decorate --format=%d | cat'
    );
    expect(out).toBe(
      '/root/a\n* main\n  remotes/origin/HEAD -> origin/main\n  remotes/origin/dev\n  remotes/origin/main\n (HEAD -> main, tag: v2, tag: v1, origin/main, origin/dev, origin/HEAD)\n'
    );
  });

  it('sends tags as tags, brings them along and takes them away', async () => {
    const { $ } = testShell();
    await $(
      'cd /root; git config --global user.name Ana; git config --global user.email a@b.c; git config --global init.defaultBranch main; git init -q hub; cd hub; git commit -q --allow-empty -m one; git checkout -q -b parked; cd ..; git clone -q -b main hub a; cd a; git tag v1; git tag -a v2 -m two'
    );
    const err = async (command: string): Promise<string> => (await $(command)).err;
    expect(await err('git push origin v1')).toContain(' * [new tag]         v1 -> v1');
    expect(await err('git push origin v1')).toBe('Everything up-to-date\n');
    expect(await err('git push --tags')).toMatch(
      /^Enumerating objects: 1, done\.\n[^]*\nTo .*hub\n \* \[new tag\] {9}v2 -> v2\n$/
    );
    expect((await $('git -C ../hub tag; git -C ../hub branch | cat')).out).toBe('v1\nv2\n  main\n* parked\n');
    expect((await $('git clone -q ../hub ../b; git -C ../b tag -n')).out).toMatch(/^v1 +one\nv2 +two\n$/);
    const old = await $('git clone -b v2 ../hub ../old; git -C ../old describe; git -C ../old branch | cat');
    expect(old.err).toContain('do so (now or later) by using -c with the switch command');
    expect(old.out).toMatch(/^v2\n\* \((no branch|HEAD detached at [^)]+)\)\n$/);
    const bare = await $(
      'git clone -q -n --no-tags -c user.name=Bo -c advice.detachedHead=false ../hub ../plain; cd ../plain; git config user.name; git tag; ls; cd ../a'
    );
    expect(bare.out + bare.err).toBe('Bo\n');
    expect((await $('git clone -b nope ../hub ../nope')).err).toContain(
      'fatal: Remote branch nope not found in upstream origin'
    );
    expect((await $('git ls-remote --tags origin | cut -f2')).out).toBe(
      'refs/tags/v1\nrefs/tags/v2\nrefs/tags/v2^{}\n'
    );
    expect(await err('git push origin :v1')).toContain(' - [deleted]         v1');
    expect(await err('git tag -d v2; git push -d origin v2')).toContain(' - [deleted]         v2');
    expect(
      await err('git commit -q --allow-empty -m two; git tag -a v3 -m three; git push --follow-tags')
    ).toMatch(/ main -> main\n \* \[new tag\] {9}v3 -> v3\n$/);
    expect(await err('git -C ../b fetch')).toMatch(/ -> origin\/main\n \* \[new tag\] {9}v3 {9}-> v3\n$/);
    expect(await err('git tag -f v3 HEAD~1; git push origin v3')).toContain('(already exists)');
    expect(await err('git config advice.detachedHead false; git checkout v1')).toMatch(
      /^HEAD is now at \w+ one\n$/
    );
    expect(await err('git push -f origin v3')).toContain('v3 -> v3 (forced update)');
  });
});
