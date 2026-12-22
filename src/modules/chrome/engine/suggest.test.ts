import { expect, it, vi } from 'vitest';
import { inlineCompletion, suggest } from './suggest';

vi.mock('@/os/api', () => ({
  allSites: () => [{ moduleId: 'huggingface', site: { hosts: ['huggingface.co'], title: 'Hugging Face' } }],
  allApps: () => []
}));

const visit = (url: string, title: string, at = 0) => ({ id: url, url, title, at });
const base = { bookmarks: [], completions: [], now: 1000 };

it('offers the search first, then sites, completions and history', () => {
  const list = suggest({
    ...base,
    text: 'hug',
    completions: ['hugo boss', 'hugging face'],
    history: [visit('https://huggingface.co/alex', 'alex (Alex) on Hugging Face')]
  });
  expect(list.map(({ kind }) => kind)).toEqual(['search', 'site', 'search', 'search', 'history']);
  expect(list[1].url).toBe('https://huggingface.co/');
});
it('goes to an address when one was typed, and lists nothing twice', () => {
  const list = suggest({
    ...base,
    text: 'example.com',
    completions: ['example.com'],
    history: [visit('https://example.com/', 'Example'), visit('https://example.com/a', 'Example A')]
  });
  expect(list.map(({ url }) => url)).toEqual(['https://example.com/', 'https://example.com/a']);
});
it('completes hosts, not words', () => {
  expect(inlineCompletion('Hug', [])).toBe('Huggingface.co');
  expect(inlineCompletion('ex', [visit('https://www.example.com/', 'x')])).toBe('example.com');
  expect(inlineCompletion('hug me', [])).toBeNull();
});
