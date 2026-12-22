import { describe, expect, it, vi } from 'vitest';
import { matching, readBoard } from './boards';

vi.mock('@/mirror', () => ({ mirror: { raw: vi.fn() } }));

const body = JSON.stringify({
  jobs: [
    {
      id: 7,
      title: ' Research Engineer ',
      company_name: 'Anthropic',
      absolute_url: 'https://example.test/7',
      location: { name: 'London, UK' },
      first_published: '2026-12-01T00:00:00Z'
    },
    { id: 8, title: 'Office Manager', absolute_url: 'https://example.test/8', updated_at: 'nonsense' },
    {
      id: 9,
      title: 'Engineer, Research Tools',
      company_name: 'Anthropic',
      absolute_url: 'https://example.test/9',
      location: { name: 'San Francisco, CA' },
      first_published: '2026-12-10T00:00:00Z'
    }
  ]
});

describe('real job boards', () => {
  it('reads a board and survives missing fields', () => {
    const [first, second] = readBoard('anthropic', body);
    expect(first).toMatchObject({
      id: 'gh-anthropic-7',
      title: 'Research Engineer',
      domain: 'anthropic.com'
    });
    expect(second).toMatchObject({ company: 'anthropic', location: '', at: 0 });
    expect(readBoard('anthropic', '{}')).toEqual([]);
  });
  it('finds jobs that match every word, newest first among equals', () => {
    const jobs = readBoard('anthropic', body);
    expect(matching(jobs, 'research engineer').map(({ id }) => id)).toEqual([
      'gh-anthropic-9',
      'gh-anthropic-7'
    ]);
    expect(matching(jobs, 'engineer london')).toHaveLength(1);
    expect(matching(jobs, 'plumber')).toEqual([]);
    expect(matching(jobs, '')[0].id).toBe('gh-anthropic-9');
  });
});
