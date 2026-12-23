import { beforeEach, describe, expect, it, vi } from 'vitest';
import { vfs } from '@/kernel/vfs';
import * as self from './me';
import { repos } from './state';
import { answerStatic, fileAt, staticHost } from './static-spaces';
import type { SimRequest } from '@/contracts/web';
import type { RepoRecord } from './types';

const get = (url: string, more: Partial<SimRequest> = {}): SimRequest => ({
  url,
  method: 'GET',
  headers: {},
  body: '',
  origin: 'site',
  ...more
});

async function space(isPrivate: boolean): Promise<void> {
  const files = { 'index.html': '<h1>Ask</h1>', 'app.js': 'fetch("/x")', 'docs/index.html': 'Docs' };
  for (const [path, text] of Object.entries(files)) await vfs.write('space_ask', `/${path}`, text);
  repos.set((s) => {
    s.byKey['space:sam/Ask_Me'] = {
      key: 'space:sam/Ask_Me',
      id: 'sam/Ask_Me',
      type: 'space',
      owner: 'sam',
      by: 'player',
      private: isPrivate,
      volume: 'space_ask',
      files: Object.keys(files).map((path) => ({ path, size: 10, sha: 'c' })),
      meta: { sdk: 'static' },
      inspection: {},
      growth: {},
      head: 'b'.repeat(40)
    } as unknown as RepoRecord;
  });
}

describe('a static Space', () => {
  const home = `https://${staticHost('sam/Ask_Me')}`;
  beforeEach(() => {
    repos.reset();
    vi.restoreAllMocks();
  });

  it('has an address of its own that a browser can open', async () => {
    await space(false);
    expect(home).toBe('https://sam-ask-me.static.hf.space');
    const front = await answerStatic(get(`${home}/`, { origin: 'visitor' }));
    expect(front).toMatchObject({ status: 200, body: '<h1>Ask</h1>' });
    expect(front.headers['content-type']).toContain('text/html');
    expect((await answerStatic(get(`${home}/app.js?v=2`))).headers['content-type']).toContain('javascript');
    expect((await answerStatic(get(`${home}/docs/`))).body).toBe('Docs');
    expect((await answerStatic(get(`${home}/none.js`))).status).toBe(404);
    expect((await answerStatic(get(`${home}/`, { method: 'POST' }))).status).toBe(405);
  });

  it('shows a private one to its owner alone', async () => {
    await space(true);
    vi.spyOn(self, 'me').mockReturnValue({ username: 'sam', orgs: [] } as unknown as ReturnType<
      typeof self.me
    >);
    expect((await answerStatic(get(`${home}/`))).status).toBe(200);
    expect((await answerStatic(get(`${home}/`, { origin: 'visitor' }))).status).toBe(404);
  });

  it('starts with the file its card names', () => {
    const files = [{ path: 'dist/index.html' }, { path: 'index.html' }] as RepoRecord['files'];
    const meta = { appFile: 'dist/index.html' } as RepoRecord['meta'];
    expect(fileAt({ files, meta }, '/')).toBe('dist/index.html');
    expect(fileAt({ files, meta }, '/100%')).toBeUndefined();
  });
});
