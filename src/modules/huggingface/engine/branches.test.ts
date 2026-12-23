import { beforeAll, expect, it, vi } from 'vitest';
import { vfs } from '@/kernel/vfs';

vi.mock('./me', async (original) => ({
  ...(await original<typeof import('./me')>()),
  me: () => ({ id: 'a', username: 'ada', displayName: 'Ada' }),
  isPro: () => false,
  owns: (owner: string) => owner === 'ada',
  asPerson: () => ({ name: 'ada', provenance: 'player' })
}));

const { createRepo, commit, readFile } = await import('./repos');
const { createBranch, createTag, deleteBranch, onBranch, resolveRevision } = await import('./branches');
const { mergePull, openPull, refOf } = await import('./pulls');
const { revisionOf } = await import('./service');
const { findRepo, repos } = await import('./state');

const ada = { name: 'ada', provenance: 'player' as const };
const bob = { name: 'bob', provenance: 'fictional' as const };
const repo = (): NonNullable<ReturnType<typeof findRepo>> => findRepo('model', 'ada/tiny')!;
let first = '';

beforeAll(async () => {
  const made = createRepo({ id: 'ada/tiny', type: 'model' });
  if (!made.ok) throw new Error(made.error);
  const done = await commit(made.repo.key, {
    title: 'one',
    author: ada,
    add: [
      { path: 'notes.txt', content: 'one\n' },
      { path: 'weights.bin', content: new Uint8Array([1, 0, 2]) }
    ]
  });
  if (!done.ok) throw new Error(done.error);
  first = done.sha;
});

it('keeps the work on a branch away from main', async () => {
  const { key } = repo();
  expect(await createBranch(key, 'dev')).toEqual({ ok: true });
  expect(await createBranch(key, 'dev')).toMatchObject({ ok: false });
  await commit(key, {
    title: 'two',
    author: ada,
    branch: 'dev',
    add: [{ path: 'notes.txt', content: 'two\n' }]
  });
  expect(await readFile(repo(), 'notes.txt')).toBe('one\n');
  expect(await readFile(onBranch(repo(), 'dev')!, 'notes.txt')).toBe('two\n');
  expect(repo().head).toBe(first);
  expect(resolveRevision(repo(), 'dev')?.sha).not.toBe(first);
  expect(await deleteBranch(key, 'main')).toMatchObject({ ok: false });
  expect(await deleteBranch(key, 'dev')).toEqual({ ok: true });
  expect(onBranch(repo(), 'dev')).toBeUndefined();
});

it('shows a tag as it was, whatever came after it', async () => {
  const { key } = repo();
  expect(createTag(key, 'v1')).toEqual({ ok: true });
  await commit(key, {
    title: 'three',
    author: ada,
    add: [
      { path: 'notes.txt', content: 'three\n' },
      { path: 'new.txt', content: 'new' }
    ]
  });
  const then = await revisionOf(repo(), 'v1');
  expect(then?.sha).toBe(first);
  expect(then?.texts['notes.txt']).toBe('one\n');
  expect(then?.sizes.map(({ path }) => path)).not.toContain('new.txt');
});

it('merges a pull request with weights and refuses one that is out of date', async () => {
  const opened = await openPull({
    repoId: 'ada/tiny',
    type: 'model',
    title: 'Better weights',
    author: bob,
    add: [
      { path: 'weights.bin', content: new Uint8Array([9, 0, 9, 0]) },
      { path: 'notes.txt', content: 'four\n' }
    ],
    remove: ['new.txt']
  });
  if (!opened.ok) throw new Error(opened.error);
  expect(opened.thread.files).toEqual([{ path: 'weights.bin', size: 4 }]);
  expect((await vfs.read(repo().volume, '/weights.bin')).length).toBe(3);
  const late = await openPull({
    repoId: 'ada/tiny',
    type: 'model',
    title: 'Other words',
    author: bob,
    add: [{ path: 'notes.txt', content: 'five\n' }]
  });
  expect(await mergePull(opened.thread.id, ada)).toBeNull();
  expect([...(await vfs.read(repo().volume, '/weights.bin'))]).toEqual([9, 0, 9, 0]);
  expect(await readFile(repo(), 'notes.txt')).toBe('four\n');
  expect(repo().files.map(({ path }) => path)).not.toContain('new.txt');
  expect(repo().branches?.[refOf(opened.thread)]).toBeUndefined();
  expect(late.ok && (await mergePull(late.thread.id, ada))).toMatch(/conflicts/);
  expect(Object.keys(repos.get().byKey)).toHaveLength(1);
});
