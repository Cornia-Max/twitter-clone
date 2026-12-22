import { describe, expect, it } from 'vitest';
import { cluster, coverageQuery } from './cluster';

describe('news', () => {
  it('puts reports of one event together and leaves others alone', () => {
    const groups = cluster(
      [
        'Fed holds interest rates steady as inflation cools',
        'Storm closes airports across the Midwest',
        'Federal Reserve keeps interest rates steady, citing cooling inflation',
        'Interest in vintage cameras rises'
      ].map((title) => ({ title }))
    );
    expect(groups.map((group) => group.length)).toEqual([2, 1, 1]);
  });

  it('searches for names before anything else', () => {
    expect(coverageQuery('Why the launch of Starship in Texas was delayed - The Verge')).toMatch(
      /^Starship Texas/
    );
  });
});
