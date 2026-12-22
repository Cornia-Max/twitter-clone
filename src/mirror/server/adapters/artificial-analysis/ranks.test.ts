import { describe, expect, it } from 'vitest';
import { openDocument } from '../../dom';
import { makeRanks, rankChart } from './ranks';

const model = (name: string, scores: number[], hidden = false) => ({
  model: name.toLowerCase(),
  name,
  logo: '/a.svg',
  color: '#123456',
  scores,
  hidden
});
const columns = ['Finance', 'Legal'].map((label) => ({ label, href: `/indexes/${label.toLowerCase()}` }));

describe('ranks', () => {
  it('are shared by equal scores', () => {
    expect(makeRanks().ranksOf([3, 5, 5, 1])).toEqual([3, 1, 1, 4]);
  });

  it('count only the models that are shown', () => {
    const rows = [model('Heron', [70, 55]), model('Tern', [65, 60]), model('Plover', [90, 90], true)];
    const page = openDocument(rankChart({ columns, rows }));
    const ranksOf = (name: string): string[] =>
      [...page.querySelectorAll(`[data-model="${name}"] > b`)].map(({ textContent }) => textContent!);
    expect(ranksOf('heron')).toEqual(['1', '2']);
    expect(ranksOf('tern')).toEqual(['2', '1']);
    expect(page.querySelector('[data-model="plover"]')!.hasAttribute('hidden')).toBe(true);
  });
});
