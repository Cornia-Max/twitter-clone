import { gzipSync, strToU8 } from 'fflate';
import { beforeEach, expect, it, vi } from 'vitest';
import { provide } from '@/kernel/services';
import { testShell } from '../harness';
import type { MirrorApi } from '@/contracts/mirror';
import type { SimRequest } from '@/contracts/web';

/* One repository of the real GitHub with three commits, of which the archive of each can be had. */

const OLDEST = '1'.repeat(40);
const OLD = '2'.repeat(40);
const NEW = '3'.repeat(40);
const TREES: Record<string, string> = {
  [OLDEST]: 'a'.repeat(40),
  [OLD]: 'b'.repeat(40),
  [NEW]: 'c'.repeat(40)
};
const TEXT: Record<string, string> = { [OLD]: 'print(1)\n', [NEW]: 'print(2)\n' };

function block(name: string, data: Uint8Array, kind = '0', mode = '0000644', link = ''): Uint8Array {
  const out = new Uint8Array(512 + Math.ceil(data.length / 512) * 512);
  const put = (text: string, at: number): void => out.set(strToU8(text), at);
  put(name, 0);
  put(mode, 100);
  put(data.length.toString(8).padStart(11, '0'), 124);
  put(kind, 156);
  put(link, 157);
  put('ustar', 257);
  out.set(data, 512);
  return out;
}
function archive(commit: string): Uint8Array {
  const parts = [
    block('pax_global_header', strToU8(`52 comment=${commit}\n`), 'g'),
    block('tool-main/', new Uint8Array(), '5', '0000775'),
    block('tool-main/train.py', strToU8(TEXT[commit] ?? 'print(0)\n')),
    block('tool-main/run.sh', strToU8('#!/bin/sh\necho hi\n'), '0', '0000775'),
    block('tool-main/data/image.png', Uint8Array.of(137, 80, 78, 71, 0, 255)),
    block('tool-main/latest', new Uint8Array(), '2', '0000777', 'train.py'),
    new Uint8Array(1024)
  ];
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return gzipSync(all);
}

const asked: string[] = [];
const file = vi.fn(async (url: string) => {
  asked.push(url);
  const what = url.split('/tar.gz/')[1];
  if (/^\d{40}$/.test(what) || what === 'refs/heads/dev')
    return {
      status: 200,
      contentType: 'application/x-gzip',
      url,
      headers: {},
      body: archive(what === 'refs/heads/dev' ? OLD : what)
    };
  return { status: 404, contentType: 'text/plain', url, headers: {}, body: new Uint8Array() };
});
vi.mock('@/mirror', () => ({
  mirror: {
    file: (url: string) => file(url),
    githubRepo: async (name: string) => (name === 'ada/tool' ? { defaultBranch: 'master' } : null),
    githubTree: async () => []
  } as unknown as MirrorApi
}));

const listed = (sha: string, parents: string[], message: string, day: number): unknown => ({
  sha,
  parents: parents.map((parent) => ({ sha: parent })),
  commit: {
    message,
    tree: { sha: TREES[sha] },
    author: { name: 'Ada', email: 'ada@example.com', date: `2026-01-0${day}T10:00:00Z` },
    committer: { name: 'GitHub', email: 'noreply@github.com', date: `2026-01-0${day}T10:00:00Z` }
  }
});

let $: ReturnType<typeof testShell>['$'];
beforeEach(() => {
  asked.length = 0;
  provide('net', {
    fetch: async ({ url }: SimRequest) => {
      const { host, searchParams } = new URL(url);
      if (host === 'dns.google')
        return {
          status: 200,
          headers: {},
          body: '{"Status":0,"Answer":[{"name":"x","type":1,"TTL":60,"data":"140.82.112.3"}]}'
        };
      if (host === 'api.github.com' && !searchParams.has('sha') && url.includes('ada/tool'))
        return {
          status: 200,
          headers: {},
          body: JSON.stringify([listed(NEW, [OLD], 'Print more', 3), listed(OLD, [OLDEST], 'Start', 2)])
        };
      return { status: 404, headers: {}, body: '' };
    },
    isUp: () => true,
    handle: () => () => undefined
  } as never);
  ({ $ } = testShell());
});

it('clones with real numbers, binaries, links and rights', async () => {
  const { err, status } = await $('git clone https://github.com/ada/tool');
  expect(err).toContain('Receiving objects: 100% (4/4)');
  expect(status).toBe(0);
  expect(
    (await $('cd tool && git status -s; git rev-parse HEAD; git log --format="%h %an %s" | cat')).out
  ).toBe(`${NEW}\n3333333 Ada Print more\n2222222 Ada Start\n`);
  expect((await $('cat latest; ls -l run.sh | cut -c1-10; wc -c < data/image.png')).out).toBe(
    'print(2)\n-rwxr-xr-x\n6\n'
  );
});

it('brings the files of an older commit when they are wanted', async () => {
  await $('git clone -q https://github.com/ada/tool && cd tool');
  expect(asked).toHaveLength(1);
  expect((await $('git diff HEAD~1 | tail -n 2')).out).toBe('-print(1)\n+print(2)\n');
  expect(asked).toHaveLength(2);
  expect((await $('git checkout -q 2222222 && cat train.py')).out).toBe('print(1)\n');
});

it('finds another branch the first time it is named', async () => {
  await $('git clone -q https://github.com/ada/tool && cd tool');
  const { err, out } = await $('git checkout dev; cat train.py');
  expect(err).toContain("Switched to a new branch 'dev'");
  expect(out).toContain('print(1)\n');
  expect((await $('git checkout nothere')).err).toContain("pathspec 'nothere' did not match");
});

it('says so when there is no such repository', async () => {
  const { err, status } = await $('git clone https://github.com/ada/none < /dev/null');
  expect(status).toBe(128);
  expect(err).toMatch(/could not read Username|Repository not found/);
  expect((await $('ls')).out).toBe('');
});

it('goes on to a repository of our own, with what the clone left out', async () => {
  provide('github', {
    verifyToken: (token: string) => (token === 'ghp_good' ? { login: 'bob' } : null),
    repo: (name: string) =>
      name === 'bob/fork'
        ? { fullName: name, volume: 'hosted-fork', defaultBranch: 'master', private: false }
        : null
  } as never);
  await $('git clone -q https://github.com/ada/tool && cd tool');
  await $('git config user.name Bob; git config user.email bob@example.com');
  await $('echo "print(3)" > train.py; git commit -qam Mine');
  const push = await $('git push https://bob:ghp_good@github.com/bob/fork master');
  expect(push.err).toContain(' * [new branch]      master -> master');

  const other = testShell();
  await other.$('git clone -q https://github.com/bob/fork && cd fork');
  expect((await other.$('git log --format=%s | cat; cat train.py; git status -s')).out).toBe(
    'Mine\nPrint more\nStart\nprint(3)\n'
  );
  asked.length = 0;
  expect((await other.$('git show --stat HEAD~2 | tail -n 1')).out).toContain('4 files changed');
  expect(asked).toHaveLength(1);
});
