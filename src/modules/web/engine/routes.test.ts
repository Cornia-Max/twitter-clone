import 'fake-indexeddb/auto';
import { expect, it, vi } from 'vitest';
import { vfs } from '@/kernel/vfs';
import { MANIFEST } from './builder/output';
import { serve } from './routes';
import { runtimeLogs } from './state';
import type { Deployment, HostingProject, SimRequest } from '@/contracts/web';

vi.mock('./sandbox', () => ({
  invoke: ({ onLog }: { onLog: (level: string, message: string) => void }) => {
    onLog('info', 'hello from the code');
    return Promise.resolve({ kind: 'response', response: { status: 200, headers: {}, body: 'ok' } });
  }
}));

it('logs what visitors call, and not what the world looks at for itself', async () => {
  await vfs.write('out', '/fn.js', '');
  await vfs.write('out', MANIFEST, JSON.stringify({ functions: [{ route: '/api/hello', file: '/fn.js' }] }));
  const deployment = { id: 'd', volume: 'out', target: 'production' } as Deployment;
  const project = { id: 'p', name: 'p', defaultHost: 'p.vercel.app', deployments: [deployment], domains: [] };
  const call = (more: Partial<SimRequest>): Promise<unknown> =>
    serve(project as unknown as HostingProject, deployment, {
      url: 'https://p.vercel.app/api/hello',
      method: 'GET',
      headers: {},
      body: null,
      origin: 'visitor',
      ...more
    });
  await call({ quiet: true });
  expect(runtimeLogs.get().byProject.p ?? []).toHaveLength(0);
  await call({});
  expect(runtimeLogs.get().byProject.p).toHaveLength(2);
});
