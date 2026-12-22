import { execFileSync } from 'node:child_process';
import { expect, it } from 'vitest';

// Nothing compiles this file on the way to the browser, and a mistake in it stops every Python program.
it('public/py/worker.js parses', () => {
  expect(() =>
    execFileSync(process.execPath, ['--check', 'public/py/worker.js'], { stdio: 'pipe' })
  ).not.toThrow();
});
