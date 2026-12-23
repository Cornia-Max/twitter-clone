import { expect, it, vi } from 'vitest';
import type { SimAccount } from '@/contracts/identity';

const account = { id: 'a', username: 'ada', displayName: 'Ada' } as SimAccount & { username: string };
vi.mock('./me', async (original) => ({
  ...(await original<typeof import('./me')>()),
  me: () => account,
  isPro: () => false,
  owns: (owner: string) => owner === 'ada',
  asPerson: () => ({ name: 'ada', provenance: 'player' })
}));

const { createRepo, readFile } = await import('./repos');
const { hubService: hub } = await import('./service');
const { findRepo } = await import('./state');
const { threadsOf } = await import('./dossier');

it('lets a locked owner put things right, but start nothing new', async () => {
  const made = createRepo({ id: 'ada/tickets', type: 'dataset' });
  if (!made.ok) throw new Error(made.error);
  account.restriction = { kind: 'suspended', reason: 'Personal data.', since: 0 };
  const at = { repoId: 'ada/tickets', type: 'dataset' as const };

  expect(createRepo({ id: 'ada/second', type: 'model' })).toMatchObject({ ok: false });
  expect(await hub.openDiscussion!({ ...at, title: 'Hi', text: 'Hi' })).toMatchObject({ ok: false });
  expect(threadsOf(made.repo.key)).toHaveLength(0);

  const change = {
    ...at,
    title: 'Names taken out',
    add: [{ path: 'rows.csv', content: new TextEncoder().encode('id\n') }],
    remove: []
  };
  expect(await hub.commit!({ ...change, createPr: true })).toMatchObject({ ok: false });
  expect(await hub.commit!(change)).toMatchObject({ ok: true });
  expect(await readFile(findRepo('dataset', 'ada/tickets')!, 'rows.csv')).toBe('id\n');
  expect(hub.deleteRepo!(at)).toEqual({ ok: true });
});
