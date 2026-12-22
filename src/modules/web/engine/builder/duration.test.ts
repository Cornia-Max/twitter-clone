import { expect, it } from 'vitest';
import { durationOf } from './duration';

it('takes the limit of a function from its code first, then from vercel.json', () => {
  const config = { functions: { 'api/slow.ts': { maxDuration: 120 }, 'api/**/*.js': { maxDuration: 20 } } };
  expect(durationOf('/api/slow.ts', '', config, 'hobby')).toBe(120);
  expect(durationOf('/api/slow.ts', 'export const maxDuration = 5;', config, 'hobby')).toBe(5);
  expect(durationOf('/api/a.js', 'export const config = {\n  maxDuration: 60\n};', {}, 'hobby')).toBe(60);
  expect(durationOf('/api/a.js', '', config, 'hobby')).toBe(20);
  expect(durationOf('/api/deep/a.js', '', config, 'hobby')).toBe(20);
  expect(durationOf('/api/a.mts', '', config, 'hobby')).toBeUndefined();
});

it('refuses more than the plan allows', () => {
  const code = 'export const maxDuration = 500';
  expect(durationOf('/api/a.js', code, {}, 'pro')).toBe(500);
  expect(() => durationOf('/api/a.js', code, {}, 'hobby')).toThrow('Invalid maxDuration');
});
