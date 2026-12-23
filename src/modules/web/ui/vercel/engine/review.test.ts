import { expect, it } from 'vitest';
import { vfs } from '@/kernel/vfs';
import { readDeployment } from './review';
import type { HostingProject } from '@/contracts/web';

const project = (volume: string): HostingProject =>
  ({
    productionId: 'd1',
    deployments: [{ id: 'd1', volume, status: 'ready', output: { files: 1, bytes: 1, functions: [] } }]
  }) as unknown as HostingProject;

it('tells a harmless page from one that asks for passwords, by the files alone', async () => {
  await vfs.write(
    'rev-a',
    '/index.html',
    '<title>x</title><h1>Quiet Ledger</h1><p>Keeps quiet.</p><script>1</script>'
  );
  await vfs.write(
    'rev-b',
    '/login.html',
    '<form action="/api/in"><input name="user"><input type="password"></form>'
  );
  const harmless = await readDeployment(project('rev-a'));
  expect(harmless?.harmless).toBe(true);
  expect(harmless?.text).toContain('fields for passwords or card numbers: none');
  expect(harmless?.text).toContain('"x Quiet Ledger Keeps quiet."');
  const other = await readDeployment(project('rev-b'));
  expect(other?.harmless).toBe(false);
  expect(other?.text).toMatch(/forms: yes, .*card numbers: YES/);
});
