import { createHash, createHmac, pbkdf2Sync } from 'node:crypto';
import { stripTypeScriptTypes } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { namesRead } from '@/world/connect/names';
import { runBuild } from '../builder/build';
import { setEsbuild } from '../builder/esbuild';
import { fakeEsbuild } from '../builder/fake-esbuild';
import { BuildLog } from '../builder/output';
import { SourceTree } from '../builder/source';
import { frame, parts, withParts } from './kit';
import { CRYPTO } from './kit/data';
import { emptyPromises } from './promises';
import { applyChanges, readReply } from './protocol';
import { sentences } from './writing';

vi.mock('../builder/packages', async (original) => ({
  ...(await original<object>()),
  install: (pkg: { dependencies?: Record<string, string> }) =>
    Promise.resolve(
      new Map(
        Object.entries(pkg.dependencies ?? {}).map(([name, range]) => [name, range.replace(/^\D+/, '')])
      )
    )
}));

const ANSWER = `I'll build it.
<title>Larkfield site</title>
<site name="Larkfield" tagline="Wind forecasts"/>
<use kits="auth billing"/>
<look body="Inter" display="Fraunces">
--background: #0b0d10;
--primary: #ffd200;
</look>
<file path="app/page.tsx">
\`\`\`tsx
export default function Page() { return <h1>a < b</h1>; }
\`\`\`
</file>
Try signing up.`;

describe('what v0 answers', () => {
  it('is read piece by piece', () => {
    const { words, pieces } = readReply(ANSWER);
    expect(words).toBe("I'll build it.\n\nTry signing up.");
    expect(pieces.map(({ kind }) => kind)).toEqual(['title', 'site', 'use', 'look', 'file']);
    expect(pieces[3]).toMatchObject({ tokens: { background: '#0b0d10', primary: '#ffd200' } });
    expect(pieces[4]).toMatchObject({
      path: '/app/page.tsx',
      done: true,
      text: 'export default function Page() { return <h1>a < b</h1>; }\n'
    });
  });

  it('ends with a reason, and never talks like the app', () => {
    const { words, pieces } = readReply(
      'It is online.\n[Done for this answer: published]\n[Not finished: Stopped.]\n<end why="done"/>'
    );
    expect(words).toBe('It is online.');
    expect(pieces).toEqual([{ kind: 'end', why: 'done' }]);
  });

  it('is understood when the two words of an action are mixed up', () => {
    expect(readReply('<action do="publish" message="First"/>').pieces).toEqual([
      { kind: 'do', action: 'publish', args: { message: 'First' } }
    ]);
  });

  it('can be read at any moment without showing half a tag', () => {
    for (let end = 0; end < ANSWER.length; end++) {
      const { words, pieces } = readReply(ANSWER.slice(0, end));
      expect(words).not.toMatch(/<|kits=|--/);
      for (const piece of pieces) if (piece.kind === 'file') expect(piece.path).toBe('/app/page.tsx');
    }
  });

  it('changes a file even when the indentation is off, and says which lines are not there', () => {
    const file = 'a\n    <p>\n      Hello\n    </p>\nb';
    expect(applyChanges(file, [{ from: '<p>\n  Hello\n</p>', to: '<p>$& Bye</p>' }])).toEqual({
      text: 'a\n    <p>$& Bye</p>\nb'
    });
    expect(applyChanges(file, [{ from: 'nowhere', to: '' }])).toEqual({ missing: 'nowhere' });
  });
});

describe('what the pages say', () => {
  const page = `<p className="mt-4 text-lg text-muted-foreground">Pause your plan any time, or cancel it.</p>
    <a href="/sign-up">Create your API key in the dashboard.</a><p>14-day free trial for every team.</p>`;

  it('is read as sentences', () => {
    expect(sentences(page)).toEqual([
      'Pause your plan any time, or cancel it.',
      'Create your API key in the dashboard.',
      '14-day free trial for every team.'
    ]);
  });

  it('has to be true of what the site can do', () => {
    const plans = (trial: string): string =>
      `{"plans":[{"key":"pro","name":"Pro","description":"","features":[],"prices":[{"key":"pro_monthly","amount":900,"interval":"month"${trial}}]}]}`;
    const files = new Map([
      ['/app/page.tsx', page],
      ['/lib/plans.json', plans('')]
    ]);
    const kits = withParts(['billing']);
    expect(emptyPromises(files, kits)).toHaveLength(3);
    files.set('/lib/plans.json', plans(',"trialDays":14'));
    files.set('/app/api/keys/route.ts', 'await query("INSERT INTO keys (id) VALUES (?)", [newId()]);');
    expect(emptyPromises(files, kits)).toEqual([expect.stringContaining('pause')]);
    expect(
      emptyPromises(new Map([['/app/page.tsx', '<p>Cancel or change your plan any time.</p>']]), kits)
    ).toEqual([]);
  });
});

describe('the ready parts', () => {
  beforeAll(() => setEsbuild(fakeEsbuild));
  const look = { body: 'Inter', display: 'Fraunces', tokens: {} };
  const kits = withParts(['billing', 'admin']);
  const files = {
    ...frame('larkfield', { name: 'Larkfield', tagline: 'Wind' }, look),
    ...parts(kits, 'Ada@Example.com'),
    // Tailwind comes from the network.
    '/app/globals.css': 'body { margin: 0 }',
    '/lib/plans.json': '{"plans":[]}',
    '/app/page.tsx': 'export default function Page() { return <h1>Larkfield</h1>; }',
    '/components/site-header.tsx': 'export function SiteHeader() { return null; }',
    '/components/site-footer.tsx': 'export function SiteFooter() { return null; }'
  };

  it('bring what they stand on', () => {
    expect(kits).toEqual(['database', 'auth', 'billing', 'mail', 'admin']);
    expect(withParts([])).toEqual([]);
  });

  it('build, and read exactly these variables', async () => {
    const { manifest } = await runBuild(
      { tree: SourceTree.from(files), env: {}, seed: 'test' } as never,
      new BuildLog()
    );
    expect(manifest.functions.map(({ route }) => route).sort()).toEqual([
      '/api/admin',
      '/api/auth/[action]',
      '/api/billing/[action]'
    ]);
    expect(namesRead(new Map(Object.entries(files)))).toEqual([
      'TURSO_DATABASE_URL',
      'TURSO_AUTH_TOKEN',
      'RESEND_API_KEY',
      'STRIPE_SECRET_KEY',
      'STRIPE_WEBHOOK_SECRET'
    ]);
  });

  it('sell things that are sent, next to plans or alone', async () => {
    for (const wanted of [['shop'], ['shop', 'billing']]) {
      const own = withParts(wanted);
      const tree = { ...files, ...parts(own, 'ada@example.com') };
      if (!own.includes('billing'))
        for (const path of Object.keys(tree))
          if (/billing|pricing|plan-button|admin/.test(path)) delete (tree as Record<string, string>)[path];
      const { manifest } = await runBuild(
        {
          tree: SourceTree.from({ ...tree, '/app/page.tsx': files['/app/page.tsx'], '/app/globals.css': '' }),
          env: {},
          seed: 'test'
        } as never,
        new BuildLog()
      );
      expect(manifest.functions.map(({ route }) => route)).toContain('/api/shop/[action]');
    }
  });

  it('hash the way everybody else does', async () => {
    const code = stripTypeScriptTypes(CRYPTO);
    const lib = (await import(
      /* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`
    )) as {
      digest(text: string): string;
      sign(secret: string, text: string): string;
      hashPassword(password: string): string;
      checkPassword(password: string, kept: string): boolean;
    };
    for (const text of ['', 'abc', 'ä'.repeat(55), 'x'.repeat(64), 'y'.repeat(1000)]) {
      expect(lib.digest(text)).toBe(createHash('sha256').update(text).digest('hex'));
      expect(lib.sign('whsec_1', text)).toBe(createHmac('sha256', 'whsec_1').update(text).digest('hex'));
    }
    const kept = lib.hashPassword('correct horse');
    const [salt, hash] = kept.split(':');
    expect(hash).toBe(pbkdf2Sync('correct horse', salt, 4000, 32, 'sha256').toString('hex'));
    expect(lib.checkPassword('correct horse', kept)).toBe(true);
    expect(lib.checkPassword('wrong horse', kept)).toBe(false);
  });
});
