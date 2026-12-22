import 'fake-indexeddb/auto';
import { expect, it, vi } from 'vitest';
import { bus } from '@/kernel/bus';
import { provide } from '@/kernel/services';
import { watchBranches } from './git';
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
