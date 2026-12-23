import { expect, it } from 'vitest';
import { drawGraph, inGraphOrder } from './graph';
import recorded from './real-graph.json';

/* A history with five octopus merges and lines that cross, as `git log --oneline --graph --all --color` draws it. */
it('draws branches the way git does', () => {
  const commits = recorded.commits.map(([sha, ...parents]) => ({ sha, parents, text: sha }));
  expect(drawGraph(inGraphOrder(commits), { apart: false, colored: true }).split('\n')).toEqual(
    recorded.picture.split('\n')
  );
});
