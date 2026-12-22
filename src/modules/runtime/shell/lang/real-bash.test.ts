import { describe, expect, it } from 'vitest';
import { getHost } from '../host/host';
import { openShell } from '../index';
import table from './real-bash.json';

/**
 * Scripts with what GNU bash 5.2 answers to them: output, errors and exit status. The answers were taken from the
 * real program once and are kept in the table, so that the test needs no bash. Each script runs as `bash ./s.sh`
 * in an empty folder with nothing to read.
 */
const cases = table as [script: string, out: string, err: string, status: number][];
const PER_GROUP = 40;

async function answers(script: string, n: number): Promise<[string, string, number]> {
  const spec = { volume: `real-${n}`, cwd: '/', user: 'root', host: 'box' };
  const host = getHost(spec);
  await host.ready();
  await host.fs.mkdir('/tmp/w', { parents: true });
  await host.fs.write('/tmp/w/s.sh', `${script}\n`);
  let out = '';
  let err = '';
  const status = await openShell(spec).run('cd /tmp/w; bash ./s.sh < /dev/null', {
    out: (t) => (out += t),
    err: (t) => (err += t),
    readLine: () => Promise.resolve(''),
    cols: 80,
    rows: 24
  });
  return [out, err, status];
}

describe('scripts end as with GNU bash 5.2', () => {
  for (let from = 0; from < cases.length; from += PER_GROUP)
    it(`cases ${from} to ${Math.min(from + PER_GROUP, cases.length) - 1}`, async () => {
      for (const [n, [script, ...want]] of cases.slice(from, from + PER_GROUP).entries())
        expect(await answers(script, from + n), script).toEqual(want);
    }, 60_000);
});
