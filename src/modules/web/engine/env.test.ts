import { describe, expect, it } from 'vitest';
import { changedEnv, envFor, variablesOf } from './env';

const project = { env: { KEY: 'live', URL: 'a' } };

describe('variables per environment', () => {
  it('gives a variable to all environments unless it is said otherwise', () => {
    const changed = changedEnv(project, { key: 'NEW', value: '1' });
    expect(envFor(changed, 'preview')).toEqual({ KEY: 'live', URL: 'a', NEW: '1' });
    expect(variablesOf(changed).every(({ targets }) => targets.length === 3)).toBe(true);
  });

  it('keeps another value for previews, also when production changes', () => {
    const split = changedEnv(project, { key: 'KEY', value: 'test', targets: ['preview', 'development'] });
    expect(envFor(split, 'production').KEY).toBe('live');
    expect(envFor(split, 'preview').KEY).toBe('test');
    expect(variablesOf(split).filter(({ key }) => key === 'KEY')).toEqual([
      { key: 'KEY', value: 'live', targets: ['production'] },
      { key: 'KEY', value: 'test', targets: ['preview', 'development'] }
    ]);
    const later = changedEnv(split, { key: 'KEY', value: 'live2', targets: ['production'] });
    expect(envFor(later, 'preview').KEY).toBe('test');
  });

  it('removes a variable from one environment only', () => {
    const removed = changedEnv(project, { key: 'KEY', targets: ['production'] });
    expect(removed.env).toEqual({ URL: 'a' });
    expect(envFor(removed, 'preview').KEY).toBe('live');
    const gone = changedEnv(removed, { key: 'KEY' });
    expect(variablesOf(gone).map(({ key }) => key)).toEqual(['URL']);
  });
});
