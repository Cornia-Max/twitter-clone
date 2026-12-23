import 'fake-indexeddb/auto';
import { expect, it, vi } from 'vitest';
import { bus } from '@/kernel/bus';
import { provide } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { saveToGitHub, watchBranches } from './git';
import { vercel } from './state';

it('makes a preview of a push to another branch, and leaves the production branch to the watcher', async () => {
  const deploy = vi.fn(() => Promise.resolve({}));
  const files = new Map([['/index.html', new Uint8Array([1])]]);
  provide('github', { filesAt: () => Promise.resolve(files) } as never);
  provide('web', { deploy, project: () => ({}) } as never);
  vercel.set((s) => void (s.repos = { p: { fullName: 'alex/tool', branch: 'main', volume: 'v' } }));
  const stop = watchBranches();
  const push = (fullName: string, branch: string, isDefault = false): void =>
    bus.emit('github.pushed', {
      fullName,
      branch,
      isDefault,
      sha: 'a'.repeat(40),
      commits: [{ message: 'New price\n\nwhy' }]
    } as never);
  push('alex/tool', 'main', true);
  push('alex/other', 'try');
  push('alex/tool', 'try');
  await vi.waitFor(() => expect(deploy).toHaveBeenCalledTimes(1));
  expect(deploy).toHaveBeenCalledWith('p', 'New price', {
    target: 'preview',
    commit: 'a'.repeat(40),
    branch: 'try',
    files
  });
  stop();
});

it('puts the code of a project into a repository, without the values of its environment', async () => {
  await vfs.write('v0_x', '/app/page.tsx', 'export default () => null');
  await vfs.write('v0_x', '/.env.local', 'SECRET=1');
  await vfs.write('v0_x', '/.env.example', 'SECRET=');
  const commit = vi.fn(() => Promise.resolve({ ok: true, sha: 'b' }));
  const updateProject = vi.fn();
  const create = vi.fn(({ name }: { name: string }) =>
    Promise.resolve({ ok: true, fullName: `alex/${name}` })
  );
  provide('github', {
    create,
    commit,
    mine: () => [{ fullName: 'alex/tool' }],
    repo: (fullName: string) => ({ fullName, volume: 'gh_alex_tool-2', defaultBranch: 'main' })
  } as never);
  provide('web', {
    project: () => ({ name: 'tool', volume: 'v0_x', root: '/', deployments: [] }),
    updateProject
  } as never);
  expect(await saveToGitHub('q')).toEqual({ fullName: 'alex/tool-2' });
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ name: 'tool-2', private: true }));
  const [[{ files }]] = commit.mock.calls as unknown as [[{ files: { path: string }[] }]];
  expect(files.map(({ path }) => path).sort()).toEqual(['.env.example', 'app/page.tsx']);
  expect(updateProject).toHaveBeenCalledWith('q', { volume: 'gh_alex_tool-2', root: '/' });
  expect(vercel.get().repos.q).toMatchObject({ fullName: 'alex/tool-2', branch: 'main' });
});
