import { expect, it } from 'vitest';
import { groupNotifications } from './notifications';
import type { OsNotification } from '@/contracts/comms';

const n = (id: string, appId: string, at: number, extra: Partial<OsNotification> = {}): OsNotification => ({
  id,
  appId,
  title: id,
  body: '',
  at,
  read: false,
  ...extra
});

it('groups by app, newest first, silent and muted ones last, read ones gone', () => {
  const groups = groupNotifications(
    [
      n('a', 'x', 5),
      n('b', 'gmail', 9),
      n('c', 'x', 7),
      n('d', 'files', 20, { silent: true }),
      n('e', 'x', 1, { read: true })
    ],
    []
  );
  expect(groups.map((g) => g.appId)).toEqual(['gmail', 'x', 'files']);
  expect(groups[1].items.map((i) => i.id)).toEqual(['c', 'a']);
  expect(groupNotifications([n('a', 'x', 9), n('b', 'gmail', 1)], ['x'])[0].appId).toBe('gmail');
});
