import { execFile, execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { listPackages } from './manifest.mjs';

const root = path.resolve(import.meta.dirname, '../../../..');
const lib = path.join(root, 'public/py/lib');
const tests = path.join(import.meta.dirname, 'tests');

/** The Python side is tested with the CPython of the machine, where there is one with numpy. */
const hasNumpy = ((): boolean => {
  try {
    execFileSync('python3', ['-c', 'import numpy'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();
const python = async <T>(file: string, ...args: string[]): Promise<T> => {
  const { stdout } = await promisify(execFile)('python3', [path.join(tests, file), lib, ...args], {
    maxBuffer: 1e8
  });
  return JSON.parse(stdout.trim().split('\n').at(-1) ?? '') as T;
};

describe('packages', () => {
  it('lists every file of public/py (run manifest.mjs after adding one)', () => {
    expect(JSON.parse(readFileSync(path.join(root, 'public/py/manifest.json'), 'utf8'))).toEqual(
      listPackages()
    );
  });
});

describe.runIf(hasNumpy)('torch', () => {
  it('prints what PyTorch 2.16 prints', async () => {
    const { cases, failures } = await python<{ cases: number; failures: unknown[] }>(
      'run_cases.py',
      path.join(tests, 'torch-cases.json')
    );
    expect(failures).toEqual([]);
    expect(cases).toBeGreaterThan(200);
  }, 120_000);

  it('has the gradients that finite differences give', async () => {
    const { cases, failures } = await python<{ cases: number; failures: object }>('gradcheck.py');
    expect(failures).toEqual({});
    expect(cases).toBeGreaterThan(30);
  }, 120_000);
});

describe.runIf(hasNumpy)('sockets', () => {
  it('carry HTTP between the standard library and the page', async () => {
    const r = await python<{
      body: number[];
      cookies: string[];
      request: {
        url: string;
        method: string;
        headers: Record<string, string>;
        body: string;
        encoding: string;
      };
      stream: string;
      failures: string[];
      answered: { id: number; status: number; body: string };
      unlistened: boolean;
    }>('sockets.py');
    expect(r.request).toMatchObject({ url: 'https://example.com/file?q=a%20b', method: 'PUT', body: 'AP8=' });
    expect(r.request.headers['x-test']).toBe('yes');
    expect(r.body).toEqual([104, 105, 0, 255]);
    expect(r.cookies).toEqual(['a=1', 'b=2']);
    expect(r.stream).toBe('data: a\n\ndata: b\n\n');
    expect(r.failures[0]).toContain('Name or service not known');
    expect(r.failures[1]).toContain('Connection refused');
    expect(r.failures[2]).toBe('HTTP Error 404: Not Found');
    expect(r.answered).toMatchObject({ id: 7, status: 201, body: '/echo?x=1 ping' });
    expect(r.unlistened).toBe(true);
  });
});
