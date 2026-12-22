import { describe, expect, it } from 'vitest';
import { blobOf, commitOf, infoOf, pathsOf, routeOf, treeOf } from './hub-api';
import type { HubRepo } from '@/contracts/hub';

const repo: HubRepo = {
  id: 'secondself/sums',
  type: 'dataset',
  owner: 'secondself',
  provenance: 'player',
  private: true,
  gated: false,
  likes: 0,
  downloads: 0,
  trendingScore: 0,
  tags: [],
  createdAt: 1_760_000_000_000,
  updatedAt: 1_760_000_100_000,
  volume: 'repo_1',
  files: [
    { path: 'README.md', size: 420 },
    { path: 'data/train.parquet', size: 9_000, lfs: true },
    { path: 'data/more/test.parquet', size: 20 * 1024 * 1024 }
  ]
};
const api = (path: string): ReturnType<typeof routeOf> => routeOf(`https://huggingface.co${path}`);

describe('routeOf', () => {
  it('reads repositories with and without an owner', () => {
    expect(api('/api/models/gpt2/tree/main/onnx?recursive=true')).toEqual({
      kind: 'tree',
      type: 'model',
      id: 'gpt2',
      path: 'onnx'
    });
    expect(api('/api/datasets/trl-lib/Capybara/revision/main')).toEqual({
      kind: 'info',
      type: 'dataset',
      id: 'trl-lib/Capybara'
    });
    expect(api('/api/models/Qwen/Qwen2.5-7B-Instruct')).toMatchObject({ kind: 'info' });
  });

  it('finds the file behind a download link', () => {
    expect(api('/datasets/secondself/sums/resolve/main/data/train.parquet')).toEqual({
      kind: 'resolve',
      type: 'dataset',
      id: 'secondself/sums',
      path: 'data/train.parquet'
    });
    expect(api('/gpt2/resolve/main/config.json')).toMatchObject({ type: 'model', id: 'gpt2' });
  });

  it('knows the account pages', () => {
    expect(api('/api/whoami-v2').kind).toBe('whoami');
    expect(api('/api/repos/create').kind).toBe('create');
    expect(api('/papers/2106.09685').kind).toBe('other');
    expect(api('/api/datasets?author=secondself&search=sum&limit=5')).toEqual({
      kind: 'list',
      type: 'dataset',
      author: 'secondself',
      search: 'sum'
    });
  });
});

describe('answers about a repository', () => {
  it('lists one directory, or everything', () => {
    const paths = (list: object[] | null): string[] => (list as { path: string }[]).map(({ path }) => path);
    expect(paths(treeOf(repo, '', false))).toEqual(['data', 'README.md']);
    expect(paths(treeOf(repo, 'data', true))).toEqual([
      'data/more',
      'data/train.parquet',
      'data/more/test.parquet'
    ]);
    expect(treeOf(repo, 'nope', false)).toBeNull();
  });

  it('marks large files as LFS', () => {
    const [small, large] = pathsOf(repo, ['README.md', 'data/more/test.parquet']) as { lfs?: object }[];
    expect(small.lfs).toBeUndefined();
    expect(large.lfs).toMatchObject({ size: 20 * 1024 * 1024 });
    expect(pathsOf(repo, ['data/more/'])).toMatchObject([{ type: 'directory' }]);
  });

  it('changes its hashes with every push, and only then', () => {
    const later = { ...repo, updatedAt: repo.updatedAt + 1 };
    expect(commitOf(repo)).toMatch(/^[0-9a-f]{40}$/);
    expect(commitOf({ ...repo })).toBe(commitOf(repo));
    expect(commitOf(later)).not.toBe(commitOf(repo));
    expect(blobOf(repo, repo.files[1])).toHaveLength(64);
    expect(infoOf(repo)).toMatchObject({
      sha: commitOf(repo),
      private: true,
      usedStorage: 20 * 1024 ** 2 + 9_420
    });
  });
});
