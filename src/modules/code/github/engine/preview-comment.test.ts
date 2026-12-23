import { expect, it } from 'vitest';
import { bus } from '@/kernel/bus';
import { provide } from '@/kernel/services';
import type { Deployment } from '@/contracts/web';
import { commentPreview, startPreviewComments } from './preview-comment';
import { threads } from './state';
import { openThread } from './threads';

const built = (id: string, commit: string): Deployment =>
  ({ id, commit, status: 'ready', target: 'preview', host: `shop-${id}.vercel.app` }) as Deployment;
const project = (...deployments: Deployment[]): never => ({ id: 'p', name: 'shop', deployments }) as never;

it('says once under a pull request where its preview opens, and follows the next push', () => {
  const thread = openThread({
    repo: 'ada/shop' as never,
    num: 1,
    title: 'New price',
    text: '',
    author: { login: 'ada', provenance: 'player' },
    pull: { base: 'main', head: 'try', sha: 'one' }
  });
  const comments = (): string[] =>
    threads
      .get()
      .byId[thread.id].events.filter(({ author }) => author.login === 'vercel[bot]')
      .map(({ text }) => text ?? '');
  provide('web', { projects: () => [project(built('d0', 'other'))] } as never);
  commentPreview(thread);
  expect(comments()).toEqual([]);
  provide('web', { projects: () => [project(built('d1', 'one'))] } as never);
  commentPreview(thread);
  expect(comments()).toEqual([expect.stringContaining('https://shop-d1.vercel.app')]);

  const stop = startPreviewComments();
  threads.set((s) => void (s.byId[thread.id].pull!.sha = 'two'));
  const next = built('d2', 'two');
  bus.emit('site.deployed', { project: project(next), deployment: next });
  bus.emit('site.deployed', { project: project(next), deployment: { ...next, target: 'production' } });
  expect(comments()).toEqual([expect.stringContaining('https://shop-d2.vercel.app')]);
  stop();
});
