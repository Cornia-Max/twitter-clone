import { describe, expect, it } from 'vitest';
import { filePathProblem, repoIdProblem, repoNameProblem, tidyName, usernameProblem } from './names';

describe('usernames', () => {
  it('accepts what the Hub accepts', () => {
    for (const name of ['ada', 'Ada-Lovelace', 'x9', 'a'.repeat(42)])
      expect(usernameProblem(name)).toBeNull();
  });
  it('rejects what it rejects', () => {
    for (const name of [
      '',
      'a',
      'a'.repeat(43),
      'ada_l',
      'ada.l',
      '-ada',
      'ada-',
      'a--b',
      '1234',
      'settings',
      'Qwen'
    ])
      expect(usernameProblem(name), name).not.toBeNull();
  });
});

describe('repo names', () => {
  it('allows dots, dashes and underscores inside', () => {
    for (const name of ['tiny_llama-1.1B', 'v0.1', 'a']) expect(repoNameProblem(name)).toBeNull();
  });
  it('refuses edges, doubles, spaces and .git', () => {
    for (const name of ['', '-a', 'a.', 'a--b', 'a..b', 'a b', 'a/b', 'x.git', 'a'.repeat(97)])
      expect(repoNameProblem(name), name).not.toBeNull();
  });
  it('checks full ids like huggingface_hub', () => {
    expect(repoIdProblem('ada/model')).toBeNull();
    expect(repoIdProblem('model')).toContain('namespace/repo_name');
    expect(repoIdProblem('ada/x/y')).toContain('namespace/repo_name');
    expect(repoIdProblem('ada/--x')).toContain('alphanumeric');
  });
  it('tidies names while typing', () => {
    expect(tidyName('My  First Modèl!')).toBe('My-First-Model');
  });
});

describe('file paths', () => {
  it('keeps files inside the repo', () => {
    expect(filePathProblem('data/train.jsonl')).toBeNull();
    for (const path of ['', '/a', 'a/', '../x', 'a//b', 'a/../b', '.git/config', 'a:b'])
      expect(filePathProblem(path), path).not.toBeNull();
  });
});
