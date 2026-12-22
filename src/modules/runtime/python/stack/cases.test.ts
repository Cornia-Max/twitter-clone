import { execFile, execFileSync } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';

const packages = path.resolve(import.meta.dirname, '../../../../../public/py');
/** The Python side is tested with the CPython of the machine, where there is one with numpy. */
const hasNumpy = ((): boolean => {
  try {
    execFileSync('python3', ['-c', 'import numpy'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

it.runIf(hasNumpy)(
  'keeps unknown values unknown, and its own packages do what the real ones do',
  async () => {
    const { stdout } = await promisify(execFile)('python3', [
      path.join(import.meta.dirname, 'cases.py'),
      packages
    ]);
    const results = JSON.parse(stdout.trim().split('\n').at(-1) ?? '') as Record<string, string | null>;
    expect(Object.entries(results).filter(([, problem]) => problem)).toEqual([]);
    expect(Object.keys(results).length).toBeGreaterThan(3);
  },
  60_000
);
