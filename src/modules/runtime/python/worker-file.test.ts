import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// Nothing compiles this file on the way to the browser, and a mistake in it stops every Python program.
it('public/py/worker.js parses', () => {
  expect(() =>
    execFileSync(process.execPath, ['--check', 'public/py/worker.js'], { stdio: 'pipe' })
  ).not.toThrow();
});

// A script that puts its code into /opt has to find it there again from Python.
it('sees the folders in which people install their own things', () => {
  const [, source] = /const PRIVATE = \/(.*)\/;\n/.exec(readFileSync('public/py/worker.js', 'utf8'))!;
  const hidden = new RegExp(source);
  for (const path of [
    '/opt',
    '/opt/corx/corx/__init__.py',
    '/srv/app/train.py',
    '/usr/local/bin/train.py',
    '/usr/local/lib/tool/data.json',
    '/usr/src/app/main.py',
    '/var/log/train.log',
    '/root/lib/x.py'
  ])
    expect(hidden.test(path), path).toBe(false);
  for (const path of [
    '/usr',
    '/usr/local',
    '/usr/bin/env',
    '/usr/local/lib/python3.14/dist-packages/torch/__init__.py',
    '/lib/python3.14/os.py',
    '/proc/cpuinfo',
    '/dev/null',
    '/opt/corx/__pycache__/a.pyc'
  ])
    expect(hidden.test(path), path).toBe(true);
});
