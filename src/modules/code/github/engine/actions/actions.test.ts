import { describe, expect, it } from 'vitest';
import { parseYaml } from './yaml';
import { evaluate, fillIn, parseWorkflow, startsOn, wanted } from './workflow';

const CI = `# checks
name: CI
on:
  push:
    branches: [main, 'release/**']
  pull_request:
env: { LEVEL: "2" }
jobs:
  test:
    runs-on: ubuntu-latest
    strategy:
      matrix:
        python: ['3.12', '3.13']
        exclude:
          - python: '3.12'
    steps:
      - uses: actions/checkout@v4
      - name: Test \${{ matrix.python }} # not part of the name
        env:
          A: b
        run: |
          echo "one: two"
          if true; then
            echo '#three'
          fi
      - run: >-
          python
          main.py
  deploy:
    needs: test
    steps:
    - run: echo done
`;

describe('workflow files', () => {
  it('reads block, flow and nested YAML', () => {
    expect(parseYaml('a: 1\nb:\n  - x: y\n    z: [1, "two, 2", {k: v}]\n  - plain\nc: "q # r" # s')).toEqual({
      a: 1,
      b: [{ x: 'y', z: [1, 'two, 2', { k: 'v' }] }, 'plain'],
      c: 'q # r'
    });
    expect(() => parseYaml('a: 1\n   b: 2')).toThrow(/line 2/);
    expect(() => parseYaml('a:\n\tb: 2')).toThrow(/tabs/);
  });
  it('turns them into jobs and steps', () => {
    const flow = parseWorkflow('.github/workflows/ci.yml', CI);
    expect(flow.jobs.map(({ name }) => name)).toEqual(['test (3.13)', 'deploy']);
    const [, named, folded] = flow.jobs[0].steps;
    expect(fillIn(named.name, { 'matrix.python': '3.13' })).toBe('Test 3.13');
    expect(named.run).toBe('echo "one: two"\nif true; then\n  echo \'#three\'\nfi\n');
    expect(folded.run).toBe('python main.py');
    expect(flow.jobs[1].needs).toEqual(['test']);
    expect(startsOn(flow, 'push', 'release/1/2')).toBe(true);
    expect(startsOn(flow, 'push', 'topic')).toBe(false);
    expect(startsOn(flow, 'pull_request', 'topic')).toBe(true);
    expect(() => parseWorkflow('x', 'on: push\njobs:\n  a:\n    steps:\n      - name: nothing')).toThrow(
      /uses/
    );
  });
  it('evaluates conditions', () => {
    const known = { 'github.ref_name': 'main' };
    expect(evaluate("github.ref_name == 'main'", known)).toBe('true');
    expect(wanted("github.ref_name != 'main'", false, known)).toBe(false);
    expect(wanted(undefined, true, known)).toBe(false);
    expect(wanted('always()', true, known)).toBe(true);
    expect(wanted("${{ failure() && github.ref_name == 'main' }}", true, known)).toBe(true);
  });
});
